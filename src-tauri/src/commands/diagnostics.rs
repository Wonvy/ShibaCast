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
    output.ok().map(|o| clean_os_version(String::from_utf8_lossy(&o.stdout).trim())).filter(|v| !v.is_empty()).unwrap_or_else(|| "未知".into())
}

/// 中文 Windows 的 `ver` 输出不是 UTF-8，里面的“版本”两个字会变成乱码：只留方括号里最后那段版本号。
fn clean_os_version(raw: &str) -> String {
    if !raw.contains('\u{FFFD}') { return raw.to_string(); }
    let inside = raw.rsplit('[').next().unwrap_or(raw).trim_end_matches(']');
    let version = inside.split_whitespace().last().unwrap_or("").trim();
    if version.chars().next().is_some_and(|c| c.is_ascii_digit()) { format!("Windows {version}") } else { raw.replace('\u{FFFD}', "") }
}

/// 不弹出命令行窗口地运行一个系统命令，返回它的输出。
fn run_hidden(program: &str, args: &[&str]) -> Option<String> {
    let mut command = std::process::Command::new(program);
    command.args(args);
    #[cfg(target_os = "windows")]
    { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
    let output = command.output().ok()?;
    Some(String::from_utf8_lossy(&output.stdout).into_owned())
}

/// 正在运行的远程控制软件。透明窗口显示不正常（白屏、黑块）常常和它们抓屏的方式有关。
fn remote_tools(process_list: &str) -> Vec<&'static str> {
    const TOOLS: [(&str, &str); 9] = [("rustdesk", "RustDesk"), ("todesk", "ToDesk"), ("sunlogin", "向日葵"), ("anydesk", "AnyDesk"), ("teamviewer", "TeamViewer"),
        ("parsec", "Parsec"), ("rdpclip", "Windows 远程桌面"), ("screensharingd", "macOS 屏幕共享"), ("vncserver", "VNC")];
    let list = process_list.to_lowercase();
    TOOLS.iter().filter(|(needle, _)| list.contains(needle)).map(|(_, name)| *name).collect()
}

/// `reg query` 输出里某一项的数值（形如 `EnableTransparency    REG_DWORD    0x1`）。
fn registry_dword(output: &str, name: &str) -> Option<u32> {
    let line = output.lines().find(|line| line.trim_start().starts_with(name))?;
    u32::from_str_radix(line.split_whitespace().last()?.trim_start_matches("0x"), 16).ok()
}

/// 显卡、远程控制、系统视觉效果：都是透明窗口显示问题的常见原因。
fn environment_lines() -> Vec<String> {
    let mut lines = Vec::new();
    #[cfg(target_os = "windows")]
    {
        let gpu = run_hidden("powershell", &["-NoProfile", "-NonInteractive", "-Command",
            "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name + ' | 驱动 ' + $_.DriverVersion + ' | ' + $_.CurrentHorizontalResolution + 'x' + $_.CurrentVerticalResolution + ' @' + $_.CurrentRefreshRate + 'Hz' }"]);
        match gpu.as_deref().map(str::trim).filter(|text| !text.is_empty()) {
            Some(text) => for line in text.lines() { lines.push(format!("显卡: {}", line.trim())); },
            None => lines.push("显卡: 读取失败".into()),
        }
        let session = std::env::var("SESSIONNAME").unwrap_or_default();
        lines.push(format!("会话: {}{}", if session.is_empty() { "未知" } else { session.as_str() }, if session.to_uppercase().starts_with("RDP") { "（远程桌面会话）" } else { "" }));
        let tools = remote_tools(&run_hidden("tasklist", &["/FO", "CSV", "/NH"]).unwrap_or_default());
        lines.push(format!("远程控制软件: {}", if tools.is_empty() { "没有发现".to_string() } else { tools.join("、") }));
        let personalize = run_hidden("reg", &["query", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"]).unwrap_or_default();
        let on_off = |value: Option<u32>| match value { Some(0) => "关", Some(_) => "开", None => "未知" };
        lines.push(format!("透明效果: {} · 应用浅色模式: {}", on_off(registry_dword(&personalize, "EnableTransparency")), on_off(registry_dword(&personalize, "AppsUseLightTheme"))));
    }
    #[cfg(target_os = "macos")]
    {
        let displays = run_hidden("system_profiler", &["SPDisplaysDataType"]).unwrap_or_default();
        let wanted = ["Chipset Model", "Metal", "Resolution", "UI Looks like", "Mirror"];
        let found: Vec<String> = displays.lines().map(str::trim).filter(|line| wanted.iter().any(|key| line.starts_with(key))).map(str::to_string).collect();
        lines.push(format!("显卡和显示: {}", if found.is_empty() { "读取失败".to_string() } else { found.join(" · ") }));
        let tools = remote_tools(&run_hidden("ps", &["-axco", "command"]).unwrap_or_default());
        lines.push(format!("远程控制软件: {}", if tools.is_empty() { "没有发现".to_string() } else { tools.join("、") }));
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    { let _ = (run_hidden, remote_tools, registry_dword); }
    #[cfg(target_os = "macos")]
    { let _ = registry_dword; }
    lines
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

    let _ = writeln!(report, "\n== 显卡和远程控制 ==");
    for line in environment_lines() { let _ = writeln!(report, "{line}"); }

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
    fn environment_details_are_read_from_command_output() {
        // 中文 Windows 的 ver 输出：乱码部分去掉，只留版本号
        assert_eq!(clean_os_version("Microsoft Windows [\u{FFFD}汾 10.0.19045.4046]"), "Windows 10.0.19045.4046");
        assert_eq!(clean_os_version("Microsoft Windows [Version 10.0.22631.4460]"), "Microsoft Windows [Version 10.0.22631.4460]");
        assert_eq!(clean_os_version("15.6"), "15.6");
        let tasks = "\"explorer.exe\",\"1234\",\"Console\",\"1\",\"90,000 K\"\n\"RustDesk.exe\",\"88\",\"Console\",\"1\",\"50,000 K\"\n\"rdpclip.exe\",\"90\",\"RDP-Tcp#0\",\"2\",\"9,000 K\"";
        assert_eq!(remote_tools(tasks), ["RustDesk", "Windows 远程桌面"]);
        assert!(remote_tools("explorer.exe\nchrome.exe").is_empty());
        let registry = "HKEY_CURRENT_USER\\Software\\...\\Personalize\n    AppsUseLightTheme    REG_DWORD    0x0\n    EnableTransparency    REG_DWORD    0x1\n";
        assert_eq!(registry_dword(registry, "EnableTransparency"), Some(1));
        assert_eq!(registry_dword(registry, "AppsUseLightTheme"), Some(0));
        assert_eq!(registry_dword(registry, "Missing"), None);
        // 在这台电脑上真的跑一遍：每一行都有内容
        assert!(environment_lines().iter().all(|line| line.contains(": ")));
    }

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
