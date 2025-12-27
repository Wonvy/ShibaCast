use crate::platform::mouse_hook::{MouseButton, MouseEvent, MouseEventType, MouseHook};
use std::sync::mpsc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

#[cfg(target_os = "windows")]
use windows::{
    Win32::Foundation::*,
    Win32::System::LibraryLoader::GetModuleHandleW,
    Win32::UI::WindowsAndMessaging::*,
};

// 全局静态变量用于存储 sender
static mut GLOBAL_MOUSE_SENDER: Option<mpsc::Sender<MouseEvent>> = None;
static mut GLOBAL_MOUSE_RUNNING: Option<Arc<AtomicBool>> = None;
static mut GLOBAL_MOUSE_HOOK: Option<HHOOK> = None;
static mut RECORDING_START_TIME: Option<Instant> = None;

pub struct WindowsMouseHook {
    sender: mpsc::Sender<MouseEvent>,
    receiver: mpsc::Receiver<MouseEvent>,
    handle: Option<thread::JoinHandle<()>>,
    running: Option<Arc<AtomicBool>>,
    recording_start_time: Option<Instant>,
}

impl WindowsMouseHook {
    pub fn new() -> Self {
        let (sender, receiver) = mpsc::channel();
        Self {
            sender,
            receiver,
            handle: None,
            running: None,
            recording_start_time: None,
        }
    }
}

impl MouseHook for WindowsMouseHook {
    fn start(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        if self.handle.is_some() {
            return Ok(());
        }

        let recording_start = Instant::now();
        self.recording_start_time = Some(recording_start);
        
        unsafe {
            RECORDING_START_TIME = Some(recording_start);
        }

        let running = Arc::new(AtomicBool::new(true));
        let running_thread = running.clone();
        let sender = self.sender.clone();
        let (install_tx, install_rx) = mpsc::channel::<Result<(), String>>();
        
        // 设置全局变量
        unsafe {
            GLOBAL_MOUSE_SENDER = Some(sender.clone());
            GLOBAL_MOUSE_RUNNING = Some(running.clone());
        }
        
        let handle = thread::spawn(move || {
            unsafe {
                // 获取当前模块句柄
                let hmod = match GetModuleHandleW(None) {
                    Ok(h) => h,
                    Err(e) => {
                        let _ = install_tx.send(Err(format!("GetModuleHandleW failed: {:?}", e)));
                        return;
                    }
                };

                // 安装低级鼠标钩子
                let hook_result = SetWindowsHookExA(
                    WH_MOUSE_LL,
                    Some(mouse_hook_proc),
                    HINSTANCE(hmod.0),
                    0,
                );

                let _hook = match hook_result {
                    Ok(h) => {
                        GLOBAL_MOUSE_HOOK = Some(h);
                        let _ = install_tx.send(Ok(()));
                        h
                    }
                    Err(e) => {
                        let _ = install_tx.send(Err(format!("Failed to install mouse hook: {:?}", e)));
                        return;
                    }
                };

                // 使用 PeekMessage 非阻塞消息循环
                let mut msg = MSG::default();
                while running_thread.load(Ordering::SeqCst) {
                    let has_msg = PeekMessageA(&mut msg, None, 0, 0, PM_REMOVE).as_bool();
                    
                    if has_msg {
                        if msg.message == WM_QUIT {
                            break;
                        }
                        TranslateMessage(&msg);
                        DispatchMessageA(&msg);
                    } else {
                        // 没有消息时短暂休眠，避免 CPU 占用过高
                        thread::sleep(Duration::from_millis(1));
                    }
                }

                // 卸载钩子
                if let Some(h) = GLOBAL_MOUSE_HOOK {
                    let _ = UnhookWindowsHookEx(h);
                    GLOBAL_MOUSE_HOOK = None;
                }
            }
        });

        // 等待钩子安装完成
        match install_rx.recv_timeout(Duration::from_secs(5)) {
            Ok(Ok(())) => {
                self.handle = Some(handle);
                self.running = Some(running);
                Ok(())
            }
            Ok(Err(e)) => Err(e.into()),
            Err(_) => Err("Timeout waiting for mouse hook installation".into()),
        }
    }

    fn stop(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        if let Some(running) = &self.running {
            running.store(false, Ordering::SeqCst);
        }

        if let Some(handle) = self.handle.take() {
            // 注意：不要在这里调用 PostQuitMessage。
            // PostQuitMessage 会向“当前线程”的消息队列投递 WM_QUIT；
            // stop() 通常在主线程调用，这会导致主事件循环退出，表现为应用窗口“自动退出”。
            // 我们的 hook 线程使用 PeekMessage + running 标志位轮询，设置 running=false 后会自行退出。
            let _ = handle.join();
        }

        self.running = None;
        self.recording_start_time = None;
        
        unsafe {
            RECORDING_START_TIME = None;
        }

        Ok(())
    }

    fn receiver(&self) -> &mpsc::Receiver<MouseEvent> {
        &self.receiver
    }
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
        
        // 获取录制开始时间
        let recording_start = RECORDING_START_TIME.unwrap_or_else(Instant::now);
        let timestamp = Instant::now().duration_since(recording_start).as_millis() as u64;

        let event = match wparam.0 as u32 {
            WM_MOUSEMOVE => Some(MouseEvent {
                event_type: MouseEventType::Move,
                x,
                y,
                timestamp,
                button: None,
                delta: None,
            }),
            WM_LBUTTONDOWN => Some(MouseEvent {
                event_type: MouseEventType::Click,
                x,
                y,
                timestamp,
                button: Some(MouseButton::Left),
                delta: None,
            }),
            WM_LBUTTONUP => Some(MouseEvent {
                // 用于识别拖拽结束（region-selector 需要依赖这个来恢复点击穿透）
                event_type: MouseEventType::DragEnd,
                x,
                y,
                timestamp,
                button: Some(MouseButton::Left),
                delta: None,
            }),
            WM_RBUTTONDOWN => Some(MouseEvent {
                event_type: MouseEventType::RightClick,
                x,
                y,
                timestamp,
                button: Some(MouseButton::Right),
                delta: None,
            }),
            WM_MBUTTONDOWN => Some(MouseEvent {
                event_type: MouseEventType::MiddleClick,
                x,
                y,
                timestamp,
                button: Some(MouseButton::Middle),
                delta: None,
            }),
            WM_MOUSEWHEEL => {
                // 滚轮事件，delta 在 high word 中
                let mouse_data = ms.mouseData;
                let delta = ((mouse_data >> 16) as i16) as i32;
                Some(MouseEvent {
                    event_type: MouseEventType::Wheel,
                    x,
                    y,
                    timestamp,
                    button: None,
                    delta: Some(delta),
                })
            },
            WM_MOUSEHWHEEL => {
                // 水平滚轮事件
                let mouse_data = ms.mouseData;
                let delta = ((mouse_data >> 16) as i16) as i32;
                Some(MouseEvent {
                    event_type: MouseEventType::Wheel,
                    x,
                    y,
                    timestamp,
                    button: None,
                    delta: Some(delta),
                })
            },
            _ => None,
        };

        if let Some(e) = event {
            unsafe {
                // SAFETY: This is safe because we only read from the static and don't create
                // a mutable reference. The static is only modified during initialization.
                let sender_ptr = &raw const GLOBAL_MOUSE_SENDER;
                if let Some(sender) = (*sender_ptr).as_ref() {
                    let _ = sender.send(e);
                }
            }
        }
    }

    CallNextHookEx(None, code, wparam, lparam)
}


