use crate::services::export_service::{ExportOptions, ExportFormat, ExportService};
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct ExportRequest {
    pub session_id: String,
    pub format: String,
    pub subtitle_duration_ms: Option<u64>,
}

#[tauri::command]
pub fn export_srt(request: ExportRequest) -> Result<String, String> {
    let service = ExportService;
    let options = ExportOptions {
        session_id: request.session_id,
        format: ExportFormat::SRT,
        subtitle_duration_ms: request.subtitle_duration_ms.unwrap_or(1500),
    };
    
    service.export_srt(options)
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

