use crate::core::timeline::TimelineEvent;
use crate::platform::mouse_hook::MouseEvent;
use serde::{Deserialize, Serialize};
use std::sync::mpsc;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum AppEvent {
    KeyEvent {
        event: TimelineEvent,
    },
    MouseEvent {
        event: MouseEvent,
    },
    ActiveAppChanged {
        app_id: String,
        app_name: String,
    },
    Error {
        message: String,
    },
    PermissionRequired {
        permission: String,
        message: String,
    },
    SessionStateChanged {
        active: bool,
        paused: bool,
    },
}

pub struct EventBus {
    sender: mpsc::Sender<AppEvent>,
    #[allow(dead_code)]
    receiver: mpsc::Receiver<AppEvent>,
    app_handle: Option<AppHandle>,
}

impl EventBus {
    pub fn new() -> Self {
        let (sender, receiver) = mpsc::channel();
        Self {
            sender,
            receiver,
            app_handle: None,
        }
    }

    pub fn set_app_handle(&mut self, app: AppHandle) {
        self.app_handle = Some(app);
    }

    pub fn emit(&self, event: AppEvent) -> Result<(), Box<dyn std::error::Error>> {
        if let Some(app) = &self.app_handle {
            match &event {
                AppEvent::KeyEvent { event: timeline_event } => {
                    // 发送到所有窗口，特别是 overlay 窗口
                    // 先尝试发送到 overlay 窗口
                    if let Some(overlay_window) = app.get_webview_window("overlay") {
                        overlay_window.emit("key-event", timeline_event)?;
                    }
                    // 发送到 screencast-keys 窗口（鼠标面板独立窗口）
                    if let Some(sk_window) = app.get_webview_window("screencast-keys") {
                        sk_window.emit("key-event", timeline_event)?;
                    }
                    // 也发送到主窗口（用于其他组件监听）
                    if let Some(main_window) = app.get_webview_window("main") {
                        main_window.emit("key-event", timeline_event)?;
                    }
                }
                AppEvent::MouseEvent { event: mouse_event } => {
                    log::debug!("[EventBus] Processing MouseEvent: {:?}", mouse_event.event_type);
                    // 发送鼠标事件到 overlay 窗口（用于 Screencast Keys 显示）
                    if let Some(overlay_window) = app.get_webview_window("overlay") {
                        if let Err(e) = overlay_window.emit("mouse-event", &mouse_event) {
                            log::warn!("[EventBus] Failed to emit mouse-event to overlay: {}", e);
                        } else {
                            log::debug!("[EventBus] Mouse event sent to overlay window");
                        }
                    } else {
                        log::warn!("[EventBus] Overlay window not found");
                    }
                    // 发送到 screencast-keys 窗口（鼠标面板独立窗口）
                    if let Some(sk_window) = app.get_webview_window("screencast-keys") {
                        if let Err(e) = sk_window.emit("mouse-event", &mouse_event) {
                            log::warn!("[EventBus] Failed to emit mouse-event to screencast-keys: {}", e);
                        } else {
                            log::info!("[EventBus] Mouse event sent to screencast-keys window: {:?}", mouse_event.event_type);
                        }
                    } else {
                        log::warn!("[EventBus] Screencast-keys window not found");
                    }
                    // 也发送到主窗口
                    if let Some(main_window) = app.get_webview_window("main") {
                        if let Err(e) = main_window.emit("mouse-event", &mouse_event) {
                            log::warn!("[EventBus] Failed to emit mouse-event to main: {}", e);
                        } else {
                            log::debug!("[EventBus] Mouse event sent to main window");
                        }
                    }
                }
                AppEvent::ActiveAppChanged { app_id, app_name } => {
                    app.emit("active-app-changed", &serde_json::json!({
                        "app_id": app_id,
                        "app_name": app_name,
                    }))?;
                }
                AppEvent::Error { message } => {
                    app.emit("error", &serde_json::json!({
                        "message": message,
                    }))?;
                }
                AppEvent::PermissionRequired { permission, message } => {
                    app.emit("permission-required", &serde_json::json!({
                        "permission": permission,
                        "message": message,
                    }))?;
                }
                AppEvent::SessionStateChanged { active, paused } => {
                    app.emit("session-state-changed", &serde_json::json!({
                        "active": active,
                        "paused": paused,
                    }))?;
                }
            }
        }
        self.sender.send(event)?;
        Ok(())
    }

    #[allow(dead_code)]
    pub fn try_recv(&self) -> Result<AppEvent, mpsc::TryRecvError> {
        self.receiver.try_recv()
    }
}

impl Default for EventBus {
    fn default() -> Self {
        Self::new()
    }
}

