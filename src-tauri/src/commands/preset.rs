use crate::core::app_state::get_app_state;
use crate::core::preset::loader::Preset;
use crate::core::preset::matcher::PresetMatcher;
use crate::services::session_service::SessionService;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::State;

pub struct PresetState {
    pub session_service: Arc<Mutex<SessionService>>,
}

#[tauri::command]
pub fn list_presets() -> Result<Vec<Preset>, String> {
    crate::core::preset::loader::list_presets()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_preset(file_path: String) -> Result<Preset, String> {
    let path = PathBuf::from(file_path);
    Preset::load_from_file(&path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_active_preset(
    preset_id: Option<String>,
    preset_state: State<'_, PresetState>,
) -> Result<(), String> {
    let app_state = get_app_state();
    let presets = crate::core::preset::loader::list_presets()
        .map_err(|e| e.to_string())?;
    
    let mut matcher = PresetMatcher::new(presets);
    matcher.set_active_preset(preset_id.as_deref());
    
    if let Ok(session_service) = preset_state.session_service.lock() {
        session_service.set_preset_matcher(matcher);
    }
    
    *app_state.current_preset.write().unwrap() = preset_id.and_then(|id| {
        crate::core::preset::loader::list_presets()
            .ok()?
            .into_iter()
            .find(|p| p.preset_id == id)
    });
    
    Ok(())
}

#[tauri::command]
pub fn get_active_preset() -> Result<Option<Preset>, String> {
    let state = get_app_state();
    let preset = state.current_preset.read().unwrap().clone();
    Ok(preset)
}

