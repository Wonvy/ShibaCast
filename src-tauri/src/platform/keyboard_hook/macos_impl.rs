use crate::platform::keyboard_hook::{KeyEvent, KeyboardHook};
use crate::platform::macos::{self, EventTap};
use std::sync::{mpsc, Mutex};
use std::time::Instant;

// 录制、按键显示和快捷键监听共用一个系统级监听；每个使用方有自己的通道。
struct Subscribers { next_id: u64, senders: Vec<(u64, mpsc::Sender<KeyEvent>)> }

static SUBSCRIBERS: Mutex<Subscribers> = Mutex::new(Subscribers { next_id: 0, senders: Vec::new() });
// 只有 start/stop 获取这把锁，事件回调不会，因此持锁等待监听线程不会死锁。
static TAP: Mutex<Option<EventTap>> = Mutex::new(None);

pub struct MacOSKeyboardHook {
    sender: mpsc::Sender<KeyEvent>,
    receiver: mpsc::Receiver<KeyEvent>,
    id: Option<u64>,
}

impl MacOSKeyboardHook {
    pub fn new() -> Self {
        let (sender, receiver) = mpsc::channel();
        Self { sender, receiver, id: None }
    }
}

/// macOS 虚拟键码 → 与 Windows 实现相同的按键名称。
fn key_name(code: i64) -> String {
    let name = match code {
        0 => "A", 1 => "S", 2 => "D", 3 => "F", 4 => "H", 5 => "G", 6 => "Z", 7 => "X", 8 => "C", 9 => "V",
        11 => "B", 12 => "Q", 13 => "W", 14 => "E", 15 => "R", 16 => "Y", 17 => "T", 31 => "O", 32 => "U",
        34 => "I", 35 => "P", 37 => "L", 38 => "J", 40 => "K", 45 => "N", 46 => "M",
        18 => "1", 19 => "2", 20 => "3", 21 => "4", 23 => "5", 22 => "6", 26 => "7", 28 => "8", 25 => "9", 29 => "0",
        82 => "0", 83 => "1", 84 => "2", 85 => "3", 86 => "4", 87 => "5", 88 => "6", 89 => "7", 91 => "8", 92 => "9",
        67 => "*", 69 => "+", 78 => "-", 65 => ".", 75 => "/",
        122 => "F1", 120 => "F2", 99 => "F3", 118 => "F4", 96 => "F5", 97 => "F6", 98 => "F7", 100 => "F8",
        101 => "F9", 109 => "F10", 103 => "F11", 111 => "F12",
        55 => "MetaLeft", 54 => "MetaRight", 59 => "ControlLeft", 62 => "ControlRight",
        58 => "AltLeft", 61 => "AltRight", 56 => "ShiftLeft", 60 => "ShiftRight",
        53 => "Escape", 36 | 76 => "Enter", 49 => "Space", 51 => "Backspace", 117 => "Delete", 48 => "Tab", 57 => "CapsLock",
        126 => "ArrowUp", 125 => "ArrowDown", 123 => "ArrowLeft", 124 => "ArrowRight",
        115 => "Home", 119 => "End", 116 => "PageUp", 121 => "PageDown",
        33 => "BracketLeft", 30 => "BracketRight", 41 => "Semicolon", 39 => "Quote", 44 => "Slash", 50 => "Backquote",
        42 => "Backslash", 27 => "Minus", 24 => "Equal", 43 => "Comma", 47 => "Period",
        other => return format!("VK{other}"),
    };
    name.to_string()
}

/// 修饰键的按下/松开要从标志位判断（flagsChanged 事件本身不区分）。
fn modifier_is_down(code: i64, flags: u64) -> Option<bool> {
    // 设备相关标志位：区分左右修饰键。
    let mask = match code {
        59 => 0x0000_0001, // 左 Control
        56 => 0x0000_0002, // 左 Shift
        60 => 0x0000_0004, // 右 Shift
        55 => 0x0000_0008, // 左 Command
        54 => 0x0000_0010, // 右 Command
        58 => 0x0000_0020, // 左 Option
        61 => 0x0000_0040, // 右 Option
        62 => 0x0000_2000, // 右 Control
        57 => 0x0001_0000, // CapsLock
        _ => return None,
    };
    Some(flags & mask != 0)
}

fn handle_event(event_type: u32, event: macos::CGEventRef) {
    let code = unsafe { macos::CGEventGetIntegerValueField(event, macos::FIELD_KEYBOARD_KEYCODE) };
    let is_down = match event_type {
        macos::EVENT_KEY_DOWN => true,
        macos::EVENT_KEY_UP => false,
        macos::EVENT_FLAGS_CHANGED => match modifier_is_down(code, unsafe { macos::CGEventGetFlags(event) }) { Some(down) => down, None => return },
        _ => return,
    };
    let event = KeyEvent { key: key_name(code), is_down, timestamp: Instant::now() };
    if let Ok(mut listeners) = SUBSCRIBERS.lock() {
        listeners.senders.retain(|(_, sender)| sender.send(event.clone()).is_ok());
    }
}

impl KeyboardHook for MacOSKeyboardHook {
    fn start(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        let mut tap = TAP.lock().unwrap_or_else(|e| e.into_inner());
        if self.id.is_some() && tap.is_some() { return Ok(()); }
        if tap.is_none() {
            *tap = Some(EventTap::start(macos::event_mask(&[macos::EVENT_KEY_DOWN, macos::EVENT_KEY_UP, macos::EVENT_FLAGS_CHANGED]), handle_event)?);
        }
        if self.id.is_none() {
            // 重新开始时清掉上一次会话遗留的事件。
            while self.receiver.try_recv().is_ok() {}
            let mut listeners = SUBSCRIBERS.lock().unwrap_or_else(|e| e.into_inner());
            listeners.next_id = listeners.next_id.wrapping_add(1).max(1);
            let id = listeners.next_id;
            listeners.senders.push((id, self.sender.clone()));
            self.id = Some(id);
        }
        Ok(())
    }

    fn stop(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        let Some(id) = self.id.take() else { return Ok(()) };
        let mut tap = TAP.lock().unwrap_or_else(|e| e.into_inner());
        let empty = {
            let mut listeners = SUBSCRIBERS.lock().unwrap_or_else(|e| e.into_inner());
            listeners.senders.retain(|(registered, _)| *registered != id);
            listeners.senders.is_empty()
        };
        // 不在持有 SUBSCRIBERS 时等待线程结束：正在执行的回调可能需要它。
        if empty { drop(tap.take()); }
        Ok(())
    }

    fn receiver(&self) -> &mpsc::Receiver<KeyEvent> { &self.receiver }
}

impl Drop for MacOSKeyboardHook {
    fn drop(&mut self) { let _ = self.stop(); }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_names_match_the_windows_naming() {
        assert_eq!(key_name(8), "C");
        assert_eq!(key_name(55), "MetaLeft");
        assert_eq!(key_name(36), "Enter");
        assert_eq!(key_name(200), "VK200");
    }

    #[test]
    fn modifier_state_distinguishes_left_and_right() {
        assert_eq!(modifier_is_down(56, 0x2), Some(true));
        assert_eq!(modifier_is_down(60, 0x2), Some(false));
        assert_eq!(modifier_is_down(0, 0x2), None);
    }
}
