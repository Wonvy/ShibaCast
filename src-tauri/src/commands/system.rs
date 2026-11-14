//! 运行环境自检：FFmpeg 是否可用、系统权限是否授予、当前平台支持哪些音频源。
//! 前端的“环境检查”面板据此告诉用户还差什么、怎么解决。

use serde::Serialize;
use std::path::Path;
use std::process::Command;
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolStatus {
    pub name: String,
    pub available: bool,
    pub path: String,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionStatus {
    /// screen-recording | input-monitoring
    pub id: String,
    pub label: String,
    pub description: String,
    pub granted: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioSupport {
    pub system: bool,
    pub microphone: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupStatus {
    /// windows | macos | linux
    pub platform: String,
    pub tools: Vec<ToolStatus>,
    pub permissions: Vec<PermissionStatus>,
    pub audio: AudioSupport,
    /// 录屏所需条件是否全部满足。
    pub ready: bool,
}

fn probe_tool(app: &AppHandle, name: &str) -> ToolStatus {
    let path = crate::platform::ffmpeg::find_tool(app, name);
    let version = tool_version(&path);
    ToolStatus { name: name.to_string(), available: version.is_some(), path: path.to_string_lossy().into_owned(), version }
}

/// 运行 `<tool> -version`，返回形如 “9.0.2” 的版本号；无法运行时返回 None。
fn tool_version(path: &Path) -> Option<String> {
    let mut command = Command::new(path);
    command.arg("-version");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let output = command.output().ok()?;
    if !output.status.success() { return None; }
    parse_version(&String::from_utf8_lossy(&output.stdout))
}

fn parse_version(output: &str) -> Option<String> {
    let first = output.lines().next()?;
    let rest = first.split(" version ").nth(1)?;
    Some(rest.split_whitespace().next()?.to_string())
}

#[cfg(target_os = "macos")]
fn permissions() -> Vec<PermissionStatus> {
    use crate::platform::macos;
    vec![
        PermissionStatus {
            id: "screen-recording".into(),
            label: "屏幕录制".into(),
            description: "录制屏幕画面需要此权限".into(),
            granted: macos::has_screen_capture_access(),
        },
        PermissionStatus {
            id: "input-monitoring".into(),
            label: "输入监控".into(),
            description: "记录鼠标点击和快捷键、显示按键需要此权限".into(),
            granted: macos::has_input_monitoring_access(),
        },
    ]
}

#[cfg(not(target_os = "macos"))]
fn permissions() -> Vec<PermissionStatus> { vec![] }

#[tauri::command]
pub async fn get_setup_status(app: AppHandle) -> Result<SetupStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let tools = vec![probe_tool(&app, "ffmpeg"), probe_tool(&app, "ffprobe")];
        let permissions = permissions();
        let ready = tools.iter().all(|t| t.available) && permissions.iter().all(|p| p.granted);
        SetupStatus {
            platform: std::env::consts::OS.to_string(),
            tools,
            permissions,
            audio: AudioSupport { system: cfg!(target_os = "windows"), microphone: cfg!(any(target_os = "windows", target_os = "macos")) },
            ready,
        }
    }).await.map_err(|e| e.to_string())
}

/// 触发系统授权提示，并打开“系统设置”里对应的页面。
#[tauri::command]
pub fn request_system_permission(id: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use crate::platform::permissions::{create_permission_checker, Permission};
        let permission = match id.as_str() {
            "screen-recording" => Permission::ScreenRecording,
            "input-monitoring" => Permission::InputMonitoring,
            "accessibility" => Permission::Accessibility,
            _ => return Err(format!("未知权限: {id}")),
        };
        create_permission_checker().request_permission(permission).map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    { let _ = id; Ok(()) }
}

/// 把保存位置（可能是相对路径，如默认的 recordings）解析成完整路径，供界面显示。
#[tauri::command]
pub fn resolve_output_folder(path: String) -> String {
    crate::platform::paths::resolve_user_path(path).to_string_lossy().into_owned()
}

/// 把文字内容写到用户在“另存为”对话框里选定的位置（导出语言文件用）。
#[tauri::command]
pub fn save_text_file(path: String, content: String) -> Result<(), String> {
    std::fs::write(&path, content).map_err(|e| format!("{path}: {e}"))
}

/// macOS 的权限变更要重启应用后才生效。
#[tauri::command]
pub fn restart_app(app: AppHandle) {
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_version_from_ffmpeg_banner() {
        assert_eq!(parse_version("ffmpeg version 9.0.2-https://www.martin-riedl.de Copyright (c) 2000-2026").as_deref(), Some("9.0.2-https://www.martin-riedl.de"));
        assert_eq!(parse_version("ffprobe version 8.0.1-essentials_build-www.gyan.dev Copyright").as_deref(), Some("8.0.1-essentials_build-www.gyan.dev"));
        assert_eq!(parse_version("not a banner"), None);
    }

    #[test]
    fn missing_tool_reports_unavailable() {
        assert_eq!(tool_version(Path::new("/nonexistent/shibacast-ffmpeg")), None);
    }
}
