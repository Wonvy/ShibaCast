use crate::core::timeline::TimelineEvent;
use serde::{Deserialize, Serialize};
use std::sync::mpsc;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum AppEvent {
    KeyEvent {
        event: TimelineEvent,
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
                    // 直接发送 TimelineEvent，而不是包装的 AppEvent
                    app.emit("key-event", timeline_event)?;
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

