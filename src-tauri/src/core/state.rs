use crate::services::session_service::SessionService;
use crate::services::recording_service::RecordingService;
use crate::core::event_bus::EventBus;
use std::sync::{Arc, Mutex};

pub struct SessionState {
    pub service: Arc<Mutex<SessionService>>,
    pub event_bus: Arc<Mutex<EventBus>>,
}

pub struct PresetState {
    pub session_service: Arc<Mutex<SessionService>>,
}

pub struct EventBusState {
    pub event_bus: Arc<Mutex<EventBus>>,
}

pub struct RecordingState {
    pub service: Arc<Mutex<RecordingService>>,
}

