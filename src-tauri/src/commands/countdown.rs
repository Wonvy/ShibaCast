//! 开始录制前的倒计时浮层：屏幕中央一个置顶、鼠标可穿透的小窗口，只显示剩余秒数。
//! 主窗口隐藏、用快捷键开始录制时，用户只能靠它知道录制即将开始。开始录制前会先把它隐藏，不会被录进去。
use tauri::{AppHandle, Emitter, Manager};

const LABEL: &str = "countdown";
const SIZE: f64 = 200.0;

/// 显示剩余秒数（每秒调用一次）。
#[tauri::command]
pub async fn countdown_window_show(app: AppHandle, seconds: u32) -> Result<(), String> {
    let window = match app.get_webview_window(LABEL) {
        Some(window) => { let _ = app.emit_to(LABEL, "countdown-tick", seconds); window }
        None => {
            let window = tauri::WebviewWindowBuilder::new(&app, LABEL, tauri::WebviewUrl::App(format!("countdown.html?n={seconds}").into()))
                .title("ShibaCast")
                .inner_size(SIZE, SIZE)
                .decorations(false).resizable(false).maximizable(false).minimizable(false)
                .always_on_top(true).skip_taskbar(true).focused(false).visible(false)
                .transparent(true).shadow(false)
                .build()
                .map_err(|e| e.to_string())?;
            let _ = window.set_ignore_cursor_events(true);
            window
        }
    };
    // 每次都重新居中：显示器配置可能在两次录制之间变过
    if let (Ok(Some(monitor)), Ok(outer)) = (window.primary_monitor(), window.outer_size()) {
        let x = monitor.position().x + (monitor.size().width as i32 - outer.width as i32) / 2;
        let y = monitor.position().y + (monitor.size().height as i32 - outer.height as i32) / 2;
        let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
    }
    window.show().map_err(|e| e.to_string())
}

/// 倒数结束或被取消：隐藏浮层。
#[tauri::command]
pub async fn countdown_window_hide(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(LABEL) { window.hide().map_err(|e| e.to_string())?; }
    Ok(())
}
