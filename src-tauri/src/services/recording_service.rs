use crate::core::app_state::AppState;
use serde::{Deserialize, Serialize};
use std::process::{Child, Command};
use std::sync::{Arc, Mutex};
use tauri::AppHandle;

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
}

impl RecordingService {
    pub fn new(app_state: AppState, app_handle: AppHandle) -> Self {
        Self {
            app_state,
            app_handle,
            ffmpeg_process: Arc::new(Mutex::new(None)),
        }
    }

    pub fn start_recording(
        &self,
        mode: RecordingMode,
        output_path: &str,
    ) -> Result<(), Box<dyn std::error::Error>> {
        // TODO: 实现 FFmpeg 录屏
        // Windows: 使用 gdigrab 或 dshow
        // macOS: 使用 avfoundation
        // Linux: 使用 x11grab
        
        let mut cmd = Command::new("ffmpeg");
        
        match mode {
            RecordingMode::FullScreen => {
                #[cfg(target_os = "windows")]
                {
                    cmd.args(&[
                        "-f", "gdigrab",
                        "-framerate", "30",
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
        
        cmd.args(&[
            "-c:v", "libx264",
            "-preset", "ultrafast",
            "-crf", "23",
            "-pix_fmt", "yuv420p",
            output_path,
        ]);
        
        let process = cmd.spawn()?;
        *self.ffmpeg_process.lock().unwrap() = Some(process);
        
        Ok(())
    }

    pub fn stop_recording(&self) -> Result<(), Box<dyn std::error::Error>> {
        if let Some(mut process) = self.ffmpeg_process.lock().unwrap().take() {
            process.kill()?;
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

