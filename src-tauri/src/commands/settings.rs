use crate::core::app_state::{AppSettings, get_app_state};

#[tauri::command]
pub fn get_settings() -> Result<AppSettings, String> {
    let state = get_app_state();
    let settings = state.settings.read().unwrap();
    Ok(settings.clone())
}

#[tauri::command]
pub fn update_settings(patch: AppSettings) -> Result<(), String> {
    let state = get_app_state();
    *state.settings.write().unwrap() = patch;
    Ok(())
}

