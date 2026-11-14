//! 摄像头画中画：一个置顶的小窗口显示摄像头画面。它就在屏幕上，所以会被一起录进视频，
//! 位置由用户拖动决定。画面由窗口里的网页通过 getUserMedia 获取，这里只管窗口本身。
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

const LABEL: &str = "camera";
/// 当前窗口是按什么参数创建的（边长、是否圆形）。参数变了就重建窗口：透明与否只能在创建时决定。
static CURRENT: Mutex<Option<(u32, bool)>> = Mutex::new(None);

/// 显示摄像头窗口。`size` 是边长（逻辑像素），`circle` 为 true 时窗口透明、画面是圆形。
#[tauri::command]
pub async fn camera_window_show(app: AppHandle, size: u32, circle: bool) -> Result<(), String> {
    let size = size.clamp(120, 480);
    let mut current = CURRENT.lock().map_err(|e| e.to_string())?;
    let mut previous_position = None;
    if let Some(window) = app.get_webview_window(LABEL) {
        if *current == Some((size, circle)) {
            window.show().map_err(|e| e.to_string())?;
            return Ok(());
        }
        // 重建时保留用户拖到的位置
        previous_position = window.outer_position().ok();
        let _ = window.destroy();
    }
    let url = format!("camera.html?shape={}", if circle { "circle" } else { "square" });
    let window = tauri::WebviewWindowBuilder::new(&app, LABEL, tauri::WebviewUrl::App(url.into()))
        .title("ShibaCast")
        .inner_size(size as f64, size as f64)
        .decorations(false).resizable(false).maximizable(false).minimizable(false)
        .always_on_top(true).skip_taskbar(true).focused(false).visible(false)
        .transparent(circle).shadow(!circle)
        .build()
        .map_err(|e| crate::tr!("无法创建摄像头窗口：{}", "Could not create the camera window: {}", e))?;
    match previous_position {
        Some(position) => { let _ = window.set_position(position); }
        None => {
            // 默认放在主屏幕右下角
            if let (Ok(Some(monitor)), Ok(outer)) = (window.primary_monitor(), window.outer_size()) {
                let margin = (32.0 * monitor.scale_factor()) as i32;
                let x = monitor.position().x + monitor.size().width as i32 - outer.width as i32 - margin;
                let y = monitor.position().y + monitor.size().height as i32 - outer.height as i32 - margin * 3;
                let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
            }
        }
    }
    window.show().map_err(|e| e.to_string())?;
    *current = Some((size, circle));
    Ok(())
}

/// 关闭摄像头窗口（同时释放摄像头）。
#[tauri::command]
pub async fn camera_window_hide(app: AppHandle) -> Result<(), String> {
    if let Ok(mut current) = CURRENT.lock() { *current = None; }
    if let Some(window) = app.get_webview_window(LABEL) { window.destroy().map_err(|e| e.to_string())?; }
    Ok(())
}
