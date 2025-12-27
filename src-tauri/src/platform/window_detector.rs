use crate::services::recording_service::RecordingRect;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WindowInfo {
    pub id: String,
    pub title: String,
    pub rect: RecordingRect,
    pub is_minimized: bool,
    pub is_visible: bool,
    pub process_name: Option<String>, // 进程名（如 "chrome.exe", "code.exe"）
    pub process_path: Option<String>, // 进程完整路径
}

pub trait WindowDetector: Send {
    #[allow(dead_code)]
    fn get_windows(&self) -> Result<Vec<WindowInfo>, Box<dyn std::error::Error>>;
    fn get_window_at_point(&self, x: i32, y: i32) -> Result<Option<WindowInfo>, Box<dyn std::error::Error>>;
    #[allow(dead_code)]
    fn get_window_icon(&self, window_id: &str) -> Result<Option<String>, Box<dyn std::error::Error>>;
}

#[cfg(target_os = "windows")]
pub fn create_window_detector() -> Box<dyn WindowDetector> {
    Box::new(windows_impl::WindowsWindowDetector::new())
}

#[cfg(target_os = "macos")]
pub fn create_window_detector() -> Box<dyn WindowDetector> {
    Box::new(macos_impl::MacOSWindowDetector::new())
}

#[cfg(target_os = "linux")]
pub fn create_window_detector() -> Box<dyn WindowDetector> {
    Box::new(linux_impl::LinuxWindowDetector::new())
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
pub fn create_window_detector() -> Box<dyn WindowDetector> {
    Box::new(UnsupportedWindowDetector)
}

#[allow(dead_code)]
struct UnsupportedWindowDetector;

impl WindowDetector for UnsupportedWindowDetector {
    fn get_windows(&self) -> Result<Vec<WindowInfo>, Box<dyn std::error::Error>> {
        Ok(vec![])
    }

    fn get_window_at_point(&self, _x: i32, _y: i32) -> Result<Option<WindowInfo>, Box<dyn std::error::Error>> {
        Ok(None)
    }

    fn get_window_icon(&self, _window_id: &str) -> Result<Option<String>, Box<dyn std::error::Error>> {
        Ok(None)
    }
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use super::{WindowDetector, WindowInfo};
    use crate::services::recording_service::RecordingRect;
    use windows::Win32::Foundation::{HWND, LPARAM, POINT, BOOL, WPARAM, HMODULE};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowRect, GetWindowTextW, IsWindowVisible, WindowFromPoint,
        GWL_EXSTYLE, WS_EX_TOOLWINDOW, WS_EX_APPWINDOW, GetWindowLongW,
        SendMessageW, WM_GETICON, ICON_SMALL, ICON_BIG, GetClassLongPtrW, GCLP_HICONSM, GCLP_HICON, HICON,
        GetWindowThreadProcessId,
    };
    use windows::Win32::System::ProcessStatus::GetModuleFileNameExW;
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_VM_READ};
    use std::path::PathBuf;

    pub struct WindowsWindowDetector {
        #[allow(dead_code)]
        windows: std::sync::Mutex<Vec<WindowInfo>>,
    }

    impl WindowsWindowDetector {
        pub fn new() -> Self {
            Self {
                windows: std::sync::Mutex::new(Vec::new()),
            }
        }
    }

    // 获取窗口的进程信息
    unsafe fn get_window_process_info(hwnd: HWND) -> (Option<String>, Option<String>) {
        let mut process_id: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut process_id));
        
        if process_id == 0 {
            return (None, None);
        }

        // 打开进程句柄
        let process_handle = match OpenProcess(
            PROCESS_QUERY_INFORMATION | PROCESS_VM_READ,
            false,
            process_id,
        ) {
            Ok(h) => h,
            Err(_) => return (None, None),
        };

        // 获取进程路径
        let mut path_buf = vec![0u16; 512];
        let path_len = GetModuleFileNameExW(process_handle, HMODULE::default(), &mut path_buf);
        
        let process_path = if path_len > 0 {
            let path_str = String::from_utf16_lossy(&path_buf[..path_len as usize]);
            Some(path_str)
        } else {
            None
        };

        // 从路径提取进程名（文件名）
        let process_name = process_path.as_ref().and_then(|path| {
            PathBuf::from(path)
                .file_name()
                .and_then(|name| name.to_str())
                .map(|s| s.to_string())
        });

        (process_name, process_path)
    }

    impl WindowDetector for WindowsWindowDetector {
        fn get_windows(&self) -> Result<Vec<WindowInfo>, Box<dyn std::error::Error>> {
            let mut windows = Vec::new();
            
            unsafe {
                EnumWindows(
                    Some(enum_window_callback),
                    LPARAM(&mut windows as *mut Vec<WindowInfo> as isize),
                ).map_err(|e| format!("Failed to enumerate windows: {:?}", e))?;
            }

            Ok(windows)
        }

        fn get_window_at_point(&self, x: i32, y: i32) -> Result<Option<WindowInfo>, Box<dyn std::error::Error>> {
            let point = POINT { x, y };
            let hwnd = unsafe { WindowFromPoint(point) };

            // 检查是否为有效句柄
            if hwnd.0 == 0 {
                return Ok(None);
            }

            // 检查窗口是否可见
            let is_visible = unsafe { IsWindowVisible(hwnd).as_bool() };
            if !is_visible {
                return Ok(None);
            }

            // 获取窗口矩形
            let mut rect = windows::Win32::Foundation::RECT::default();
            unsafe {
                GetWindowRect(hwnd, &mut rect)
                    .map_err(|e| format!("GetWindowRect failed: {:?}", e))?;
            }

            // 获取窗口标题
            let mut title_buf = vec![0u16; 256];
            let title_len = unsafe {
                GetWindowTextW(hwnd, &mut title_buf)
            };
            let title = if title_len > 0 {
                String::from_utf16_lossy(&title_buf[..title_len as usize])
            } else {
                format!("Window {}", hwnd.0)
            };

            // 获取进程信息
            let (process_name, process_path) = unsafe { get_window_process_info(hwnd) };

            let window_info = WindowInfo {
                id: format!("{}", hwnd.0),
                title,
                rect: RecordingRect {
                    x: rect.left,
                    y: rect.top,
                    width: (rect.right - rect.left) as u32,
                    height: (rect.bottom - rect.top) as u32,
                },
                is_minimized: false, // TODO: 检测最小化状态
                is_visible: true,
                process_name,
                process_path,
            };

            Ok(Some(window_info))
        }

        fn get_window_icon(&self, window_id: &str) -> Result<Option<String>, Box<dyn std::error::Error>> {
            let hwnd = HWND(window_id.parse::<isize>()?);
            
            // 尝试获取窗口图标
            let _hicon = unsafe {
                // 先尝试获取小图标
                let icon = SendMessageW(hwnd, WM_GETICON, WPARAM(ICON_SMALL as usize), LPARAM(0));
                if icon.0 != 0 {
                    Some(HICON(icon.0 as isize))
                } else {
                    // 尝试获取大图标
                    let icon = SendMessageW(hwnd, WM_GETICON, WPARAM(ICON_BIG as usize), LPARAM(0));
                    if icon.0 != 0 {
                        Some(HICON(icon.0 as isize))
                    } else {
                        // 尝试获取类图标
                        let icon = GetClassLongPtrW(hwnd, GCLP_HICONSM);
                        if icon != 0 {
                            Some(HICON(icon as isize))
                        } else {
                            let icon = GetClassLongPtrW(hwnd, GCLP_HICON);
                            if icon != 0 {
                                Some(HICON(icon as isize))
                            } else {
                                None
                            }
                        }
                    }
                }
            };

            // 将图标转换为 base64
            // 这里简化处理，返回空，后续可以添加图标转换逻辑
            // TODO: 实现图标到 base64 的转换
            Ok(None)
        }
    }

    #[allow(dead_code)]
    unsafe extern "system" fn enum_window_callback(
        hwnd: HWND,
        lparam: LPARAM,
    ) -> BOOL {
        let windows = &mut *(lparam.0 as *mut Vec<WindowInfo>);

        // 只枚举可见的窗口（但允许最小化的窗口，因为它们仍然是有效的应用窗口）
        // 注意：IsWindowVisible 对于最小化的窗口可能返回 false，但我们仍然需要它们
        // 所以我们先检查窗口矩形，如果窗口太小（可能是真正隐藏的），再检查可见性
        
        // 获取窗口矩形（先获取矩形，用于判断窗口大小）
        let mut rect = windows::Win32::Foundation::RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return BOOL::from(true);
        }

        // 过滤掉太小的窗口（这些可能是真正隐藏的窗口）
        let width = (rect.right - rect.left) as u32;
        let height = (rect.bottom - rect.top) as u32;
        if width < 50 || height < 50 {
            return BOOL::from(true);
        }

        // 对于正常大小的窗口，即使不可见（可能是最小化），也继续处理
        // 但如果是工具窗口，需要额外检查
        
        // 过滤掉工具窗口（如任务栏等）
        // 但要注意：Chrome/Edge 等浏览器可能使用特殊的窗口样式
        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE);
        let is_tool_window = (ex_style & (WS_EX_TOOLWINDOW.0 as i32)) != 0 
            && (ex_style & (WS_EX_APPWINDOW.0 as i32)) == 0;
        
        // 如果是工具窗口，先获取进程信息，如果是浏览器进程则不过滤
        if is_tool_window {
            let (process_name, _) = get_window_process_info(hwnd);
            // 检查是否是浏览器进程
            let is_browser = process_name.as_ref().map(|name| {
                let name_lower = name.to_lowercase();
                name_lower.contains("chrome") || name_lower.contains("msedge") || 
                name_lower.contains("firefox") || name_lower.contains("opera")
            }).unwrap_or(false);
            
            // 如果不是浏览器进程，则过滤掉
            if !is_browser {
                return BOOL::from(true);
            }
        }


        // 获取窗口标题
        let mut title_buf = vec![0u16; 512]; // 增加缓冲区大小
        let title_len = GetWindowTextW(hwnd, &mut title_buf);
        let title = if title_len > 0 {
            String::from_utf16_lossy(&title_buf[..title_len as usize])
        } else {
            String::new() // 允许空标题，因为有些窗口可能没有标题但仍然是有效窗口
        };

        // 获取进程信息（在检查标题之前，因为我们需要进程信息来判断是否应该包含）
        let (process_name, process_path) = get_window_process_info(hwnd);
        
        // 如果窗口标题为空，但有有效的进程信息，仍然包含（浏览器窗口可能标题为空）
        // 如果既没有标题也没有进程信息，则跳过
        if title.trim().is_empty() && process_name.is_none() {
            return BOOL::from(true);
        }

        windows.push(WindowInfo {
            id: format!("{}", hwnd.0),
            title,
            rect: RecordingRect {
                x: rect.left,
                y: rect.top,
                width,
                height,
            },
            is_minimized: false,
            is_visible: true,
            process_name,
            process_path,
        });

        BOOL::from(true)
    }
}

#[cfg(target_os = "macos")]
mod macos_impl {
    use super::{WindowDetector, WindowInfo};

    pub struct MacOSWindowDetector;

    impl MacOSWindowDetector {
        pub fn new() -> Self {
            Self
        }
    }

    impl WindowDetector for MacOSWindowDetector {
        fn get_windows(&self) -> Result<Vec<WindowInfo>, Box<dyn std::error::Error>> {
            // TODO: 使用 CGWindowListCopyWindowInfo
            Ok(vec![])
        }

        fn get_window_at_point(&self, _x: i32, _y: i32) -> Result<Option<WindowInfo>, Box<dyn std::error::Error>> {
            Ok(None)
        }
    }
}

#[cfg(target_os = "linux")]
mod linux_impl {
    use super::{WindowDetector, WindowInfo};

    pub struct LinuxWindowDetector;

    impl LinuxWindowDetector {
        pub fn new() -> Self {
            Self
        }
    }

    impl WindowDetector for LinuxWindowDetector {
        fn get_windows(&self) -> Result<Vec<WindowInfo>, Box<dyn std::error::Error>> {
            // TODO: 使用 X11 API
            Ok(vec![])
        }

        fn get_window_at_point(&self, _x: i32, _y: i32) -> Result<Option<WindowInfo>, Box<dyn std::error::Error>> {
            Ok(None)
        }
    }
}

