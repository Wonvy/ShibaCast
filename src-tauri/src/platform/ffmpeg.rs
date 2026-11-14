//! 跨平台查找 FFmpeg / FFprobe 可执行文件。

use std::path::PathBuf;
use tauri::{AppHandle, Manager};

/// 平台对应的可执行文件名（Windows 带 .exe）。
pub fn executable_name(name: &str) -> String {
    if cfg!(windows) { format!("{name}.exe") } else { name.to_string() }
}

/// 候选根目录下的相对位置：项目/安装包自带的 FFmpeg 优先。
const RELATIVE_DIRS: [&str; 5] = ["ffmpeg/ffmpeg-8.0.1-essentials_build/bin", "ffmpeg/bin", "ffmpeg", "bin", ""];

/// macOS 从访达启动的应用不继承终端的 PATH，这里显式检查常见安装位置。
#[cfg(unix)]
const SYSTEM_DIRS: [&str; 4] = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/opt/local/bin"];
#[cfg(not(unix))]
const SYSTEM_DIRS: [&str; 0] = [];

fn search(roots: &[PathBuf], filename: &str) -> Option<PathBuf> {
    roots.iter()
        .flat_map(|root| RELATIVE_DIRS.iter().map(move |relative| root.join(relative).join(filename)))
        .chain(SYSTEM_DIRS.iter().map(|dir| PathBuf::from(dir).join(filename)))
        .find(|candidate| candidate.is_file())
}

/// 查找 `ffmpeg` 或 `ffprobe`。找不到时返回裸文件名，交给系统 PATH 解析。
pub fn find_tool(app: &AppHandle, name: &str) -> PathBuf {
    let filename = executable_name(name);
    let mut roots = Vec::new();
    if let Ok(current) = std::env::current_dir() {
        if let Some(parent) = current.parent() { roots.push(current.clone()); roots.push(parent.to_path_buf()); } else { roots.push(current); }
    }
    if let Ok(resource) = app.path().resource_dir() { roots.push(resource); }
    if let Ok(exe) = std::env::current_exe() { if let Some(parent) = exe.parent() { roots.push(parent.to_path_buf()); } }
    match search(&roots, &filename) {
        Some(path) => { log::debug!("找到 {name}: {}", path.display()); path }
        None => { log::warn!("未找到自带的 {name}，将使用系统 PATH 中的 {filename}"); PathBuf::from(filename) }
    }
}

/// 查找随应用附带的助手程序（例如 macOS 的系统声音采集助手）。找不到时返回 None。
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn find_helper(app: &AppHandle, name: &str) -> Option<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(current) = std::env::current_dir() {
        if let Some(parent) = current.parent() { roots.push(parent.to_path_buf()); }
        roots.push(current);
    }
    if let Ok(resource) = app.path().resource_dir() { roots.push(resource); }
    if let Ok(exe) = std::env::current_exe() { if let Some(parent) = exe.parent() { roots.push(parent.to_path_buf()); } }
    // 开发时在 src-tauri/helpers（由 build.rs 编译），安装包里在资源目录的 helpers 下
    roots.iter()
        .flat_map(|root| ["helpers", "src-tauri/helpers"].map(|dir| root.join(dir).join(name)))
        .find(|candidate| candidate.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_bundled_tool_in_known_layouts() {
        let root = std::env::temp_dir().join(format!("shibacast-ffmpeg-lookup-{}", std::process::id()));
        let bin = root.join("ffmpeg/bin");
        std::fs::create_dir_all(&bin).unwrap();
        let filename = executable_name("ffmpeg");
        std::fs::write(bin.join(&filename), b"").unwrap();
        assert_eq!(search(&[root.clone()], &filename), Some(bin.join(&filename)));
        std::fs::remove_dir_all(&root).unwrap();
    }
}
