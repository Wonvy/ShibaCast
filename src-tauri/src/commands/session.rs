use crate::core::event_bus::EventBus;
use crate::services::session_service::SessionService;
use std::sync::{Arc, Mutex};
use tauri::State;

pub struct SessionState {
    pub service: Arc<Mutex<SessionService>>,
    #[allow(dead_code)]
    pub event_bus: Arc<Mutex<EventBus>>,
}

#[tauri::command]
pub fn start_listening(state: State<'_, SessionState>) -> Result<(), String> {
    state.service.lock().unwrap().start_listening()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn stop_listening(state: State<'_, SessionState>) -> Result<(), String> {
    state.service.lock().unwrap().stop_listening()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pause_listening(state: State<'_, SessionState>) -> Result<(), String> {
    state.service.lock().unwrap().pause_listening()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn resume_listening(state: State<'_, SessionState>) -> Result<(), String> {
    state.service.lock().unwrap().resume_listening()
        .map_err(|e| e.to_string())
}

