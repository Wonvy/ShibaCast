use crate::platform::keyboard_hook::{KeyEvent, KeyboardHook};
use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use std::time::Instant;

#[cfg(target_os = "windows")]
use windows::{
    Win32::Foundation::*, Win32::System::LibraryLoader::GetModuleHandleW,
    Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState, Win32::UI::WindowsAndMessaging::*,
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

/// 系统从没承认按下过的键（例如被改键软件拦截了），多久没有新的按下就当作已经松开。
/// 真的按着不放时，每几十毫秒就会有一次重复按下，不会等到这么久。
const UNCONFIRMED_KEY_TIMEOUT: Duration = Duration::from_millis(1500);

struct HeldKey {
    vk: u32,
    name: String,
    /// 系统也报告过这个键按着
    confirmed: bool,
    last_down: Instant,
}

/// 监听到按下、还没监听到松开的键。锁屏（Win+L）、UAC 弹窗等会切到另一个桌面，
/// 在那里松开的键监听不到，要主动和系统的实际状态核对，否则修饰键会一直算作按着。
#[derive(Default)]
struct HeldKeys(Vec<HeldKey>);

impl HeldKeys {
    fn track(&mut self, vk: u32, name: &str, is_down: bool, now: Instant) {
        if !is_down {
            self.0.retain(|key| key.vk != vk);
        } else if let Some(key) = self.0.iter_mut().find(|key| key.vk == vk) {
            key.last_down = now;
        } else {
            self.0.push(HeldKey { vk, name: name.to_string(), confirmed: false, last_down: now });
        }
    }

    /// 取出其实已经松开的键，按按下的先后倒序：先松普通键，再松修饰键。
    fn take_released(&mut self, now: Instant, is_down: impl Fn(u32) -> bool) -> Vec<String> {
        let mut released = Vec::new();
        self.0.retain_mut(|key| {
            if is_down(key.vk) {
                key.confirmed = true;
                return true;
            }
            // 刚按下时系统状态还没更新，这时不能算松开
            if !key.confirmed && now.saturating_duration_since(key.last_down) < UNCONFIRMED_KEY_TIMEOUT {
                return true;
            }
            released.push(std::mem::take(&mut key.name));
            false
        });
        released.reverse();
        released
    }
}

thread_local! {
    // 系统在安装监听的那个线程上调用 hook_proc，所以它和消息循环共用这一份，不需要加锁
    static HELD_KEYS: RefCell<HeldKeys> = RefCell::new(HeldKeys::default());
}

/// 补发没监听到的松开事件。
fn release_lost_keys() {
    let now = Instant::now();
    let released = HELD_KEYS.with(|held| {
        held.borrow_mut()
            .take_released(now, |vk| unsafe { GetAsyncKeyState(vk as i32) } < 0)
    });
    if released.is_empty() {
        return;
    }
    let mut listeners = SUBSCRIBERS.lock().unwrap_or_else(|e| e.into_inner());
    for key in released {
        listeners.broadcast(&KeyEvent { key, is_down: false, timestamp: now });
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
                release_lost_keys();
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

        let timestamp = Instant::now();
        HELD_KEYS.with(|held| held.borrow_mut().track(vk_code, &key_name, is_down, timestamp));
        SUBSCRIBERS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .broadcast(&KeyEvent {
                key: key_name,
                is_down,
                timestamp,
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
    fn keys_released_on_the_lock_screen_are_reported_as_released() {
        const WIN: u32 = 0x5B;
        const L: u32 = 0x4C;
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);
        let mut held = HeldKeys::default();
        // 刚按下、系统状态还没更新：不能算松开
        held.track(WIN, "MetaLeft", true, at(0));
        assert!(held.take_released(at(1), |_| false).is_empty());
        assert!(held.take_released(at(5), |vk| vk == WIN).is_empty());
        held.track(L, "L", true, at(100));
        assert!(held.take_released(at(105), |_| true).is_empty());
        // 锁屏后两个键都松开了，但一直没有收到松开事件
        assert_eq!(held.take_released(at(300), |_| false), ["L", "MetaLeft"]);
        assert!(held.take_released(at(310), |_| false).is_empty());
    }

    #[test]
    fn held_keys_stay_held_until_they_are_really_released() {
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);
        let mut held = HeldKeys::default();
        held.track(0xA2, "ControlLeft", true, at(0));
        for ms in [10, 2_000, 60_000] {
            assert!(held.take_released(at(ms), |_| true).is_empty());
        }
        // 正常松开后不再补发
        held.track(0xA2, "ControlLeft", false, at(60_001));
        assert!(held.take_released(at(60_002), |_| false).is_empty());
        // 被改键软件拦截的键：系统从不承认按下，靠重复按下判断是否还按着
        for ms in (0..5_000).step_by(500) {
            held.track(0x14, "CapsLock", true, at(ms));
            assert!(held.take_released(at(ms + 400), |_| false).is_empty());
        }
        assert_eq!(held.take_released(at(6_100), |_| false), ["CapsLock"]);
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
