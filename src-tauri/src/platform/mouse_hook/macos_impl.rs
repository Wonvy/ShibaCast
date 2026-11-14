use crate::platform::macos::{self, EventTap};
use crate::platform::mouse_hook::{MouseButton, MouseEvent, MouseEventType, MouseHook};
use std::sync::{mpsc, Mutex};
use std::time::Instant;

// 与 Windows 实现一致：多个监听器共享同一个系统级监听。
struct GlobalState {
    senders: Vec<(u64, mpsc::Sender<MouseEvent>, Instant)>,
    tap: Option<EventTap>,
    next_id: u64,
}

static GLOBAL_STATE: Mutex<GlobalState> = Mutex::new(GlobalState { senders: Vec::new(), tap: None, next_id: 1 });
// 串行化安装/卸载；事件回调只获取 GLOBAL_STATE。
static LIFECYCLE: Mutex<()> = Mutex::new(());

pub struct MacOSMouseHook {
    id: u64,
    sender: mpsc::Sender<MouseEvent>,
    receiver: mpsc::Receiver<MouseEvent>,
}

impl MacOSMouseHook {
    pub fn new() -> Self {
        let (sender, receiver) = mpsc::channel();
        Self { id: 0, sender, receiver }
    }
}

fn other_button(event: macos::CGEventRef) -> Option<MouseButton> {
    match unsafe { macos::CGEventGetIntegerValueField(event, macos::FIELD_MOUSE_BUTTON_NUMBER) } {
        2 => Some(MouseButton::Middle),
        3 => Some(MouseButton::XButton1),
        4 => Some(MouseButton::XButton2),
        _ => None,
    }
}

fn handle_event(event_type: u32, event: macos::CGEventRef) {
    let now = Instant::now();
    let mapped = match event_type {
        macos::EVENT_MOUSE_MOVED | macos::EVENT_LEFT_MOUSE_DRAGGED | macos::EVENT_RIGHT_MOUSE_DRAGGED | macos::EVENT_OTHER_MOUSE_DRAGGED => Some((MouseEventType::Move, None, None)),
        macos::EVENT_LEFT_MOUSE_DOWN => Some((MouseEventType::Click, Some(MouseButton::Left), None)),
        macos::EVENT_LEFT_MOUSE_UP => Some((MouseEventType::DragEnd, Some(MouseButton::Left), None)),
        macos::EVENT_RIGHT_MOUSE_DOWN => Some((MouseEventType::RightClick, Some(MouseButton::Right), None)),
        macos::EVENT_RIGHT_MOUSE_UP => Some((MouseEventType::DragEnd, Some(MouseButton::Right), None)),
        macos::EVENT_OTHER_MOUSE_DOWN => other_button(event).map(|button| {
            let kind = match button {
                MouseButton::XButton1 => MouseEventType::XButton1Click,
                MouseButton::XButton2 => MouseEventType::XButton2Click,
                _ => MouseEventType::MiddleClick,
            };
            (kind, Some(button), None)
        }),
        macos::EVENT_OTHER_MOUSE_UP => other_button(event).map(|button| (MouseEventType::DragEnd, Some(button), None)),
        macos::EVENT_SCROLL_WHEEL => {
            // 与 Windows 的 WHEEL_DELTA（每格 120）保持同一量纲。
            let vertical = unsafe { macos::CGEventGetIntegerValueField(event, macos::FIELD_SCROLL_DELTA_AXIS_1) } as i32;
            let horizontal = unsafe { macos::CGEventGetIntegerValueField(event, macos::FIELD_SCROLL_DELTA_AXIS_2) } as i32;
            if vertical != 0 { Some((MouseEventType::Wheel, None, Some(vertical * 120))) }
            else if horizontal != 0 { Some((MouseEventType::WheelHorizontal, None, Some(horizontal * 120))) }
            else { None }
        }
        _ => None,
    };
    let Some((kind, button, delta)) = mapped else { return };
    let point = unsafe { macos::CGEventGetLocation(event) };
    let (x, y) = macos::point_to_pixels(point.x, point.y);
    if let Ok(state) = GLOBAL_STATE.try_lock() {
        for (_, sender, start_time) in &state.senders {
            let _ = sender.send(MouseEvent {
                event_type: kind.clone(), x, y,
                timestamp: now.duration_since(*start_time).as_millis() as u64,
                button: button.clone(), delta, cursor_state: None, cursor_image: None,
            });
        }
    }
}

impl MouseHook for MacOSMouseHook {
    fn start(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        if self.id != 0 { return Ok(()); }
        let _lifecycle = LIFECYCLE.lock().map_err(|_| "Failed to lock hook lifecycle")?;
        let needs_tap = GLOBAL_STATE.lock().map_err(|_| "Failed to lock global state")?.tap.is_none();
        // 安装监听时不持有 GLOBAL_STATE，避免与事件回调互相等待。
        let tap = if needs_tap {
            Some(EventTap::start(macos::event_mask(&[
                macos::EVENT_MOUSE_MOVED, macos::EVENT_LEFT_MOUSE_DRAGGED, macos::EVENT_RIGHT_MOUSE_DRAGGED, macos::EVENT_OTHER_MOUSE_DRAGGED,
                macos::EVENT_LEFT_MOUSE_DOWN, macos::EVENT_LEFT_MOUSE_UP, macos::EVENT_RIGHT_MOUSE_DOWN, macos::EVENT_RIGHT_MOUSE_UP,
                macos::EVENT_OTHER_MOUSE_DOWN, macos::EVENT_OTHER_MOUSE_UP, macos::EVENT_SCROLL_WHEEL,
            ]), handle_event)?)
        } else { None };
        let mut state = GLOBAL_STATE.lock().map_err(|_| "Failed to lock global state")?;
        if let Some(tap) = tap { state.tap = Some(tap); }
        self.id = state.next_id;
        state.next_id += 1;
        state.senders.push((self.id, self.sender.clone(), Instant::now()));
        Ok(())
    }

    fn stop(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        if self.id == 0 { return Ok(()); }
        let _lifecycle = LIFECYCLE.lock().map_err(|_| "Failed to lock hook lifecycle")?;
        let mut state = GLOBAL_STATE.lock().map_err(|_| "Failed to lock global state")?;
        state.senders.retain(|(id, _, _)| *id != self.id);
        self.id = 0;
        let tap = if state.senders.is_empty() { state.tap.take() } else { None };
        // 回调也会获取 GLOBAL_STATE，先释放再等待监听线程结束。
        drop(state);
        drop(tap);
        Ok(())
    }

    fn receiver(&self) -> &mpsc::Receiver<MouseEvent> { &self.receiver }
}

impl Drop for MacOSMouseHook {
    fn drop(&mut self) { let _ = self.stop(); }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires a real macOS desktop session; reports whether input listening is permitted"]
    fn hooks_start_and_stop_or_explain_missing_permission() {
        let mut mouse = MacOSMouseHook::new();
        match mouse.start() {
            Ok(()) => {
                std::thread::sleep(std::time::Duration::from_millis(1500));
                println!("mouse events in 1.5s: {}", mouse.receiver().try_iter().count());
                mouse.stop().unwrap();
            }
            Err(error) => { println!("mouse hook unavailable: {error}"); assert!(error.to_string().contains("输入监控")); }
        }
        let mut keyboard = crate::platform::keyboard_hook::create_keyboard_hook();
        match keyboard.start() {
            Ok(()) => { println!("keyboard hook started"); keyboard.stop().unwrap(); }
            Err(error) => { println!("keyboard hook unavailable: {error}"); assert!(error.to_string().contains("输入监控")); }
        }
    }
}
