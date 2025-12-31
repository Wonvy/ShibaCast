use crate::core::app_state::AppState;
use crate::platform::mouse_hook::{create_mouse_hook, MouseEvent, MouseEventType, MouseHook};
use crate::platform::keyboard_hook::{create_keyboard_hook, KeyEvent, KeyboardHook};
use serde::{Deserialize, Serialize};
use std::process::{Child, Command};
use std::sync::{Arc, Mutex};
use std::path::PathBuf;
use std::fs::File;
use std::io::Write;
use std::thread;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum RecordingMode {
    FullScreen,
    Region(RecordingRect),
    Window(String), // Window title or ID
}

pub struct RecordingService {
    #[allow(dead_code)]
    app_state: AppState,
    #[allow(dead_code)]
    app_handle: AppHandle,
    ffmpeg_process: Arc<Mutex<Option<Child>>>,
    ffmpeg_stdin: Arc<Mutex<Option<std::process::ChildStdin>>>,
    ffmpeg_path: PathBuf,
    mouse_hook: Arc<Mutex<Option<Box<dyn MouseHook>>>>,
    mouse_events: Arc<Mutex<Vec<MouseEvent>>>,
    keyboard_hook: Arc<Mutex<Option<Box<dyn KeyboardHook>>>>,
    keyboard_events: Arc<Mutex<Vec<KeyEvent>>>, // 键盘事件列表
    recording_start_time: Arc<Mutex<Option<std::time::Instant>>>, // 录制开始时间（用于计算相对时间戳）
    current_output_path: Arc<Mutex<Option<String>>>, // 当前录制的输出路径
    current_recording_rect: Arc<Mutex<Option<RecordingRect>>>, // 当前录制的区域（用于坐标转换）
}

impl RecordingService {
    pub fn new(app_state: AppState, app_handle: AppHandle) -> Self {
        let ffmpeg_path = Self::find_ffmpeg_path(&app_handle);
        
        Self {
            app_state,
            app_handle,
            ffmpeg_process: Arc::new(Mutex::new(None)),
            ffmpeg_stdin: Arc::new(Mutex::new(None)),
            ffmpeg_path,
            mouse_hook: Arc::new(Mutex::new(None)),
            mouse_events: Arc::new(Mutex::new(Vec::new())),
            keyboard_hook: Arc::new(Mutex::new(None)),
            keyboard_events: Arc::new(Mutex::new(Vec::new())),
            recording_start_time: Arc::new(Mutex::new(None)),
            current_output_path: Arc::new(Mutex::new(None)),
            current_recording_rect: Arc::new(Mutex::new(None)),
        }
    }

    fn find_ffmpeg_path(app_handle: &AppHandle) -> PathBuf {
        log::debug!("查找 FFmpeg 路径...");
        
        // 首先尝试使用项目内的 FFmpeg
        // 获取资源目录或可执行文件目录
        let resource_dir = app_handle.path().resource_dir().ok();
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|p| p.to_path_buf()));
        
        // 获取当前工作目录（开发模式下通常是项目根目录）
        let current_dir = std::env::current_dir().ok();
        
        // 从当前工作目录查找（开发模式）
        if let Some(dir) = &current_dir {
            // 项目根目录下的 ffmpeg
            let project_ffmpeg = dir.join("ffmpeg/ffmpeg-8.0.1-essentials_build/bin/ffmpeg.exe");
            if project_ffmpeg.exists() {
                log::info!("找到 FFmpeg: {}", project_ffmpeg.display());
                return project_ffmpeg;
            }
            
            // src-tauri 目录下的 ffmpeg（如果从 src-tauri 运行）
            let tauri_ffmpeg = dir.join("../ffmpeg/ffmpeg-8.0.1-essentials_build/bin/ffmpeg.exe");
            if tauri_ffmpeg.exists() {
                log::info!("找到 FFmpeg: {}", tauri_ffmpeg.display());
                return tauri_ffmpeg;
            }
        }
        
        // 从资源目录查找（发布模式）
        if let Some(resource) = &resource_dir {
            let resource_ffmpeg = resource.join("ffmpeg/ffmpeg-8.0.1-essentials_build/bin/ffmpeg.exe");
            if resource_ffmpeg.exists() {
                log::info!("找到 FFmpeg: {}", resource_ffmpeg.display());
                return resource_ffmpeg;
            }
        }
        
        // 从可执行文件目录查找（发布模式）
        if let Some(exe) = &exe_dir {
            let exe_ffmpeg = exe.join("ffmpeg/ffmpeg-8.0.1-essentials_build/bin/ffmpeg.exe");
            if exe_ffmpeg.exists() {
                log::info!("找到 FFmpeg: {}", exe_ffmpeg.display());
                return exe_ffmpeg;
            }
        }
        
        // 如果项目内找不到，使用系统 PATH 中的 ffmpeg
        log::warn!("未找到项目内的 FFmpeg，将使用系统 PATH 中的 ffmpeg");
        PathBuf::from("ffmpeg")
    }

    pub fn start_recording(
        &self,
        mode: RecordingMode,
        output_path: &str,
        show_cursor: bool,
        quality: Option<&str>,
        screen_id: Option<u32>, // 多显示器支持：屏幕 ID
        record_mouse: bool, // 是否记录鼠标事件
        record_keyboard: bool, // 是否记录键盘事件
        record_all_keys: bool, // 记录所有按键
        record_modifier_keys_only: bool, // 仅记录组合键（如 Ctrl+C、Alt+Tab）
        framerate: Option<&str>, // 帧率：30, 60, 24 等
        encoder: Option<&str>, // 编码器：libx264, libx265, vp9 等
        bitrate: Option<&str>, // 比特率：high, medium, low
        audio: Option<&str>, // 音频：system, microphone, both, none
    ) -> Result<(), Box<dyn std::error::Error>> {
        use std::fs;
        use std::path::Path;
        
        // 根据质量设置确定 CRF 值
        // CRF 值越低，质量越高，文件越大
        // highest: 15-17, high: 18-22, medium: 23, low: 25-27, lowest: 28-30
        let crf_value = match quality {
            Some("highest") => {
                log::info!("使用最高清晰度 (CRF 16)");
                "16"
            }
            Some("high") => {
                log::info!("使用高清晰度 (CRF 20)");
                "20"
            }
            Some("medium") => {
                log::info!("使用中等清晰度 (CRF 23)");
                "23"
            }
            Some("low") => {
                log::info!("使用低清晰度 (CRF 26)");
                "26"
            }
            Some("lowest") => {
                log::info!("使用最低清晰度 (CRF 30)");
                "30"
            }
            _ => {
                log::info!("使用默认清晰度 (CRF 23)");
                "23" // 默认值
            }
        };
        
        log::info!("开始录制 - 模式: {:?}, 输出路径: {}, 显示光标: {}, 清晰度: CRF {}", mode, output_path, show_cursor, crf_value);
        
        // 记录区域录制的坐标信息（用于调试多显示器问题）
        if let RecordingMode::Region(ref rect) = mode {
            log::info!("区域录制坐标 - rect: x={}, y={}, width={}, height={}", rect.x, rect.y, rect.width, rect.height);
        }
        
        // 检查是否已有录制进程在运行
        let mut process_guard = self.ffmpeg_process.lock()
            .map_err(|e| {
                log::error!("锁定 FFmpeg 进程失败: {}", e);
                format!("Failed to lock ffmpeg process: {}", e)
            })?;
        if process_guard.is_some() {
            log::warn!("录制已在进行中，无法启动新的录制");
            return Err("Recording is already in progress".into());
        }
        
        // 处理输出路径：如果是相对路径，转换为绝对路径
        let output_path_buf = if Path::new(output_path).is_absolute() {
            PathBuf::from(output_path)
        } else {
            // 相对路径：相对于当前工作目录或项目根目录
            let current_dir = std::env::current_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            
            // 如果当前目录是 src-tauri，则使用上级目录
            let base_dir = if current_dir.ends_with("src-tauri") {
                current_dir.parent().unwrap_or(&current_dir).to_path_buf()
            } else {
                current_dir
            };
            
            let full_path = base_dir.join(output_path);
            log::debug!("相对路径转换为绝对路径: {} -> {}", output_path, full_path.display());
            full_path
        };
        
        let output_path_str = output_path_buf.to_string_lossy().to_string();
        
        // 确保输出目录存在
        if let Some(parent) = output_path_buf.parent() {
            fs::create_dir_all(parent)?;
            log::debug!("输出目录已确保存在: {}", parent.display());
        }
        
        // 检查 FFmpeg 是否可用
        log::debug!("检查 FFmpeg 路径: {}", self.ffmpeg_path.display());
        // 移除阻塞的 -version 检查，或者改为异步
        // let ffmpeg_check = Command::new(&self.ffmpeg_path).arg("-version").output();
        // if ffmpeg_check.is_err() { ... }
        
        let mut cmd = Command::new(&self.ffmpeg_path);
        
        // 添加通用参数：覆盖输出文件，显示警告和错误
        cmd.args(&["-y", "-loglevel", "warning"]);
        
        match mode {
            RecordingMode::FullScreen => {
                #[cfg(target_os = "windows")]
                {
                    // 多显示器支持：如果指定了屏幕 ID，使用特定的显示器
                    if let Some(_screen_id) = screen_id {
                        // Windows gdigrab 不支持直接选择显示器
                        // 需要使用 offset_x/offset_y 和 video_size 来指定显示器区域
                        // 这里先使用 desktop，后续可以根据 screen_id 获取显示器信息并设置区域
                        log::info!("录制指定显示器: {}", _screen_id);
                        // TODO: 根据 screen_id 获取显示器信息并设置录制区域
                    }
                    let framerate_str = framerate.unwrap_or("30");
                    cmd.args(&[
                        "-f", "gdigrab",
                        "-framerate", framerate_str,
                        "-draw_mouse", if show_cursor { "1" } else { "0" },
                        "-i", "desktop",
                    ]);
                }
                #[cfg(target_os = "macos")]
                {
                    let framerate_str = framerate.unwrap_or("30");
                    cmd.args(&[
                        "-f", "avfoundation",
                        "-framerate", framerate_str,
                        "-i", "1:0", // Screen 1, no audio
                    ]);
                }
                #[cfg(target_os = "linux")]
                {
                    let framerate_str = framerate.unwrap_or("30");
                    cmd.args(&[
                        "-f", "x11grab",
                        "-framerate", framerate_str,
                        "-i", ":0.0",
                    ]);
                }
            }
            RecordingMode::Region(ref rect) => {
                #[cfg(target_os = "windows")]
                {
                    // 计算相对于主显示器的偏移
                    let (offset_x, offset_y) = {
                        use crate::platform::screen::create_screen_detector;
                        if let Ok(screens) = create_screen_detector().get_screens() {
                            if !screens.is_empty() {
                                let primary_screen = screens.iter()
                                    .find(|s| s.is_primary)
                                    .or_else(|| screens.first());
                                
                                if let Some(primary) = primary_screen {
                                    let offset_x = rect.x.saturating_sub(primary.x);
                                    let offset_y = rect.y.saturating_sub(primary.y);
                                    log::info!("gdigrab 坐标转换 - 全局坐标: ({}, {}), 主显示器位置: ({}, {}), offset: ({}, {})", 
                                        rect.x, rect.y, primary.x, primary.y, offset_x, offset_y);
                                    (offset_x, offset_y)
                                } else {
                                    let mut min_x = i32::MAX;
                                    let mut min_y = i32::MAX;
                                    for s in &screens {
                                        min_x = min_x.min(s.x);
                                        min_y = min_y.min(s.y);
                                    }
                                    let offset_x = rect.x.saturating_sub(min_x);
                                    let offset_y = rect.y.saturating_sub(min_y);
                                    log::warn!("未找到主显示器，使用虚拟桌面左上角 - 全局坐标: ({}, {}), 虚拟桌面原点: ({}, {}), offset: ({}, {})", 
                                        rect.x, rect.y, min_x, min_y, offset_x, offset_y);
                                    (offset_x, offset_y)
                                }
                            } else {
                                (rect.x, rect.y)
                            }
                        } else {
                            (rect.x, rect.y)
                        }
                    };

                    let framerate_str = framerate.unwrap_or("30");
                    // 使用 gdigrab（支持 Desktop Duplication）
                    cmd.args(&[
                        "-f", "gdigrab",
                        "-framerate", framerate_str,
                        "-draw_mouse", if show_cursor { "1" } else { "0" },
                        "-offset_x", &offset_x.to_string(),
                        "-offset_y", &offset_y.to_string(),
                        "-video_size", &format!("{}x{}", rect.width, rect.height),
                        "-i", "desktop",
                    ]);
                }
                #[cfg(target_os = "macos")]
                {
                    // macOS 需要使用不同的方法
                    let framerate_str = framerate.unwrap_or("30");
                    cmd.args(&[
                        "-f", "avfoundation",
                        "-framerate", framerate_str,
                        "-i", "1:0",
                        "-vf", &format!("crop={}:{}:{}:{}", rect.width, rect.height, rect.x, rect.y),
                    ]);
                }
                #[cfg(target_os = "linux")]
                {
                    let framerate_str = framerate.unwrap_or("30");
                    cmd.args(&[
                        "-f", "x11grab",
                        "-framerate", framerate_str,
                        "-s", &format!("{}x{}", rect.width, rect.height),
                        "-i", &format!(":0.0+{},{}", rect.x, rect.y),
                    ]);
                }
            }
            RecordingMode::Window(_window_id) => {
                // TODO: 实现窗口录制
                // Windows: 使用 window_title 或 window_id
                // macOS: 使用 window_id
                // Linux: 使用 window_id
                // 目前窗口录制功能尚未完全实现，暂时返回错误
                return Err("Window recording not yet implemented".into());
            }
        }
        
        // 确定编码器和格式
        let encoder_name = encoder.unwrap_or("libx264");
        let framerate_str = framerate.unwrap_or("30");
        let is_lossless = encoder_name == "ffv1" || encoder_name == "lossless";
        
        // 根据是否无损录制选择输出格式
        let output_format = if is_lossless { "matroska" } else { "mp4" };
        let output_ext = if is_lossless { "mkv" } else { "mp4" };
        
        // 检查输出路径扩展名，如果与格式不匹配则修改
        let final_output_path = if output_path_str.ends_with(&format!(".{}", output_ext)) {
            output_path_str.clone()
        } else {
            // 替换扩展名
            let path_without_ext = output_path_str.rsplitn(2, '.').nth(1).unwrap_or(&output_path_str);
            format!("{}.{}", path_without_ext, output_ext)
        };
        
        // 添加编码参数
        if is_lossless {
            // 无损录制：FFV1 + RGB24
            cmd.args(&[
                "-c:v", "ffv1",              // FFV1 无损编码器
                "-level", "3",                // FFV1 level 3（最高质量）
                "-pix_fmt", "rgb24",          // RGB24 像素格式（无损）
            ]);
        } else {
            // 普通录制
            cmd.args(&[
                "-c:v", encoder_name,        // 视频编码器（可配置）
                "-preset", "ultrafast",      // 编码速度预设
            ]);
            
            // 根据编码器选择质量参数
            match encoder_name {
                "libx264" | "libx265" => {
                    // H.264/H.265 使用 CRF
                    cmd.args(&["-crf", crf_value]);
                }
                "vp9" => {
                    // VP9 使用 CRF（范围 0-63，值越低质量越高）
                    let vp9_crf = match quality {
                        Some("highest") => "15",
                        Some("high") => "25",
                        Some("medium") => "30",
                        Some("low") => "35",
                        Some("lowest") => "40",
                        _ => "30",
                    };
                    cmd.args(&["-crf", vp9_crf]);
                }
                _ => {
                    // 默认使用 CRF
                    cmd.args(&["-crf", crf_value]);
                }
            }
            
            // 如果指定了比特率，使用比特率而不是 CRF（比特率优先级更高）
            if let Some(bitrate_str) = bitrate {
                let _bitrate_value = match bitrate_str {
                    "high" => "8M",
                    "medium" => "5M",
                    "low" => "2M",
                    _ => "5M",
                };
                log::info!("比特率设置: {} (当前使用 CRF 模式，比特率参数暂未应用)", _bitrate_value);
            }
            
            cmd.args(&[
                "-pix_fmt", "yuv420p",       // 像素格式（兼容性最好）
            ]);
        }
        
        // 音频处理
        if is_lossless {
            // 无损录制：FLAC 音频
            if let Some(audio_mode) = audio {
                match audio_mode {
                    "none" => {
                        // 不添加音频参数
                    }
                    "system" | "microphone" | "both" => {
                        // 使用 FLAC 编码器
                        // 注意：Windows 上需要单独捕获音频，这里先占位
                        log::info!("音频模式: {} (无损录制使用 FLAC，暂未完全实现)", audio_mode);
                        // TODO: 实现音频捕获和 FLAC 编码
                    }
                    _ => {}
                }
            }
        } else {
            // 普通录制的音频处理（原有逻辑）
            if let Some(audio_mode) = audio {
                match audio_mode {
                    "none" => {
                        // 不添加音频参数
                    }
                    _ => {
                        // TODO: 实现音频捕获
                        log::info!("音频模式: {} (暂未实现)", audio_mode);
                    }
                }
            }
        }
        
        cmd.args(&[
            "-r", framerate_str,         // 输出帧率（可配置）
        ]);
        
        if !is_lossless {
            cmd.args(&[
                "-movflags", "+faststart",    // 优化 MP4 文件，便于流式播放
            ]);
        }
        
        cmd.args(&[
            "-f", output_format,         // 输出格式
            &final_output_path,          // 输出路径
        ]);
        
        // 音频处理
        // audio 参数：system, microphone, both, none
        // 目前 gdigrab 不支持音频捕获，需要单独处理
        if let Some(audio_mode) = audio {
            match audio_mode {
                "none" => {
                    // 不添加音频参数
                }
                _ => {
                    // TODO: 实现音频捕获
                    log::info!("音频模式: {} (暂未实现)", audio_mode);
                }
            }
        }
        
        log::info!("FFmpeg 完整命令: {:?}", cmd);
        
        // 启动进程（需要捕获 stdin 以便后续发送退出信号）
        log::info!("启动 FFmpeg 进程...");
        cmd.stdin(std::process::Stdio::piped());
        cmd.stderr(std::process::Stdio::piped());
        
        let mut process = cmd.spawn()
            .map_err(|e| {
                log::error!("启动 FFmpeg 失败: {}", e);
                format!("Failed to start FFmpeg: {}. Make sure FFmpeg is installed and in PATH.", e)
            })?;
        
        // 保存 stdin handle 以便后续发送退出信号
        if let Some(stdin) = process.stdin.take() {
            *self.ffmpeg_stdin.lock().unwrap() = Some(stdin);
        }
        
        *process_guard = Some(process);
        
        // 确定最终输出路径（考虑格式修改）
        let final_output_path_for_save = if is_lossless && !output_path_str.ends_with(".mkv") {
            let path_without_ext = output_path_str.rsplitn(2, '.').nth(1).unwrap_or(&output_path_str);
            format!("{}.mkv", path_without_ext)
        } else {
            output_path_str.clone()
        };
        
        log::info!("录制已成功启动，输出文件: {}", final_output_path_for_save);
        
        // 保存当前输出路径和录制区域
        {
            let mut path_guard = self.current_output_path.lock()
                .map_err(|e| format!("Failed to lock output path: {}", e))?;
            *path_guard = Some(final_output_path_for_save.clone());
            
            // 保存录制区域（用于坐标转换）
            let mut rect_guard = self.current_recording_rect.lock()
                .map_err(|e| format!("Failed to lock recording rect: {}", e))?;
            match &mode {
                RecordingMode::Region(rect) => {
                    *rect_guard = Some(rect.clone());
                }
                RecordingMode::FullScreen => {
                    // 全屏录制时，获取整个虚拟桌面区域
                    use crate::platform::screen::create_screen_detector;
                    if let Ok(screens) = create_screen_detector().get_screens() {
                        if !screens.is_empty() {
                            let min_x = screens.iter().map(|s| s.x).min().unwrap_or(0);
                            let min_y = screens.iter().map(|s| s.y).min().unwrap_or(0);
                            let max_x = screens.iter().map(|s| s.x + s.width as i32).max().unwrap_or(1920);
                            let max_y = screens.iter().map(|s| s.y + s.height as i32).max().unwrap_or(1080);
                            *rect_guard = Some(RecordingRect {
                                x: min_x,
                                y: min_y,
                                width: (max_x - min_x) as u32,
                                height: (max_y - min_y) as u32,
                            });
                        }
                    }
                }
                _ => {}
            }
        }
        
        // 如果启用鼠标记录，启动鼠标钩子
        if record_mouse {
            self.start_mouse_recording(&final_output_path_for_save)?;
        }
        
        // 如果启用键盘记录，启动键盘钩子
        if record_keyboard {
            self.start_keyboard_recording(&final_output_path_for_save, record_all_keys, record_modifier_keys_only)?;
        }
        
        Ok(())
    }

    fn start_mouse_recording(&self, output_path: &str) -> Result<(), Box<dyn std::error::Error>> {
        log::info!("启动鼠标事件记录...");
        
        // 获取录制区域（用于坐标转换）
        let recording_rect = {
            let rect_guard = self.current_recording_rect.lock()
                .map_err(|e| format!("Failed to lock recording rect: {}", e))?;
            rect_guard.clone()
        };
        
        // 清空之前的事件
        {
            let mut events_guard = self.mouse_events.lock()
                .map_err(|e| format!("Failed to lock mouse events: {}", e))?;
            events_guard.clear();
        }
        
        // 创建并启动鼠标钩子
        let mut mouse_hook = create_mouse_hook();
        mouse_hook.start()
            .map_err(|e| format!("Failed to start mouse hook: {}", e))?;
        
        {
            let mut hook_guard = self.mouse_hook.lock()
                .map_err(|e| format!("Failed to lock mouse hook: {}", e))?;
            *hook_guard = Some(mouse_hook);
        }
        
        // 启动事件收集线程
        let events = self.mouse_events.clone();
        let hook = self.mouse_hook.clone();
        let output_path = output_path.to_string();
        
        thread::spawn(move || {
            use crate::platform::mouse_hook::DoubleClickDetector;
            let mut double_click_detector = DoubleClickDetector::new();
            
            loop {
                // 在循环内部获取 hook_guard 和 receiver
                let event_opt = {
                    let hook_guard = match hook.lock() {
                        Ok(g) => g,
                        Err(_) => break,
                    };
                    
                    if let Some(ref h) = *hook_guard {
                        // 在 hook_guard 生命周期内接收事件
                        match h.receiver().try_recv() {
                            Ok(event) => Some(event),
                            Err(std::sync::mpsc::TryRecvError::Empty) => None,
                            Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                                break;
                            }
                        }
                    } else {
                        break;
                    }
                };
                
                // 处理接收到的事件
                if let Some(mut event) = event_opt {
                    // 检测双击事件
                    if matches!(event.event_type, MouseEventType::Click) {
                        if let Some(double_click) = double_click_detector.process_click(&event) {
                            // 替换为双击事件
                            event = double_click;
                        }
                    }
                    
                    // 添加到事件列表
                    if let Ok(mut events_guard) = events.lock() {
                        events_guard.push(event);
                    }
                } else {
                    // 没有事件，短暂休眠
                    thread::sleep(std::time::Duration::from_millis(10));
                }
            }
            
            // 保存事件到文件（转换坐标为相对于录制区域的坐标）
            if let Ok(events_guard) = events.lock() {
                let mouse_events_path = format!("{}.mouse.json", output_path);
                
                // 转换坐标：将绝对坐标转换为相对于录制区域的坐标
                let converted_events: Vec<MouseEvent> = if let Some(ref rect) = recording_rect {
                    events_guard.iter().map(|event| {
                        let mut converted = event.clone();
                        // 转换为相对于录制区域的坐标
                        converted.x = event.x - rect.x;
                        converted.y = event.y - rect.y;
                        converted
                    }).collect()
                } else {
                    // 如果没有录制区域信息，保持原坐标
                    events_guard.clone()
                };
                
                if let Ok(mut file) = File::create(&mouse_events_path) {
                    let json = serde_json::to_string_pretty(&converted_events)
                        .unwrap_or_else(|_| "[]".to_string());
                    let _ = file.write_all(json.as_bytes());
                    log::info!("鼠标事件已保存到: {} (坐标已转换为相对于录制区域)", mouse_events_path);
                }
            }
        });
        
        Ok(())
    }

    fn stop_mouse_recording(&self) -> Result<(), Box<dyn std::error::Error>> {
        log::info!("停止鼠标事件记录...");
        
        let mut hook_guard = self.mouse_hook.lock()
            .map_err(|e| format!("Failed to lock mouse hook: {}", e))?;
        
        if let Some(mut hook) = hook_guard.take() {
            hook.stop()
                .map_err(|e| format!("Failed to stop mouse hook: {}", e))?;
            log::info!("鼠标钩子已停止");
            
            // 等待一下让事件收集线程有时间保存文件
            thread::sleep(std::time::Duration::from_millis(500));
            
            // 保存事件到文件
            let events_guard = self.mouse_events.lock()
                .map_err(|e| format!("Failed to lock mouse events: {}", e))?;
            if !events_guard.is_empty() {
                // 获取输出路径（从 FFmpeg 进程信息中获取，这里简化处理）
                log::info!("鼠标事件记录已停止，共记录 {} 个事件", events_guard.len());
            }
        }
        
        Ok(())
    }

    fn start_keyboard_recording(
        &self,
        output_path: &str,
        record_all_keys: bool,
        record_modifier_keys_only: bool,
    ) -> Result<(), Box<dyn std::error::Error>> {
        log::info!("启动键盘事件记录... (所有按键: {}, 仅组合键: {})", record_all_keys, record_modifier_keys_only);
        
        // 清空之前的事件
        {
            let mut events_guard = self.keyboard_events.lock()
                .map_err(|e| format!("Failed to lock keyboard events: {}", e))?;
            events_guard.clear();
        }
        
        // 创建并启动键盘钩子
        let mut keyboard_hook = create_keyboard_hook();
        keyboard_hook.start()
            .map_err(|e| format!("Failed to start keyboard hook: {}", e))?;
        
        {
            let mut hook_guard = self.keyboard_hook.lock()
                .map_err(|e| format!("Failed to lock keyboard hook: {}", e))?;
            *hook_guard = Some(keyboard_hook);
        }
        
        // 获取录制开始时间
        let start_time = {
            let start_time_guard = self.recording_start_time.lock()
                .map_err(|e| format!("Failed to lock recording start time: {}", e))?;
            start_time_guard.unwrap_or_else(|| std::time::Instant::now())
        };
        
        // 启动事件收集线程
        let events = self.keyboard_events.clone();
        let hook = self.keyboard_hook.clone();
        let output_path = output_path.to_string();
        let record_all_keys = record_all_keys;
        let record_modifier_keys_only = record_modifier_keys_only;
        
        // 辅助键列表（移动到线程中）
        let modifier_keys: Vec<&'static str> = vec!["ControlLeft", "ControlRight", "AltLeft", "AltRight", 
                                  "ShiftLeft", "ShiftRight", "MetaLeft", "MetaRight",
                                  "WinLeft", "WinRight"];
        
        thread::spawn(move || {
            // 在线程内部定义闭包，使用 move 关键字捕获 modifier_keys
            let is_modifier_key = move |key: &str| -> bool {
                modifier_keys.iter().any(|&m| key.starts_with(m))
            };
            
            // 跟踪当前按下的键（用于检测组合键）
            let mut pressed_keys: std::collections::HashSet<String> = std::collections::HashSet::new();
            
            loop {
                let event_opt = {
                    let hook_guard = match hook.lock() {
                        Ok(g) => g,
                        Err(_) => break,
                    };
                    
                    if let Some(ref h) = *hook_guard {
                        match h.receiver().try_recv() {
                            Ok(event) => Some(event),
                            Err(std::sync::mpsc::TryRecvError::Empty) => None,
                            Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                                break;
                            }
                        }
                    } else {
                        break;
                    }
                };
                
                if let Some(event) = event_opt {
                    // 根据设置过滤事件（在更新集合之前检查，以便正确判断组合键）
                    let should_record = if record_modifier_keys_only {
                        // 记录组合键：只记录包含辅助键的组合键（如 Ctrl+C, Alt+Tab）
                        // 不记录单独的辅助键按下（如单独按 Ctrl）
                        if event.is_down {
                            let is_mod = is_modifier_key(&event.key);
                            if is_mod {
                                // 辅助键按下：检查是否有其他非辅助键已经按下（形成组合键）
                                // 如果有非辅助键按下，则记录（组合键）
                                // 如果只有辅助键，则不记录（单独按辅助键）
                                pressed_keys.iter().any(|k| k != &event.key && !is_modifier_key(k))
                            } else {
                                // 非辅助键按下：检查是否有辅助键已经按下
                                // 如果有辅助键按下，则记录（组合键）
                                pressed_keys.iter().any(|k| is_modifier_key(k))
                            }
                        } else {
                            // 释放键：如果释放前是组合键的一部分，记录释放事件
                            // 检查释放前是否同时有辅助键和非辅助键按下（形成组合键）
                            let has_modifier = pressed_keys.iter().any(|k| is_modifier_key(k));
                            let has_non_modifier = pressed_keys.iter().any(|k| !is_modifier_key(k));
                            has_modifier && has_non_modifier
                        }
                    } else if record_all_keys {
                        true
                    } else {
                        // 默认：记录所有按键（如果两个选项都未选中，默认记录所有）
                        true
                    };
                    
                    // 更新按下的键集合
                    if event.is_down {
                        pressed_keys.insert(event.key.clone());
                    } else {
                        pressed_keys.remove(&event.key);
                    }
                    
                    if should_record {
                        if let Ok(mut events_guard) = events.lock() {
                            events_guard.push(event);
                        }
                    }
                } else {
                    thread::sleep(std::time::Duration::from_millis(10));
                }
            }
            
            // 保存事件到文件
            if let Ok(events_guard) = events.lock() {
                let keyboard_events_path = format!("{}.keyboard.json", output_path);
                
                // 转换为可序列化的格式
                #[derive(Serialize)]
                struct KeyboardEventJson {
                    key: String,
                    is_down: bool,
                    timestamp_ms: u64,
                }
                
                let converted_events: Vec<KeyboardEventJson> = events_guard.iter().map(|event| {
                    let relative_time = event.timestamp.duration_since(start_time).as_millis() as u64;
                    KeyboardEventJson {
                        key: event.key.clone(),
                        is_down: event.is_down,
                        timestamp_ms: relative_time,
                    }
                }).collect();
                
                if let Ok(mut file) = File::create(&keyboard_events_path) {
                    let json = serde_json::to_string_pretty(&converted_events)
                        .unwrap_or_else(|_| "[]".to_string());
                    let _ = file.write_all(json.as_bytes());
                    log::info!("键盘事件已保存到: {}", keyboard_events_path);
                }
            }
        });
        
        Ok(())
    }

    fn stop_keyboard_recording(&self) -> Result<(), Box<dyn std::error::Error>> {
        log::info!("停止键盘事件记录...");
        
        let mut hook_guard = self.keyboard_hook.lock()
            .map_err(|e| format!("Failed to lock keyboard hook: {}", e))?;
        
        if let Some(mut hook) = hook_guard.take() {
            hook.stop()
                .map_err(|e| format!("Failed to stop keyboard hook: {}", e))?;
            log::info!("键盘钩子已停止");
            
            // 等待一下让事件收集线程有时间保存文件
            thread::sleep(std::time::Duration::from_millis(500));
            
            let events_guard = self.keyboard_events.lock()
                .map_err(|e| format!("Failed to lock keyboard events: {}", e))?;
            if !events_guard.is_empty() {
                log::info!("键盘事件记录已停止，共记录 {} 个事件", events_guard.len());
            }
        }
        
        Ok(())
    }

    pub fn stop_recording(&self) -> Result<String, Box<dyn std::error::Error>> {
        use std::io::Write;
        
        log::info!("停止录制...");
        
        // 获取当前输出路径
        let output_path = {
            let path_guard = self.current_output_path.lock()
                .map_err(|e| format!("Failed to lock output path: {}", e))?;
            path_guard.clone()
        };
        
        // 停止鼠标记录
        self.stop_mouse_recording()?;
        self.stop_keyboard_recording()?;
        
        // 先尝试通过 stdin 发送 'q' 命令让 FFmpeg 优雅退出
        {
            let mut stdin_guard = self.ffmpeg_stdin.lock()
                .map_err(|e| format!("Failed to lock ffmpeg stdin: {}", e))?;
            if let Some(mut stdin) = stdin_guard.take() {
                // 发送 'q' 命令让 FFmpeg 优雅退出并完成文件写入
                if let Err(e) = stdin.write_all(b"q") {
                    log::warn!("发送退出命令失败: {}", e);
                } else {
                    if let Err(e) = stdin.flush() {
                        log::warn!("刷新 stdin 失败: {}", e);
                    } else {
                        log::info!("已发送退出命令给 FFmpeg，等待进程结束...");
                    }
                }
            }
        }
        
        let mut process_guard = self.ffmpeg_process.lock()
            .map_err(|e| {
                log::error!("锁定 FFmpeg 进程失败: {}", e);
                format!("Failed to lock ffmpeg process: {}", e)
            })?;
        
        if let Some(mut process) = process_guard.take() {
            // 等待进程结束（最多等待 5 秒，给 FFmpeg 足够时间完成文件写入）
            let start = std::time::Instant::now();
            let timeout = std::time::Duration::from_secs(5);
            
            loop {
                match process.try_wait() {
                    Ok(Some(status)) => {
                        log::info!("FFmpeg 进程已正常结束，退出码: {:?}", status.code());
                        break;
                    }
                    Ok(None) => {
                        // 进程还在运行
                        if start.elapsed() > timeout {
                            log::warn!("等待 FFmpeg 超时（{}秒），强制终止进程", timeout.as_secs());
                            if let Err(e) = process.kill() {
                                log::error!("强制终止 FFmpeg 进程失败: {}", e);
                            } else {
                                let _ = process.wait();
                                log::warn!("FFmpeg 进程已强制终止，文件可能不完整");
                            }
                            break;
                        }
                        std::thread::sleep(std::time::Duration::from_millis(200));
                    }
                    Err(e) => {
                        log::warn!("检查 FFmpeg 进程状态失败: {}", e);
                        // 如果检查失败，尝试强制终止
                        if let Err(kill_err) = process.kill() {
                            log::error!("强制终止 FFmpeg 进程失败: {}", kill_err);
                        } else {
                            let _ = process.wait();
                        }
                        break;
                    }
                }
            }
            
            log::info!("录制已停止");
            
            // 清除保存的输出路径和录制区域
            {
                let mut path_guard = self.current_output_path.lock()
                    .map_err(|e| format!("Failed to lock output path: {}", e))?;
                *path_guard = None;
                
                let mut rect_guard = self.current_recording_rect.lock()
                    .map_err(|e| format!("Failed to lock recording rect: {}", e))?;
                *rect_guard = None;
            }
            
            // 返回输出路径
            if let Some(path) = output_path {
                return Ok(path);
            }
        } else {
            log::warn!("没有正在运行的录制进程");
        }
        Ok("".to_string())
    }

}
