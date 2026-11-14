use crate::platform::mouse_hook::{MouseButton, MouseEvent, MouseEventType, MouseHook, CursorState};
use std::sync::mpsc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

#[cfg(target_os = "windows")]
use windows::{
    Win32::Foundation::*,
    Win32::System::LibraryLoader::GetModuleHandleW,
    Win32::UI::WindowsAndMessaging::*,
};

// 全局状态管理，支持多个监听器共享同一个系统钩子
struct GlobalHookState {
    senders: Vec<(u64, mpsc::Sender<MouseEvent>, Instant)>,
    hook: Option<HHOOK>,
    thread: Option<thread::JoinHandle<()>>,
    running: Option<Arc<AtomicBool>>,
    next_id: u64,
}

static GLOBAL_STATE: Mutex<GlobalHookState> = Mutex::new(GlobalHookState {
    senders: Vec::new(),
    hook: None,
    thread: None,
    running: None,
    next_id: 1,
});
// Serialize install/uninstall; callbacks only acquire GLOBAL_STATE.
static HOOK_LIFECYCLE: Mutex<()> = Mutex::new(());

pub struct WindowsMouseHook {
    id: u64,
    sender: mpsc::Sender<MouseEvent>,
    receiver: mpsc::Receiver<MouseEvent>,
    start_time: Option<Instant>,
}

impl WindowsMouseHook {
    pub fn new() -> Self {
        let (sender, receiver) = mpsc::channel();
        Self {
            id: 0, // 启动时分配
            sender,
            receiver,
            start_time: None,
        }
    }
}

impl MouseHook for WindowsMouseHook {
    fn start(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        if self.id != 0 { return Ok(()); }
        let _lifecycle = HOOK_LIFECYCLE.lock().map_err(|_| "Failed to lock hook lifecycle")?;
        let mut state = GLOBAL_STATE.lock().map_err(|_| "Failed to lock global state")?;
        
        self.id = state.next_id;
        state.next_id += 1;
        
        let start_time = Instant::now();
        self.start_time = Some(start_time);
        state.senders.push((self.id, self.sender.clone(), start_time));

        if state.hook.is_none() {
            let running = Arc::new(AtomicBool::new(true));
            let running_thread = running.clone();
            let (install_tx, install_rx) = mpsc::channel::<Result<HHOOK, String>>();
            
            let handle = thread::spawn(move || {
                unsafe {
                    let hmod = match GetModuleHandleW(None) {
                        Ok(h) => h,
                        Err(e) => {
                            let _ = install_tx.send(Err(format!("GetModuleHandleW failed: {:?}", e)));
                            return;
                        }
                    };

                    let hook_result = SetWindowsHookExA(
                        WH_MOUSE_LL,
                        Some(mouse_hook_proc),
                        HINSTANCE(hmod.0),
                        0,
                    );

                    match hook_result {
                        Ok(h) => {
                            let _ = install_tx.send(Ok(h));
                            
                            let mut msg = MSG::default();
                            while running_thread.load(Ordering::SeqCst) {
                                if PeekMessageA(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                                    if msg.message == WM_QUIT { break; }
                                    TranslateMessage(&msg);
                                    DispatchMessageA(&msg);
                                } else {
                                    thread::sleep(Duration::from_millis(1));
                                }
                            }
                            let _ = UnhookWindowsHookEx(h);
                        }
                        Err(e) => {
                            let _ = install_tx.send(Err(format!("Failed to install mouse hook: {:?}", e)));
                        }
                    }
                }
            });

            match install_rx.recv_timeout(Duration::from_secs(5)) {
                Ok(Ok(h)) => {
                    state.hook = Some(h);
                    state.thread = Some(handle);
                    state.running = Some(running);
                }
                Ok(Err(e)) => {
                    state.senders.retain(|(id, _, _)| *id != self.id);
                    self.id = 0;
                    running.store(false, Ordering::SeqCst);
                    return Err(e.into());
                }
                Err(_) => {
                    state.senders.retain(|(id, _, _)| *id != self.id);
                    self.id = 0;
                    running.store(false, Ordering::SeqCst);
                    return Err("Timeout installing mouse hook".into());
                }
            }
        }

        Ok(())
    }

    fn stop(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        if self.id == 0 { return Ok(()); }
        let _lifecycle = HOOK_LIFECYCLE.lock().map_err(|_| "Failed to lock hook lifecycle")?;
        let mut state = GLOBAL_STATE.lock().map_err(|_| "Failed to lock global state")?;
        
        state.senders.retain(|(id, _, _)| *id != self.id);
        self.id = 0;

        let worker = if state.senders.is_empty() {
            if let Some(running) = state.running.take() {
                running.store(false, Ordering::SeqCst);
            }
            let handle = state.thread.take();
            state.hook = None;
            handle
        } else { None };
        // A pending callback also takes GLOBAL_STATE. Release it before joining.
        drop(state);
        if let Some(handle) = worker { let _ = handle.join(); }

        Ok(())
    }

    fn receiver(&self) -> &mpsc::Receiver<MouseEvent> {
        &self.receiver
    }
}

impl Drop for WindowsMouseHook {
    fn drop(&mut self) { let _ = self.stop(); }
}

#[cfg(target_os = "windows")]
unsafe extern "system" fn mouse_hook_proc(
    code: i32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if code >= 0 {
        let ms = &*(lparam.0 as *const MSLLHOOKSTRUCT);
        let x = ms.pt.x;
        let y = ms.pt.y;
        let now = Instant::now();

        let event_type = match wparam.0 as u32 {
            WM_MOUSEMOVE => Some((MouseEventType::Move, None, None)),
            WM_LBUTTONDOWN => Some((MouseEventType::Click, Some(MouseButton::Left), None)),
            WM_LBUTTONUP => Some((MouseEventType::DragEnd, Some(MouseButton::Left), None)),
            WM_RBUTTONDOWN => Some((MouseEventType::RightClick, Some(MouseButton::Right), None)),
            WM_RBUTTONUP => Some((MouseEventType::DragEnd, Some(MouseButton::Right), None)),
            WM_MBUTTONDOWN => Some((MouseEventType::MiddleClick, Some(MouseButton::Middle), None)),
            WM_MBUTTONUP => Some((MouseEventType::DragEnd, Some(MouseButton::Middle), None)),
            WM_XBUTTONDOWN => {
                // 侧键：XButton1 (0x0001) 或 XButton2 (0x0002)
                // mouseData的高16位包含按钮信息：0x0001 = XButton1, 0x0002 = XButton2
                let button_data = (ms.mouseData >> 16) as u16;
                let button = if button_data & 0x0001 != 0 {
                    Some(MouseButton::XButton1)
                } else if button_data & 0x0002 != 0 {
                    Some(MouseButton::XButton2)
                } else {
                    None
                };
                if let Some(btn) = button {
                    let event_type = match btn {
                        MouseButton::XButton1 => MouseEventType::XButton1Click,
                        MouseButton::XButton2 => MouseEventType::XButton2Click,
                        _ => return CallNextHookEx(None, code, wparam, lparam),
                    };
                    Some((event_type, Some(btn), None))
                } else {
                    None
                }
            },
            WM_XBUTTONUP => {
                let button_data = (ms.mouseData >> 16) as u16;
                let button = if button_data & 0x0001 != 0 {
                    Some(MouseButton::XButton1)
                } else if button_data & 0x0002 != 0 {
                    Some(MouseButton::XButton2)
                } else {
                    None
                };
                if let Some(btn) = button {
                    Some((MouseEventType::DragEnd, Some(btn), None))
                } else {
                    None
                }
            },
            WM_MOUSEWHEEL => {
                let delta = ((ms.mouseData >> 16) as i16) as i32;
                Some((MouseEventType::Wheel, None, Some(delta)))
            },
            WM_MOUSEHWHEEL => {
                let delta = ((ms.mouseData >> 16) as i16) as i32;
                Some((MouseEventType::WheelHorizontal, None, Some(delta)))
            },
            _ => None,
        };

        if let Some((et, button, delta)) = event_type {
            // 获取当前鼠标指针状态
            let cursor_state = get_cursor_state();
            
            if let Ok(state) = GLOBAL_STATE.try_lock() {
                for (_, sender, start_time) in &state.senders {
                    let timestamp = now.duration_since(*start_time).as_millis() as u64;
                    let event = MouseEvent {
                        event_type: et.clone(),
                        x,
                        y,
                        timestamp,
                        button: button.clone(),
                        delta,
                        cursor_state: cursor_state.clone(),
                        cursor_image: None,
                    };
                    let _ = sender.send(event);
                }
            }
        }
    }

    CallNextHookEx(None, code, wparam, lparam)
}

// 获取当前鼠标指针状态
#[cfg(target_os = "windows")]
pub(super) unsafe fn get_cursor_state() -> Option<CursorState> {
    use windows::Win32::UI::WindowsAndMessaging::*;
    
    let mut cursor_info = CURSORINFO {
        cbSize: std::mem::size_of::<CURSORINFO>() as u32,
        flags: CURSORINFO_FLAGS(0),
        hCursor: HCURSOR::default(),
        ptScreenPos: POINT { x: 0, y: 0 },
    };
    
    if GetCursorInfo(&mut cursor_info).is_ok() {
        let hcursor = cursor_info.hCursor;
        
        // 与标准指针句柄比较来确定类型
        let arrow = LoadCursorW(None, IDC_ARROW).unwrap_or_default();
        let ibeam = LoadCursorW(None, IDC_IBEAM).unwrap_or_default();
        let wait = LoadCursorW(None, IDC_WAIT).unwrap_or_default();
        let cross = LoadCursorW(None, IDC_CROSS).unwrap_or_default();
        let uparrow = LoadCursorW(None, IDC_UPARROW).unwrap_or_default();
        let size = LoadCursorW(None, IDC_SIZE).unwrap_or_default();
        let sizenwse = LoadCursorW(None, IDC_SIZENWSE).unwrap_or_default();
        let sizenesw = LoadCursorW(None, IDC_SIZENESW).unwrap_or_default();
        let sizewe = LoadCursorW(None, IDC_SIZEWE).unwrap_or_default();
        let sizens = LoadCursorW(None, IDC_SIZENS).unwrap_or_default();
        let sizeall = LoadCursorW(None, IDC_SIZEALL).unwrap_or_default();
        let no = LoadCursorW(None, IDC_NO).unwrap_or_default();
        let hand = LoadCursorW(None, IDC_HAND).unwrap_or_default();
        let appstarting = LoadCursorW(None, IDC_APPSTARTING).unwrap_or_default();
        let help = LoadCursorW(None, IDC_HELP).unwrap_or_default();
        
        if hcursor.0 == arrow.0 {
            Some(CursorState::Arrow)
        } else if hcursor.0 == ibeam.0 {
            Some(CursorState::IBeam)
        } else if hcursor.0 == wait.0 {
            Some(CursorState::Wait)
        } else if hcursor.0 == cross.0 {
            Some(CursorState::Cross)
        } else if hcursor.0 == uparrow.0 {
            Some(CursorState::UpArrow)
        } else if hcursor.0 == size.0 {
            Some(CursorState::Size)
        } else if hcursor.0 == sizenwse.0 {
            Some(CursorState::SizeNWSE)
        } else if hcursor.0 == sizenesw.0 {
            Some(CursorState::SizeNESW)
        } else if hcursor.0 == sizewe.0 {
            Some(CursorState::SizeWE)
        } else if hcursor.0 == sizens.0 {
            Some(CursorState::SizeNS)
        } else if hcursor.0 == sizeall.0 {
            Some(CursorState::SizeAll)
        } else if hcursor.0 == no.0 {
            Some(CursorState::No)
        } else if hcursor.0 == hand.0 {
            Some(CursorState::Hand)
        } else if hcursor.0 == appstarting.0 {
            Some(CursorState::AppStarting)
        } else if hcursor.0 == help.0 {
            Some(CursorState::Help)
        } else {
            Some(CursorState::Unknown)
        }
    } else {
        None
    }
}
