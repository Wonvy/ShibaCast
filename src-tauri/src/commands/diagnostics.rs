//! 诊断信息：把界面里的报错写进日志，并把“环境信息 + 最近的日志”导出成一个文本文件，
//! 方便用户反馈问题时一并发送。

use std::fmt::Write as _;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

/// 导出时每个日志文件最多保留的行数（取文件末尾）。
const LOG_TAIL_LINES: usize = 1500;

/// 界面（各个窗口的网页部分）把报错和关键信息写进后端日志。
#[tauri::command]
pub fn log_frontend(window: tauri::Window, level: String, message: String) {
    // 单条过长的内容截断，避免日志被撑爆
    let message: String = message.chars().take(4000).collect();
    let label = window.label();
    match level.as_str() {
        "error" => log::error!("[界面:{label}] {message}"),
        "warn" => log::warn!("[界面:{label}] {message}"),
        _ => log::info!("[界面:{label}] {message}"),
    }
}

fn log_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_log_dir().map_err(|e| e.to_string())
}

/// 在文件管理器里打开日志文件夹。
#[tauri::command]
pub fn open_log_folder(app: AppHandle) -> Result<(), String> {
    let dir = log_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    crate::commands::recording::open_folder(dir.to_string_lossy().into_owned())
}

/// 最近的日志文件（按修改时间从新到旧）。
fn recent_logs(dir: &PathBuf, count: usize) -> Vec<PathBuf> {
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = std::fs::read_dir(dir).into_iter().flatten().flatten()
        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "log"))
        .filter_map(|entry| Some((entry.metadata().ok()?.modified().ok()?, entry.path())))
        .collect();
    files.sort_by(|a, b| b.0.cmp(&a.0));
    files.into_iter().take(count).map(|(_, path)| path).collect()
}

fn tail(text: &str, lines: usize) -> String {
    let all: Vec<&str> = text.lines().collect();
    all[all.len().saturating_sub(lines)..].join("\n")
}

/// 操作系统版本的简短描述。
fn os_version() -> String {
    #[cfg(target_os = "macos")]
    let output = std::process::Command::new("sw_vers").arg("-productVersion").output();
    #[cfg(target_os = "windows")]
    let output = {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("cmd").args(["/C", "ver"]).creation_flags(0x08000000).output()
    };
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let output = std::process::Command::new("uname").arg("-r").output();
    output.ok().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).filter(|v| !v.is_empty()).unwrap_or_else(|| "未知".into())
}

fn build_report(app: &AppHandle, frontend: &str) -> String {
    let mut report = String::new();
    let package = app.package_info();
    let _ = writeln!(report, "ShibaCast 诊断信息 / diagnostics");
    let _ = writeln!(report, "生成时间: {}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S %z"));
    let _ = writeln!(report, "\n== 应用 ==");
    let _ = writeln!(report, "版本: {} ({})", package.version, if cfg!(debug_assertions) { "开发版" } else { "正式版" });
    let _ = writeln!(report, "系统: {} {} ({})", std::env::consts::OS, os_version(), std::env::consts::ARCH);
    let _ = writeln!(report, "Tauri: {}", tauri::VERSION);
    let _ = writeln!(report, "网页内核 (WebView): {}", tauri::webview_version().unwrap_or_else(|e| format!("读取失败: {e}")));
    let _ = writeln!(report, "后端报错语言: {}", if crate::core::i18n::is_english() { "English" } else { "中文" });
    if let Ok(exe) = std::env::current_exe() { let _ = writeln!(report, "程序位置: {}", exe.display()); }

    let _ = writeln!(report, "\n== 工具 ==");
    for name in ["ffmpeg", "ffprobe"] {
        let path = crate::platform::ffmpeg::find_tool(app, name);
        let found = std::process::Command::new(&path).arg("-version").output().ok()
            .and_then(|o| String::from_utf8_lossy(&o.stdout).lines().next().map(str::to_string));
        let _ = writeln!(report, "{name}: {} -> {}", path.display(), found.unwrap_or_else(|| "无法运行".into()));
    }

    let _ = writeln!(report, "\n== 显示器 ==");
    match crate::platform::screen::create_screen_detector().get_screens() {
        Ok(screens) => for screen in screens {
            let _ = writeln!(report, "#{} {} 位置({}, {}) 尺寸 {}x{}{}", screen.id, screen.name, screen.x, screen.y, screen.width, screen.height, if screen.is_primary { " 主屏" } else { "" });
        },
        Err(error) => { let _ = writeln!(report, "读取失败: {error}"); }
    }

    // 各个窗口当前的状态：透明覆盖窗口显示不正常时，这里能看出它的位置、大小和是否可见
    let _ = writeln!(report, "\n== 窗口 ==");
    let mut windows: Vec<_> = app.webview_windows().into_iter().collect();
    windows.sort_by(|a, b| a.0.cmp(&b.0));
    for (label, window) in windows {
        let position = window.outer_position().map(|p| format!("({}, {})", p.x, p.y)).unwrap_or_else(|_| "?".into());
        let size = window.outer_size().map(|s| format!("{}x{}", s.width, s.height)).unwrap_or_else(|_| "?".into());
        let _ = writeln!(report, "{label}: 可见={} 位置={position} 尺寸={size} 缩放={} 最小化={} 置顶={} 有边框={}",
            window.is_visible().map(|v| v.to_string()).unwrap_or_else(|_| "?".into()),
            window.scale_factor().map(|v| v.to_string()).unwrap_or_else(|_| "?".into()),
            window.is_minimized().map(|v| v.to_string()).unwrap_or_else(|_| "?".into()),
            window.is_always_on_top().map(|v| v.to_string()).unwrap_or_else(|_| "?".into()),
            window.is_decorated().map(|v| v.to_string()).unwrap_or_else(|_| "?".into()));
    }

    let _ = writeln!(report, "\n== 界面 ==\n{}", frontend.trim());

    let _ = writeln!(report, "\n== 日志 ==");
    match log_dir(app) {
        Ok(dir) => {
            let _ = writeln!(report, "日志文件夹: {}", dir.display());
            for path in recent_logs(&dir, 2) {
                let _ = writeln!(report, "\n--- {}（最后 {LOG_TAIL_LINES} 行）---", path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
                match std::fs::read(&path) {
                    Ok(bytes) => { let _ = writeln!(report, "{}", tail(&String::from_utf8_lossy(&bytes), LOG_TAIL_LINES)); }
                    Err(error) => { let _ = writeln!(report, "读取失败: {error}"); }
                }
            }
        }
        Err(error) => { let _ = writeln!(report, "找不到日志文件夹: {error}"); }
    }
    report
}

/// 把诊断信息写到用户在“另存为”对话框里选定的位置。`frontend` 是界面自己收集的信息（语言、主题等）。
#[tauri::command]
pub async fn export_diagnostics(app: AppHandle, path: String, frontend: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        log::info!("导出诊断信息到 {path}");
        std::fs::write(&path, build_report(&app, &frontend)).map_err(|e| format!("{path}: {e}"))?;
        Ok(path)
    }).await.map_err(|e| e.to_string())?
}

/// 不经过界面直接导出：写到桌面（找不到桌面时写到日志文件夹），返回文件路径。
/// 用于托盘菜单和命令行参数 —— 界面显示不正常、进不了设置页时也能导出。
pub fn export_to_desktop(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().desktop_dir().or_else(|_| app.path().app_log_dir()).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let path = folder.join(format!("shibacast-diagnostics-{}.txt", chrono::Local::now().format("%Y%m%d-%H%M%S")));
    std::fs::write(&path, build_report(app, "(从托盘或命令行导出，没有界面信息)")).map_err(|e| format!("{}: {e}", path.display()))?;
    log::info!("诊断信息已导出到 {}", path.display());
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tail_keeps_the_last_lines_only() {
        assert_eq!(tail("a\nb\nc\nd", 2), "c\nd");
        assert_eq!(tail("a\nb", 5), "a\nb");
        assert_eq!(tail("", 3), "");
    }

    #[test]
    fn recent_logs_are_sorted_newest_first_and_ignore_other_files() {
        let dir = std::env::temp_dir().join(format!("shibacast-diagnostics-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("shibacast_old.log"), "old").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(30));
        std::fs::write(dir.join("shibacast_new.log"), "new").unwrap();
        std::fs::write(dir.join("notes.txt"), "ignored").unwrap();
        let logs = recent_logs(&dir, 2);
        assert_eq!(logs.iter().map(|p| p.file_name().unwrap().to_string_lossy().into_owned()).collect::<Vec<_>>(), ["shibacast_new.log", "shibacast_old.log"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
