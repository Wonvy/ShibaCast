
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
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_VM_READ, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT};
    use windows::Win32::Foundation::{HWND, HANDLE, CloseHandle, BOOL};

    pub struct WindowsActiveAppDetector;

    impl WindowsActiveAppDetector {
        pub fn new() -> Self {
            Self
        }
    }

    impl ActiveAppDetector for WindowsActiveAppDetector {
        fn get_active_app(&self) -> Result<ActiveAppInfo, Box<dyn std::error::Error>> {
            unsafe {
                let hwnd = GetForegroundWindow();
                if hwnd.0 == 0 {
                    return Err("No foreground window".into());
                }

                let mut process_id = 0;
                GetWindowThreadProcessId(hwnd, Some(&mut process_id));

                let handle_result = OpenProcess(
                    PROCESS_QUERY_INFORMATION | PROCESS_VM_READ,
                    false,
                    process_id
                );

                if let Ok(handle) = handle_result {
                    let mut buffer = [0u16; 1024];
                    let mut size = buffer.len() as u32;
                    let success = QueryFullProcessImageNameW(
                        handle,
                        PROCESS_NAME_FORMAT(0),
                        windows::core::PWSTR(buffer.as_mut_ptr()),
                        &mut size
                    );

                    let _ = CloseHandle(handle);

                    if success.is_ok() {
                        let path = String::from_utf16_lossy(&buffer[..size as usize]);
                        let name = std::path::Path::new(&path)
                            .file_name()
                            .and_then(|s| s.to_str())
                            .unwrap_or("Unknown")
                            .to_string();

                        return Ok(ActiveAppInfo {
                            app_id: path.clone(),
                            app_name: name,
                        });
                    }
                }

                Ok(ActiveAppInfo {
                    app_id: "windows.unknown".to_string(),
                    app_name: "Unknown".to_string(),
                })
            }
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

