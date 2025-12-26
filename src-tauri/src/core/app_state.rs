use crate::core::preset::Preset;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, RwLock};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub window_position: Option<(i32, i32)>,
    pub theme: String,
    pub animation_duration_ms: u64,
    pub default_preset_id: Option<String>,
    pub output_path: String,
    pub subtitle_duration_ms: u64,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            window_position: None,
            theme: "dark".to_string(),
            animation_duration_ms: 800,
            default_preset_id: None,
            output_path: "exports".to_string(),
            subtitle_duration_ms: 1500,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OverlayState {
    pub visible: bool,
    pub locked: bool,
    pub layout: OverlayLayout,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OverlayLayout {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub camera_enabled: bool,
    pub camera_shape: CameraShape,
    pub camera_crop: Option<CropRect>,
    pub camera_mirror: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum CameraShape {
    Rectangle,
    RoundedRectangle { radius: f64 },
    Circle,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CropRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Default for OverlayLayout {
    fn default() -> Self {
        Self {
            x: 100.0,
            y: 100.0,
            width: 400.0,
            height: 300.0,
            camera_enabled: false,
            camera_shape: CameraShape::RoundedRectangle { radius: 8.0 },
            camera_crop: None,
            camera_mirror: false,
        }
    }
}

impl Default for OverlayState {
    fn default() -> Self {
        Self {
            visible: false,
            locked: false,
            layout: OverlayLayout::default(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct AppState {
    pub settings: Arc<RwLock<AppSettings>>,
    pub current_preset: Arc<RwLock<Option<Preset>>>,
    pub overlay_state: Arc<RwLock<OverlayState>>,
    pub session_active: Arc<RwLock<bool>>,
    pub session_paused: Arc<RwLock<bool>>,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            settings: Arc::new(RwLock::new(AppSettings::default())),
            current_preset: Arc::new(RwLock::new(None)),
            overlay_state: Arc::new(RwLock::new(OverlayState::default())),
            session_active: Arc::new(RwLock::new(false)),
            session_paused: Arc::new(RwLock::new(false)),
        }
    }
}

static mut GLOBAL_STATE: Option<AppState> = None;

pub fn init_app_state(app: AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let state = AppState::new();
    
    // 加载设置
    if let Ok(settings) = load_settings() {
        *state.settings.write().unwrap() = settings;
    }
    
    // 加载 overlay 状态
    if let Ok(overlay) = load_overlay_state() {
        *state.overlay_state.write().unwrap() = overlay;
    }
    
    unsafe {
        GLOBAL_STATE = Some(state.clone());
    }
    
    app.manage(state);
    
    Ok(())
}

/// 从 AppHandle 获取应用状态（推荐方式）
/// 这确保状态在使用前已经初始化
pub fn get_app_state_from_handle(app: &AppHandle) -> Result<AppState, String> {
    app.try_state::<AppState>()
        .map(|state| state.inner().clone())
        .ok_or_else(|| "AppState not initialized".to_string())
}

/// 获取应用状态（后备方式）
/// 仅在无法访问 AppHandle 时使用
pub fn get_app_state() -> AppState {
    unsafe {
        // SAFETY: GLOBAL_STATE is initialized in init_app_state before any call to get_app_state
        // We use a static mut here because we need global state accessible from commands.
        // The state is initialized once in setup() and then only read from.
        #[allow(static_mut_refs)]
        match GLOBAL_STATE.as_ref() {
            Some(state_ref) => state_ref.clone(),
            None => {
                // 如果状态未初始化，返回一个默认状态
                // 这可能在窗口创建时发生，此时 setup 可能还未完成
                // 只在调试模式下打印警告，避免在生产环境中产生噪音
                #[cfg(debug_assertions)]
                eprintln!("Warning: AppState accessed before initialization, returning default state");
                AppState::new()
            }
        }
    }
}

fn load_settings() -> Result<AppSettings, Box<dyn std::error::Error>> {
    // TODO: 从文件加载
    Ok(AppSettings::default())
}

fn load_overlay_state() -> Result<OverlayState, Box<dyn std::error::Error>> {
    // TODO: 从文件加载
    Ok(OverlayState::default())
}

#[allow(dead_code)]
pub fn save_settings(_settings: &AppSettings) -> Result<(), Box<dyn std::error::Error>> {
    // TODO: 保存到文件
    Ok(())
}

#[allow(dead_code)]
pub fn save_overlay_state(_state: &OverlayState) -> Result<(), Box<dyn std::error::Error>> {
    // TODO: 保存到文件
    Ok(())
}

