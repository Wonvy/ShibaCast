
#[derive(Debug, Clone)]
pub struct ActiveAppInfo {
    pub app_id: String,
    pub app_name: String,
}

pub trait ActiveAppDetector: Send {
    fn get_active_app(&self) -> Result<ActiveAppInfo, Box<dyn std::error::Error>>;
}

#[cfg(target_os = "windows")]
pub fn create_active_app_detector() -> Box<dyn ActiveAppDetector> {
    Box::new(windows_impl::WindowsActiveAppDetector::new())
}

#[cfg(target_os = "macos")]
pub fn create_active_app_detector() -> Box<dyn ActiveAppDetector> {
    Box::new(macos_impl::MacOSActiveAppDetector::new())
}

#[cfg(target_os = "linux")]
pub fn create_active_app_detector() -> Box<dyn ActiveAppDetector> {
    Box::new(linux_impl::LinuxActiveAppDetector::new())
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
pub fn create_active_app_detector() -> Box<dyn ActiveAppDetector> {
    Box::new(UnsupportedActiveAppDetector)
}

#[allow(dead_code)]
struct UnsupportedActiveAppDetector;

impl ActiveAppDetector for UnsupportedActiveAppDetector {
    fn get_active_app(&self) -> Result<ActiveAppInfo, Box<dyn std::error::Error>> {
        Ok(ActiveAppInfo {
            app_id: "unknown".to_string(),
            app_name: "Unknown".to_string(),
        })
    }
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use super::ActiveAppDetector;
    use super::ActiveAppInfo;

    pub struct WindowsActiveAppDetector;

    impl WindowsActiveAppDetector {
        pub fn new() -> Self {
            Self
        }
    }

    impl ActiveAppDetector for WindowsActiveAppDetector {
        fn get_active_app(&self) -> Result<ActiveAppInfo, Box<dyn std::error::Error>> {
            // TODO: 使用 Windows API 获取前台窗口信息
            Ok(ActiveAppInfo {
                app_id: "windows.unknown".to_string(),
                app_name: "Unknown".to_string(),
            })
        }
    }
}

#[cfg(target_os = "macos")]
mod macos_impl {
    use super::ActiveAppDetector;
    use super::ActiveAppInfo;

    pub struct MacOSActiveAppDetector;

    impl MacOSActiveAppDetector {
        pub fn new() -> Self {
            Self
        }
    }

    impl ActiveAppDetector for MacOSActiveAppDetector {
        fn get_active_app(&self) -> Result<ActiveAppInfo, Box<dyn std::error::Error>> {
            // TODO: 使用 macOS API 获取前台应用信息
            Ok(ActiveAppInfo {
                app_id: "macos.unknown".to_string(),
                app_name: "Unknown".to_string(),
            })
        }
    }
}

#[cfg(target_os = "linux")]
mod linux_impl {
    use super::ActiveAppDetector;
    use super::ActiveAppInfo;

    pub struct LinuxActiveAppDetector;

    impl LinuxActiveAppDetector {
        pub fn new() -> Self {
            Self
        }
    }

    impl ActiveAppDetector for LinuxActiveAppDetector {
        fn get_active_app(&self) -> Result<ActiveAppInfo, Box<dyn std::error::Error>> {
            // TODO: 使用 X11/Wayland API 获取前台窗口信息
            Ok(ActiveAppInfo {
                app_id: "linux.unknown".to_string(),
                app_name: "Unknown".to_string(),
            })
        }
    }
}

