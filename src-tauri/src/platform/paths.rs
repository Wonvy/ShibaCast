//! 把界面传来的文件夹路径（可能是相对路径，例如默认的 “recordings”）解析成实际位置。

use std::path::{Path, PathBuf};

/// 开发模式下的基准目录：当前工作目录（在 `src-tauri` 里运行时取上一级）。
fn project_dir() -> PathBuf {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    if cwd.ends_with("src-tauri") { cwd.parent().unwrap_or(&cwd).to_path_buf() } else { cwd }
}

/// 用户的视频文件夹里属于本软件的目录：`~/Movies/ShibaCast`（macOS）或 `视频\ShibaCast`（其它系统）。
fn user_media_dir(home: &Path) -> PathBuf {
    let folder = if cfg!(target_os = "macos") { "Movies" } else { "Videos" };
    home.join(folder).join("ShibaCast")
}

fn home_dir() -> Option<PathBuf> {
    let key = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os(key).filter(|value| !value.is_empty()).map(PathBuf::from)
}

fn has_entries(dir: &Path) -> bool { std::fs::read_dir(dir).map(|mut entries| entries.next().is_some()).unwrap_or(false) }

/// 相对路径（例如默认的 “recordings”）放在哪里。
///
/// - 开发模式：项目目录，与原有行为一致。
/// - 正式安装包：用户的视频文件夹。安装目录（如 `C:\Program Files`）通常不可写，
///   从访达启动时工作目录则是不可写的 `/`。
/// - Windows 旧版本把录像放在安装目录里：那里已经有文件时继续沿用，免得升级后视频库变空。
fn resolve_relative(path: &Path, debug: bool, home: Option<PathBuf>, legacy_bases: &[PathBuf]) -> PathBuf {
    if debug { return project_dir().join(path); }
    if let Some(existing) = legacy_bases.iter().map(|base| base.join(path)).find(|dir| has_entries(dir)) { return existing; }
    match home {
        Some(home) => user_media_dir(&home).join(path),
        None => project_dir().join(path),
    }
}

/// 软件自己的数据目录（按键记录等不需要用户直接打开的文件）。
/// 开发模式下放在项目目录里；安装版放在系统给每个用户的应用数据位置。
pub fn app_data_dir() -> PathBuf {
    const ID: &str = "com.shibacast.app";
    if cfg!(debug_assertions) { return project_dir(); }
    let base = if cfg!(target_os = "macos") {
        home_dir().map(|home| home.join("Library").join("Application Support"))
    } else if cfg!(windows) {
        std::env::var_os("LOCALAPPDATA").filter(|value| !value.is_empty()).map(PathBuf::from)
    } else {
        std::env::var_os("XDG_DATA_HOME").filter(|value| !value.is_empty()).map(PathBuf::from).or_else(|| home_dir().map(|home| home.join(".local").join("share")))
    };
    base.unwrap_or_else(std::env::temp_dir).join(ID)
}

/// 绝对路径原样返回；相对路径按 [`resolve_relative`] 的规则解析。
pub fn resolve_user_path(path: impl AsRef<Path>) -> PathBuf {
    let path = path.as_ref();
    if path.is_absolute() { return path.to_path_buf(); }
    let mut legacy = Vec::new();
    if cfg!(windows) {
        legacy.push(project_dir());
        if let Some(dir) = std::env::current_exe().ok().and_then(|exe| exe.parent().map(Path::to_path_buf)) { legacy.push(dir); }
    }
    resolve_relative(path, cfg!(debug_assertions), home_dir(), &legacy)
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
        let home = std::env::temp_dir().join(format!("shibacast-home-{}", std::process::id()));
        let resolved = resolve_relative(Path::new("recordings"), false, Some(home.clone()), &[]);
        assert_eq!(resolved, user_media_dir(&home).join("recordings"));
    }

    #[test]
    fn an_existing_legacy_folder_with_recordings_is_kept() {
        let root = std::env::temp_dir().join(format!("shibacast-legacy-{}", std::process::id()));
        let legacy = root.join("install");
        let home = root.join("home");
        std::fs::create_dir_all(legacy.join("recordings")).unwrap();
        // 空的旧文件夹不算：改用用户的视频文件夹
        assert_eq!(resolve_relative(Path::new("recordings"), false, Some(home.clone()), &[legacy.clone()]), user_media_dir(&home).join("recordings"));
        std::fs::write(legacy.join("recordings").join("a.mp4"), b"x").unwrap();
        assert_eq!(resolve_relative(Path::new("recordings"), false, Some(home), &[legacy.clone()]), legacy.join("recordings"));
        let _ = std::fs::remove_dir_all(&root);
    }
}
