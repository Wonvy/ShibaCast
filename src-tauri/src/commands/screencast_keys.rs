use tauri::{AppHandle, Emitter, Manager};
use crate::platform::mouse_hook::{MouseButton, MouseEvent, MouseEventType};

#[tauri::command]
pub async fn screencast_keys_show(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("screencast-keys") {
        // 鼠标面板窗口：默认不穿透，便于拖拽/右键
        window
            .set_ignore_cursor_events(false)
            .map_err(|e| e.to_string())?;
        window.show().map_err(|e| e.to_string())?;
        
        // 开发模式下自动打开开发者工具
        // 注意：Tauri 2.0 中 open_devtools() 方法可能已移除
        // 如需调试，请通过其他方式打开开发者工具
        #[cfg(debug_assertions)]
        {
            // window.open_devtools(); // Tauri 2.0 中可能不再支持
            log::debug!("Devtools should be opened manually in dev mode");
        }
        
        Ok(())
    } else {
        Err("screencast-keys window not found".to_string())
    }
}

#[tauri::command]
pub async fn screencast_keys_hide(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("screencast-keys") {
        window.hide().map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err("screencast-keys window not found".to_string())
    }
}

#[tauri::command]
pub async fn screencast_keys_set_click_through(ignore: bool, app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("screencast-keys") {
        window
            .set_ignore_cursor_events(ignore)
            .map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err("screencast-keys window not found".to_string())
    }
}

#[tauri::command]
pub async fn screencast_keys_set_position(x: f64, y: f64, app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("screencast-keys") {
        window
            .set_position(tauri::Position::Physical(tauri::PhysicalPosition {
                x: x as i32,
                y: y as i32,
            }))
            .map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err("screencast-keys window not found".to_string())
    }
}

/// 调试：向前端注入一个 mouse-event，用来验证“事件 -> UI”链路是否正常。
/// - kind: "click" | "right_click" | "wheel"
#[tauri::command]
pub async fn screencast_keys_debug_emit_mouse_event(kind: String, app: AppHandle) -> Result<(), String> {
    let kind = kind.to_lowercase();
    let (event_type, button, delta) = match kind.as_str() {
        "click" | "left" | "left_click" => (MouseEventType::Click, Some(MouseButton::Left), None),
        "right_click" | "right" => (MouseEventType::RightClick, Some(MouseButton::Right), None),
        "wheel" | "scroll" => (MouseEventType::Wheel, None, Some(120)),
        other => return Err(format!("Unsupported kind: {}", other)),
    };

    let event = MouseEvent {
        cursor_image: None,
        event_type,
        x: 0,
        y: 0,
        timestamp: 0,
        button,
        delta,
        cursor_state: None, // 调试事件不需要指针状态
    };

    if let Some(window) = app.get_webview_window("screencast-keys") {
        window.emit("mouse-event", event).map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err("screencast-keys window not found".to_string())
    }
}

/// 切换 screencast-keys 窗口的开发者工具（F12 功能）
/// 注意：Tauri 2.0 中 open_devtools() 方法可能已移除
#[tauri::command]
pub async fn screencast_keys_toggle_devtools(app: AppHandle) -> Result<(), String> {
    if let Some(_window) = app.get_webview_window("screencast-keys") {
        // window.open_devtools(); // Tauri 2.0 中可能不再支持
        // 如需打开开发者工具，请通过其他方式（如配置文件或 WebView2 API）
        log::warn!("open_devtools() is not available in Tauri 2.0, please use alternative method");
        Ok(())
    } else {
        Err("screencast-keys window not found".to_string())
    }
}


