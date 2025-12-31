use crate::platform::keyboard_hook::{KeyEvent, KeyboardHook};
use std::sync::mpsc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Instant;
use std::time::Duration;

#[cfg(target_os = "windows")]
use windows::{
    Win32::Foundation::*,
    Win32::System::LibraryLoader::GetModuleHandleW,
    Win32::UI::WindowsAndMessaging::*,
};

// 全局静态变量用于存储 sender（简化实现）
static mut GLOBAL_SENDER: Option<mpsc::Sender<KeyEvent>> = None;
static mut GLOBAL_RUNNING: Option<Arc<AtomicBool>> = None;
static mut GLOBAL_HOOK: Option<HHOOK> = None;

pub struct WindowsKeyboardHook {
    sender: mpsc::Sender<KeyEvent>,
    receiver: mpsc::Receiver<KeyEvent>,
    handle: Option<thread::JoinHandle<()>>,
    running: Option<Arc<AtomicBool>>,
}

impl WindowsKeyboardHook {
    pub fn new() -> Self {
        let (sender, receiver) = mpsc::channel();
        Self {
            sender,
            receiver,
            handle: None,
            running: None,
        }
    }
}

impl KeyboardHook for WindowsKeyboardHook {
    fn start(&mut self) -> std::result::Result<(), Box<dyn std::error::Error>> {
        if self.handle.is_some() {
            return Ok(());
        }

        let running = Arc::new(AtomicBool::new(true));
        let running_thread = running.clone();
        let sender = self.sender.clone();
        let (install_tx, install_rx) = mpsc::channel::<Result<(), String>>();
        
        // 设置全局变量
        unsafe {
            GLOBAL_SENDER = Some(sender.clone());
            GLOBAL_RUNNING = Some(running.clone());
        }
        
        let handle = thread::spawn(move || {
            unsafe {
                // 获取当前模块句柄（更稳妥，避免某些环境下 hook 安装失败）
                let hmod = match GetModuleHandleW(None) {
                    Ok(h) => h,
                    Err(e) => {
                        let _ = install_tx.send(Err(format!("GetModuleHandleW failed: {:?}", e)));
                        return;
                    }
                };

                // 安装低级键盘钩子
                let hook_result = SetWindowsHookExA(
                    WH_KEYBOARD_LL,
                    Some(hook_proc),
                    HINSTANCE(hmod.0),
                    0,
                );

                let hook = match hook_result {
                    Ok(h) => {
                        GLOBAL_HOOK = Some(h);
                        let _ = install_tx.send(Ok(()));
                        h
                    }
                    Err(e) => {
                        let _ = install_tx.send(Err(format!("Failed to install keyboard hook: {:?}", e)));
                        return;
                    }
                };

                // 使用 PeekMessage 非阻塞消息循环，避免卡死
                let mut msg = MSG::default();
                while running_thread.load(Ordering::SeqCst) {
                    // 使用 PeekMessage 非阻塞检查消息
                    let has_msg = PeekMessageA(&mut msg, None, 0, 0, PM_REMOVE).as_bool();
                    
                    if has_msg {
                        if msg.message == WM_QUIT {
                            break;
                        }
                        TranslateMessage(&msg);
                        DispatchMessageA(&msg);
                    } else {
                        // 没有消息时短暂休眠，避免 CPU 占用过高
                        thread::sleep(Duration::from_millis(10));
                    }
                }

                // 卸载钩子
                GLOBAL_HOOK = None;
                let _ = UnhookWindowsHookEx(hook);
            }
        });

        // 等待 hook 安装结果（避免 UI 显示已监听但实际无事件）
        match install_rx.recv_timeout(Duration::from_secs(2)) {
            Ok(Ok(())) => {
                // ok
            }
            Ok(Err(msg)) => {
                // 清理全局状态
                running.store(false, Ordering::SeqCst);
                unsafe {
                    GLOBAL_SENDER = None;
                    GLOBAL_RUNNING = None;
                    GLOBAL_HOOK = None;
                }
                // 尽量回收线程（不强制阻塞）
                if handle.is_finished() {
                    let _ = handle.join();
                }
                return Err(msg.into());
            }
            Err(_) => {
                running.store(false, Ordering::SeqCst);
                unsafe {
                    GLOBAL_SENDER = None;
                    GLOBAL_RUNNING = None;
                    GLOBAL_HOOK = None;
                }
                // 尽量回收线程（不强制阻塞）
                if handle.is_finished() {
                    let _ = handle.join();
                }
                return Err("Keyboard hook install timeout".into());
            }
        }

        self.handle = Some(handle);
        self.running = Some(running);
        Ok(())
    }

    fn stop(&mut self) -> std::result::Result<(), Box<dyn std::error::Error>> {
        if let Some(running) = self.running.take() {
            running.store(false, Ordering::SeqCst);
        }
        if let Some(handle) = self.handle.take() {
            // 等待线程结束，但设置超时避免无限等待
            let timeout = Duration::from_secs(2);
            let start = Instant::now();
            while handle.is_finished() == false && start.elapsed() < timeout {
                thread::sleep(Duration::from_millis(50));
            }
            // 如果线程还没结束，强制结束（不等待 join）
            if handle.is_finished() {
                let _ = handle.join();
            }
        }
        unsafe {
            GLOBAL_SENDER = None;
            GLOBAL_RUNNING = None;
            GLOBAL_HOOK = None;
        }
        Ok(())
    }

    fn receiver(&self) -> &mpsc::Receiver<KeyEvent> {
        &self.receiver
    }
}

#[cfg(target_os = "windows")]
unsafe extern "system" fn hook_proc(
    code: i32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if code >= 0 {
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
            0x5B => "MetaLeft".to_string(),  // VK_LWIN
            0x5C => "MetaRight".to_string(), // VK_RWIN
            0xA2 => "ControlLeft".to_string(),  // VK_LCONTROL
            0xA3 => "ControlRight".to_string(), // VK_RCONTROL
            0xA4 => "AltLeft".to_string(),   // VK_LMENU
            0xA5 => "AltRight".to_string(),  // VK_RMENU
            0xA0 => "ShiftLeft".to_string(), // VK_LSHIFT
            0xA1 => "ShiftRight".to_string(), // VK_RSHIFT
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
            0xBE => "Period".to_string(),        // VK_OEM_PERIOD: . 或 >
            // 其他未映射的键，使用 VK 代码
            _ => format!("VK{}", vk_code),
        };
        
        // 发送事件（快速操作，使用 send 但应该很快不会阻塞）
        if let Some(ref sender) = GLOBAL_SENDER {
            // 使用 send，在 hook 中应该很快完成，不会长时间阻塞
            let _ = sender.send(KeyEvent {
                key: key_name,
                is_down,
                timestamp: Instant::now(),
            });
        }
    }
    // 使用全局 hook handle，如果不存在则使用默认值
    let hook_handle = unsafe { GLOBAL_HOOK.unwrap_or(HHOOK::default()) };
    CallNextHookEx(hook_handle, code, wparam, lparam)
}
