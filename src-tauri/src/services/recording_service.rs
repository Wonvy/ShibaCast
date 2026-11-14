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
pub struct RecordingService { ffmpeg_path: PathBuf, active: Mutex<Option<ActiveRecording>> }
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
        Ok(RecordingStatus { recording: false, paused: false, output_path: None, capture_rect: None, busy: false })
    }
    pub fn new(_app_state: AppState, app: AppHandle) -> Self {
        Self { ffmpeg_path: crate::platform::ffmpeg::find_tool(&app, "ffmpeg"), active: Mutex::new(None) }
    }
    #[allow(clippy::too_many_arguments)]
    pub fn start_recording(&self, mode: RecordingMode, output_path: &str, show_cursor: bool,
        quality: Option<&str>, screen_id: Option<u32>, record_mouse: bool, record_keyboard: bool,
        record_all_keys: bool, record_modifier_keys_only: bool, framerate: Option<&str>,
        encoder: Option<&str>, bitrate: Option<&str>, audio: Option<&str>, resolution: Option<&str>) -> Result<(), Box<dyn std::error::Error>> {
        self.get_recording_status()?;
        let mut guard = self.active.lock().map_err(|e| e.to_string())?;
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
        // macOS 额外支持 VideoToolbox 硬件编码
        let hardware = cfg!(target_os = "macos") && encoder == "h264_videotoolbox";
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
        else if hardware {
            // VideoToolbox 没有 preset / crf：用 -q:v（1–100，越大越清晰）控制画质，realtime 保证编码跟得上采集。
            let quality = match quality.unwrap_or("high") { "highest" => "80", "high" => "68", "medium" => "58", "low" => "48", _ => "38" };
            cmd.args(["-c:v", "h264_videotoolbox", "-q:v", quality, "-realtime", "1", "-pix_fmt", "yuv420p"]);
        }
        else {
            cmd.args(["-c:v", encoder, "-preset", "ultrafast", "-crf", crf, "-pix_fmt", "yuv420p"]);
            if let Some(value) = bitrate {
                let maxrate = match value { "high" => "40M", "medium" => "25M", "low" => "12M", _ => return Err(crate::tr!("未知比特率设置", "Unknown bitrate setting").into()) };
                cmd.args(["-maxrate", maxrate, "-bufsize", "80M"]);
            }
        }
        if output.extension().and_then(|s| s.to_str()) == Some("mp4") { cmd.args(["-movflags", "+faststart"]); }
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
        // macOS：麦克风通过 FFmpeg 录制；系统声音暂不支持，请求时只录麦克风或录成无声，而不是让整次录制失败。
        #[cfg(target_os = "macos")]
        {
            if audio_mode == "system" || audio_mode == "both" { log::warn!("macOS 暂不支持采集系统声音（请求的模式: {audio_mode}）"); }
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
    pub fn stop_recording(&self) -> Result<String, Box<dyn std::error::Error>> {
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
        if !recording.audio.is_empty() && errors.is_empty() { if let Err(error) = self.mux_audio(&recording) { errors.push(error); } }
        if !errors.is_empty() { return Err(crate::tr!("{}\n源视频和事件已保留: {}\n{}", "{}\nThe source video and events were kept: {}\n{}", errors.join("\n"), recording.output.display(), recording.diagnostics.lock().map(|s| s.clone()).unwrap_or_default()).into()); }
        Ok(recording.output.to_string_lossy().into_owned())
    }
    fn mux_audio(&self, recording: &ActiveRecording) -> Result<(), String> {
        let extension = recording.output.extension().and_then(|e| e.to_str()).unwrap_or("mp4");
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
    #[ignore = "requires a real macOS desktop, screen recording permission and ffmpeg/bin in the project"]
    fn macos_hardware_encoder_produces_a_playable_h264_file() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
        let service = RecordingService { ffmpeg_path: root.join("ffmpeg/bin/ffmpeg"), active: Mutex::new(None) };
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
        let service = RecordingService { ffmpeg_path: root.join("ffmpeg/bin/ffmpeg"), active: Mutex::new(None) };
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
        let service = RecordingService { ffmpeg_path: root.join("ffmpeg/ffmpeg-8.0.1-essentials_build/bin/ffmpeg.exe"), active: Mutex::new(None) };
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
