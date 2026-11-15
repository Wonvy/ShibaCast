use crate::core::app_state::AppState;
use crate::platform::{keyboard_hook::create_keyboard_hook, mouse_hook::{create_mouse_hook, MouseEvent}};
use serde::{Deserialize, Serialize};
use std::{io::{BufRead, BufReader, Write}, path::{Path, PathBuf}, process::{Child, Command, Stdio},
    sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc, Mutex}, thread::{self, JoinHandle}, time::{Duration, Instant}};
use tauri::AppHandle;
#[path = "capture_audio.rs"] mod capture_audio;
#[path = "cursor_capture.rs"] mod cursor_capture;
use capture_audio::AudioRecording;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingRect { pub x: i32, pub y: i32, pub width: u32, pub height: u32 }
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum RecordingMode { FullScreen, Region(RecordingRect), Window(String) }
#[derive(Debug, Clone, Serialize)]
pub struct RecordingStatus { pub recording: bool, pub paused: bool, pub output_path: Option<String>, pub capture_rect: Option<RecordingRect>, pub busy: bool }
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CaptureMetadata {
    width: u32, height: u32, fps: u32, cursor_baked: bool, capture_rect: RecordingRect,
    duration: f64, coordinate_space: &'static str, audio_tracks: Vec<AudioTrack>, audio_wav_offset_ms: u64,
    /// 录制所在的系统（windows / macos / linux）：编辑器据此显示 Cmd/Option 或 Win/Alt。
    platform: &'static str,
}
#[derive(Debug, Clone, Serialize)]
struct AudioTrack { label: String, path: String }
#[derive(Debug, Clone, Serialize)]
struct KeyboardEventJson { key: String, is_down: bool, timestamp_ms: u64 }
struct ActiveRecording {
    process: Child, output: PathBuf, origin: Instant, startup_ms: u64, running: Arc<AtomicBool>,
    workers: Vec<JoinHandle<Result<(), String>>>, mouse_events: Arc<Mutex<Vec<MouseEvent>>>,
    keyboard_events: Arc<Mutex<Vec<KeyboardEventJson>>>, audio: Vec<AudioRecording>, metadata: CaptureMetadata,
    diagnostics: Arc<Mutex<String>>, log_worker: Option<JoinHandle<()>>,
}
impl Drop for ActiveRecording {
    fn drop(&mut self) {
        self.running.store(false, Ordering::SeqCst);
        if let Some(stdin) = self.process.stdin.as_mut() { let _ = stdin.write_all(b"q\n"); }
        if self.process.try_wait().ok().flatten().is_none() { let _ = self.process.kill(); }
        let _ = self.process.wait();
        for worker in self.workers.drain(..) { let _ = worker.join(); }
        self.audio.clear();
        if let Some(worker) = self.log_worker.take() { let _ = worker.join(); }
    }
}
/// 开始录制时的参数。暂停后继续录制时，用同样的参数开始下一段。
#[derive(Clone)]
struct StartParams {
    mode: RecordingMode, show_cursor: bool, quality: Option<String>, screen_id: Option<u32>, record_mouse: bool,
    record_keyboard: bool, record_all_keys: bool, record_modifier_keys_only: bool, framerate: Option<String>,
    encoder: Option<String>, bitrate: Option<String>, audio: Option<String>, resolution: Option<String>,
}
/// 一次完整的录制。暂停会把当前这一段收尾保存，继续时开始新的一段；停止时把各段拼成一个文件。
/// 从未暂停过的录制只有一段，直接写到最终文件，流程和以前完全一样。
struct Session {
    params: StartParams, final_output: PathBuf, capture_rect: Option<RecordingRect>,
    /// 已经收尾的分段（按时间顺序）。
    parts: Vec<PathBuf>, paused: bool,
}
pub struct RecordingService {
    ffmpeg_path: PathBuf, active: Mutex<Option<ActiveRecording>>, session: Mutex<Option<Session>>,
    /// macOS 的系统声音采集助手；没有随应用附带时为 None。
    #[cfg(target_os = "macos")] system_audio_helper: Option<PathBuf>,
}
impl RecordingService {
    pub fn get_recording_status(&self) -> Result<RecordingStatus, String> {
        let mut guard = self.active.lock().map_err(|e| e.to_string())?;
        if let Some(active) = guard.as_mut() {
            if active.process.try_wait().map_err(|e| e.to_string())?.is_some() {
                drop(guard);
                if let Err(error) = self.stop_recording() { log::warn!("清理已退出的录制: {error}"); }
                return Ok(RecordingStatus { recording: false, paused: false, output_path: None, capture_rect: None, busy: false });
            }
            return Ok(RecordingStatus { recording: true, paused: false, output_path: Some(active.output.to_string_lossy().into_owned()), capture_rect: Some(active.metadata.capture_rect.clone()), busy: false });
        }
        drop(guard);
        // 没有正在采集的分段：可能是暂停中，也可能根本没有在录制。
        let mut session = self.session.lock().map_err(|e| e.to_string())?;
        match session.as_ref() {
            Some(current) if current.paused => Ok(RecordingStatus { recording: true, paused: true, output_path: Some(current.final_output.to_string_lossy().into_owned()), capture_rect: current.capture_rect.clone(), busy: false }),
            _ => { *session = None; Ok(RecordingStatus { recording: false, paused: false, output_path: None, capture_rect: None, busy: false }) }
        }
    }
    pub fn new(_app_state: AppState, app: AppHandle) -> Self {
        Self {
            ffmpeg_path: crate::platform::ffmpeg::find_tool(&app, "ffmpeg"), active: Mutex::new(None), session: Mutex::new(None),
            #[cfg(target_os = "macos")] system_audio_helper: crate::platform::ffmpeg::find_helper(&app, "shibacast-system-audio"),
        }
    }
    /// 这台电脑上可用的硬件编码器；没有时返回空字符串。
    /// Windows 上依次试 NVIDIA、Intel、AMD：用和正式录制相同的参数试编码几帧，通过才算可用。结果只探测一次。
    pub fn ffmpeg_path(&self) -> PathBuf { self.ffmpeg_path.clone() }

    /// 探测要运行 FFmpeg，可能花一两秒，所以不占用录制服务的锁（调用方先取出 FFmpeg 路径再调用）。
    pub fn hardware_encoder(ffmpeg_path: &Path) -> String {
        static DETECTED: std::sync::OnceLock<String> = std::sync::OnceLock::new();
        DETECTED.get_or_init(|| {
            if cfg!(target_os = "macos") { return "h264_videotoolbox".to_string(); }
            if !cfg!(target_os = "windows") { return String::new(); }
            for encoder in WINDOWS_HARDWARE_ENCODERS {
                let Some(args) = hardware_encoder_args(encoder, "high") else { continue };
                let mut cmd = Command::new(ffmpeg_path); hide_console(&mut cmd);
                cmd.args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=1280x720:r=30", "-frames:v", "15"]).args(args).args(["-f", "null", "-"]);
                match cmd.output() {
                    Ok(result) if result.status.success() => { log::info!("硬件编码器可用: {encoder}"); return encoder.to_string(); }
                    Ok(result) => log::info!("硬件编码器不可用: {encoder}: {}", String::from_utf8_lossy(&result.stderr).lines().last().unwrap_or("")),
                    Err(error) => log::info!("硬件编码器探测失败: {encoder}: {error}"),
                }
            }
            String::new()
        }).clone()
    }

    #[allow(clippy::too_many_arguments)]
    pub fn start_recording(&self, mode: RecordingMode, output_path: &str, show_cursor: bool,
        quality: Option<&str>, screen_id: Option<u32>, record_mouse: bool, record_keyboard: bool,
        record_all_keys: bool, record_modifier_keys_only: bool, framerate: Option<&str>,
        encoder: Option<&str>, bitrate: Option<&str>, audio: Option<&str>, resolution: Option<&str>) -> Result<(), Box<dyn std::error::Error>> {
        // 暂停中的录制也算“正在进行”
        if self.get_recording_status()?.recording { return Err(crate::tr!("录制正在进行中", "A recording is already in progress").into()); }
        ensure_free_space(&crate::platform::paths::resolve_user_path(output_path))?;
        let owned = |value: Option<&str>| value.map(str::to_string);
        let params = StartParams { mode, show_cursor, quality: owned(quality), screen_id, record_mouse, record_keyboard, record_all_keys,
            record_modifier_keys_only, framerate: owned(framerate), encoder: owned(encoder), bitrate: owned(bitrate), audio: owned(audio), resolution: owned(resolution) };
        self.start_segment_with(&params, output_path)?;
        let (final_output, capture_rect) = {
            let active = self.active.lock().map_err(|e| e.to_string())?;
            let active = active.as_ref().ok_or_else(|| crate::tr!("录制未能启动", "The recording did not start"))?;
            (active.output.clone(), Some(active.metadata.capture_rect.clone()))
        };
        *self.session.lock().map_err(|e| e.to_string())? = Some(Session { params, final_output, capture_rect, parts: vec![], paused: false });
        Ok(())
    }

    fn start_segment_with(&self, params: &StartParams, output_path: &str) -> Result<(), Box<dyn std::error::Error>> {
        self.start_segment(params.mode.clone(), output_path, params.show_cursor, params.quality.as_deref(), params.screen_id, params.record_mouse,
            params.record_keyboard, params.record_all_keys, params.record_modifier_keys_only, params.framerate.as_deref(), params.encoder.as_deref(),
            params.bitrate.as_deref(), params.audio.as_deref(), params.resolution.as_deref())
    }

    /// 暂停：把当前这一段收尾保存。再次调用无效果。
    pub fn pause_recording(&self) -> Result<(), Box<dyn std::error::Error>> {
        let (final_output, part_index) = {
            let session = self.session.lock().map_err(|e| e.to_string())?;
            let session = session.as_ref().ok_or_else(|| crate::tr!("当前没有正在进行的录制", "No recording is in progress"))?;
            if session.paused { return Ok(()); }
            (session.final_output.clone(), session.parts.len() + 1)
        };
        let finished = self.stop_segment()?;
        if finished.is_empty() {
            *self.session.lock().map_err(|e| e.to_string())? = None;
            return Err(crate::tr!("录制已经结束", "The recording has already ended").into());
        }
        let finished = PathBuf::from(finished);
        // 第一段直接写在最终文件的位置上，暂停时把它挪成分段文件，给最后合并腾出位置。
        let part = if finished == final_output { let part = part_path(&final_output, part_index); move_part(&finished, &part)?; part } else { finished };
        if let Some(session) = self.session.lock().map_err(|e| e.to_string())?.as_mut() { session.parts.push(part); session.paused = true; }
        Ok(())
    }

    /// 继续：用同样的参数开始新的一段。
    pub fn resume_recording(&self) -> Result<(), Box<dyn std::error::Error>> {
        let (params, part) = {
            let session = self.session.lock().map_err(|e| e.to_string())?;
            let session = session.as_ref().ok_or_else(|| crate::tr!("当前没有正在进行的录制", "No recording is in progress"))?;
            if !session.paused { return Ok(()); }
            (session.params.clone(), part_path(&session.final_output, session.parts.len() + 1))
        };
        ensure_free_space(&part)?;
        self.start_segment_with(&params, &part.to_string_lossy())?;
        if let Some(session) = self.session.lock().map_err(|e| e.to_string())?.as_mut() { session.paused = false; }
        Ok(())
    }

    /// 停止并保存。暂停过的录制会在这里把各段拼成一个文件。
    pub fn stop_recording(&self) -> Result<String, Box<dyn std::error::Error>> {
        let session = self.session.lock().map_err(|e| e.to_string())?.take();
        let current = self.stop_segment();
        let Some(mut session) = session else { return current; };
        if session.parts.is_empty() { return current; }
        match current {
            Ok(last) => { if !last.is_empty() { session.parts.push(PathBuf::from(last)); } }
            // 最后一段出错：前面的分段仍然完整，照常合并，并把问题告诉用户。
            Err(error) => {
                let merged = self.merge_parts(&session)?;
                return Err(crate::tr!("最后一段录制未能正常结束，之前的内容已保存到 {}\n{}", "The last segment did not finish properly. Earlier footage was saved to {}\n{}", merged, error).into());
            }
        }
        self.merge_parts(&session)
    }

    /// 把各分段的视频无损拼接成最终文件，并把鼠标 / 键盘事件按各段在成片里的起点重新对时。
    fn merge_parts(&self, session: &Session) -> Result<String, Box<dyn std::error::Error>> {
        let output = &session.final_output;
        let extension = output.extension().and_then(|e| e.to_str()).unwrap_or("mp4").to_string();
        // 每一段在成片里的起点（毫秒）= 之前各段的实际时长之和
        let mut offsets = Vec::with_capacity(session.parts.len());
        let mut total_ms = 0u64;
        for part in &session.parts {
            offsets.push(total_ms);
            total_ms += self.media_duration_ms(part).or_else(|| sidecar_duration_ms(part)).ok_or_else(|| crate::tr!("无法读取分段时长：{}", "Could not read the duration of segment {}", part.display()))?;
        }
        let list = PathBuf::from(format!("{}.concat.txt", output.display()));
        let entries: String = session.parts.iter().map(|part| format!("file '{}'\n", part.to_string_lossy().replace('\'', "'\\''"))).collect();
        std::fs::write(&list, entries)?;
        let temporary = output.with_extension(format!("merge.{extension}"));
        let mut cmd = Command::new(&self.ffmpeg_path); hide_console(&mut cmd);
        cmd.args(["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i"]).arg(&list).args(["-map", "0", "-c", "copy"]);
        if extension == "mp4" { cmd.args(["-movflags", "+faststart"]); }
        let result = cmd.arg(&temporary).output().map_err(|e| crate::tr!("无法启动 FFmpeg: {e}", "Could not start FFmpeg: {e}"))?;
        let _ = std::fs::remove_file(&list);
        if !result.status.success() {
            let _ = std::fs::remove_file(&temporary);
            return Err(crate::tr!("分段合并失败，各分段文件已保留在 {}\n{}", "Could not join the segments. The segment files were kept in {}\n{}",
                output.parent().map(|p| p.display().to_string()).unwrap_or_default(), String::from_utf8_lossy(&result.stderr)).into());
        }
        std::fs::rename(&temporary, output)?;

        // 事件时间是各段内部的相对时间，加上该段在成片里的起点
        let merge_events = |suffix: &str, field: &str| -> Result<(), Box<dyn std::error::Error>> {
            let mut merged: Vec<serde_json::Value> = Vec::new();
            for (part, offset) in session.parts.iter().zip(&offsets) {
                let Ok(bytes) = std::fs::read(format!("{}{suffix}", part.display())) else { continue };
                let Ok(serde_json::Value::Array(events)) = serde_json::from_slice::<serde_json::Value>(&bytes) else { continue };
                for mut event in events {
                    if let Some(time) = event.get(field).and_then(serde_json::Value::as_u64) { event[field] = serde_json::Value::from(time + offset); }
                    merged.push(event);
                }
            }
            write_json(&format!("{}{suffix}", output.display()), &merged)
        };
        merge_events(".mouse.json", "timestamp")?;
        merge_events(".keyboard.json", "timestamp_ms")?;
        // 录制信息沿用第一段的（尺寸、帧率、音轨名称等），时长改成合并后的总时长
        if let Some(mut capture) = session.parts.first().and_then(|part| std::fs::read(format!("{}.capture.json", part.display())).ok())
            .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok()) {
            capture["duration"] = serde_json::Value::from(total_ms as f64 / 1000.0);
            write_json(&format!("{}.capture.json", output.display()), &capture)?;
        }
        for part in &session.parts { remove_part(part); }
        Ok(output.to_string_lossy().into_owned())
    }

    /// 用 FFmpeg 读取媒体文件的实际时长（毫秒）。
    fn media_duration_ms(&self, path: &Path) -> Option<u64> {
        let mut cmd = Command::new(&self.ffmpeg_path); hide_console(&mut cmd);
        let output = cmd.args(["-hide_banner", "-i"]).arg(path).output().ok()?;
        parse_duration_ms(&String::from_utf8_lossy(&output.stderr))
    }

    #[allow(clippy::too_many_arguments)]
    fn start_segment(&self, mode: RecordingMode, output_path: &str, show_cursor: bool,
        quality: Option<&str>, screen_id: Option<u32>, record_mouse: bool, record_keyboard: bool,
        record_all_keys: bool, record_modifier_keys_only: bool, framerate: Option<&str>,
        encoder: Option<&str>, bitrate: Option<&str>, audio: Option<&str>, resolution: Option<&str>) -> Result<(), Box<dyn std::error::Error>> {
        let mut guard = self.active.lock().map_err(|e| e.to_string())?;
        // 上一段的 FFmpeg 已经自行退出时，先清掉残留状态
        if guard.as_mut().is_some_and(|active| active.process.try_wait().ok().flatten().is_some()) { *guard = None; }
        if guard.is_some() { return Err(crate::tr!("录制正在进行中", "A recording is already in progress").into()); }
        let fps = framerate.unwrap_or("30").parse::<u32>().map_err(|_| crate::tr!("帧率必须是 1–60 的整数", "The frame rate must be a whole number from 1 to 60"))?;
        if !(1..=60).contains(&fps) { return Err(crate::tr!("帧率必须在 1–60 之间", "The frame rate must be between 1 and 60").into()); }
        let audio_mode = audio.unwrap_or("none");
        if !["none", "system", "microphone", "both"].contains(&audio_mode) { return Err(crate::tr!("未知音频模式", "Unknown audio mode").into()); }
        let rect = capture_rect(&mode, screen_id)?;
        // macOS 的 avfoundation 一次只能采集一台显示器：把录制范围限定到目标显示器内。
        #[cfg(target_os = "macos")]
        let (rect, display) = macos_capture_target(&mode, screen_id, rect)?;
        if rect.width < 2 || rect.height < 2 { return Err(crate::tr!("录制区域至少为 2×2 像素", "The recording area must be at least 2×2 pixels").into()); }
        let (width, height) = output_dimensions(&rect, resolution.unwrap_or("source"))?;
        let encoder = encoder.unwrap_or("libx264");
        // 硬件编码：macOS 用 VideoToolbox，Windows 用显卡自带的编码器（界面只会列出探测通过的那一个）。
        let hardware = hardware_encoder_args(encoder, quality.unwrap_or("high")).is_some();
        if !hardware && !["libx264", "libx265", "vp9", "libvpx-vp9", "ffv1", "lossless"].contains(&encoder) { return Err(crate::tr!("不支持该视频编码器", "This video encoder is not supported").into()); }
        let lossless = encoder == "ffv1" || encoder == "lossless";
        let vp9 = encoder == "vp9" || encoder == "libvpx-vp9";
        let mut output = crate::platform::paths::resolve_user_path(output_path);
        if lossless { output.set_extension("mkv"); }
        else if vp9 { output.set_extension("webm"); }
        else if !matches!(output.extension().and_then(|x| x.to_str()), Some("mkv") | Some("mp4")) { output.set_extension("mp4"); }
        if let Some(parent) = output.parent() { std::fs::create_dir_all(parent)?; }
        let mut cmd = Command::new(&self.ffmpeg_path); hide_console(&mut cmd);
        cmd.args(["-y", "-hide_banner", "-loglevel", "info", "-stats_period", "0.05", "-progress", "pipe:1"]);
        #[cfg(target_os = "windows")]
        {
            cmd.args(["-f", "gdigrab", "-framerate", &fps.to_string(), "-draw_mouse", if record_mouse { "0" } else if show_cursor { "1" } else { "0" }]);
            match &mode {
                RecordingMode::Window(id) => { cmd.args(["-i", &format!("hwnd={id}")]); }
                _ => { cmd.args(["-offset_x", &rect.x.to_string(), "-offset_y", &rect.y.to_string(), "-video_size", &format!("{}x{}", rect.width, rect.height), "-i", "desktop"]); }
            }
        }
        // 采集后、缩放前的裁剪滤镜（仅 macOS 需要：先采集整台显示器，再裁出录制范围）。
        #[cfg(not(target_os = "macos"))]
        let crop = String::new();
        #[cfg(target_os = "macos")]
        let crop = {
            use crate::platform::macos;
            if !macos::has_screen_capture_access() {
                macos::request_screen_capture_access();
                return Err(crate::tr!("需要“屏幕录制”权限：请在“系统设置 > 隐私与安全性 > 屏幕录制”中允许 ShibaCast，然后重新启动应用", "Screen Recording permission is required: allow ShibaCast in System Settings > Privacy & Security > Screen Recording, then restart the app").into());
            }
            let device = avfoundation_screen_device(&self.ffmpeg_path, display.index)?;
            cmd.args(["-f", "avfoundation", "-framerate", &fps.to_string(), "-capture_cursor", if record_mouse { "0" } else if show_cursor { "1" } else { "0" },
                "-pixel_format", "nv12", "-i", &format!("{device}:none")]);
            macos_crop_filter(&rect, &display)
        };
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        { let _ = (&mode, show_cursor); return Err(crate::tr!("此录屏后端目前支持 Windows 和 macOS", "Screen recording is currently supported on Windows and macOS").into()); }
        cmd.args(["-an", "-vf", &format!("{crop}scale={width}:{height}:flags=lanczos,setsar=1"), "-r", &fps.to_string()]);
        let crf = match quality.unwrap_or("high") { "highest" => "16", "high" => "20", "medium" => "23", "low" => "26", _ => "30" };
        if lossless { cmd.args(["-c:v", "ffv1", "-level", "3", "-pix_fmt", "bgr0"]); }
        else if vp9 { cmd.args(["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "6", "-crf", crf, "-b:v", "0", "-pix_fmt", "yuv420p"]); }
        else if let Some(args) = hardware_encoder_args(encoder, quality.unwrap_or("high")) { cmd.args(args); }
        else {
            cmd.args(["-c:v", encoder, "-preset", "ultrafast", "-crf", crf, "-pix_fmt", "yuv420p"]);
            if let Some(value) = bitrate {
                let maxrate = match value { "high" => "40M", "medium" => "25M", "low" => "12M", _ => return Err(crate::tr!("未知比特率设置", "Unknown bitrate setting").into()) };
                cmd.args(["-maxrate", maxrate, "-bufsize", "80M"]);
            }
        }
        // MP4 的索引要到正常结束时才写入，录制中软件崩溃或断电，整个文件就打不开。
        // 所以录制时写成分片 MP4（每两秒一个关键帧、一个分片），意外中断最多丢最后两秒；
        // 正常停止后再整理成普通 MP4（见 finalize_segment）。
        if output.extension().and_then(|s| s.to_str()) == Some("mp4") {
            if !lossless && !vp9 { cmd.args(["-g", &(fps * 2).to_string()]); }
            cmd.args(["-movflags", "+frag_keyframe+empty_moov+default_base_moof"]);
        }
        cmd.arg(&output).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        let origin = Instant::now();
        // 用于对齐首帧时间：gdigrab 的帧时间戳是墙上时钟，avfoundation 的是系统主机时钟。
        #[cfg(not(target_os = "macos"))]
        let wall_origin = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_secs_f64();
        #[cfg(target_os = "macos")]
        let wall_origin = crate::platform::macos::host_clock_seconds();
        let process = cmd.spawn().map_err(|e| crate::tr!("无法启动 FFmpeg: {e}", "Could not start FFmpeg: {e}"))?;
        let running = Arc::new(AtomicBool::new(true));
        let mut recording = ActiveRecording { process, output: output.clone(), origin, startup_ms: 0, running: running.clone(), workers: vec![],
            mouse_events: Arc::new(Mutex::new(vec![])), keyboard_events: Arc::new(Mutex::new(vec![])), audio: vec![],
            metadata: CaptureMetadata { width, height, fps, cursor_baked: !record_mouse && show_cursor, capture_rect: rect.clone(), duration: 0.0, coordinate_space: "output_pixels", audio_tracks: vec![], audio_wav_offset_ms: 0, platform: std::env::consts::OS },
            diagnostics: Arc::new(Mutex::new(String::new())), log_worker: None };
        let diagnostics = recording.diagnostics.clone();
        let (capture_clock_tx, capture_clock_rx) = mpsc::sync_channel(1);
        let stderr = recording.process.stderr.take().ok_or(crate::tr!("FFmpeg 错误输出不可用", "FFmpeg error output is unavailable"))?;
        recording.log_worker = Some(thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                if let Some(startup_ms) = capture_start_offset(&line, wall_origin) { let _ = capture_clock_tx.try_send(startup_ms); }
                log::debug!("FFmpeg: {line}");
                if let Ok(mut text) = diagnostics.lock() { text.push_str(&line); text.push('\n'); if text.len() > 8192 { *text = text.chars().rev().take(4000).collect::<String>().chars().rev().collect(); } }
            }
        }));
        let stdout = recording.process.stdout.take().ok_or(crate::tr!("FFmpeg 进度输出不可用", "FFmpeg progress output is unavailable"))?;
        let (ready_tx, ready_rx) = mpsc::sync_channel(1);
        recording.workers.push(thread::spawn(move || {
            let mut sent = false;
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if !sent { if let Some(us) = line.strip_prefix("out_time_us=").and_then(|s| s.parse::<u64>().ok()) {
                    if us > 0 { let _ = ready_tx.send(()); sent = true; }
                } }
            }
            Ok(())
        }));
        if record_mouse {
            let mut hook = create_mouse_hook(); let offset = origin.elapsed().as_millis() as u64; hook.start()?;
            let flag = running.clone(); let events = recording.mouse_events.clone();
            let mouse_mode = mode.clone(); let mouse_rect = rect.clone();
            recording.workers.push(thread::spawn(move || {
                let mut cursor_sampler = cursor_capture::CursorSampler::default();
                let mut last_cursor_poll = Instant::now() - Duration::from_millis(20);
                loop {
                    let mut pending: Vec<_> = hook.receiver().try_iter().collect();
                    if last_cursor_poll.elapsed() >= Duration::from_millis(16) {
                        if let Some(event) = cursor_sampler.sample((origin.elapsed().as_millis() as u64).saturating_sub(offset)) { pending.push(event); }
                        last_cursor_poll = Instant::now();
                    }
                    for mut event in pending {
                        event.timestamp += offset;
                        #[cfg(target_os = "windows")]
                        let (origin_x, origin_y) = if let RecordingMode::Window(_) = &mouse_mode {
                            // gdigrab follows a moved HWND; cursor coordinates must follow its client origin too.
                            match capture_rect(&mouse_mode, None) { Ok(current) => (current.x, current.y), Err(_) => (mouse_rect.x, mouse_rect.y) }
                        } else { (mouse_rect.x, mouse_rect.y) };
                        // 其它平台按开始录制时的窗口范围裁剪，画面不跟随窗口移动。
                        #[cfg(not(target_os = "windows"))]
                        let (origin_x, origin_y) = { let _ = &mouse_mode; (mouse_rect.x, mouse_rect.y) };
                        event.x = ((event.x - origin_x) as f64 * width as f64 / mouse_rect.width as f64).round() as i32;
                        event.y = ((event.y - origin_y) as f64 * height as f64 / mouse_rect.height as f64).round() as i32;
                        events.lock().map_err(|e| e.to_string())?.push(event);
                    }
                    if !flag.load(Ordering::SeqCst) { break; } thread::sleep(Duration::from_millis(2));
                }
                hook.stop().map_err(|e| e.to_string())
            }));
        }
        if record_keyboard {
            let mut hook = create_keyboard_hook(); hook.start()?;
            let flag = running.clone(); let events = recording.keyboard_events.clone();
            recording.workers.push(thread::spawn(move || {
                let mut pressed = std::collections::BTreeSet::new();
                let mut displayed = std::collections::HashMap::new();
                loop {
                    while let Ok(event) = hook.receiver().try_recv() {
                        let label = recorded_key_label(&event.key, event.is_down, record_all_keys || !record_modifier_keys_only, &mut pressed, &mut displayed);
                        if let Some(label) = label {
                            events.lock().map_err(|e| e.to_string())?.push(KeyboardEventJson { key: label, is_down: event.is_down, timestamp_ms: event.timestamp.saturating_duration_since(origin).as_millis() as u64 });
                        }
                    }
                    if !flag.load(Ordering::SeqCst) { break; } thread::sleep(Duration::from_millis(2));
                }
                hook.stop().map_err(|e| e.to_string())
            }));
        }
        #[cfg(target_os = "windows")]
        {
            if audio_mode == "system" || audio_mode == "both" { recording.audio.push(AudioRecording::start(Path::new(&format!("{}.system.wav", output.display())), true, origin)?); }
            if audio_mode == "microphone" || audio_mode == "both" { recording.audio.push(AudioRecording::start(Path::new(&format!("{}.microphone.wav", output.display())), false, origin)?); }
        }
        // macOS：系统声音由附带的助手程序采集，麦克风通过 FFmpeg 录制，各自保存为独立音轨。
        #[cfg(target_os = "macos")]
        {
            if audio_mode == "system" || audio_mode == "both" {
                let helper = self.system_audio_helper.as_deref().ok_or_else(|| crate::tr!("没有找到系统声音采集助手，无法录制系统声音。请把音频源改为“麦克风”或“静音”", "The system audio helper was not found, so system audio cannot be recorded. Set the audio source to Microphone or None"))?;
                recording.audio.push(AudioRecording::start_system(helper, &self.ffmpeg_path, Path::new(&format!("{}.system.wav", output.display())), origin)?);
            }
            if audio_mode == "microphone" || audio_mode == "both" { recording.audio.push(AudioRecording::start_microphone(&self.ffmpeg_path, Path::new(&format!("{}.microphone.wav", output.display())), origin)?); }
        }
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        if audio_mode != "none" { log::warn!("当前平台暂不支持音频采集（请求的模式: {audio_mode}），本次录制不包含音频"); }
        #[cfg_attr(target_os = "windows", allow(unused_variables))]
        let first_frame_ms = match ready_rx.recv_timeout(Duration::from_secs(10)) {
            Ok(()) => origin.elapsed().as_millis() as u64,
            Err(error) => { let diagnostic = recording.diagnostics.lock().map(|s| s.clone()).unwrap_or_default(); return Err(crate::tr!("录屏未能产生视频帧: {error}\n{diagnostic}", "The recording produced no video frames: {error}\n{diagnostic}").into()); }
        };
        // gdigrab timestamps packets with av_gettime(). Its input start timestamp
        // identifies the first captured frame even when probing/encoding buffers
        // frames for hundreds of ms before reporting the first output progress.
        let capture_clock = capture_clock_rx.recv_timeout(Duration::from_secs(1));
        #[cfg(target_os = "windows")]
        { recording.startup_ms = capture_clock.map_err(|_| crate::tr!("无法获得录屏首帧时间，录制已停止以避免鼠标与画面不同步", "Could not determine the time of the first frame. The recording was stopped so the cursor and picture do not drift apart"))?; }
        // 其它平台拿不到采集时钟时退回到“首帧编码完成”的时间，同步精度略低但不中断录制。
        #[cfg(not(target_os = "windows"))]
        { recording.startup_ms = capture_clock.unwrap_or_else(|_| { log::warn!("未获得录屏首帧时间，改用首帧编码时间对齐"); first_frame_ms }); }
        if let Some(status) = recording.process.try_wait()? { return Err(crate::tr!("FFmpeg 提前退出: {status}\n{}", "FFmpeg exited early: {status}\n{}", recording.diagnostics.lock().map(|s| s.clone()).unwrap_or_default()).into()); }
        recording.metadata.audio_wav_offset_ms = recording.startup_ms;
        recording.metadata.audio_tracks = recording.audio.iter().map(|a| AudioTrack { label: a.label.clone(), path: a.path.clone() }).collect();
        write_json(&format!("{}.capture.json", output.display()), &recording.metadata)?;
        *guard = Some(recording);
        Ok(())
    }
    /// 结束当前正在采集的这一段，写出视频和事件文件，返回这一段的路径（没有在采集时返回空字符串）。
    fn stop_segment(&self) -> Result<String, Box<dyn std::error::Error>> {
        let Some(mut recording) = self.active.lock().map_err(|e| e.to_string())?.take() else { return Ok(String::new()); };
        recording.running.store(false, Ordering::SeqCst);
        let duration = recording.origin.elapsed().as_secs_f64() - recording.startup_ms as f64 / 1000.0;
        if let Some(mut stdin) = recording.process.stdin.take() { let _ = stdin.write_all(b"q\n"); let _ = stdin.flush(); }
        let deadline = Instant::now() + Duration::from_secs(20); let mut errors = vec![];
        loop {
            if let Some(status) = recording.process.try_wait()? { if !status.success() { errors.push(crate::tr!("FFmpeg 录制失败: {status}", "FFmpeg recording failed: {status}")); } break; }
            if Instant::now() > deadline { let _ = recording.process.kill(); let _ = recording.process.wait(); errors.push(crate::tr!("录屏结束超时，源文件可能未完成写入", "Stopping the recording timed out. The source file may be incomplete").into()); break; }
            thread::sleep(Duration::from_millis(25));
        }
        for worker in recording.workers.drain(..) { match worker.join() { Ok(Ok(())) => (), Ok(Err(error)) => errors.push(error), Err(_) => errors.push(crate::tr!("事件采集线程异常退出", "The input capture thread stopped unexpectedly").into()) } }
        for track in &mut recording.audio { if let Err(error) = track.stop() { errors.push(format!("{}: {error}", track.label)); } }
        if let Some(worker) = recording.log_worker.take() { let _ = worker.join(); }
        recording.metadata.duration = duration.max(0.0);
        let all_events = recording.mouse_events.lock().map_err(|e| e.to_string())?;
        let mut mouse_events: Vec<_> = all_events.iter().filter(|e| e.timestamp >= recording.startup_ms).map(|event| {
            let mut event = event.clone(); event.timestamp -= recording.startup_ms; event
        }).collect();
        if let Some(mut initial) = all_events.iter().rev().find(|e| e.timestamp < recording.startup_ms && e.cursor_image.is_some()).cloned() {
            initial.timestamp = 0; mouse_events.insert(0, initial);
        }
        mouse_events.sort_by_key(|e| e.timestamp);
        let keyboard_events: Vec<_> = recording.keyboard_events.lock().map_err(|e| e.to_string())?.iter().filter(|e| e.timestamp_ms >= recording.startup_ms).cloned().map(|mut e| { e.timestamp_ms -= recording.startup_ms; e }).collect();
        write_json(&format!("{}.mouse.json", recording.output.display()), &mouse_events)?;
        write_json(&format!("{}.keyboard.json", recording.output.display()), &keyboard_events)?;
        write_json(&format!("{}.capture.json", recording.output.display()), &recording.metadata)?;
        if errors.is_empty() { if let Err(error) = self.finalize_segment(&recording) { errors.push(error); } }
        if !errors.is_empty() { return Err(crate::tr!("{}\n源视频和事件已保留: {}\n{}", "{}\nThe source video and events were kept: {}\n{}", errors.join("\n"), recording.output.display(), recording.diagnostics.lock().map(|s| s.clone()).unwrap_or_default()).into()); }
        Ok(recording.output.to_string_lossy().into_owned())
    }
    /// 录制结束后的整理：把音轨合进视频；MP4 同时从录制时的分片格式整理成普通 MP4（索引在文件开头，拖动更快）。
    fn finalize_segment(&self, recording: &ActiveRecording) -> Result<(), String> {
        let extension = recording.output.extension().and_then(|e| e.to_str()).unwrap_or("mp4");
        if recording.audio.is_empty() {
            if extension != "mp4" { return Ok(()); }
            // 没有音轨：只整理格式。失败也不算录制失败，分片 MP4 本身可以正常播放。
            let temporary = recording.output.with_extension("mux.mp4");
            let mut cmd = Command::new(&self.ffmpeg_path); hide_console(&mut cmd);
            let result = cmd.args(["-y", "-loglevel", "error", "-i"]).arg(&recording.output).args(["-map", "0:v:0", "-c", "copy", "-movflags", "+faststart"]).arg(&temporary).output();
            match result {
                Ok(done) if done.status.success() => { if let Err(error) = std::fs::rename(&temporary, &recording.output) { log::warn!("整理录像格式后无法替换原文件: {error}"); let _ = std::fs::remove_file(&temporary); } }
                Ok(done) => { log::warn!("整理录像格式失败，保留原文件: {}", String::from_utf8_lossy(&done.stderr)); let _ = std::fs::remove_file(&temporary); }
                Err(error) => log::warn!("整理录像格式时无法启动 FFmpeg: {error}"),
            }
            return Ok(());
        }
        let temporary = recording.output.with_extension(format!("mux.{extension}"));
        let mut cmd = Command::new(&self.ffmpeg_path); hide_console(&mut cmd);
        cmd.args(["-y", "-loglevel", "error", "-i"]).arg(&recording.output);
        for track in &recording.audio { cmd.args(["-ss", &format!("{:.6}", recording.startup_ms as f64 / 1000.0), "-i"]).arg(&track.path); }
        cmd.args(["-map", "0:v:0", "-c:v", "copy"]);
        for (index, track) in recording.audio.iter().enumerate() { cmd.args(["-map", &format!("{}:a:0", index + 1), &format!("-metadata:s:a:{index}"), &format!("title={}", track.label)]); }
        cmd.args(["-c:a", if extension == "webm" { "libopus" } else if extension == "mkv" { "flac" } else { "aac" }, "-t", &format!("{:.6}", recording.metadata.duration)]);
        if extension == "mp4" { cmd.args(["-movflags", "+faststart"]); }
        let result = cmd.arg(&temporary).output().map_err(|e| crate::tr!("音轨合并失败: {e}", "Could not merge the audio tracks: {e}"))?;
        if !result.status.success() { return Err(crate::tr!("音轨合并失败，独立 WAV 源已保留: {}", "Could not merge the audio tracks. The separate WAV files were kept: {}", String::from_utf8_lossy(&result.stderr))); }
        std::fs::rename(&temporary, &recording.output).map_err(|e| crate::tr!("无法替换已合并的录屏: {e}", "Could not replace the merged recording: {e}"))
    }
}
const WINDOWS_HARDWARE_ENCODERS: [&str; 3] = ["h264_nvenc", "h264_qsv", "h264_amf"];

/// 硬件编码器的 FFmpeg 参数；不是本系统支持的硬件编码器时返回 None。
/// 这些编码器没有 x264 的 crf，各自用自己的“恒定画质”参数，数值按清晰度档位对应。
fn hardware_encoder_args(encoder: &str, quality: &str) -> Option<Vec<String>> {
    let level = match quality { "highest" => 0, "high" => 1, "medium" => 2, "low" => 3, _ => 4 };
    let args: Vec<&str> = match encoder {
        // VideoToolbox：-q:v 1–100，越大越清晰；realtime 保证编码跟得上采集。
        "h264_videotoolbox" if cfg!(target_os = "macos") => vec!["-c:v", "h264_videotoolbox", "-q:v", ["80", "68", "58", "48", "38"][level], "-realtime", "1", "-pix_fmt", "yuv420p"],
        // 以下数值越小越清晰
        "h264_nvenc" if cfg!(target_os = "windows") => vec!["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", ["18", "22", "25", "28", "32"][level], "-b:v", "0", "-pix_fmt", "yuv420p"],
        "h264_qsv" if cfg!(target_os = "windows") => vec!["-c:v", "h264_qsv", "-preset", "veryfast", "-global_quality", ["18", "22", "25", "28", "32"][level], "-pix_fmt", "nv12"],
        "h264_amf" if cfg!(target_os = "windows") => { let qp = ["18", "22", "25", "28", "32"][level]; vec!["-c:v", "h264_amf", "-quality", "speed", "-rc", "cqp", "-qp_i", qp, "-qp_p", qp, "-pix_fmt", "yuv420p"] }
        _ => return None,
    };
    Some(args.into_iter().map(str::to_string).collect())
}

/// 磁盘空间不够时不开始录制：录到一半写不进去，得到的往往是坏文件。查不到剩余空间时不拦。
fn ensure_free_space(output: &Path) -> Result<(), String> {
    use crate::platform::disk;
    match disk::free_bytes(output) {
        Some(free) if free < disk::MIN_FREE_TO_START => Err(crate::tr!("磁盘空间不足：保存位置只剩 {}，至少需要 {}。请清理磁盘或更换保存位置",
            "Not enough disk space: only {} left at the save location, at least {} is needed. Free up space or choose another folder",
            disk::format_bytes(free), disk::format_bytes(disk::MIN_FREE_TO_START))),
        _ => Ok(()),
    }
}

/// 第 index 段（从 1 开始）的文件路径：demo.mp4 → demo.part2.mp4
fn part_path(output: &Path, index: usize) -> PathBuf {
    let extension = output.extension().and_then(|e| e.to_str()).unwrap_or("mp4");
    output.with_extension(format!("part{index}.{extension}"))
}

/// 一段录制除了视频本身还有这些附带文件
const PART_SIDECARS: [&str; 5] = [".capture.json", ".mouse.json", ".keyboard.json", ".system.wav", ".microphone.wav"];

fn move_part(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::rename(from, to)?;
    for suffix in PART_SIDECARS {
        let source = PathBuf::from(format!("{}{suffix}", from.display()));
        if source.is_file() { std::fs::rename(&source, format!("{}{suffix}", to.display()))?; }
    }
    Ok(())
}

fn remove_part(part: &Path) {
    let _ = std::fs::remove_file(part);
    for suffix in PART_SIDECARS { let _ = std::fs::remove_file(format!("{}{suffix}", part.display())); }
}

/// 解析 FFmpeg 输出里的 “Duration: 00:01:02.50”。
fn parse_duration_ms(text: &str) -> Option<u64> {
    let value = text.split("Duration:").nth(1)?.split(',').next()?.trim();
    let mut fields = value.split(':');
    let (hours, minutes, seconds) = (fields.next()?.parse::<u64>().ok()?, fields.next()?.parse::<u64>().ok()?, fields.next()?.parse::<f64>().ok()?);
    if fields.next().is_some() || !seconds.is_finite() { return None; }
    Some(hours * 3_600_000 + minutes * 60_000 + (seconds * 1000.0).round() as u64)
}

/// 读不到视频时长时，退回到录制信息里记录的时长。
fn sidecar_duration_ms(part: &Path) -> Option<u64> {
    let bytes = std::fs::read(format!("{}.capture.json", part.display())).ok()?;
    let seconds = serde_json::from_slice::<serde_json::Value>(&bytes).ok()?.get("duration")?.as_f64()?;
    (seconds > 0.0).then(|| (seconds * 1000.0).round() as u64)
}

fn capture_start_offset(line: &str, wall_origin: f64) -> Option<u64> {
    if !line.contains("Duration:") { return None; }
    let value = line.split("start:").nth(1)?.split(',').next()?.trim().parse::<f64>().ok()?;
    let offset = value - wall_origin;
    if !offset.is_finite() || !(-0.01..=60.0).contains(&offset) { return None; }
    Some((offset.max(0.0) * 1000.0).round() as u64)
}
// Modifiers are meaningful operations themselves (Shift drawing, Alt dragging,
// Ctrl selection); retain their pairs even in shortcut-only recording mode.
fn recorded_key_label(key: &str, down: bool, all_keys: bool, pressed: &mut std::collections::BTreeSet<String>, displayed: &mut std::collections::HashMap<String, String>) -> Option<String> {
    if !down { pressed.remove(key); return displayed.remove(key); }
    if !pressed.insert(key.to_string()) { return None; }
    let modifiers: Vec<_> = pressed.iter().filter(|k| is_modifier(k)).cloned().collect();
    let label = if is_modifier(key) { key.to_string() }
        else if !modifiers.is_empty() { modifiers.into_iter().chain(std::iter::once(key.to_string())).collect::<Vec<_>>().join("+") }
        else if all_keys { key.to_string() }
        else { return None; };
    displayed.insert(key.to_string(), label.clone());
    Some(label)
}

fn is_modifier(key: &str) -> bool { ["Control", "Ctrl", "Alt", "Shift", "Meta", "Win"].iter().any(|prefix| key.starts_with(prefix)) }
fn write_json(path: &str, value: &impl Serialize) -> Result<(), Box<dyn std::error::Error>> {
    let temporary = format!("{path}.tmp"); std::fs::write(&temporary, serde_json::to_vec_pretty(value)?)?; std::fs::rename(&temporary, path)?; Ok(())
}
fn hide_console(command: &mut Command) {
    #[cfg(target_os = "windows")] { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
    #[cfg(not(target_os = "windows"))] let _ = command;
}
fn output_dimensions(rect: &RecordingRect, resolution: &str) -> Result<(u32, u32), String> {
    if resolution == "source" { return Ok((rect.width / 2 * 2, rect.height / 2 * 2)); }
    let (mut max_width, mut max_height) = match resolution { "1080p" => (1920, 1080), "1440p" | "2k" => (2560, 1440), "2160p" | "4k" => (3840, 2160), _ => return Err(crate::tr!("未知录制分辨率", "Unknown recording resolution").into()) };
    if rect.height > rect.width { std::mem::swap(&mut max_width, &mut max_height); }
    let scale = (max_width as f64 / rect.width as f64).min(max_height as f64 / rect.height as f64);
    let width = ((rect.width as f64 * scale / 2.0).round() as u32 * 2).max(2).min(max_width);
    let height = ((rect.height as f64 * scale / 2.0).round() as u32 * 2).max(2).min(max_height);
    Ok((width, height))
}
fn capture_rect(mode: &RecordingMode, screen_id: Option<u32>) -> Result<RecordingRect, Box<dyn std::error::Error>> {
    match mode {
        RecordingMode::Region(rect) => {
            let screens = crate::platform::screen::create_screen_detector().get_screens()?;
            if screens.is_empty() { return Err(crate::tr!("未检测到显示器", "No display detected").into()); }
            let left = screens.iter().map(|s| s.x as i64).min().unwrap();
            let top = screens.iter().map(|s| s.y as i64).min().unwrap();
            let right = screens.iter().map(|s| s.x as i64 + s.width as i64).max().unwrap();
            let bottom = screens.iter().map(|s| s.y as i64 + s.height as i64).max().unwrap();
            let x = (rect.x as i64).max(left); let y = (rect.y as i64).max(top);
            let r = (rect.x as i64 + rect.width as i64).min(right); let b = (rect.y as i64 + rect.height as i64).min(bottom);
            if r - x < 2 || b - y < 2 { return Err(crate::tr!("选择区域不在显示器范围内，请重新选择", "The selected region is outside the display. Please select again").into()); }
            Ok(RecordingRect { x: x as i32, y: y as i32, width: (r - x) as u32, height: (b - y) as u32 })
        }
        RecordingMode::FullScreen => {
            let screens = crate::platform::screen::create_screen_detector().get_screens()?;
            if screens.is_empty() { return Err(crate::tr!("未检测到显示器", "No display detected").into()); }
            if let Some(id) = screen_id { let s = screens.iter().find(|s| s.id == id).ok_or(crate::tr!("选择的显示器已断开连接", "The selected display is no longer connected"))?; return Ok(RecordingRect { x: s.x, y: s.y, width: s.width, height: s.height }); }
            let x = screens.iter().map(|s| s.x).min().unwrap(); let y = screens.iter().map(|s| s.y).min().unwrap();
            let right = screens.iter().map(|s| s.x + s.width as i32).max().unwrap(); let bottom = screens.iter().map(|s| s.y + s.height as i32).max().unwrap();
            Ok(RecordingRect { x, y, width: (right - x) as u32, height: (bottom - y) as u32 })
        }
        RecordingMode::Window(id) => {
            #[cfg(target_os = "windows")] unsafe {
                use windows::Win32::{Foundation::{HWND, POINT, RECT}, UI::WindowsAndMessaging::{GetClientRect, IsIconic, IsWindow}, Graphics::Gdi::ClientToScreen};
                let hwnd = HWND(id.parse::<isize>().map_err(|_| crate::tr!("窗口 ID 无效", "Invalid window ID"))?);
                if !IsWindow(hwnd).as_bool() || IsIconic(hwnd).as_bool() { return Err(crate::tr!("目标窗口已关闭或最小化", "The target window was closed or minimised").into()); }
                let mut rect = RECT::default(); GetClientRect(hwnd, &mut rect)?;
                let mut origin = POINT::default(); if !ClientToScreen(hwnd, &mut origin).as_bool() { return Err(crate::tr!("无法确定窗口坐标", "Could not determine the window position").into()); }
                Ok(RecordingRect { x: origin.x, y: origin.y, width: (rect.right - rect.left).max(0) as u32, height: (rect.bottom - rect.top).max(0) as u32 })
            }
            // macOS：录制开始时窗口所在的屏幕范围。
            #[cfg(target_os = "macos")] {
                let windows = crate::platform::window_detector::create_window_detector().get_windows()?;
                let window = windows.into_iter().find(|w| &w.id == id).ok_or(crate::tr!("目标窗口已关闭或最小化", "The target window was closed or minimised"))?;
                Ok(window.rect)
            }
            #[cfg(not(any(target_os = "windows", target_os = "macos")))] { let _ = id; Err(crate::tr!("窗口录制目前仅支持 Windows 和 macOS", "Window recording is currently supported on Windows and macOS").into()) }
        }
    }
}
/// macOS：确定采集哪台显示器，并把录制范围裁到这台显示器之内。
#[cfg(target_os = "macos")]
fn macos_capture_target(mode: &RecordingMode, screen_id: Option<u32>, rect: RecordingRect) -> Result<(RecordingRect, crate::platform::macos::Display), Box<dyn std::error::Error>> {
    let displays = crate::platform::macos::displays();
    let main = || displays.iter().find(|d| d.is_main).or_else(|| displays.first());
    let display = match (mode, screen_id) {
        // 未指定显示器的全屏录制：录主显示器。
        (RecordingMode::FullScreen, None) => main(),
        _ => {
            let (cx, cy) = (rect.x as i64 + rect.width as i64 / 2, rect.y as i64 + rect.height as i64 / 2);
            displays.iter().find(|d| {
                let (ox, oy) = d.pixel_origin();
                cx >= ox as i64 && cx < ox as i64 + d.pixel_width as i64 && cy >= oy as i64 && cy < oy as i64 + d.pixel_height as i64
            }).or_else(main)
        }
    }.ok_or(crate::tr!("未检测到显示器", "No display detected"))?.clone();
    let (ox, oy) = display.pixel_origin();
    let rect = if matches!((mode, screen_id), (RecordingMode::FullScreen, None)) {
        RecordingRect { x: ox, y: oy, width: display.pixel_width, height: display.pixel_height }
    } else {
        let x = rect.x.max(ox); let y = rect.y.max(oy);
        let right = (rect.x as i64 + rect.width as i64).min(ox as i64 + display.pixel_width as i64);
        let bottom = (rect.y as i64 + rect.height as i64).min(oy as i64 + display.pixel_height as i64);
        if right - (x as i64) < 2 || bottom - (y as i64) < 2 { return Err(crate::tr!("选择区域不在显示器范围内，请重新选择", "The selected region is outside the display. Please select again").into()); }
        RecordingRect { x, y, width: (right - x as i64) as u32, height: (bottom - y as i64) as u32 }
    };
    Ok((rect, display))
}

/// 裁剪表达式按实际采集到的画面尺寸（iw/ih）换算，不依赖采集分辨率与显示器像素尺寸完全一致。
#[cfg(target_os = "macos")]
fn macos_crop_filter(rect: &RecordingRect, display: &crate::platform::macos::Display) -> String {
    let (ox, oy) = display.pixel_origin();
    let (dw, dh) = (display.pixel_width.max(1), display.pixel_height.max(1));
    if rect.x == ox && rect.y == oy && rect.width == dw && rect.height == dh { return String::new(); }
    format!("crop={}*iw/{dw}:{}*ih/{dh}:{}*iw/{dw}:{}*ih/{dh},", rect.width, rect.height, rect.x - ox, rect.y - oy)
}

/// 在 avfoundation 设备列表里找到 “Capture screen N” 对应的视频设备序号。
#[cfg(target_os = "macos")]
fn avfoundation_screen_device(ffmpeg: &Path, screen_index: u32) -> Result<u32, Box<dyn std::error::Error>> {
    let output = Command::new(ffmpeg).args(["-hide_banner", "-f", "avfoundation", "-list_devices", "true", "-i", ""]).output()
        .map_err(|e| crate::tr!("无法启动 FFmpeg（{}）: {e}。请先安装 FFmpeg", "Could not start FFmpeg ({}): {e}. Install FFmpeg first", ffmpeg.display()))?;
    let listing = String::from_utf8_lossy(&output.stderr);
    parse_avfoundation_screen(&listing, screen_index)
        .ok_or_else(|| crate::tr!("FFmpeg 未列出屏幕采集设备 {screen_index}，请确认已授予“屏幕录制”权限\n{listing}", "FFmpeg did not list screen capture device {screen_index}. Make sure Screen Recording permission is granted\n{listing}").into())
}

#[cfg(any(target_os = "macos", test))]
fn parse_avfoundation_screen(listing: &str, screen_index: u32) -> Option<u32> {
    let wanted = format!("Capture screen {screen_index}");
    listing.lines().find_map(|line| {
        let (head, name) = line.rsplit_once("] ")?;
        if name.trim() != wanted { return None; }
        head.rsplit_once('[')?.1.trim().parse().ok()
    })
}

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn segment_paths_and_durations() {
        assert_eq!(part_path(Path::new("/tmp/demo.mp4"), 2), PathBuf::from("/tmp/demo.part2.mp4"));
        assert_eq!(part_path(Path::new("/tmp/a.b/demo.mkv"), 1), PathBuf::from("/tmp/a.b/demo.part1.mkv"));
        assert_eq!(parse_duration_ms("  Duration: 00:01:02.50, start: 0.000000, bitrate: 597 kb/s"), Some(62_500));
        assert_eq!(parse_duration_ms("  Duration: 01:00:00.04, start: 0"), Some(3_600_040));
        assert_eq!(parse_duration_ms("  Duration: N/A, start: 104337.28"), None);
        assert_eq!(parse_duration_ms("no duration here"), None);
    }
    #[test] fn avfoundation_listing_maps_screen_to_device_index() {
        let listing = "[AVFoundation indev @ 0x1] AVFoundation video devices:\n[AVFoundation indev @ 0x1] [0] FaceTime HD Camera\n[AVFoundation indev @ 0x1] [1] Capture screen 0\n[AVFoundation indev @ 0x1] [2] Capture screen 1\n[AVFoundation indev @ 0x1] AVFoundation audio devices:\n[AVFoundation indev @ 0x1] [0] MacBook Pro Microphone";
        assert_eq!(parse_avfoundation_screen(listing, 0), Some(1));
        assert_eq!(parse_avfoundation_screen(listing, 1), Some(2));
        assert_eq!(parse_avfoundation_screen(listing, 2), None);
    }
    #[test]
    fn shortcut_filter_keeps_modifier_pairs_and_suppresses_repeat() {
        let mut pressed = std::collections::BTreeSet::new();
        let mut displayed = std::collections::HashMap::new();
        for modifier in ["ControlLeft", "ShiftRight", "AltLeft", "MetaRight"] {
            assert_eq!(recorded_key_label(modifier, true, false, &mut pressed, &mut displayed), Some(modifier.into()));
            assert_eq!(recorded_key_label(modifier, true, false, &mut pressed, &mut displayed), None);
            let chord = format!("{modifier}+C");
            assert_eq!(recorded_key_label("C", true, false, &mut pressed, &mut displayed), Some(chord.clone()));
            // Releasing the modifier first must still pair the chord's release.
            assert_eq!(recorded_key_label(modifier, false, false, &mut pressed, &mut displayed), Some(modifier.into()));
            assert_eq!(recorded_key_label("C", false, false, &mut pressed, &mut displayed), Some(chord));
        }
        assert_eq!(recorded_key_label("A", true, false, &mut pressed, &mut displayed), None);
        assert_eq!(recorded_key_label("A", false, false, &mut pressed, &mut displayed), None);
        assert!(pressed.is_empty()); assert!(displayed.is_empty());
        assert_eq!(recorded_key_label("ControlLeft", true, true, &mut pressed, &mut displayed), Some("ControlLeft".into()));
        assert_eq!(recorded_key_label("C", true, true, &mut pressed, &mut displayed), Some("ControlLeft+C".into()));
    }

    #[test] fn capture_clock_uses_input_timestamp_not_delayed_encoder_progress() {
        let line = "  Duration: N/A, start: 1793638430.042519, bitrate: 3945 kb/s";
        assert_eq!(capture_start_offset(line, 1793638430.0), Some(43));
        assert_eq!(capture_start_offset("out_time_us=33333", 1793638430.0), None);
        assert_eq!(capture_start_offset("Duration: N/A, start: NaN, bitrate: 0", 0.0), None);
        assert_eq!(capture_start_offset(line, 0.0), None);
    }
    #[test] fn resolution_preserves_aspect_and_has_even_dimensions() {
        let rect = RecordingRect { x: -1920, y: 30, width: 1921, height: 1081 };
        assert_eq!(output_dimensions(&rect, "source").unwrap(), (1920, 1080));
        assert_eq!(output_dimensions(&rect, "2160p").unwrap(), (3838, 2160));
        assert!(output_dimensions(&rect, "made-up").is_err());
        let ultrawide = RecordingRect { x: 0, y: 0, width: 2560, height: 1080 };
        assert_eq!(output_dimensions(&ultrawide, "4k").unwrap(), (3840, 1620));
        let portrait = RecordingRect { x: 0, y: 0, width: 1080, height: 1920 };
        assert_eq!(output_dimensions(&portrait, "1080p").unwrap(), (1080, 1920));
    }
    #[test]
    #[cfg(target_os = "macos")]
    #[ignore = "requires a real macOS desktop, screen recording permission, ffmpeg/bin and the built system audio helper; plays a short quiet sound"]
    fn macos_system_audio_is_recorded_as_a_track() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
        let helper = root.join("src-tauri/helpers/shibacast-system-audio");
        assert!(helper.is_file(), "build the app once so build.rs compiles the helper");
        let service = RecordingService { ffmpeg_path: root.join("ffmpeg/bin/ffmpeg"), active: Mutex::new(None), session: Mutex::new(None), system_audio_helper: Some(helper) };
        let folder = std::env::temp_dir().join(format!("shibacast-system-audio-smoke-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let output = folder.join("capture.mp4");
        service.start_recording(RecordingMode::Region(RecordingRect { x: 0, y: 100, width: 640, height: 360 }), &output.to_string_lossy(), false, Some("high"), None, false, false, false, true, Some("30"), Some("libx264"), None, Some("system"), Some("source")).unwrap();
        thread::sleep(Duration::from_millis(500));
        // 播放一小段很轻的系统提示音，确认录到的不是静音
        let _ = Command::new("afplay").args(["-v", "0.15", "/System/Library/Sounds/Ping.aiff"]).status();
        thread::sleep(Duration::from_millis(600));
        service.stop_recording().unwrap();
        let probe = Command::new(root.join("ffmpeg/bin/ffprobe")).args(["-v", "error", "-show_streams", "-of", "json"]).arg(&output).output().unwrap();
        let metadata: serde_json::Value = serde_json::from_slice(&probe.stdout).unwrap();
        let streams = metadata["streams"].as_array().unwrap();
        let audio: Vec<_> = streams.iter().filter(|s| s["codec_type"] == "audio").collect();
        assert_eq!(audio.len(), 1, "expected one audio track");
        let video = streams.iter().find(|s| s["codec_type"] == "video").unwrap();
        let volume = Command::new(root.join("ffmpeg/bin/ffmpeg")).args(["-hide_banner", "-i"]).arg(&output).args(["-af", "volumedetect", "-f", "null", "-"]).output().unwrap();
        let report = String::from_utf8_lossy(&volume.stderr);
        let max_volume: f64 = report.split("max_volume:").nth(1).and_then(|rest| rest.split_whitespace().next()).and_then(|v| v.parse().ok()).unwrap();
        let capture: serde_json::Value = serde_json::from_slice(&std::fs::read(format!("{}.capture.json", output.display())).unwrap()).unwrap();
        println!("video {}s, audio {}s ({} Hz, {} ch), max volume {max_volume} dB, tracks {}", video["duration"], audio[0]["duration"], audio[0]["sample_rate"], audio[0]["channels"], capture["audioTracks"]);
        assert_eq!(capture["audioTracks"][0]["label"], "system");
        assert!(max_volume > -60.0, "the track is silent: {max_volume} dB");
        let (video_s, audio_s) = (video["duration"].as_str().unwrap().parse::<f64>().unwrap(), audio[0]["duration"].as_str().unwrap().parse::<f64>().unwrap());
        assert!((video_s - audio_s).abs() < 0.25, "audio {audio_s}s vs video {video_s}s");
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    #[cfg(target_os = "macos")]
    #[ignore = "requires a real macOS desktop, screen recording permission and ffmpeg/bin in the project"]
    fn macos_pause_and_resume_produce_one_joined_recording() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
        let service = RecordingService { ffmpeg_path: root.join("ffmpeg/bin/ffmpeg"), active: Mutex::new(None), session: Mutex::new(None), system_audio_helper: Some(root.join("src-tauri/helpers/shibacast-system-audio")).filter(|helper| helper.is_file()) };
        let folder = std::env::temp_dir().join(format!("shibacast-pause-smoke-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let output = folder.join("capture.mp4");
        service.start_recording(RecordingMode::Region(RecordingRect { x: 0, y: 100, width: 640, height: 360 }), &output.to_string_lossy(), false, Some("high"), None, true, true, false, true, Some("30"), Some("libx264"), None, Some("none"), Some("source")).unwrap();
        thread::sleep(Duration::from_millis(1000));
        service.pause_recording().unwrap();
        service.pause_recording().unwrap(); // 重复暂停无效果
        let paused = service.get_recording_status().unwrap();
        assert!(paused.recording && paused.paused);
        assert_eq!(paused.output_path.as_deref(), Some(output.to_string_lossy().as_ref()));
        // 暂停期间不能开始另一段录制；第一段已经挪成分段文件
        assert!(service.start_recording(RecordingMode::FullScreen, &output.to_string_lossy(), false, None, None, false, false, false, true, None, None, None, None, None).is_err());
        assert!(folder.join("capture.part1.mp4").is_file() && !output.exists());
        let first_ms = service.media_duration_ms(&folder.join("capture.part1.mp4")).unwrap();
        thread::sleep(Duration::from_millis(700)); // 暂停的这段时间不应进入成片
        service.resume_recording().unwrap();
        let resumed = service.get_recording_status().unwrap();
        assert!(resumed.recording && !resumed.paused);
        thread::sleep(Duration::from_millis(1000));
        assert_eq!(service.stop_recording().unwrap(), output.to_string_lossy());
        assert!(!service.get_recording_status().unwrap().recording);

        let total_ms = service.media_duration_ms(&output).unwrap();
        let capture: serde_json::Value = serde_json::from_slice(&std::fs::read(format!("{}.capture.json", output.display())).unwrap()).unwrap();
        let mouse: Vec<serde_json::Value> = serde_json::from_slice(&std::fs::read(format!("{}.mouse.json", output.display())).unwrap()).unwrap();
        println!("first part {first_ms} ms, joined {total_ms} ms, capture duration {}, mouse events {:?}", capture["duration"], mouse.iter().map(|e| e["timestamp"].as_u64().unwrap()).collect::<Vec<_>>());
        // 成片比第一段长，但不包含暂停的 0.7 秒加上两次启动的等待
        assert!(total_ms > first_ms + 500, "{total_ms} vs {first_ms}");
        assert!(total_ms < first_ms + 2500, "{total_ms} vs {first_ms}");
        assert!((capture["duration"].as_f64().unwrap() * 1000.0 - total_ms as f64).abs() < 120.0);
        // 每一段开头各有一条指针图像事件：第二段的那条落在第一段的时长之后
        assert!(mouse.iter().any(|e| e["timestamp"].as_u64().unwrap() >= first_ms));
        // 分段文件都已清理，只留下成片和它的事件文件
        let mut names: Vec<String> = std::fs::read_dir(&folder).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        assert_eq!(names, ["capture.mp4", "capture.mp4.capture.json", "capture.mp4.keyboard.json", "capture.mp4.mouse.json"]);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    #[cfg(target_os = "macos")]
    #[ignore = "requires a real macOS desktop, screen recording permission and ffmpeg/bin in the project"]
    fn macos_hardware_encoder_produces_a_playable_h264_file() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
        let service = RecordingService { ffmpeg_path: root.join("ffmpeg/bin/ffmpeg"), active: Mutex::new(None), session: Mutex::new(None), system_audio_helper: Some(root.join("src-tauri/helpers/shibacast-system-audio")).filter(|helper| helper.is_file()) };
        let folder = std::env::temp_dir().join(format!("shibacast-hardware-smoke-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let output = folder.join("capture.mp4");
        service.start_recording(RecordingMode::Region(RecordingRect { x: 0, y: 100, width: 640, height: 360 }), &output.to_string_lossy(), false, Some("high"), None, true, false, false, true, Some("30"), Some("h264_videotoolbox"), None, Some("none"), Some("source")).unwrap();
        thread::sleep(Duration::from_millis(1200));
        service.stop_recording().unwrap();
        let result = Command::new(root.join("ffmpeg/bin/ffprobe")).args(["-v", "error", "-show_streams", "-of", "json"]).arg(&output).output().unwrap();
        let metadata: serde_json::Value = serde_json::from_slice(&result.stdout).unwrap();
        let video = &metadata["streams"][0];
        println!("codec {} {}x{} duration {} size {} bytes", video["codec_name"], video["width"], video["height"], video["duration"], std::fs::metadata(&output).unwrap().len());
        assert_eq!(video["codec_name"], "h264");
        assert_eq!((video["width"].as_u64(), video["height"].as_u64()), (Some(640), Some(360)));
        assert!(video["duration"].as_str().unwrap().parse::<f64>().unwrap() > 0.8);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    #[cfg(target_os = "macos")]
    #[ignore = "requires a real macOS desktop, screen recording permission and ffmpeg/bin in the project"]
    fn macos_recording_captures_cropped_region_and_writes_sidecars() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
        let service = RecordingService { ffmpeg_path: root.join("ffmpeg/bin/ffmpeg"), active: Mutex::new(None), session: Mutex::new(None), system_audio_helper: Some(root.join("src-tauri/helpers/shibacast-system-audio")).filter(|helper| helper.is_file()) };
        let folder = std::env::temp_dir().join(format!("shibacast-capture-smoke-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let output = folder.join("capture.mp4");
        let start = |rect: RecordingRect, audio| service.start_recording(RecordingMode::Region(rect), &output.to_string_lossy(), false, Some("high"), None, true, true, false, true, Some("30"), Some("libx264"), None, Some(audio), Some("source"));
        // 超出显示器的区域会被裁到显示器范围内；请求音频不会让录制失败。
        start(RecordingRect { x: -20, y: 100, width: 660, height: 360 }, "system").unwrap();
        let status = service.get_recording_status().unwrap();
        assert!(status.recording);
        let actual = status.capture_rect.unwrap();
        assert_eq!((actual.x, actual.y, actual.width, actual.height), (0, 100, 640, 360));
        assert!(start(RecordingRect { x: 0, y: 0, width: 64, height: 64 }, "none").unwrap_err().to_string().contains("进行中"));
        thread::sleep(Duration::from_millis(1200));
        assert_eq!(service.stop_recording().unwrap(), output.to_string_lossy());
        assert_eq!(service.stop_recording().unwrap(), "");
        let result = Command::new(root.join("ffmpeg/bin/ffprobe")).args(["-v", "error", "-show_streams", "-of", "json"]).arg(&output).output().unwrap();
        assert!(result.status.success(), "{}", String::from_utf8_lossy(&result.stderr));
        let metadata: serde_json::Value = serde_json::from_slice(&result.stdout).unwrap();
        let streams = metadata["streams"].as_array().unwrap();
        assert!(streams.iter().any(|s| s["codec_type"] == "video" && s["width"] == 640 && s["height"] == 360));
        let capture: serde_json::Value = serde_json::from_slice(&std::fs::read(format!("{}.capture.json", output.display())).unwrap()).unwrap();
        println!("capture metadata: {capture}");
        println!("video duration: {}", streams[0]["duration"]);
        assert!(capture["duration"].as_f64().unwrap() > 0.8);
        for suffix in [".mouse.json", ".keyboard.json"] {
            let events: serde_json::Value = serde_json::from_slice(&std::fs::read(format!("{}{suffix}", output.display())).unwrap()).unwrap();
            println!("{suffix}: {} events", events.as_array().unwrap().len());
        }
        std::fs::remove_dir_all(&folder).unwrap();
    }
    #[test]
    #[cfg(target_os = "windows")]
    #[ignore = "requires a real Windows desktop and default audio endpoint"]
    fn native_recording_recovers_from_failed_start_duplicate_stop_and_dead_process() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
        let service = RecordingService { ffmpeg_path: root.join("ffmpeg/ffmpeg-8.0.1-essentials_build/bin/ffmpeg.exe"), active: Mutex::new(None), session: Mutex::new(None) };
        let screens = crate::platform::screen::create_screen_detector().get_screens().unwrap();
        let x = screens.iter().map(|s| s.x).min().unwrap(); let y = screens.iter().map(|s| s.y).min().unwrap();
        let max_x = screens.iter().map(|s| s.x + s.width as i32).max().unwrap();
        let folder = std::env::temp_dir().join(format!("shibacast-capture-smoke-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let output = folder.join("capture.mp4");
        let start = |rect: RecordingRect, path: &Path, audio| service.start_recording(RecordingMode::Region(rect), &path.to_string_lossy(), false, Some("high"), None, true, true, false, true, Some("30"), Some("libx264"), None, Some(audio), Some("source"));
        let outside = RecordingRect { x: max_x + 32, y, width: 64, height: 64 };
        assert!(start(outside, &output, "none").is_err());
        assert!(!service.get_recording_status().unwrap().recording);
        let rect = RecordingRect { x: x - 8, y: y - 8, width: 72, height: 72 };
        start(rect.clone(), &output, "system").unwrap();
        let status = service.get_recording_status().unwrap();
        assert!(status.recording);
        let actual = status.capture_rect.unwrap();
        assert_eq!((actual.x, actual.y, actual.width, actual.height), (x, y, 64, 64));
        assert!(start(rect.clone(), &output, "none").unwrap_err().to_string().contains("进行中"));
        thread::sleep(Duration::from_millis(350));
        assert_eq!(service.stop_recording().unwrap(), output.to_string_lossy());
        assert_eq!(service.stop_recording().unwrap(), "");
        assert!(!service.get_recording_status().unwrap().recording);
        let probe = root.join("ffmpeg/ffmpeg-8.0.1-essentials_build/bin/ffprobe.exe");
        let result = Command::new(probe).args(["-v", "error", "-show_streams", "-of", "json"]).arg(&output).output().unwrap();
        assert!(result.status.success(), "{}", String::from_utf8_lossy(&result.stderr));
        let metadata: serde_json::Value = serde_json::from_slice(&result.stdout).unwrap();
        let streams = metadata["streams"].as_array().unwrap();
        assert!(streams.iter().any(|s| s["codec_type"] == "video" && s["width"] == 64 && s["height"] == 64));
        assert_eq!(streams.iter().filter(|s| s["codec_type"] == "audio").count(), 1);
        for suffix in [".capture.json", ".mouse.json", ".keyboard.json"] { let _: serde_json::Value = serde_json::from_slice(&std::fs::read(format!("{}{suffix}", output.display())).unwrap()).unwrap(); }
        let result = Command::new(&service.ffmpeg_path).args(["-v", "error", "-i"]).arg(&output).args(["-f", "null", "-"]).output().unwrap();
        assert!(result.status.success(), "{}", String::from_utf8_lossy(&result.stderr));
        let second = folder.join("second.mp4");
        start(rect.clone(), &second, "none").unwrap();
        {
            let mut guard = service.active.lock().unwrap();
            let process = &mut guard.as_mut().unwrap().process;
            process.kill().unwrap(); process.wait().unwrap();
        }
        assert!(!service.get_recording_status().unwrap().recording);
        let third = folder.join("third.mp4");
        start(rect, &third, "none").unwrap();
        thread::sleep(Duration::from_millis(100)); service.stop_recording().unwrap();
        for entry in std::fs::read_dir(&folder).unwrap() { std::fs::remove_file(entry.unwrap().path()).unwrap(); }
        std::fs::remove_dir(&folder).unwrap();
    }
}
