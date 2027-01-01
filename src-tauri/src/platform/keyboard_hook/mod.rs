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

    /// 重新开始监听时调用：上次停止时还按着的键，松开事件已经收不到了。
    pub fn reset(&mut self) {
        self.pressed_keys.clear();
        self.last_event_time = None;
    }

    pub fn process_event(
        &mut self,
        event: KeyEvent,
        current_time: f64,
    ) -> Vec<TimelineEvent> {
        let mut events = Vec::new();

        // 仅在按住修饰键时才生成组合键，避免快速打字被识别成 n+i 之类的“组合键”
        fn is_modifier_key(key: &str) -> bool {
            matches!(
                key,
                "ControlLeft"
                    | "ControlRight"
                    | "AltLeft"
                    | "AltRight"
                    | "ShiftLeft"
                    | "ShiftRight"
                    | "MetaLeft"
                    | "MetaRight"
            )
        }
        let has_modifier = |set: &std::collections::HashSet<String>| set.iter().any(|k| is_modifier_key(k));
        
        if event.is_down {
            // Windows 长按会产生重复的 WM_KEYDOWN；如果键已经处于按下状态，忽略重复按下事件
            let inserted = self.pressed_keys.insert(event.key.clone());
            if !inserted {
                self.last_event_time = Some(event.timestamp);
                return events;
            }

            // 检查是否形成组合键（必须包含修饰键）
            if self.pressed_keys.len() > 1 && has_modifier(&self.pressed_keys) {
                let keys: Vec<String> = self.pressed_keys.iter().cloned().collect();
                events.push(TimelineEvent::Chord {
                    t: current_time,
                    keys,
                    app_id: None,
                    label: None,
                });
            } else {
                // 非组合键：单键按下事件（避免字母快速输入被合并）
                events.push(TimelineEvent::KeyDown {
                    t: current_time,
                    keys: vec![event.key.clone()],
                    app_id: None,
                    label: None,
                });
            }
        } else {
            // 释放时统一发 KeyUp；组合键显示/提交主要由按下时产生的 Chord 事件驱动
            events.push(TimelineEvent::KeyUp {
                t: current_time,
                keys: vec![event.key.clone()],
                app_id: None,
            });
            self.pressed_keys.remove(&event.key);
        }
        
        self.last_event_time = Some(event.timestamp);
        events
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn press(detector: &mut ChordDetector, key: &str) -> TimelineEvent {
        let event = KeyEvent { key: key.into(), is_down: true, timestamp: Instant::now() };
        detector.process_event(event, 0.0).remove(0)
    }

    #[test]
    fn restarting_forgets_keys_held_when_listening_stopped() {
        let mut detector = ChordDetector::new(120);
        press(&mut detector, "ControlLeft");
        assert!(matches!(press(&mut detector, "C"), TimelineEvent::Chord { .. }));
        detector.reset();
        assert!(matches!(press(&mut detector, "A"), TimelineEvent::KeyDown { .. }));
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

