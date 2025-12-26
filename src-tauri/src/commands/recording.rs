use crate::services::recording_service::{RecordingMode, RecordingRect, RecordingService, WindowInfo};
use crate::core::app_state::get_app_state;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Debug, Serialize, Deserialize)]
pub struct StartRecordingRequest {
    pub mode: String, // "fullscreen" | "region" | "window"
    pub rect: Option<RecordingRect>,
    pub window_id: Option<String>,
    pub output_path: String,
}

#[tauri::command]
pub fn start_recording(request: StartRecordingRequest, app: AppHandle) -> Result<(), String> {
    let app_state = get_app_state();
    let service = RecordingService::new(app_state, app);
    
    let mode = match request.mode.as_str() {
        "fullscreen" => RecordingMode::FullScreen,
        "region" => {
            if let Some(rect) = request.rect {
                RecordingMode::Region(rect)
            } else {
                return Err("Region mode requires rect".to_string());
            }
        }
        "window" => {
            if let Some(window_id) = request.window_id {
                RecordingMode::Window(window_id)
            } else {
                return Err("Window mode requires window_id".to_string());
            }
        }
        _ => return Err("Invalid recording mode".to_string()),
    };
    
    service.start_recording(mode, &request.output_path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn stop_recording(app: AppHandle) -> Result<(), String> {
    let app_state = get_app_state();
    let service = RecordingService::new(app_state, app);
    service.stop_recording()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_windows(app: AppHandle) -> Result<Vec<WindowInfo>, String> {
    let app_state = get_app_state();
    let service = RecordingService::new(app_state, app);
    service.get_windows()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn show_region_selector(app: AppHandle) -> Result<(), String> {
    // 如果窗口不存在，返回错误（窗口应该在配置中定义）
    // 注意：窗口可能在 setup 完成前就存在，但此时 AppState 可能还未初始化
    let window = app.get_webview_window("region-selector")
        .ok_or_else(|| "Region selector window not found".to_string())?;
    
    // 设置为全屏并显示
    window.set_fullscreen(true)
        .map_err(|e| e.to_string())?;
    window.show()
        .map_err(|e| e.to_string())?;
    window.set_focus()
        .map_err(|e| e.to_string())?;
    
    Ok(())
}

#[tauri::command]
pub fn close_region_selector(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("region-selector") {
        window.hide()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn cancel_region_selection(app: AppHandle) -> Result<(), String> {
    // 发送取消事件到主窗口
    if let Some(main_window) = app.get_webview_window("main") {
        main_window.emit("region-selection-cancelled", ())
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegionSelectedEvent {
    pub rect: RecordingRect,
}

#[tauri::command]
pub fn region_selected(rect: RecordingRect, app: AppHandle) -> Result<(), String> {
    // 发送选择结果到主窗口
    if let Some(main_window) = app.get_webview_window("main") {
        main_window.emit("region-selected", RegionSelectedEvent { rect })
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

