use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawRgbaFrame {
    pub width: u32,
    pub height: u32,
    /// base64(RGBA bytes), no data-url prefix
    pub rgba_base64: String,
}

#[cfg(target_os = "windows")]
mod windows_dxgi;

#[cfg(target_os = "windows")]
pub use windows_dxgi::DxgiCaptureState;


