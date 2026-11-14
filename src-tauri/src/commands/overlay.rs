use crate::core::app_state::{get_app_state_from_handle, OverlayLayout};
use crate::services::overlay_service::OverlayService;
use tauri::AppHandle;

#[allow(dead_code)]
#[tauri::command]
pub async fn overlay_show(app: AppHandle) -> Result<(), String> {
    let state = get_app_state_from_handle(&app)?;
    let service = OverlayService::new(state, app);
    service.show().map_err(|e| e.to_string())
}

#[allow(dead_code)]
#[tauri::command]
pub async fn overlay_hide(app: AppHandle) -> Result<(), String> {
    let state = get_app_state_from_handle(&app)?;
    let service = OverlayService::new(state, app.clone());
    service.hide().map_err(|e| e.to_string())
}

#[allow(dead_code)]
#[tauri::command]
pub async fn overlay_set_locked(locked: bool, app: AppHandle) -> Result<(), String> {
    let state = get_app_state_from_handle(&app)?;
    let service = OverlayService::new(state, app);
    service.set_locked(locked).map_err(|e| e.to_string())
}

#[allow(dead_code)]
#[tauri::command]
pub async fn overlay_update_layout(layout: OverlayLayout, app: AppHandle) -> Result<(), String> {
    let state = get_app_state_from_handle(&app)?;
    let service = OverlayService::new(state, app);
    service.update_layout(layout).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn overlay_set_position(x: f64, y: f64, app: AppHandle) -> Result<(), String> {
    let state = get_app_state_from_handle(&app)?;
    let service = OverlayService::new(state, app);
    service.set_position(x, y).map_err(|e| e.to_string())
}

