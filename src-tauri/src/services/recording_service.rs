use crate::core::app_state::AppState;
use serde::{Deserialize, Serialize};
use std::process::{Child, Command};
use std::sync::{Arc, Mutex};
use std::path::PathBuf;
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
    ffmpeg_path: PathBuf,
}

impl RecordingService {
    pub fn new(app_state: AppState, app_handle: AppHandle) -> Self {
        let ffmpeg_path = Self::find_ffmpeg_path(&app_handle);
        
        Self {
            app_state,
            app_handle,
            ffmpeg_process: Arc::new(Mutex::new(None)),
            ffmpeg_path,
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
    ) -> Result<(), Box<dyn std::error::Error>> {
        use std::fs;
        use std::path::Path;
        
        log::info!("开始录制 - 模式: {:?}, 输出路径: {}, 显示光标: {}", mode, output_path, show_cursor);
        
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
        
        // 确保输出目录存在
        if let Some(parent) = Path::new(output_path).parent() {
            fs::create_dir_all(parent)?;
            log::debug!("输出目录已确保存在: {}", parent.display());
        }
        
        // 检查 FFmpeg 是否可用
        log::debug!("检查 FFmpeg 路径: {}", self.ffmpeg_path.display());
        let ffmpeg_check = Command::new(&self.ffmpeg_path).arg("-version").output();
        if ffmpeg_check.is_err() {
            log::error!("FFmpeg 未找到或不可用: {}", self.ffmpeg_path.display());
            return Err(format!("FFmpeg not found at: {}. Please ensure FFmpeg is installed in the project directory.", self.ffmpeg_path.display()).into());
        }
        log::debug!("FFmpeg 检查通过");
        
        let mut cmd = Command::new(&self.ffmpeg_path);
        
        // 添加通用参数：覆盖输出文件，不显示横幅
        cmd.args(&["-y", "-loglevel", "error"]);
        
        match mode {
            RecordingMode::FullScreen => {
                #[cfg(target_os = "windows")]
                {
                    cmd.args(&[
                        "-f", "gdigrab",
                        "-framerate", "30",
                        "-draw_mouse", if show_cursor { "1" } else { "0" },
                        "-i", "desktop",
                    ]);
                }
                #[cfg(target_os = "macos")]
                {
                    cmd.args(&[
                        "-f", "avfoundation",
                        "-framerate", "30",
                        "-i", "1:0", // Screen 1, no audio
                    ]);
                }
                #[cfg(target_os = "linux")]
                {
                    cmd.args(&[
                        "-f", "x11grab",
                        "-framerate", "30",
                        "-i", ":0.0",
                    ]);
                }
            }
            RecordingMode::Region(rect) => {
                #[cfg(target_os = "windows")]
                {
                    cmd.args(&[
                        "-f", "gdigrab",
                        "-framerate", "30",
                        "-draw_mouse", if show_cursor { "1" } else { "0" },
                        "-offset_x", &rect.x.to_string(),
                        "-offset_y", &rect.y.to_string(),
                        "-video_size", &format!("{}x{}", rect.width, rect.height),
                        "-i", "desktop",
                    ]);
                }
                #[cfg(target_os = "macos")]
                {
                    // macOS 需要使用不同的方法
                    cmd.args(&[
                        "-f", "avfoundation",
                        "-framerate", "30",
                        "-i", "1:0",
                        "-vf", &format!("crop={}:{}:{}:{}", rect.width, rect.height, rect.x, rect.y),
                    ]);
                }
                #[cfg(target_os = "linux")]
                {
                    cmd.args(&[
                        "-f", "x11grab",
                        "-framerate", "30",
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
        
        // 添加编码参数
        cmd.args(&[
            "-c:v", "libx264",
            "-preset", "ultrafast",
            "-crf", "23",
            "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", // 优化 MP4 文件，便于流式播放
            output_path,
        ]);
        
        // 启动进程
        log::info!("启动 FFmpeg 进程...");
        let process = cmd.spawn()
            .map_err(|e| {
                log::error!("启动 FFmpeg 失败: {}", e);
                format!("Failed to start FFmpeg: {}. Make sure FFmpeg is installed and in PATH.", e)
            })?;
        
        *process_guard = Some(process);
        log::info!("录制已成功启动，输出文件: {}", output_path);
        
        Ok(())
    }

    pub fn stop_recording(&self) -> Result<(), Box<dyn std::error::Error>> {
        log::info!("停止录制...");
        let mut process_guard = self.ffmpeg_process.lock()
            .map_err(|e| {
                log::error!("锁定 FFmpeg 进程失败: {}", e);
                format!("Failed to lock ffmpeg process: {}", e)
            })?;
        if let Some(mut process) = process_guard.take() {
            // 终止进程
            if let Err(e) = process.kill() {
                log::warn!("终止 FFmpeg 进程失败: {}", e);
            } else {
                log::debug!("FFmpeg 进程已终止");
            }
            
            // 等待进程结束
            if let Err(e) = process.wait() {
                log::warn!("等待 FFmpeg 进程结束失败: {}", e);
            } else {
                log::info!("录制已停止");
            }
        } else {
            log::warn!("没有正在运行的录制进程");
        }
        Ok(())
    }

    pub fn get_windows(&self) -> Result<Vec<WindowInfo>, Box<dyn std::error::Error>> {
        // TODO: 实现获取窗口列表
        // Windows: 使用 EnumWindows API
        // macOS: 使用 CGWindowListCopyWindowInfo
        // Linux: 使用 X11 API
        
        Ok(vec![])
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WindowInfo {
    pub id: String,
    pub title: String,
    pub rect: RecordingRect,
    pub is_minimized: bool,
}

