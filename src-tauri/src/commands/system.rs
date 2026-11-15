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
    /// 现在能否录麦克风：系统支持，并且检测到了音频输入设备。
    pub microphone: bool,
    /// 系统支持录麦克风，但这台电脑上没有检测到任何音频输入设备（例如没接麦克风的台式机）。
    pub microphone_missing: bool,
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

#[cfg(target_os = "windows")]
fn audio_support(_app: &AppHandle, _tools: &[ToolStatus]) -> AudioSupport {
    AudioSupport { system: true, microphone: true, microphone_missing: false }
}

/// macOS：麦克风通过 FFmpeg 录制，先看 FFmpeg 能不能列出音频输入设备。
#[cfg(target_os = "macos")]
fn audio_support(app: &AppHandle, tools: &[ToolStatus]) -> AudioSupport {
    // 系统声音：需要随应用附带的助手程序，并且它能在当前系统上运行（macOS 13 及以上）
    let system = crate::platform::ffmpeg::find_helper(app, "shibacast-system-audio")
        .is_some_and(|helper| Command::new(helper).arg("--check").output().is_ok_and(|output| output.status.success()));
    let ffmpeg = tools.iter().find(|tool| tool.name == "ffmpeg" && tool.available);
    // FFmpeg 不可用时无法判断，按“有设备”处理，缺 FFmpeg 的问题由环境检查提示。
    let has_input = ffmpeg.map(|tool| {
        Command::new(&tool.path).args(["-hide_banner", "-f", "avfoundation", "-list_devices", "true", "-i", ""]).output()
            .map(|output| count_avfoundation_audio_devices(&String::from_utf8_lossy(&output.stderr)) > 0)
            .unwrap_or(true)
    }).unwrap_or(true);
    AudioSupport { system, microphone: has_input, microphone_missing: !has_input }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn audio_support(_app: &AppHandle, _tools: &[ToolStatus]) -> AudioSupport {
    AudioSupport { system: false, microphone: false, microphone_missing: false }
}

/// 统计 FFmpeg 设备列表里 “AVFoundation audio devices:” 之后列出的设备数量。
#[cfg(any(target_os = "macos", test))]
fn count_avfoundation_audio_devices(listing: &str) -> usize {
    listing.lines()
        .skip_while(|line| !line.contains("AVFoundation audio devices"))
        .skip(1)
        .filter(|line| line.rsplit_once("] [").is_some_and(|(_, rest)| rest.split_once("] ").is_some_and(|(index, name)| index.trim().parse::<u32>().is_ok() && !name.trim().is_empty())))
        .count()
}

/// 显示或收起主窗口。录制开始时收起（不把自己录进画面），结束后恢复并带到前面。
#[tauri::command]
pub fn set_main_window_visible(app: tauri::AppHandle, visible: bool) -> Result<(), String> {
    use tauri::Manager;
    let window = app.get_webview_window("main").ok_or("main window not found")?;
    if visible {
        window.show().map_err(|e| e.to_string())?;
        let _ = window.unminimize();
        let _ = window.set_focus();
    } else {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 在浏览器里打开下载页面。网址写死在这里，不接受界面传入的地址。
#[tauri::command]
pub fn open_releases_page() -> Result<(), String> {
    const URL: &str = "https://github.com/Wonvy/ShibaCast/releases";
    #[cfg(target_os = "windows")]
    let result = std::process::Command::new("explorer").arg(URL).spawn();
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg(URL).spawn();
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let result = std::process::Command::new("xdg-open").arg(URL).spawn();
    result.map(|_| ()).map_err(|e| crate::tr!("无法打开浏览器：{}", "Could not open the browser: {}", e))
}

#[tauri::command]
pub async fn get_setup_status(app: AppHandle) -> Result<SetupStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let tools = vec![probe_tool(&app, "ffmpeg"), probe_tool(&app, "ffprobe")];
        let permissions = permissions();
        let ready = tools.iter().all(|t| t.available) && permissions.iter().all(|p| p.granted);
        let audio = audio_support(&app, &tools);
        SetupStatus {
            platform: std::env::consts::OS.to_string(),
            tools,
            permissions,
            audio,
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
            _ => return Err(crate::tr!("未知权限: {id}", "Unknown permission: {id}")),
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
    fn counts_audio_input_devices_in_ffmpeg_listing() {
        let none = "[AVFoundation indev @ 0x1] AVFoundation video devices:\n[AVFoundation indev @ 0x1] [0] Capture screen 0\n[AVFoundation indev @ 0x1] AVFoundation audio devices:\n[in#0 @ 0x2] Error opening input: Input/output error";
        assert_eq!(count_avfoundation_audio_devices(none), 0);
        let two = "[AVFoundation indev @ 0x1] AVFoundation video devices:\n[AVFoundation indev @ 0x1] [0] FaceTime HD Camera\n[AVFoundation indev @ 0x1] [1] Capture screen 0\n[AVFoundation indev @ 0x1] AVFoundation audio devices:\n[AVFoundation indev @ 0x1] [0] MacBook Pro Microphone\n[AVFoundation indev @ 0x1] [1] USB Audio Device";
        assert_eq!(count_avfoundation_audio_devices(two), 2);
        assert_eq!(count_avfoundation_audio_devices("unrelated output"), 0);
    }

    #[test]
    fn missing_tool_reports_unavailable() {
        assert_eq!(tool_version(Path::new("/nonexistent/shibacast-ffmpeg")), None);
    }
}

#[cfg(all(test, target_os = "macos"))]
mod macos_audio_tests {
    use super::*;

    /// 在真实机器上打印检测结果：没接麦克风的台式机应报告 0 个音频输入设备。
    #[test]
    #[ignore = "requires ffmpeg/bin in the project"]
    fn macos_reports_whether_an_audio_input_exists() {
        let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
        let output = Command::new(root.join("ffmpeg/bin/ffmpeg")).args(["-hide_banner", "-f", "avfoundation", "-list_devices", "true", "-i", ""]).output().unwrap();
        let count = count_avfoundation_audio_devices(&String::from_utf8_lossy(&output.stderr));
        println!("audio input devices: {count}");
    }
}
