//! 把界面传来的文件夹路径（可能是相对路径，例如默认的 “recordings”）解析成实际位置。

use std::path::{Path, PathBuf};

/// 相对路径的基准目录。
///
/// - Windows 和开发模式：当前工作目录（在 `src-tauri` 里运行时取上一级），与原有行为一致。
/// - 其它系统的正式安装包：从访达/桌面启动时工作目录是不可写的 `/`，改用 `~/Movies/ShibaCast`。
fn relative_base() -> PathBuf {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let project = if cwd.ends_with("src-tauri") { cwd.parent().unwrap_or(&cwd).to_path_buf() } else { cwd };
    if cfg!(any(windows, debug_assertions)) { return project; }
    match std::env::var_os("HOME") {
        Some(home) => user_media_dir(Path::new(&home)),
        None => project,
    }
}

fn user_media_dir(home: &Path) -> PathBuf {
    let folder = if cfg!(target_os = "macos") { "Movies" } else { "Videos" };
    home.join(folder).join("ShibaCast")
}

/// 绝对路径原样返回；相对路径接到基准目录后面。
pub fn resolve_user_path(path: impl AsRef<Path>) -> PathBuf {
    let path = path.as_ref();
    if path.is_absolute() { path.to_path_buf() } else { relative_base().join(path) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn absolute_paths_are_kept_and_relative_paths_get_a_base() {
        let absolute = std::env::temp_dir().join("shibacast-abs");
        assert_eq!(resolve_user_path(&absolute), absolute);
        let resolved = resolve_user_path("recordings");
        assert!(resolved.is_absolute() && resolved.ends_with("recordings"));
        // 测试在 src-tauri 里运行：开发模式下落在项目根目录，而不是 src-tauri 里。
        assert!(!resolved.parent().unwrap().ends_with("src-tauri"));
    }

    #[test]
    fn installed_builds_use_the_user_media_folder() {
        let dir = user_media_dir(Path::new("/Users/someone"));
        assert!(dir.ends_with("ShibaCast"));
        assert!(dir.starts_with("/Users/someone"));
    }
}
