//! 编辑器的素材来源：系统自带的壁纸、系统指针的高清图、内置音乐生成后的文件。

use crate::platform::mouse_hook::{CursorSnapshot, CursorState};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::Manager;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Wallpaper {
    pub path: String,
    pub name: String,
    /// 是不是现在正在用的桌面壁纸
    pub current: bool,
}

/// 最多列出这么多张，避免壁纸文件夹特别大时界面卡住
const MAX_WALLPAPERS: usize = 200;

fn is_image(path: &Path) -> bool {
    let extension = path.extension().and_then(|value| value.to_str()).unwrap_or_default().to_ascii_lowercase();
    matches!(extension.as_str(), "jpg" | "jpeg" | "png" | "webp" | "bmp") || (cfg!(target_os = "macos") && extension == "heic")
}

fn collect_images(dir: &Path, depth: usize, found: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = entries.flatten().map(|entry| entry.path()).collect();
    entries.sort();
    for path in entries {
        if found.len() >= MAX_WALLPAPERS { return; }
        // 以点开头的是隐藏文件夹（macOS 在里面放缩略图）
        let hidden = path.file_name().and_then(|name| name.to_str()).is_some_and(|name| name.starts_with('.'));
        if hidden { continue; }
        if path.is_dir() { if depth > 0 { collect_images(&path, depth - 1, found); } }
        else if is_image(&path) { found.push(path); }
    }
}

fn wallpaper_dirs() -> Vec<PathBuf> {
    if cfg!(windows) {
        let windows = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("C:\\Windows"));
        vec![windows.join("Web").join("Wallpaper"), windows.join("Web").join("Screen")]
    } else if cfg!(target_os = "macos") {
        vec![PathBuf::from("/System/Library/Desktop Pictures"), PathBuf::from("/Library/Desktop Pictures")]
    } else {
        vec![PathBuf::from("/usr/share/backgrounds")]
    }
}

#[cfg(windows)]
fn current_wallpaper() -> Option<PathBuf> {
    use windows::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETDESKWALLPAPER, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS};
    let mut buffer = [0u16; 1024];
    unsafe { SystemParametersInfoW(SPI_GETDESKWALLPAPER, buffer.len() as u32, Some(buffer.as_mut_ptr().cast()), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0)) }.ok()?;
    let length = buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len());
    Some(PathBuf::from(String::from_utf16_lossy(&buffer[..length])))
}
#[cfg(not(windows))]
fn current_wallpaper() -> Option<PathBuf> { None }

/// 正在用的壁纸排第一，后面是文件夹里的；同一张只出现一次。
fn wallpaper_list(current: Option<PathBuf>, dirs: &[PathBuf]) -> Vec<Wallpaper> {
    // 系统把幻灯片、聚焦壁纸转存成一个没有扩展名、随时会被覆盖的文件，工程不能引用它
    let current = current.filter(|path| path.is_file() && is_image(path));
    let mut found = Vec::new();
    for dir in dirs { collect_images(dir, 3, &mut found); }
    let entry = |path: &Path, current: bool| Wallpaper {
        path: path.to_string_lossy().to_string(),
        name: path.file_stem().map(|name| name.to_string_lossy().to_string()).unwrap_or_default(),
        current,
    };
    current.iter().map(|path| entry(path, true))
        .chain(found.iter().filter(|path| Some(*path) != current.as_ref()).map(|path| entry(path, false)))
        .collect()
}

#[tauri::command]
pub async fn list_system_wallpapers() -> Result<Vec<Wallpaper>, String> {
    tauri::async_runtime::spawn_blocking(|| wallpaper_list(current_wallpaper(), &wallpaper_dirs())).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_sharp_cursor(cursor_state: CursorState) -> Result<Option<CursorSnapshot>, String> {
    tauri::async_runtime::spawn_blocking(move || crate::services::recording_service::cursor_capture::sharp_cursor(&cursor_state)).await.map_err(|e| e.to_string())
}

/// 内置音乐的编号只由小写字母、数字和短横线组成，不能拿来拼出别的路径。
fn music_file(dir: &Path, id: &str) -> Result<PathBuf, String> {
    let valid = !id.is_empty() && id.len() <= 64 && id.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-');
    if !valid { return Err(crate::tr!("音乐编号无效", "The music id is invalid").into()); }
    Ok(dir.join(format!("{id}.wav")))
}

fn music_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("music"))
}

fn write_music(dir: &Path, id: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let path = music_file(dir, id)?;
    if bytes.len() < 44 || &bytes[..4] != b"RIFF" || &bytes[8..12] != b"WAVE" { return Err(crate::tr!("音乐数据的格式不正确", "The music data has the wrong format").into()); }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    // 先写临时文件再改名：中途退出不会留下半截的音乐
    let temporary = path.with_extension("tmp");
    std::fs::write(&temporary, bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&temporary, &path).map_err(|e| e.to_string())?;
    Ok(path)
}

/// 内置音乐生成过就返回文件路径，没有就返回 None。
#[tauri::command]
pub async fn library_music_path(id: String, app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = music_file(&music_dir(&app)?, &id)?;
    Ok(path.is_file().then(|| path.to_string_lossy().to_string()))
}

/// 保存一首生成好的内置音乐。内容是 WAV 的原始字节，编号在请求头 x-music-id 里。
#[tauri::command]
pub async fn save_library_music(request: tauri::ipc::Request<'_>, app: tauri::AppHandle) -> Result<String, String> {
    let id = request.headers().get("x-music-id").and_then(|value| value.to_str().ok()).unwrap_or_default().to_string();
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        // 网页内核退回到消息通道时，字节会变成一个数字数组
        tauri::ipc::InvokeBody::Json(value) => serde_json::from_value::<Vec<u8>>(value.clone()).map_err(|e| e.to_string())?,
    };
    let dir = music_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || write_music(&dir, &id, &bytes)).await.map_err(|e| e.to_string())?
        .map(|path| path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("shibacast-library-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn wallpapers_come_from_nested_folders_with_the_current_one_first() {
        let dir = temp_dir("wallpapers");
        std::fs::create_dir_all(dir.join("ThemeA")).unwrap();
        std::fs::create_dir_all(dir.join(".thumbnails")).unwrap();
        for file in ["img0.jpg", "ThemeA/img20.PNG", "ThemeA/readme.txt", ".thumbnails/small.jpg", "Transcoded"] { std::fs::write(dir.join(file), b"x").unwrap(); }
        let names = |list: Vec<Wallpaper>| list.into_iter().map(|w| (w.name, w.current)).collect::<Vec<_>>();
        let dirs = [dir.clone(), dir.join("missing")];
        assert_eq!(names(wallpaper_list(None, &dirs)), [("img20".into(), false), ("img0".into(), false)]);
        assert_eq!(names(wallpaper_list(Some(dir.join("img0.jpg")), &dirs)), [("img0".into(), true), ("img20".into(), false)]);
        // 没有扩展名的转存文件、已经删除的壁纸都不列出来
        for unusable in ["Transcoded", "gone.jpg"] { assert_eq!(wallpaper_list(Some(dir.join(unusable)), &dirs).len(), 2); }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn generated_music_is_saved_under_its_id_only() {
        let dir = temp_dir("music");
        let mut wav = b"RIFF\0\0\0\0WAVE".to_vec();
        wav.resize(64, 0);
        let path = write_music(&dir, "lofi-rain-v1", &wav).unwrap();
        assert_eq!(path, dir.join("lofi-rain-v1.wav"));
        assert_eq!(std::fs::read(&path).unwrap(), wav);
        for id in ["", "../evil", "a/b", "C:\\x", "UPPER", "a.b"] { assert!(write_music(&dir, id, &wav).is_err(), "{id}"); }
        assert!(write_music(&dir, "not-a-wav", b"hello").is_err());
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
