use crate::services::session_service::SessionService;
use std::sync::Mutex;
use tauri::State;

#[tauri::command]
pub async fn start_listening(session_service: State<'_, Mutex<Option<SessionService>>>) -> Result<(), String> {
    let guard = session_service.lock().map_err(|e| e.to_string())?;
    let svc = guard.as_ref().ok_or_else(|| "SessionService not initialized".to_string())?;
    svc.start_listening()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn stop_listening(session_service: State<'_, Mutex<Option<SessionService>>>) -> Result<(), String> {
    let guard = session_service.lock().map_err(|e| e.to_string())?;
    let svc = guard.as_ref().ok_or_else(|| "SessionService not initialized".to_string())?;
    svc.stop_listening()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn pause_listening(session_service: State<'_, Mutex<Option<SessionService>>>) -> Result<(), String> {
    let guard = session_service.lock().map_err(|e| e.to_string())?;
    let svc = guard.as_ref().ok_or_else(|| "SessionService not initialized".to_string())?;
    svc.pause_listening()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn resume_listening(session_service: State<'_, Mutex<Option<SessionService>>>) -> Result<(), String> {
    let guard = session_service.lock().map_err(|e| e.to_string())?;
    let svc = guard.as_ref().ok_or_else(|| "SessionService not initialized".to_string())?;
    svc.resume_listening()
        .map_err(|e| e.to_string())
}

