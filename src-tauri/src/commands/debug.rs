use crate::core::event_bus::AppEvent;
use crate::core::timeline::TimelineEvent;
use crate::platform::active_app::create_active_app_detector;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use tauri::State;

#[derive(Debug, Serialize, Deserialize)]
pub struct ActiveAppInfo {
    pub app_id: String,
    pub app_name: String,
}

pub struct EventBusState {
    pub event_bus: Arc<Mutex<crate::core::event_bus::EventBus>>,
}

#[tauri::command]
pub fn get_active_app() -> Result<ActiveAppInfo, String> {
    let detector = create_active_app_detector();
    detector.get_active_app()
        .map(|info| ActiveAppInfo {
            app_id: info.app_id,
            app_name: info.app_name,
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn test_key_event(
    keys: Vec<String>,
    label: Option<String>,
    event_bus_state: State<'_, EventBusState>,
) -> Result<(), String> {
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as f64;

    let test_event = TimelineEvent::Chord {
        t: timestamp,
        keys,
        app_id: None,
        label,
    };

    let bus = event_bus_state.event_bus.lock().map_err(|e| e.to_string())?;
    bus.emit(AppEvent::KeyEvent {
        event: test_event,
    })
    .map_err(|e| e.to_string())?;

    Ok(())
}

