use crate::services::recording_service::RecordingRect;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WindowInfo {
    pub id: String,
    pub title: String,
    pub rect: RecordingRect,
    pub is_minimized: bool,
    pub is_visible: bool,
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
    use windows::Win32::Foundation::{HWND, LPARAM, POINT, BOOL, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowRect, GetWindowTextW, IsWindowVisible, WindowFromPoint,
        GWL_EXSTYLE, WS_EX_TOOLWINDOW, WS_EX_APPWINDOW, GetWindowLongW,
        SendMessageW, WM_GETICON, ICON_SMALL, ICON_BIG, GetClassLongPtrW, GCLP_HICONSM, GCLP_HICON, HICON,
    };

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

        // 只枚举可见的窗口
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL::from(true);
        }

        // 过滤掉工具窗口（如任务栏等）
        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE);
        if (ex_style & (WS_EX_TOOLWINDOW.0 as i32)) != 0 
            && (ex_style & (WS_EX_APPWINDOW.0 as i32)) == 0 {
            return BOOL::from(true);
        }

        // 获取窗口矩形
        let mut rect = windows::Win32::Foundation::RECT::default();
        unsafe {
            if GetWindowRect(hwnd, &mut rect).is_err() {
                return BOOL::from(true);
            }
        }

        // 过滤掉太小的窗口
        let width = (rect.right - rect.left) as u32;
        let height = (rect.bottom - rect.top) as u32;
        if width < 50 || height < 50 {
            return BOOL::from(true);
        }

        // 获取窗口标题
        let mut title_buf = vec![0u16; 256];
        let title_len = GetWindowTextW(hwnd, &mut title_buf);
        let title = if title_len > 0 {
            String::from_utf16_lossy(&title_buf[..title_len as usize])
        } else {
            format!("Window {}", hwnd.0)
        };

        // 跳过空标题的窗口
        if title.trim().is_empty() {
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

