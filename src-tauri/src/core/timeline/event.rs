use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum TimelineEvent {
    #[serde(rename = "keyDown")]
    KeyDown {
        t: f64,
        keys: Vec<String>,
        app_id: Option<String>,
        label: Option<String>,
    },
    #[serde(rename = "keyUp")]
    KeyUp {
        t: f64,
        keys: Vec<String>,
        app_id: Option<String>,
    },
    #[serde(rename = "chord")]
    Chord {
        t: f64,
        keys: Vec<String>,
        app_id: Option<String>,
        label: Option<String>,
    },
}

impl TimelineEvent {
    #[allow(dead_code)]
    pub fn timestamp(&self) -> f64 {
        match self {
            TimelineEvent::KeyDown { t, .. }
            | TimelineEvent::KeyUp { t, .. }
            | TimelineEvent::Chord { t, .. } => *t,
        }
    }

    pub fn keys(&self) -> &[String] {
        match self {
            TimelineEvent::KeyDown { keys, .. }
            | TimelineEvent::KeyUp { keys, .. }
            | TimelineEvent::Chord { keys, .. } => keys,
        }
    }

    #[allow(dead_code)]
    pub fn app_id(&self) -> Option<&String> {
        match self {
            TimelineEvent::KeyDown { app_id, .. }
            | TimelineEvent::KeyUp { app_id, .. }
            | TimelineEvent::Chord { app_id, .. } => app_id.as_ref(),
        }
    }
}

