use crate::core::timeline::TimelineEvent;
use std::sync::mpsc;
use std::time::{Duration, Instant};

#[cfg(target_os = "windows")]
mod windows_impl;

#[cfg(target_os = "macos")]
mod macos_impl;

#[cfg(target_os = "linux")]
mod linux_impl;

pub trait KeyboardHook: Send {
    fn start(&mut self) -> Result<(), Box<dyn std::error::Error>>;
    fn stop(&mut self) -> Result<(), Box<dyn std::error::Error>>;
    fn receiver(&self) -> &mpsc::Receiver<KeyEvent>;
}

#[derive(Debug, Clone)]
pub struct KeyEvent {
    pub key: String,
    pub is_down: bool,
    pub timestamp: Instant,
}

pub struct ChordDetector {
    #[allow(dead_code)]
    chord_threshold: Duration,
    pressed_keys: std::collections::HashSet<String>,
    last_event_time: Option<Instant>,
}

impl ChordDetector {
    pub fn new(chord_threshold_ms: u64) -> Self {
        Self {
            chord_threshold: Duration::from_millis(chord_threshold_ms),
            pressed_keys: std::collections::HashSet::new(),
            last_event_time: None,
        }
    }

    pub fn process_event(
        &mut self,
        event: KeyEvent,
        current_time: f64,
    ) -> Vec<TimelineEvent> {
        let mut events = Vec::new();
        
        if event.is_down {
            self.pressed_keys.insert(event.key.clone());
            
            // 检查是否形成组合键
            if self.pressed_keys.len() > 1 {
                let keys: Vec<String> = self.pressed_keys.iter().cloned().collect();
                events.push(TimelineEvent::Chord {
                    t: current_time,
                    keys,
                    app_id: None,
                    label: None,
                });
            } else {
                events.push(TimelineEvent::KeyDown {
                    t: current_time,
                    keys: vec![event.key.clone()],
                    app_id: None,
                    label: None,
                });
            }
        } else {
            if self.pressed_keys.len() > 1 {
                // 释放组合键中的一个键
                let keys: Vec<String> = self.pressed_keys.iter().cloned().collect();
                events.push(TimelineEvent::Chord {
                    t: current_time,
                    keys,
                    app_id: None,
                    label: None,
                });
            } else {
                events.push(TimelineEvent::KeyUp {
                    t: current_time,
                    keys: vec![event.key.clone()],
                    app_id: None,
                });
            }
            self.pressed_keys.remove(&event.key);
        }
        
        self.last_event_time = Some(event.timestamp);
        events
    }
}

#[cfg(target_os = "windows")]
pub fn create_keyboard_hook() -> Box<dyn KeyboardHook> {
    Box::new(windows_impl::WindowsKeyboardHook::new())
}

#[cfg(target_os = "macos")]
pub fn create_keyboard_hook() -> Box<dyn KeyboardHook> {
    Box::new(macos_impl::MacOSKeyboardHook::new())
}

#[cfg(target_os = "linux")]
pub fn create_keyboard_hook() -> Box<dyn KeyboardHook> {
    Box::new(linux_impl::LinuxKeyboardHook::new())
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
pub fn create_keyboard_hook() -> Box<dyn KeyboardHook> {
    Box::new(UnsupportedKeyboardHook::new())
}

#[allow(dead_code)]
struct UnsupportedKeyboardHook {
    receiver: mpsc::Receiver<KeyEvent>,
}

impl UnsupportedKeyboardHook {
    #[allow(dead_code)]
    fn new() -> Self {
        let (_sender, receiver) = mpsc::channel();
        Self { receiver }
    }
}

impl KeyboardHook for UnsupportedKeyboardHook {
    fn start(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        Ok(())
    }

    fn stop(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        Ok(())
    }

    fn receiver(&self) -> &mpsc::Receiver<KeyEvent> {
        &self.receiver
    }
}

