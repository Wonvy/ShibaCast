use crate::core::app_state::{AppState, OverlayLayout};
use tauri::{AppHandle, Manager};

#[allow(dead_code)]
pub struct OverlayService {
    app_state: AppState,
    app_handle: AppHandle,
}

#[allow(dead_code)]
impl OverlayService {
    pub fn new(app_state: AppState, app_handle: AppHandle) -> Self {
        Self {
            app_state,
            app_handle,
        }
    }

    pub fn show(&self) -> Result<(), Box<dyn std::error::Error>> {
        if let Some(window) = self.app_handle.get_webview_window("overlay") {
            window.show()?;
            *self.app_state.overlay_state.write().unwrap() = {
                let mut state = self.app_state.overlay_state.read().unwrap().clone();
                state.visible = true;
                state
            };
        }
        Ok(())
    }

    pub fn hide(&self) -> Result<(), Box<dyn std::error::Error>> {
        if let Some(window) = self.app_handle.get_webview_window("overlay") {
            window.hide()?;
            *self.app_state.overlay_state.write().unwrap() = {
                let mut state = self.app_state.overlay_state.read().unwrap().clone();
                state.visible = false;
                state
            };
        }
        Ok(())
    }

    pub fn set_locked(&self, locked: bool) -> Result<(), Box<dyn std::error::Error>> {
        if let Some(window) = self.app_handle.get_webview_window("overlay") {
            window.set_ignore_cursor_events(locked)?;
            // 锁定后不允许调整大小，解锁后允许
            window.set_resizable(!locked)?;
            
            *self.app_state.overlay_state.write().unwrap() = {
                let mut state = self.app_state.overlay_state.read().unwrap().clone();
                state.locked = locked;
                state
            };
        }
        Ok(())
    }

    pub fn update_layout(&self, layout: OverlayLayout) -> Result<(), Box<dyn std::error::Error>> {
        if let Some(window) = self.app_handle.get_webview_window("overlay") {
            window.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
                x: layout.x as i32,
                y: layout.y as i32,
            }))?;
            window.set_size(tauri::Size::Physical(tauri::PhysicalSize {
                width: layout.width as u32,
                height: layout.height as u32,
            }))?;
            
            *self.app_state.overlay_state.write().unwrap() = {
                let mut state = self.app_state.overlay_state.read().unwrap().clone();
                state.layout = layout;
                state
            };
        }
        Ok(())
    }

    pub fn set_position(&self, x: f64, y: f64) -> Result<(), Box<dyn std::error::Error>> {
        if let Some(window) = self.app_handle.get_webview_window("overlay") {
            window.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
                x: x as i32,
                y: y as i32,
            }))?;
            
            // 更新状态中的位置
            *self.app_state.overlay_state.write().unwrap() = {
                let mut state = self.app_state.overlay_state.read().unwrap().clone();
                state.layout.x = x;
                state.layout.y = y;
                state
            };
        }
        Ok(())
    }
}

