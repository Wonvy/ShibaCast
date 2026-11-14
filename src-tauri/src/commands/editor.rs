//! Non-destructive editor persistence and a frame-accurate MP4 encoder.
//! The frontend uses the same canvas renderer for preview and exported frames.
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

const MAX_JSON_BYTES: u64 = 128 * 1024 * 1024;
static EXPORT_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Default)]
pub struct EditorExportState {
    jobs: Mutex<HashMap<String, Arc<ExportJob>>>,
}

struct FrameWriter {
    stdin: Option<ChildStdin>,
    next_frame: u32,
}

struct ExportJob {
    child: Mutex<Child>,
    writer: Mutex<FrameWriter>,
    cancelled: AtomicBool,
    finishing: AtomicBool,
    frame_bytes: usize,
    frame_count: u32,
    output: PathBuf,
    temporary: PathBuf,
    log_path: PathBuf,
}

impl Drop for ExportJob {
    fn drop(&mut self) {
        if let Ok(child) = self.child.get_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let _ = fs::remove_file(&self.temporary);
        let _ = fs::remove_file(&self.log_path);
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorSource {
    video_path: String,
    width: u32,
    height: u32,
    duration: f64,
    fps: f64,
    cursor_baked: bool,
    mouse_events: Vec<Value>,
    keyboard_events: Vec<Value>,
    capture: Option<Value>,
    audio_tracks: usize,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    source_path: String,
    output_path: String,
    width: u32,
    height: u32,
    fps: u32,
    frame_count: u32,
    #[serde(default = "separate_audio")]
    audio_mode: String,
}

fn separate_audio() -> String {
    "separate".to_string()
}

fn tool_path(app: &AppHandle, name: &str) -> PathBuf {
    let filename = if cfg!(windows) {
        format!("{}.exe", name)
    } else {
        name.to_string()
    };
    let mut roots = Vec::new();
    if let Ok(current) = std::env::current_dir() {
        roots.push(current.clone());
        if let Some(parent) = current.parent() {
            roots.push(parent.to_path_buf());
        }
    }
    if let Ok(resource) = app.path().resource_dir() {
        roots.push(resource);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            roots.push(parent.to_path_buf());
        }
    }
    for root in roots {
        for relative in [
            "ffmpeg/ffmpeg-8.0.1-essentials_build/bin",
            "ffmpeg/bin",
            "bin",
            "",
        ] {
            let candidate = root.join(relative).join(&filename);
            if candidate.is_file() {
                return candidate;
            }
        }
    }
    PathBuf::from(filename)
}

fn hidden_command(program: &Path) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    command
}

fn parse_rate(value: &str) -> Option<f64> {
    let mut parts = value.split('/');
    let numerator: f64 = parts.next()?.parse().ok()?;
    let denominator: f64 = parts.next().unwrap_or("1").parse().ok()?;
    let rate = numerator / denominator;
    (rate.is_finite() && rate > 0.0).then_some(rate)
}

fn probe_using_tool(ffprobe: &Path, source: &Path) -> Result<Value, String> {
    let output = hidden_command(ffprobe)
        .args([
            "-v",
            "error",
            "-show_streams",
            "-show_format",
            "-of",
            "json",
        ])
        .arg(source)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("无法读取视频信息，请检查 FFprobe 是否已安装：{}", e))?;
    if !output.status.success() {
        return Err(format!(
            "无法读取视频：{}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    serde_json::from_slice(&output.stdout).map_err(|e| format!("视频信息格式无效：{}", e))
}

fn read_json(path: &Path) -> Result<Value, String> {
    let file = File::open(path).map_err(|e| format!("无法打开 {}：{}", path.display(), e))?;
    let size = file.metadata().map_err(|e| e.to_string())?.len();
    if size > MAX_JSON_BYTES {
        return Err("工程或事件文件过大（上限 128 MB）".into());
    }
    let mut contents = Vec::with_capacity(size as usize);
    file.take(MAX_JSON_BYTES + 1)
        .read_to_end(&mut contents)
        .map_err(|e| e.to_string())?;
    if contents.len() as u64 > MAX_JSON_BYTES {
        return Err("工程或事件文件超过大小限制".into());
    }
    serde_json::from_slice(&contents)
        .map_err(|e| format!("{} 的 JSON 格式无效：{}", path.display(), e))
}

fn read_sidecar(source: &Path, suffix: &str) -> Result<Option<Value>, String> {
    let path = PathBuf::from(format!("{}{}", source.to_string_lossy(), suffix));
    if path.is_file() {
        read_json(&path).map(Some)
    } else {
        Ok(None)
    }
}

fn event_array(value: Option<Value>, label: &str) -> Result<Vec<Value>, String> {
    match value {
        None => Ok(Vec::new()),
        Some(Value::Array(events)) => Ok(events),
        Some(value) => value
            .get("events")
            .and_then(Value::as_array)
            .cloned()
            .ok_or_else(|| format!("{}事件文件需要包含事件数组", label)),
    }
}

fn load_source(app: &AppHandle, video_path: &str) -> Result<EditorSource, String> {
    load_source_using_tool(&tool_path(app, "ffprobe"), video_path)
}

fn load_source_using_tool(ffprobe: &Path, video_path: &str) -> Result<EditorSource, String> {
    let path = fs::canonicalize(video_path).map_err(|e| format!("找不到视频文件：{}", e))?;
    if !path.is_file() {
        return Err("请选择一个视频文件".into());
    }
    let metadata = probe_using_tool(ffprobe, &path)?;
    let streams = metadata
        .get("streams")
        .and_then(Value::as_array)
        .ok_or("视频缺少流信息")?;
    let video = streams
        .iter()
        .find(|stream| stream["codec_type"] == "video")
        .ok_or("文件中没有视频流")?;
    let width = video["width"].as_u64().unwrap_or(0) as u32;
    let height = video["height"].as_u64().unwrap_or(0) as u32;
    let duration = metadata["format"]["duration"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .or_else(|| video["duration"].as_str().and_then(|s| s.parse().ok()))
        .unwrap_or(0.0);
    if width == 0 || height == 0 || !duration.is_finite() || duration <= 0.0 {
        return Err("视频缺少有效的尺寸或时长，请先完成录制".into());
    }
    let fps = video["avg_frame_rate"]
        .as_str()
        .and_then(parse_rate)
        .or_else(|| video["r_frame_rate"].as_str().and_then(parse_rate))
        .unwrap_or(30.0);
    let capture = read_sidecar(&path, ".capture.json")?;
    // Legacy recordings may have a pointer burned into the pixels; be conservative.
    let cursor_baked = capture
        .as_ref()
        .and_then(|c| {
            c.get("cursor_baked")
                .or_else(|| c.get("cursorBaked"))
                .or_else(|| c.get("show_cursor"))
        })
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let mouse_events = event_array(read_sidecar(&path, ".mouse.json")?, "鼠标")?;
    let keyboard_events = event_array(read_sidecar(&path, ".keyboard.json")?, "键盘")?;
    Ok(EditorSource {
        video_path: path.to_string_lossy().to_string(),
        width,
        height,
        duration,
        fps,
        cursor_baked,
        mouse_events,
        keyboard_events,
        capture,
        audio_tracks: streams
            .iter()
            .filter(|stream| stream["codec_type"] == "audio")
            .count(),
    })
}

#[tauri::command]
pub async fn load_editor_source(
    app: AppHandle,
    video_path: String,
) -> Result<EditorSource, String> {
    tauri::async_runtime::spawn_blocking(move || load_source(&app, &video_path))
        .await
        .map_err(|e| e.to_string())?
}

fn unique_suffix() -> String {
    format!(
        "{}-{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis(),
        EXPORT_COUNTER.fetch_add(1, Ordering::Relaxed)
    )
}

fn validate_project(project: &Value) -> Result<(), String> {
    let version = project
        .get("schemaVersion")
        .or_else(|| project.get("version"))
        .and_then(Value::as_u64);
    if version != Some(1) {
        return Err("不支持该工程版本，需要版本 1".into());
    }
    if !project.is_object() {
        return Err("工程格式无效".into());
    }
    Ok(())
}

fn project_source(project: &Value) -> Option<&str> {
    project
        .pointer("/source/path")
        .or_else(|| project.pointer("/source/videoPath"))
        .or_else(|| project.pointer("/media/path"))
        .and_then(Value::as_str)
}

fn comparable_path(path: &Path) -> String {
    let value = path.to_string_lossy().replace("\\\\?\\", "");
    if cfg!(windows) {
        value.to_lowercase()
    } else {
        value
    }
}

fn full_output_path(path: &Path) -> Result<PathBuf, String> {
    let filename = path.file_name().ok_or("请输入有效的输出文件名")?;
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let parent = fs::canonicalize(parent).map_err(|e| format!("输出文件夹不存在：{}", e))?;
    Ok(parent.join(filename))
}

/// Publish a complete export without replacing an existing destination. Windows
/// MoveFileEx without REPLACE_EXISTING also works on FAT/exFAT and network disks.
fn publish_export(temporary: &Path, output: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        #[link(name = "kernel32")]
        extern "system" {
            fn MoveFileExW(existing: *const u16, destination: *const u16, flags: u32) -> i32;
        }
        let from: Vec<u16> = temporary.as_os_str().encode_wide().chain(Some(0)).collect();
        let to: Vec<u16> = output.as_os_str().encode_wide().chain(Some(0)).collect();
        // MOVEFILE_WRITE_THROUGH; deliberately omit MOVEFILE_REPLACE_EXISTING.
        if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0x8) } == 0 {
            return Err(format!(
                "无法保存导出文件（可能已有同名文件）：{}",
                std::io::Error::last_os_error()
            ));
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        fs::hard_link(temporary, output).map_err(|e| format!("无法保存导出文件：{}", e))?;
        fs::remove_file(temporary).map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub async fn save_editor_project(path: String, project: Value) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        validate_project(&project)?;
        let output = full_output_path(Path::new(&path))?;
        let extension = output
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if extension != "json" && extension != "shibacast" {
            return Err("请使用 .shibacast 或 .json 工程扩展名".into());
        }
        if let Some(source) = project_source(&project) {
            if let Ok(source) = fs::canonicalize(source) {
                if comparable_path(&source) == comparable_path(&output) {
                    return Err("工程不能覆盖原始录屏".into());
                }
            }
        }
        let bytes = serde_json::to_vec_pretty(&project).map_err(|e| e.to_string())?;
        if bytes.len() as u64 > MAX_JSON_BYTES {
            return Err("工程超过大小限制".into());
        }
        let temporary =
            output.with_file_name(format!(".shibacast-project-{}.tmp", unique_suffix()));
        let result = (|| {
            let mut file = OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(&temporary)
                .map_err(|e| e.to_string())?;
            file.write_all(&bytes)
                .and_then(|_| file.sync_all())
                .map_err(|e| e.to_string())?;
            drop(file);
            fs::rename(&temporary, &output).map_err(|e| format!("无法保存工程：{}", e))?;
            Ok(output.to_string_lossy().to_string())
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn load_editor_project(path: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let project = read_json(Path::new(&path))?;
        validate_project(&project)?;
        Ok(project)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn validate_export_request(request: &ExportRequest) -> Result<usize, String> {
    if request.width < 2
        || request.height < 2
        || request.width > 7680
        || request.height > 7680
        || request.width % 2 != 0
        || request.height % 2 != 0
        || request.width as u64 * request.height as u64 > 3840 * 2160
    {
        return Err("导出尺寸必须为偶数，最大像素数为 3840×2160（4K）".into());
    }
    if request.fps == 0 || request.fps > 60 {
        return Err("导出帧率需要在 1–60 fps 之间".into());
    }
    if request.frame_count == 0 || request.frame_count as u64 > request.fps as u64 * 86400 {
        return Err("导出时长需要大于零且不超过 24 小时".into());
    }
    if !["none", "separate", "mix"].contains(&request.audio_mode.as_str()) {
        return Err("音轨模式无效".into());
    }
    Ok(request.width as usize * request.height as usize * 4)
}

fn create_export(
    app: &AppHandle,
    request: ExportRequest,
) -> Result<(String, Arc<ExportJob>), String> {
    create_export_using_tools(
        &tool_path(app, "ffmpeg"),
        &tool_path(app, "ffprobe"),
        request,
    )
}

fn create_export_using_tools(
    ffmpeg: &Path,
    ffprobe: &Path,
    request: ExportRequest,
) -> Result<(String, Arc<ExportJob>), String> {
    let frame_bytes = validate_export_request(&request)?;
    let source =
        fs::canonicalize(&request.source_path).map_err(|e| format!("找不到原始视频：{}", e))?;
    let output = full_output_path(Path::new(&request.output_path))?;
    if output
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
        != "mp4"
    {
        return Err("导出文件必须使用 .mp4 扩展名".into());
    }
    if comparable_path(&source) == comparable_path(&output) {
        return Err("导出不能覆盖原始录屏，请选择新的文件名".into());
    }
    if output.exists() {
        return Err("导出文件已存在，请选择新的文件名".into());
    }
    let id = unique_suffix();
    let temporary = output.with_file_name(format!(".shibacast-export-{}.part.mp4", id));
    let log_path = output.with_file_name(format!(".shibacast-export-{}.log", id));
    let log_file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&log_path)
        .map_err(|e| format!("输出目录不可写：{}", e))?;
    let mut command = hidden_command(ffmpeg);
    command.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostats",
        "-n",
        "-f",
        "rawvideo",
        "-pixel_format",
        "rgba",
        "-video_size",
        &format!("{}x{}", request.width, request.height),
        "-framerate",
        &request.fps.to_string(),
        "-i",
        "pipe:0",
    ]);
    if request.audio_mode != "none" {
        command.arg("-i").arg(&source);
    }
    command.args(["-map", "0:v:0"]);
    if request.audio_mode == "mix" {
        let metadata = match probe_using_tool(ffprobe, &source) {
            Ok(value) => value,
            Err(error) => {
                drop(log_file);
                let _ = fs::remove_file(&log_path);
                return Err(error);
            }
        };
        let tracks = metadata["streams"]
            .as_array()
            .map(|streams| {
                streams
                    .iter()
                    .filter(|s| s["codec_type"] == "audio")
                    .count()
            })
            .unwrap_or(0);
        if tracks > 1 {
            let inputs = (0..tracks)
                .map(|index| format!("[1:a:{}]", index))
                .collect::<String>();
            command.args([
                "-filter_complex",
                &format!(
                    "{}amix=inputs={}:duration=longest:dropout_transition=0[aout]",
                    inputs, tracks
                ),
                "-map",
                "[aout]",
            ]);
        } else {
            command.args(["-map", "1:a?"]);
        }
    } else if request.audio_mode == "separate" {
        command.args(["-map", "1:a?"]);
    }
    let duration = request.frame_count as f64 / request.fps as f64;
    command
        .args([
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-t",
            &format!("{:.9}", duration),
            "-movflags",
            "+faststart",
            "-f",
            "mp4",
        ])
        .arg(&temporary)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::from(log_file));
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            let _ = fs::remove_file(&log_path);
            return Err(format!("无法启动 MP4 编码器：{}", error));
        }
    };
    let stdin = child.stdin.take().ok_or("编码器未提供输入通道")?;
    Ok((
        id,
        Arc::new(ExportJob {
            child: Mutex::new(child),
            writer: Mutex::new(FrameWriter {
                stdin: Some(stdin),
                next_frame: 0,
            }),
            cancelled: AtomicBool::new(false),
            finishing: AtomicBool::new(false),
            frame_bytes,
            frame_count: request.frame_count,
            output,
            temporary,
            log_path,
        }),
    ))
}

#[tauri::command]
pub async fn start_editor_export(
    app: AppHandle,
    state: State<'_, EditorExportState>,
    request: ExportRequest,
) -> Result<String, String> {
    let (id, job) = tauri::async_runtime::spawn_blocking(move || create_export(&app, request))
        .await
        .map_err(|e| e.to_string())??;
    state
        .jobs
        .lock()
        .map_err(|_| "导出状态不可用")?
        .insert(id.clone(), job);
    Ok(id)
}

fn get_job(state: &EditorExportState, id: &str) -> Result<Arc<ExportJob>, String> {
    state
        .jobs
        .lock()
        .map_err(|_| "导出状态不可用")?
        .get(id)
        .cloned()
        .ok_or_else(|| "导出任务不存在或已经结束".into())
}

fn encoder_error(job: &ExportJob, prefix: &str) -> String {
    let details = fs::read_to_string(&job.log_path).unwrap_or_default();
    let tail = details
        .chars()
        .rev()
        .take(2000)
        .collect::<String>()
        .chars()
        .rev()
        .collect::<String>();
    if tail.trim().is_empty() {
        prefix.to_string()
    } else {
        format!("{}：{}", prefix, tail.trim())
    }
}

#[tauri::command]
pub async fn push_editor_export_frame(
    state: State<'_, EditorExportState>,
    export_id: String,
    frame_index: u32,
    rgba_base64: String,
) -> Result<(), String> {
    let job = get_job(&state, &export_id)?;
    tauri::async_runtime::spawn_blocking(move || write_frame(&job, frame_index, &rgba_base64))
        .await
        .map_err(|e| e.to_string())?
}

fn write_frame(job: &ExportJob, frame_index: u32, rgba_base64: &str) -> Result<(), String> {
    if job.cancelled.load(Ordering::Acquire) {
        return Err("导出已取消".into());
    }
    if job.finishing.load(Ordering::Acquire) {
        return Err("导出正在完成，不能再添加帧".into());
    }
    // Reject oversized input before allocating the decoded frame.
    let expected_base64 = ((job.frame_bytes + 2) / 3) * 4;
    if rgba_base64.len() != expected_base64 {
        return Err("导出帧的数据长度不正确".into());
    }
    let bytes = STANDARD
        .decode(rgba_base64)
        .map_err(|_| "导出帧的数据编码无效")?;
    if bytes.len() != job.frame_bytes {
        return Err("导出帧的尺寸与任务不一致".into());
    }
    let mut writer = job.writer.lock().map_err(|_| "导出输入通道不可用")?;
    if frame_index != writer.next_frame || frame_index >= job.frame_count {
        return Err("导出帧顺序不正确".into());
    }
    writer
        .stdin
        .as_mut()
        .ok_or("编码器输入已关闭")?
        .write_all(&bytes)
        .map_err(|_| encoder_error(&job, "编码器无法接收画面"))?;
    writer.next_frame += 1;
    Ok(())
}

fn finish_job(job: &ExportJob) -> Result<String, String> {
    if job.finishing.swap(true, Ordering::AcqRel) {
        return Err("导出已经在完成中".into());
    }
    {
        let mut writer = job.writer.lock().map_err(|_| "导出输入通道不可用")?;
        if writer.next_frame != job.frame_count {
            job.finishing.store(false, Ordering::Release);
            return Err(format!(
                "导出帧不完整：已收到 {} / {} 帧",
                writer.next_frame, job.frame_count
            ));
        }
        writer.stdin.take(); // EOF lets FFmpeg flush its encoder and write the MP4 index.
    }
    let deadline = Instant::now() + Duration::from_secs(300);
    loop {
        if job.cancelled.load(Ordering::Acquire) {
            return Err("导出已取消".into());
        }
        let status = job
            .child
            .lock()
            .map_err(|_| "编码器状态不可用")?
            .try_wait()
            .map_err(|e| format!("无法等待编码完成：{}", e))?;
        if let Some(status) = status {
            if !status.success() {
                return Err(encoder_error(job, "MP4 编码失败"));
            }
            break;
        }
        if Instant::now() >= deadline {
            let _ = job.child.lock().map(|mut child| child.kill());
            return Err("MP4 编码完成超时，请重试".into());
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    if fs::metadata(&job.temporary).map(|m| m.len()).unwrap_or(0) == 0 {
        return Err("编码器没有生成有效文件".into());
    }
    if job.cancelled.load(Ordering::Acquire) {
        return Err("导出已取消".into());
    }
    publish_export(&job.temporary, &job.output)?;
    Ok(job.output.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn finish_editor_export(
    state: State<'_, EditorExportState>,
    export_id: String,
) -> Result<String, String> {
    let job = get_job(&state, &export_id)?;
    let worker_job = job.clone();
    let result = tauri::async_runtime::spawn_blocking(move || finish_job(&worker_job))
        .await
        .map_err(|e| e.to_string())?;
    // Incomplete frames may be retried, while terminal jobs are always released.
    if job.finishing.load(Ordering::Acquire) || result.is_ok() {
        state
            .jobs
            .lock()
            .map_err(|_| "导出状态不可用")?
            .remove(&export_id);
    }
    result
}

#[tauri::command]
pub async fn cancel_editor_export(
    state: State<'_, EditorExportState>,
    export_id: String,
) -> Result<(), String> {
    let job = state
        .jobs
        .lock()
        .map_err(|_| "导出状态不可用")?
        .remove(&export_id);
    if let Some(job) = job {
        job.cancelled.store(true, Ordering::Release);
        tauri::async_runtime::spawn_blocking(move || cancel_job(&job))
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn cancel_job(job: &ExportJob) {
    job.cancelled.store(true, Ordering::Release);
    // Kill before acquiring the writer lock: this unblocks any pipe write.
    if let Ok(mut child) = job.child.lock() {
        let _ = child.kill();
        let _ = child.wait();
    }
    if let Ok(mut writer) = job.writer.lock() {
        writer.stdin.take();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn valid_request() -> ExportRequest {
        ExportRequest {
            source_path: "source.mp4".into(),
            output_path: "output.mp4".into(),
            width: 1920,
            height: 1080,
            fps: 60,
            frame_count: 600,
            audio_mode: "separate".into(),
        }
    }

    #[test]
    fn reject_invalid_export_geometry_and_rates() {
        let mut request = valid_request();
        assert_eq!(validate_export_request(&request).unwrap(), 1920 * 1080 * 4);
        request.width = 1919;
        assert!(validate_export_request(&request).is_err());
        request.width = 7680;
        request.height = 4320;
        assert!(validate_export_request(&request).is_err());
        request.width = 1920;
        request.height = 1080;
        request.fps = 61;
        assert!(validate_export_request(&request).is_err());
        request.fps = 30;
        request.frame_count = 0;
        assert!(validate_export_request(&request).is_err());
    }

    #[test]
    fn probe_rates_reject_invalid_or_nonfinite_values() {
        assert!((parse_rate("30000/1001").unwrap() - 29.97002997).abs() < 0.00001);
        assert_eq!(parse_rate("60"), Some(60.0));
        assert_eq!(parse_rate("0/0"), None);
        assert_eq!(parse_rate("60/0"), None);
        assert_eq!(parse_rate("-30/1"), None);
    }

    #[test]
    fn preserve_original_event_arrays_and_reject_bad_sidecars() {
        let events = json!([{ "x": -100, "timestamp": 123, "event_type": "click" }]);
        assert_eq!(
            event_array(Some(events.clone()), "鼠标").unwrap(),
            events.as_array().unwrap().clone()
        );
        assert_eq!(
            event_array(Some(json!({"events": events})), "鼠标")
                .unwrap()
                .len(),
            1
        );
        assert!(event_array(Some(json!({"unexpected": []})), "鼠标").is_err());
        assert!(event_array(None, "鼠标").unwrap().is_empty());
    }

    #[test]
    fn publish_never_overwrites_existing_output() {
        let directory =
            std::env::temp_dir().join(format!("shibacast-publish-test-{}", unique_suffix()));
        fs::create_dir(&directory).unwrap();
        let temporary = directory.join("temporary.mp4");
        let output = directory.join("output.mp4");
        fs::write(&temporary, b"new video").unwrap();
        fs::write(&output, b"existing video").unwrap();
        assert!(publish_export(&temporary, &output).is_err());
        assert_eq!(fs::read(&output).unwrap(), b"existing video");
        fs::remove_file(&output).unwrap();
        publish_export(&temporary, &output).unwrap();
        assert_eq!(fs::read(&output).unwrap(), b"new video");
        assert!(!temporary.exists());
        fs::remove_file(output).unwrap();
        fs::remove_dir(directory).unwrap();
    }

    #[test]
    fn ffmpeg_export_preserves_two_audio_tracks_and_cleans_cancellation() {
        let bin = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../ffmpeg/ffmpeg-8.0.1-essentials_build/bin");
        let ffmpeg = bin.join(if cfg!(windows) {
            "ffmpeg.exe"
        } else {
            "ffmpeg"
        });
        let ffprobe = bin.join(if cfg!(windows) {
            "ffprobe.exe"
        } else {
            "ffprobe"
        });
        // This integration check uses the project's bundled tools; other hosts
        // still run all deterministic validation tests without that bundle.
        if !ffmpeg.is_file() || !ffprobe.is_file() {
            return;
        }
        let directory =
            std::env::temp_dir().join(format!("shibacast-export-test-{}", unique_suffix()));
        fs::create_dir(&directory).unwrap();
        let source = directory.join("source.mp4");
        let status = hidden_command(&ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=blue:size=160x90:rate=30",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=48000",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=880:sample_rate=48000",
                "-t",
                "1",
                "-map",
                "0:v",
                "-map",
                "1:a",
                "-map",
                "2:a",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
            ])
            .arg(&source)
            .status()
            .unwrap();
        assert!(status.success());
        let source_info = load_source_using_tool(&ffprobe, &source.to_string_lossy()).unwrap();
        assert!(
            source_info.cursor_baked,
            "unknown baked cursor state is conservative"
        );
        let capture_sidecar = PathBuf::from(format!("{}.capture.json", source.to_string_lossy()));
        let mouse_sidecar = PathBuf::from(format!("{}.mouse.json", source.to_string_lossy()));
        let key_sidecar = PathBuf::from(format!("{}.keyboard.json", source.to_string_lossy()));
        fs::write(
            &capture_sidecar,
            serde_json::to_vec(&json!({"cursorBaked":false,"width":160,"height":90,
            "captureRect":{"x":-160,"y":0,"width":160,"height":90},"fps":30,"duration":1}))
            .unwrap(),
        )
        .unwrap();
        fs::write(
            &mouse_sidecar,
            br#"[{"event_type":"click","x":80,"y":45,"timestamp":500}]"#,
        )
        .unwrap();
        fs::write(
            &key_sidecar,
            br#"[{"key":"Ctrl","is_down":true,"timestamp_ms":500}]"#,
        )
        .unwrap();
        let source_info = load_source_using_tool(&ffprobe, &source.to_string_lossy()).unwrap();
        assert!(!source_info.cursor_baked);
        assert_eq!(source_info.mouse_events.len(), 1);
        assert_eq!(source_info.keyboard_events.len(), 1);
        assert_eq!(source_info.audio_tracks, 2);
        assert_eq!(source_info.capture.unwrap()["captureRect"]["x"], -160);
        let output = directory.join("edited.mp4");
        let request = ExportRequest {
            source_path: source.to_string_lossy().to_string(),
            output_path: output.to_string_lossy().to_string(),
            width: 160,
            height: 90,
            fps: 30,
            frame_count: 30,
            audio_mode: "separate".into(),
        };
        let (_, job) = create_export_using_tools(&ffmpeg, &ffprobe, request).unwrap();
        let frame = STANDARD.encode(vec![128u8; 160 * 90 * 4]);
        assert!(
            write_frame(&job, 1, &frame).is_err(),
            "out-of-order frames must be rejected"
        );
        assert!(
            write_frame(&job, 0, "AA==").is_err(),
            "wrong dimensions must be rejected"
        );
        assert!(
            finish_job(&job).is_err(),
            "incomplete export must not publish"
        );
        for index in 0..30 {
            write_frame(&job, index, &frame).unwrap();
        }
        finish_job(&job).unwrap();
        assert!(output.is_file());
        let metadata = probe_using_tool(&ffprobe, &output).unwrap();
        let streams = metadata["streams"].as_array().unwrap();
        assert_eq!(
            streams
                .iter()
                .filter(|s| s["codec_type"] == "audio")
                .count(),
            2
        );
        let video = streams.iter().find(|s| s["codec_type"] == "video").unwrap();
        assert_eq!(video["width"], 160);
        assert_eq!(video["height"], 90);
        assert_eq!(video["nb_frames"], "30");
        let duration: f64 = metadata["format"]["duration"]
            .as_str()
            .unwrap()
            .parse()
            .unwrap();
        assert!((duration - 1.0).abs() < 0.08);
        drop(job);
        let canceled_output = directory.join("canceled.mp4");
        let request = ExportRequest {
            source_path: source.to_string_lossy().to_string(),
            output_path: canceled_output.to_string_lossy().to_string(),
            width: 160,
            height: 90,
            fps: 30,
            frame_count: 30,
            audio_mode: "mix".into(),
        };
        let (_, job) = create_export_using_tools(&ffmpeg, &ffprobe, request).unwrap();
        write_frame(&job, 0, &frame).unwrap();
        let temporary = job.temporary.clone();
        let log_path = job.log_path.clone();
        cancel_job(&job);
        assert!(write_frame(&job, 1, &frame).is_err());
        assert!(finish_job(&job).is_err());
        drop(job);
        assert!(!canceled_output.exists());
        assert!(!temporary.exists());
        assert!(!log_path.exists());
        assert!(source.is_file(), "source must be preserved");
        fs::remove_file(source).unwrap();
        fs::remove_file(output).unwrap();
        fs::remove_file(capture_sidecar).unwrap();
        fs::remove_file(mouse_sidecar).unwrap();
        fs::remove_file(key_sidecar).unwrap();
        fs::remove_dir(directory).unwrap();
    }
}
