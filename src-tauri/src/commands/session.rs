use crate::core::state::SessionState;
use tauri::State;

#[tauri::command]
pub fn start_listening(state: State<'_, crate::core::state::SessionState>) -> Result<(), String> {
    state.service.lock().unwrap().start_listening()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn stop_listening(state: State<'_, crate::core::state::SessionState>) -> Result<(), String> {
    state.service.lock().unwrap().stop_listening()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pause_listening(state: State<'_, crate::core::state::SessionState>) -> Result<(), String> {
    state.service.lock().unwrap().pause_listening()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn resume_listening(state: State<'_, crate::core::state::SessionState>) -> Result<(), String> {
    state.service.lock().unwrap().resume_listening()
        .map_err(|e| e.to_string())
}

