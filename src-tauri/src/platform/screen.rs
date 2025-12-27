use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenInfo {
    pub id: u32,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub is_primary: bool,
}

pub trait ScreenDetector: Send {
    fn get_screens(&self) -> Result<Vec<ScreenInfo>, Box<dyn std::error::Error>>;
    #[allow(dead_code)]
    fn get_screen_at_point(&self, x: i32, y: i32) -> Result<Option<ScreenInfo>, Box<dyn std::error::Error>>;
}

#[cfg(target_os = "windows")]
pub fn create_screen_detector() -> Box<dyn ScreenDetector> {
    Box::new(windows_impl::WindowsScreenDetector::new())
}

#[cfg(target_os = "macos")]
pub fn create_screen_detector() -> Box<dyn ScreenDetector> {
    Box::new(macos_impl::MacOSScreenDetector::new())
}

#[cfg(target_os = "linux")]
pub fn create_screen_detector() -> Box<dyn ScreenDetector> {
    Box::new(linux_impl::LinuxScreenDetector::new())
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
pub fn create_screen_detector() -> Box<dyn ScreenDetector> {
    Box::new(UnsupportedScreenDetector)
}

#[allow(dead_code)]
struct UnsupportedScreenDetector;

impl ScreenDetector for UnsupportedScreenDetector {
    fn get_screens(&self) -> Result<Vec<ScreenInfo>, Box<dyn std::error::Error>> {
        Ok(vec![ScreenInfo {
            id: 0,
            name: "Unknown".to_string(),
            x: 0,
            y: 0,
            width: 1920,
            height: 1080,
            is_primary: true,
        }])
    }

    fn get_screen_at_point(&self, _x: i32, _y: i32) -> Result<Option<ScreenInfo>, Box<dyn std::error::Error>> {
        Ok(None)
    }
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use super::{ScreenDetector, ScreenInfo};
    use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTOPRIMARY};
    use windows::Win32::Foundation::{LPARAM, BOOL};

    pub struct WindowsScreenDetector;

    impl WindowsScreenDetector {
        pub fn new() -> Self {
            Self
        }
    }

    impl ScreenDetector for WindowsScreenDetector {
        fn get_screens(&self) -> Result<Vec<ScreenInfo>, Box<dyn std::error::Error>> {
            let mut screens: Vec<ScreenInfo> = Vec::new();

            unsafe {
                let result = EnumDisplayMonitors(
                    None,
                    None,
                    Some(enum_monitor_callback),
                    LPARAM(&mut screens as *mut Vec<ScreenInfo> as isize),
                );
                if !result.as_bool() {
                    return Err("Failed to enumerate monitors".into());
                }
            }

            // 为每个屏幕分配 ID
            let mut id = 0u32;
            for screen in &mut screens {
                screen.id = id;
                id += 1;
            }

            Ok(screens)
        }

        fn get_screen_at_point(&self, x: i32, y: i32) -> Result<Option<ScreenInfo>, Box<dyn std::error::Error>> {
            use windows::Win32::Foundation::POINT;
            
            let point = POINT { x, y };
            let hmonitor = unsafe {
                MonitorFromPoint(point, MONITOR_DEFAULTTOPRIMARY)
            };

            // 检查是否为有效句柄
            if hmonitor.0 == 0 {
                return Ok(None);
            }

            let mut monitor_info = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };

            unsafe {
                let result = GetMonitorInfoW(hmonitor, &mut monitor_info);
                if !result.as_bool() {
                    return Ok(None);
                }
            }

            let screen = ScreenInfo {
                id: 0,
                name: format!("Monitor {}", hmonitor.0),
                x: monitor_info.rcMonitor.left,
                y: monitor_info.rcMonitor.top,
                width: (monitor_info.rcMonitor.right - monitor_info.rcMonitor.left) as u32,
                height: (monitor_info.rcMonitor.bottom - monitor_info.rcMonitor.top) as u32,
                is_primary: (monitor_info.dwFlags & 1) != 0, // MONITORINFOF_PRIMARY
            };

            Ok(Some(screen))
        }
    }

    unsafe extern "system" fn enum_monitor_callback(
        hmonitor: windows::Win32::Graphics::Gdi::HMONITOR,
        _hdc: windows::Win32::Graphics::Gdi::HDC,
        _lprc: *mut windows::Win32::Foundation::RECT,
        lparam: LPARAM,
    ) -> BOOL {
        let screens = &mut *(lparam.0 as *mut Vec<ScreenInfo>);
        
        let mut monitor_info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };

        let result = GetMonitorInfoW(hmonitor, &mut monitor_info);
        if result.as_bool() {
            screens.push(ScreenInfo {
                id: screens.len() as u32,
                name: format!("Monitor {}", hmonitor.0),
                x: monitor_info.rcMonitor.left,
                y: monitor_info.rcMonitor.top,
                width: (monitor_info.rcMonitor.right - monitor_info.rcMonitor.left) as u32,
                height: (monitor_info.rcMonitor.bottom - monitor_info.rcMonitor.top) as u32,
                is_primary: (monitor_info.dwFlags & 1) != 0,
            });
        }

        use windows::Win32::Foundation::BOOL;
        BOOL::from(true) // 继续枚举
    }
}

#[cfg(target_os = "macos")]
mod macos_impl {
    use super::{ScreenDetector, ScreenInfo};

    pub struct MacOSScreenDetector;

    impl MacOSScreenDetector {
        pub fn new() -> Self {
            Self
        }
    }

    impl ScreenDetector for MacOSScreenDetector {
        fn get_screens(&self) -> Result<Vec<ScreenInfo>, Box<dyn std::error::Error>> {
            // TODO: 使用 CoreGraphics API
            Ok(vec![ScreenInfo {
                id: 0,
                name: "Main Display".to_string(),
                x: 0,
                y: 0,
                width: 1920,
                height: 1080,
                is_primary: true,
            }])
        }

        fn get_screen_at_point(&self, _x: i32, _y: i32) -> Result<Option<ScreenInfo>, Box<dyn std::error::Error>> {
            Ok(None)
        }
    }
}

#[cfg(target_os = "linux")]
mod linux_impl {
    use super::{ScreenDetector, ScreenInfo};

    pub struct LinuxScreenDetector;

    impl LinuxScreenDetector {
        pub fn new() -> Self {
            Self
        }
    }

    impl ScreenDetector for LinuxScreenDetector {
        fn get_screens(&self) -> Result<Vec<ScreenInfo>, Box<dyn std::error::Error>> {
            // TODO: 使用 X11 API
            Ok(vec![ScreenInfo {
                id: 0,
                name: "Display".to_string(),
                x: 0,
                y: 0,
                width: 1920,
                height: 1080,
                is_primary: true,
            }])
        }

        fn get_screen_at_point(&self, _x: i32, _y: i32) -> Result<Option<ScreenInfo>, Box<dyn std::error::Error>> {
            Ok(None)
        }
    }
}

