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
            // ---------------- 新增：默认位置逻辑 ----------------
            // 如果窗口位置还在默认的 (100, 100)，说明是第一次运行，我们将其移动到主屏幕底部
            let pos = window.outer_position()?;
            if pos.x == 100 && pos.y == 100 {
                if let Ok(Some(monitor)) = window.current_monitor() {
                    let screen_size = monitor.size();
                    let scale_factor = monitor.scale_factor();
                    let win_size = window.outer_size()?;
                    
                    // 计算底部中央位置 (留出 40px 边距)
                    let x = (screen_size.width as i32 - win_size.width as i32) / 2;
                    let y = screen_size.height as i32 - win_size.height as i32 - (40.0 * scale_factor) as i32;
                    
                    window.set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y }))?;
                }
            }
            // --------------------------------------------------

            // 在显示时，根据当前锁定状态设置是否忽略光标事件
            let locked = self.app_state.overlay_state.read().unwrap().locked;
            window.set_ignore_cursor_events(locked)?;
            window.set_resizable(!locked)?;
            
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

