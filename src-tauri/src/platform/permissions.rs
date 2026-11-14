
#[allow(dead_code)]
pub enum Permission {
    Accessibility,
    ScreenRecording,
    InputMonitoring,
}

#[allow(dead_code)]
pub trait PermissionChecker: Send {
    fn check_permission(&self, permission: Permission) -> Result<bool, Box<dyn std::error::Error>>;
    fn request_permission(&self, permission: Permission) -> Result<(), Box<dyn std::error::Error>>;
}

#[cfg(target_os = "macos")]
#[allow(dead_code)]
pub fn create_permission_checker() -> Box<dyn PermissionChecker> {
    Box::new(macos_impl::MacOSPermissionChecker::new())
}

#[cfg(target_os = "windows")]
#[allow(dead_code)]
pub fn create_permission_checker() -> Box<dyn PermissionChecker> {
    Box::new(windows_impl::WindowsPermissionChecker::new())
}

#[cfg(target_os = "linux")]
#[allow(dead_code)]
pub fn create_permission_checker() -> Box<dyn PermissionChecker> {
    Box::new(linux_impl::LinuxPermissionChecker::new())
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
#[allow(dead_code)]
pub fn create_permission_checker() -> Box<dyn PermissionChecker> {
    Box::new(UnsupportedPermissionChecker)
}

#[allow(dead_code)]
struct UnsupportedPermissionChecker;

impl PermissionChecker for UnsupportedPermissionChecker {
    fn check_permission(&self, _permission: Permission) -> Result<bool, Box<dyn std::error::Error>> {
        Ok(true)
    }

    fn request_permission(&self, _permission: Permission) -> Result<(), Box<dyn std::error::Error>> {
        Ok(())
    }
}

#[cfg(target_os = "macos")]
mod macos_impl {
    use super::{Permission, PermissionChecker};

    pub struct MacOSPermissionChecker;

    impl MacOSPermissionChecker {
        pub fn new() -> Self {
            Self
        }
    }

    impl PermissionChecker for MacOSPermissionChecker {
        fn check_permission(&self, permission: Permission) -> Result<bool, Box<dyn std::error::Error>> {
            use crate::platform::macos;
            Ok(match permission {
                Permission::Accessibility => macos::has_accessibility_access(),
                Permission::ScreenRecording => macos::has_screen_capture_access(),
                Permission::InputMonitoring => macos::has_input_monitoring_access(),
            })
        }

        fn request_permission(&self, permission: Permission) -> Result<(), Box<dyn std::error::Error>> {
            use crate::platform::macos;
            // 系统只在首次请求时弹窗；之后需要用户到“系统设置”里手动开启，所以同时打开对应的设置页。
            let pane = match permission {
                Permission::Accessibility => "Privacy_Accessibility",
                Permission::ScreenRecording => { macos::request_screen_capture_access(); "Privacy_ScreenCapture" }
                Permission::InputMonitoring => { macos::request_input_monitoring_access(); "Privacy_ListenEvent" }
            };
            std::process::Command::new("open")
                .arg(format!("x-apple.systempreferences:com.apple.preference.security?{pane}"))
                .spawn()?;
            Ok(())
        }
    }
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use super::{Permission, PermissionChecker};

    #[allow(dead_code)]
    pub struct WindowsPermissionChecker;

    impl WindowsPermissionChecker {
        #[allow(dead_code)]
        pub fn new() -> Self {
            Self
        }
    }

    impl PermissionChecker for WindowsPermissionChecker {
        fn check_permission(&self, _permission: Permission) -> Result<bool, Box<dyn std::error::Error>> {
            // Windows 通常不需要特殊权限
            Ok(true)
        }

        fn request_permission(&self, _permission: Permission) -> Result<(), Box<dyn std::error::Error>> {
            Ok(())
        }
    }
}

#[cfg(target_os = "linux")]
mod linux_impl {
    use super::{Permission, PermissionChecker};

    pub struct LinuxPermissionChecker;

    impl LinuxPermissionChecker {
        pub fn new() -> Self {
            Self
        }
    }

    impl PermissionChecker for LinuxPermissionChecker {
        fn check_permission(&self, _permission: Permission) -> Result<bool, Box<dyn std::error::Error>> {
            // Linux 权限检查取决于桌面环境
            Ok(true)
        }

        fn request_permission(&self, _permission: Permission) -> Result<(), Box<dyn std::error::Error>> {
            Ok(())
        }
    }
}

