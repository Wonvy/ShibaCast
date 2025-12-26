use crate::core::app_state::{AppSettings, get_app_state_from_handle};
use tauri::AppHandle;

#[tauri::command]
pub fn get_settings(app: AppHandle) -> Result<AppSettings, String> {
    let state = get_app_state_from_handle(&app)?;
    let settings = state.settings.read().unwrap();
    Ok(settings.clone())
}

#[tauri::command]
pub fn update_settings(patch: AppSettings, app: AppHandle) -> Result<(), String> {
    let state = get_app_state_from_handle(&app)?;
    *state.settings.write().unwrap() = patch;
    Ok(())
}

