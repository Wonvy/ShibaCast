use crate::platform::keyboard_hook::{KeyEvent, KeyboardHook};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use std::time::Instant;

#[cfg(target_os = "windows")]
use windows::{
    Win32::Foundation::*, Win32::System::LibraryLoader::GetModuleHandleW,
    Win32::UI::WindowsAndMessaging::*,
};

// Recording, key overlays and shortcut listening share one OS hook. Each consumer
// owns its own channel; removing one listener must not stop or replace another.
#[derive(Default)]
struct Subscribers {
    next_id: u64,
    senders: Vec<(u64, mpsc::Sender<KeyEvent>)>,
}

impl Subscribers {
    fn add(&mut self, sender: mpsc::Sender<KeyEvent>) -> u64 {
        self.next_id = self.next_id.wrapping_add(1).max(1);
        let id = self.next_id;
        self.senders.push((id, sender));
        id
    }

    fn remove(&mut self, id: u64) {
        self.senders.retain(|(registered, _)| *registered != id);
    }

    fn broadcast(&mut self, event: &KeyEvent) {
        // std::sync::mpsc is unbounded: send does not wait for a consumer. Keeping
        // this short lock through delivery also fences delivery against stop().
        self.senders
            .retain(|(_, sender)| sender.send(event.clone()).is_ok());
    }
}

struct HookWorker {
    running: Arc<AtomicBool>,
    handle: thread::JoinHandle<()>,
}

static SUBSCRIBERS: Mutex<Subscribers> = Mutex::new(Subscribers {
    next_id: 0,
    senders: Vec::new(),
});
// Only start/stop take this lock. The hook callback never does, so waiting for
// installation or joining a worker while holding it cannot deadlock a callback.
static WORKER: Mutex<Option<HookWorker>> = Mutex::new(None);

pub struct WindowsKeyboardHook {
    sender: mpsc::Sender<KeyEvent>,
    receiver: mpsc::Receiver<KeyEvent>,
    id: Option<u64>,
}

impl WindowsKeyboardHook {
    pub fn new() -> Self {
        let (sender, receiver) = mpsc::channel();
        Self {
            sender,
            receiver,
            id: None,
        }
    }
}

impl KeyboardHook for WindowsKeyboardHook {
    fn start(&mut self) -> std::result::Result<(), Box<dyn std::error::Error>> {
        let mut worker = WORKER.lock().unwrap_or_else(|e| e.into_inner());
        if self.id.is_some() && worker.as_ref().is_some_and(|w| !w.handle.is_finished()) {
            return Ok(());
        }
        if worker.as_ref().is_some_and(|w| w.handle.is_finished()) {
            if let Some(old) = worker.take() {
                let _ = old.handle.join();
            }
        }
        let added = self.id.is_none();
        if added {
            // A restarted consumer begins with a clean queue, not stale events
            // from a previous recording/listening session.
            while self.receiver.try_recv().is_ok() {}
            self.id = Some(
                SUBSCRIBERS
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .add(self.sender.clone()),
            );
        }
        if worker.is_none() {
            match spawn_worker() {
                Ok(started) => *worker = Some(started),
                Err(error) => {
                    if added {
                        if let Some(id) = self.id.take() {
                            SUBSCRIBERS
                                .lock()
                                .unwrap_or_else(|e| e.into_inner())
                                .remove(id);
                        }
                    }
                    return Err(error.into());
                }
            }
        }
        Ok(())
    }

    fn stop(&mut self) -> std::result::Result<(), Box<dyn std::error::Error>> {
        let Some(id) = self.id.take() else {
            return Ok(());
        };
        let mut worker = WORKER.lock().unwrap_or_else(|e| e.into_inner());
        let empty = {
            let mut listeners = SUBSCRIBERS.lock().unwrap_or_else(|e| e.into_inner());
            listeners.remove(id);
            listeners.senders.is_empty()
        };
        // Never join while holding SUBSCRIBERS: a pending callback may need it.
        if empty {
            if let Some(last) = worker.take() {
                last.running.store(false, Ordering::Release);
                let _ = last.handle.join();
            }
        }
        Ok(())
    }

    fn receiver(&self) -> &mpsc::Receiver<KeyEvent> {
        &self.receiver
    }
}

impl Drop for WindowsKeyboardHook {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}

fn spawn_worker() -> Result<HookWorker, String> {
    let running = Arc::new(AtomicBool::new(true));
    let running_thread = running.clone();
    let (install_tx, install_rx) = mpsc::channel::<Result<(), String>>();
    let handle = thread::spawn(move || unsafe {
        let hmod = match GetModuleHandleW(None) {
            Ok(h) => h,
            Err(error) => {
                let _ = install_tx.send(Err(format!("GetModuleHandleW failed: {error}")));
                return;
            }
        };
        let hook = match SetWindowsHookExA(WH_KEYBOARD_LL, Some(hook_proc), HINSTANCE(hmod.0), 0) {
            Ok(h) => h,
            Err(error) => {
                let _ = install_tx.send(Err(format!("Failed to install keyboard hook: {error}")));
                return;
            }
        };
        let _ = install_tx.send(Ok(()));
        let mut msg = MSG::default();
        while running_thread.load(Ordering::Acquire) {
            if PeekMessageA(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                if msg.message == WM_QUIT {
                    break;
                }
                let _ = TranslateMessage(&msg);
                DispatchMessageA(&msg);
            } else {
                thread::sleep(Duration::from_millis(1));
            }
        }
        let _ = UnhookWindowsHookEx(hook);
    });
    match install_rx.recv_timeout(Duration::from_secs(5)) {
        Ok(Ok(())) => Ok(HookWorker { running, handle }),
        result => {
            running.store(false, Ordering::Release);
            // This thread only calls bounded Win32 setup and the message loop;
            // it never waits on the lifecycle mutex held by the caller.
            let _ = handle.join();
            Err(match result {
                Ok(Err(error)) => error,
                _ => "Keyboard hook install timeout".to_string(),
            })
        }
    }
}

#[cfg(target_os = "windows")]
unsafe extern "system" fn hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0
        && matches!(
            wparam.0 as u32,
            WM_KEYDOWN | WM_KEYUP | WM_SYSKEYDOWN | WM_SYSKEYUP
        )
    {
        let kbd = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
        let vk_code = kbd.vkCode; // vkCode 已经是 u32
        let is_down = wparam.0 == WM_KEYDOWN as usize || wparam.0 == WM_SYSKEYDOWN as usize;

        // 快速获取按键名称（简化版本，避免在 hook 中做复杂操作）
        let key_name = match vk_code {
            // 字母键 A-Z (0x41-0x5A)
            x if x >= 0x41 && x <= 0x5A => {
                let ch = (b'A' + (x - 0x41) as u8) as char;
                ch.to_string()
            }
            // 数字键 0-9 (0x30-0x39)
            x if x >= 0x30 && x <= 0x39 => {
                let ch = (b'0' + (x - 0x30) as u8) as char;
                ch.to_string()
            }
            // 小键盘数字键 0-9 (VK_NUMPAD0-9: 0x60-0x69)
            x if x >= 0x60 && x <= 0x69 => {
                let ch = (b'0' + (x - 0x60) as u8) as char;
                ch.to_string()
            }
            // 小键盘运算/符号键
            0x6A => "*".to_string(), // VK_MULTIPLY
            0x6B => "+".to_string(), // VK_ADD
            0x6D => "-".to_string(), // VK_SUBTRACT
            0x6E => ".".to_string(), // VK_DECIMAL
            0x6F => "/".to_string(), // VK_DIVIDE
            // 功能键 F1-F12
            x if x >= 0x70 && x <= 0x7B => format!("F{}", x - 0x70 + 1),
            // 修饰键
            0x5B => "MetaLeft".to_string(),     // VK_LWIN
            0x5C => "MetaRight".to_string(),    // VK_RWIN
            0xA2 => "ControlLeft".to_string(),  // VK_LCONTROL
            0xA3 => "ControlRight".to_string(), // VK_RCONTROL
            0xA4 => "AltLeft".to_string(),      // VK_LMENU
            0xA5 => "AltRight".to_string(),     // VK_RMENU
            0xA0 => "ShiftLeft".to_string(),    // VK_LSHIFT
            0xA1 => "ShiftRight".to_string(),   // VK_RSHIFT
            // 其他特殊键
            0x1B => "Escape".to_string(),
            0x0D => "Enter".to_string(),
            0x20 => "Space".to_string(),
            0x08 => "Backspace".to_string(),
            0x2E => "Delete".to_string(),
            0x09 => "Tab".to_string(),
            0x14 => "CapsLock".to_string(),
            0x90 => "NumLock".to_string(),
            0x26 => "ArrowUp".to_string(),
            0x28 => "ArrowDown".to_string(),
            0x25 => "ArrowLeft".to_string(),
            0x27 => "ArrowRight".to_string(),
            // 符号键（OEM 键）
            0xDB => "BracketLeft".to_string(),  // VK_OEM_4: [ 或 {
            0xDD => "BracketRight".to_string(), // VK_OEM_6: ] 或 }
            0xBA => "Semicolon".to_string(),    // VK_OEM_1: ; 或 :
            0xDE => "Quote".to_string(),        // VK_OEM_7: ' 或 "
            0xBF => "Slash".to_string(),        // VK_OEM_2: / 或 ?
            0xC0 => "Backquote".to_string(),    // VK_OEM_3: ` 或 ~
            0xDC => "Backslash".to_string(),    // VK_OEM_5: \ 或 |
            0xBD => "Minus".to_string(),        // VK_OEM_MINUS: - 或 _
            0xBB => "Equal".to_string(),        // VK_OEM_PLUS: = 或 +
            0xBC => "Comma".to_string(),        // VK_OEM_COMMA: , 或 <
            0xBE => "Period".to_string(),       // VK_OEM_PERIOD: . 或 >
            // 其他未映射的键，使用 VK 代码
            _ => format!("VK{}", vk_code),
        };

        SUBSCRIBERS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .broadcast(&KeyEvent {
                key: key_name,
                is_down,
                timestamp: Instant::now(),
            });
    }
    // The hhk parameter is ignored for CallNextHookEx; no shared handle is needed.
    CallNextHookEx(None, code, wparam, lparam)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(key: &str, is_down: bool) -> KeyEvent {
        KeyEvent {
            key: key.into(),
            is_down,
            timestamp: Instant::now(),
        }
    }

    #[test]
    fn simultaneous_recording_and_overlay_receive_identical_events() {
        let mut listeners = Subscribers::default();
        let (record_tx, record_rx) = mpsc::channel();
        let (overlay_tx, overlay_rx) = mpsc::channel();
        let recording = listeners.add(record_tx);
        let overlay = listeners.add(overlay_tx);
        assert_ne!(recording, overlay);
        let down = event("ControlLeft", true);
        listeners.broadcast(&down);
        listeners.broadcast(&event("ControlLeft", false));
        for receiver in [&record_rx, &overlay_rx] {
            let first = receiver.try_recv().unwrap();
            assert_eq!(first.key, "ControlLeft");
            assert!(first.is_down);
            assert_eq!(first.timestamp, down.timestamp);
            assert!(!receiver.try_recv().unwrap().is_down);
        }
        listeners.remove(recording);
        listeners.broadcast(&event("A", true));
        assert!(record_rx.try_recv().is_err());
        assert_eq!(overlay_rx.try_recv().unwrap().key, "A");
        listeners.remove(overlay);
        assert!(listeners.senders.is_empty());
    }

    #[test]
    fn disconnected_listener_is_pruned_without_losing_other_consumers() {
        let mut listeners = Subscribers::default();
        let (closed_tx, closed_rx) = mpsc::channel();
        let (live_tx, live_rx) = mpsc::channel();
        listeners.add(closed_tx);
        listeners.add(live_tx);
        drop(closed_rx);
        listeners.broadcast(&event("B", true));
        assert_eq!(listeners.senders.len(), 1);
        assert_eq!(live_rx.try_recv().unwrap().key, "B");
    }

    #[test]
    fn removing_listener_while_dispatching_never_drops_events_for_remaining_listener() {
        let listeners = Arc::new(Mutex::new(Subscribers::default()));
        let (record_tx, record_rx) = mpsc::channel();
        let (overlay_tx, overlay_rx) = mpsc::channel();
        let recording = listeners.lock().unwrap().add(record_tx);
        listeners.lock().unwrap().add(overlay_tx);
        let dispatch = listeners.clone();
        let (started_tx, started_rx) = mpsc::channel();
        let worker = thread::spawn(move || {
            for i in 0..2000 {
                dispatch
                    .lock()
                    .unwrap()
                    .broadcast(&event(&i.to_string(), i % 2 == 0));
                if i == 0 {
                    started_tx.send(()).unwrap();
                }
            }
        });
        started_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        listeners.lock().unwrap().remove(recording);
        // The registry lock fences remove against any callback already sending.
        while record_rx.try_recv().is_ok() {}
        worker.join().unwrap();
        assert!(record_rx.try_recv().is_err());
        assert_eq!(overlay_rx.try_iter().count(), 2000);
    }

    #[test]
    fn shared_system_hook_start_stop_restart_and_drop_are_independent() {
        // No injected key input: this checks real Win32 hook lifecycle only.
        let mut overlay = WindowsKeyboardHook::new();
        let mut recording = WindowsKeyboardHook::new();
        overlay.start().unwrap();
        let overlay_id = overlay.id.unwrap();
        overlay.start().unwrap();
        assert_eq!(overlay.id, Some(overlay_id));
        recording.start().unwrap();
        let recording_id = recording.id.unwrap();
        assert_ne!(recording_id, overlay_id);
        recording.stop().unwrap();
        recording.stop().unwrap();
        assert!(WORKER
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|w| !w.handle.is_finished()));
        assert!(SUBSCRIBERS
            .lock()
            .unwrap()
            .senders
            .iter()
            .any(|(id, _)| *id == overlay_id));
        recording.start().unwrap();
        assert_ne!(recording.id, Some(recording_id));
        drop(overlay);
        assert!(WORKER.lock().unwrap().is_some());
        drop(recording);
        assert!(WORKER.lock().unwrap().is_none());
        assert!(SUBSCRIBERS.lock().unwrap().senders.is_empty());
    }
}
