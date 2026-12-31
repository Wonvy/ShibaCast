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
    /// 去掉任务栏后的可用区域（物理像素）；拿不到时为 None。控制条据此避开任务栏。
    #[serde(default)]
    pub work_area: Option<WorkArea>,
    /// 这块屏幕的缩放比例（1.0 = 100%）；拿不到时为 None。
    #[serde(default)]
    pub scale: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct WorkArea {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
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
            work_area: None,
            scale: None,
        }])
    }

    fn get_screen_at_point(&self, _x: i32, _y: i32) -> Result<Option<ScreenInfo>, Box<dyn std::error::Error>> {
        Ok(None)
    }
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use super::{ScreenDetector, ScreenInfo, WorkArea};
    use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITORINFOEXW, MONITOR_DEFAULTTOPRIMARY};
    use windows::Win32::Foundation::{LPARAM, BOOL};
    use windows::Win32::Graphics::Gdi::EnumDisplayDevicesW;
    use windows::Win32::Graphics::Gdi::DISPLAY_DEVICEW;

    pub struct WindowsScreenDetector;

    impl WindowsScreenDetector {
        pub fn new() -> Self {
            Self
        }
    }

    fn work_area(info: &MONITORINFO) -> WorkArea {
        let rc = info.rcWork;
        WorkArea { x: rc.left, y: rc.top, width: (rc.right - rc.left).max(0) as u32, height: (rc.bottom - rc.top).max(0) as u32 }
    }

    fn monitor_scale(monitor: windows::Win32::Graphics::Gdi::HMONITOR) -> Option<f64> {
        use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
        let (mut dpi_x, mut dpi_y) = (0u32, 0u32);
        unsafe { GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y) }.ok()?;
        (dpi_x > 0).then(|| dpi_x as f64 / 96.0)
    }

    fn get_monitor_name(device_name: &[u16]) -> String {
        let mut device = DISPLAY_DEVICEW {
            cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32,
            ..Default::default()
        };

        unsafe {
            // 首先枚举显示适配器
            if EnumDisplayDevicesW(
                windows::core::PCWSTR(device_name.as_ptr()),
                0,
                &mut device,
                0,
            ).as_bool() {
                let name = String::from_utf16_lossy(&device.DeviceString);
                let trimmed = name.trim_matches(char::from(0)).trim().to_string();
                if !trimmed.is_empty() {
                    return trimmed;
                }
            }
        }
        crate::tr!("未知显示器", "Unknown display").to_string()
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

            let mut monitor_info = MONITORINFOEXW {
                monitorInfo: MONITORINFO {
                    cbSize: std::mem::size_of::<MONITORINFOEXW>() as u32,
                    ..Default::default()
                },
                ..Default::default()
            };

            unsafe {
                let result = GetMonitorInfoW(hmonitor, &mut monitor_info.monitorInfo);
                if !result.as_bool() {
                    return Ok(None);
                }
            }

            let name = get_monitor_name(&monitor_info.szDevice);

            let screen = ScreenInfo {
                id: 0,
                name,
                x: monitor_info.monitorInfo.rcMonitor.left,
                y: monitor_info.monitorInfo.rcMonitor.top,
                width: (monitor_info.monitorInfo.rcMonitor.right - monitor_info.monitorInfo.rcMonitor.left) as u32,
                height: (monitor_info.monitorInfo.rcMonitor.bottom - monitor_info.monitorInfo.rcMonitor.top) as u32,
                is_primary: (monitor_info.monitorInfo.dwFlags & 1) != 0, // MONITORINFOF_PRIMARY
                work_area: Some(work_area(&monitor_info.monitorInfo)),
                scale: monitor_scale(hmonitor),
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
        
        let mut monitor_info = MONITORINFOEXW {
            monitorInfo: MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFOEXW>() as u32,
                ..Default::default()
            },
            ..Default::default()
        };

        let result = GetMonitorInfoW(hmonitor, &mut monitor_info.monitorInfo);
        if result.as_bool() {
            let name = get_monitor_name(&monitor_info.szDevice);
            
            screens.push(ScreenInfo {
                id: screens.len() as u32,
                name,
                x: monitor_info.monitorInfo.rcMonitor.left,
                y: monitor_info.monitorInfo.rcMonitor.top,
                width: (monitor_info.monitorInfo.rcMonitor.right - monitor_info.monitorInfo.rcMonitor.left) as u32,
                height: (monitor_info.monitorInfo.rcMonitor.bottom - monitor_info.monitorInfo.rcMonitor.top) as u32,
                is_primary: (monitor_info.monitorInfo.dwFlags & 1) != 0,
                work_area: Some(work_area(&monitor_info.monitorInfo)),
                scale: monitor_scale(hmonitor),
            });
        }

        use windows::Win32::Foundation::BOOL;
        BOOL::from(true) // 继续枚举
    }
}

#[cfg(target_os = "macos")]
mod macos_impl {
    use super::{ScreenDetector, ScreenInfo};
    use crate::platform::macos;

    pub struct MacOSScreenDetector;

    impl MacOSScreenDetector {
        pub fn new() -> Self {
            Self
        }
    }

    // 坐标与尺寸统一为物理像素（点 × 缩放），与 Windows 实现和 Tauri 的物理坐标保持一致。
    fn to_info(display: &macos::Display) -> ScreenInfo {
        let (x, y) = display.pixel_origin();
        ScreenInfo {
            id: display.index,
            name: if display.is_main { crate::tr!("主显示器", "Main display").to_string() } else { crate::tr!("显示器 {}", "Display {}", display.index + 1) },
            x,
            y,
            width: display.pixel_width,
            height: display.pixel_height,
            is_primary: display.is_main,
            work_area: None,
            scale: None,
        }
    }

    impl ScreenDetector for MacOSScreenDetector {
        fn get_screens(&self) -> Result<Vec<ScreenInfo>, Box<dyn std::error::Error>> {
            let screens: Vec<_> = macos::displays().iter().map(to_info).collect();
            if screens.is_empty() { return Err(crate::tr!("未检测到显示器", "No display detected").into()); }
            Ok(screens)
        }

        fn get_screen_at_point(&self, x: i32, y: i32) -> Result<Option<ScreenInfo>, Box<dyn std::error::Error>> {
            Ok(self.get_screens()?.into_iter().find(|s| x >= s.x && x < s.x + s.width as i32 && y >= s.y && y < s.y + s.height as i32))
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
                work_area: None,
                scale: None,
            }])
        }

        fn get_screen_at_point(&self, _x: i32, _y: i32) -> Result<Option<ScreenInfo>, Box<dyn std::error::Error>> {
            Ok(None)
        }
    }
}

