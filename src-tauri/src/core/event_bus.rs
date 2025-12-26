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
            let event_name = match &event {
                AppEvent::KeyEvent { .. } => "key-event",
                AppEvent::ActiveAppChanged { .. } => "active-app-changed",
                AppEvent::Error { .. } => "error",
                AppEvent::PermissionRequired { .. } => "permission-required",
                AppEvent::SessionStateChanged { .. } => "session-state-changed",
            };
            app.emit(event_name, &event)?;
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

