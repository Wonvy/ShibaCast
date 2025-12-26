use crate::platform::active_app::create_active_app_detector;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct ActiveAppInfo {
    pub app_id: String,
    pub app_name: String,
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

