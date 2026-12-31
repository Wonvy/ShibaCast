use crate::services::recording_service::RecordingRect;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WindowInfo {
    pub id: String,
    pub title: String,
    pub rect: RecordingRect,
    pub is_minimized: bool,
    pub is_maximized: bool,
    pub is_visible: bool,
    pub process_name: Option<String>, // 进程名（如 "chrome.exe", "code.exe"）
    pub process_path: Option<String>, // 进程完整路径
    pub icon: Option<String>,         // base64 PNG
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
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, POINT, BOOL, WPARAM};
    use windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES;
    use windows::Win32::UI::Shell::{ExtractIconExW, SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON, SHGFI_SMALLICON};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowRect, GetWindowTextW, GetWindowTextLengthW, IsWindowVisible, IsIconic, IsZoomed, WindowFromPoint,
        GWL_EXSTYLE, WS_EX_TOOLWINDOW, WS_EX_APPWINDOW, GetWindowLongW,
        SendMessageTimeoutW, SMTO_ABORTIFHUNG, WM_GETICON, ICON_SMALL, ICON_BIG, GetClassLongPtrW, GCLP_HICONSM, GCLP_HICON,
        GetWindowThreadProcessId,
        GetWindow, GetParent, GetShellWindow, GetDesktopWindow, GW_OWNER,
        GetIconInfo, DestroyIcon, ICONINFO, HICON,
    };
    const ICON_SMALL2: usize = 2;
    unsafe fn bounded_icon_message(hwnd: HWND, kind: usize) -> windows::Win32::Foundation::LRESULT {
        let mut result = 0usize;
        let ok = SendMessageTimeoutW(hwnd, WM_GETICON, WPARAM(kind), LPARAM(0), SMTO_ABORTIFHUNG, 100, Some(&mut result));
        windows::Win32::Foundation::LRESULT(if ok.0 == 0 { 0 } else { result as isize })
    }
    use windows::Win32::Graphics::Gdi::MonitorFromWindow;
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS, DWMWA_CLOAKED};
    use windows::Win32::Graphics::Gdi::{
        GetObjectW, GetDIBits, DeleteObject,
        BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, RGBQUAD,
        GetDC, ReleaseDC,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::System::ProcessStatus::GetModuleFileNameExW;
    use windows::Win32::Foundation::HMODULE;
    use std::collections::HashMap;
    use std::os::windows::ffi::OsStrExt;
    use std::path::PathBuf;
    use std::sync::{Mutex, OnceLock};
    use base64::{Engine, engine::general_purpose::STANDARD as Base64};
    use image::ImageEncoder;

    static EXE_ICON_CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();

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

    // 获取窗口的进程信息（优先使用 QueryFullProcessImageNameW，配合 PROCESS_QUERY_LIMITED_INFORMATION 稳定可用）
    unsafe fn get_window_process_info(hwnd: HWND) -> (Option<String>, Option<String>) {
        let mut process_id: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut process_id));
        
        if process_id == 0 {
            return (None, None);
        }

        let process_handle = match OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION,
            false,
            process_id,
        ) {
            Ok(h) => h,
            Err(_) => return (None, None),
        };

        let mut path_buf = vec![0u16; 1024];
        let mut buf_len = path_buf.len() as u32;
        let process_path = if QueryFullProcessImageNameW(
            process_handle,
            PROCESS_NAME_FORMAT(0),
            PWSTR(path_buf.as_mut_ptr()),
            &mut buf_len,
        )
        .is_ok()
            && buf_len > 0
        {
            Some(String::from_utf16_lossy(&path_buf[..buf_len as usize]))
        } else {
            let path_len = GetModuleFileNameExW(process_handle, HMODULE::default(), &mut path_buf);
            if path_len > 0 {
                Some(String::from_utf16_lossy(&path_buf[..path_len as usize]))
            } else {
                None
            }
        };

        let _ = CloseHandle(process_handle);

        // 从路径提取进程名（文件名）
        let process_name = process_path.as_ref().and_then(|path| {
            PathBuf::from(path)
                .file_name()
                .and_then(|name| name.to_str())
                .map(|s| s.to_string())
        });

        (process_name, process_path)
    }
    
    // 将 HICON 转换为 PNG base64（不销毁调用方传入的 HICON，仅释放 GetIconInfo 新建的位图对象）
    unsafe fn hicon_to_png_base64(hicon: HICON) -> Option<String> {
        if hicon.is_invalid() {
            return None;
        }

        let mut icon_info = ICONINFO::default();
        if GetIconInfo(hicon, &mut icon_info).is_err() {
            return None;
        }

        let color_bmp = icon_info.hbmColor;
        let mask_bmp = icon_info.hbmMask;

        let cleanup = || {
            if !color_bmp.is_invalid() { let _ = DeleteObject(color_bmp); }
            if !mask_bmp.is_invalid() { let _ = DeleteObject(mask_bmp); }
        };

        if color_bmp.is_invalid() {
            cleanup();
            return None;
        }

        // 获取位图信息
        let mut bmp = BITMAP::default();
        if GetObjectW(
            color_bmp,
            std::mem::size_of::<BITMAP>() as i32,
            Some(&mut bmp as *mut _ as *mut std::ffi::c_void),
        ) == 0
        {
            cleanup();
            return None;
        }

        let width = bmp.bmWidth.unsigned_abs();
        let height = bmp.bmHeight.unsigned_abs();
        if width == 0 || height == 0 || width > 512 || height > 512 {
            cleanup();
            return None;
        }

        // 准备 DIB 获取像素 (BGRA)
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width as i32,
                biHeight: -(height as i32), // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0 as u32,
                ..Default::default()
            },
            bmiColors: [RGBQUAD::default(); 1],
        };

        let mut pixels: Vec<u8> = vec![0u8; (width * height * 4) as usize];

        let hdc = GetDC(HWND(0));
        if hdc.is_invalid() {
            cleanup();
            return None;
        }

        let res = GetDIBits(
            hdc,
            color_bmp,
            0,
            height,
            Some(pixels.as_mut_ptr() as *mut std::ffi::c_void),
            &mut bmi,
            DIB_RGB_COLORS,
        );

        if res == 0 {
            let _ = ReleaseDC(HWND(0), hdc);
            cleanup();
            return None;
        }

        // 转换 BGRA -> RGBA
        let mut has_alpha = false;
        for chunk in pixels.chunks_exact_mut(4) {
            chunk.swap(0, 2); // B <-> R
            if chunk[3] != 0 {
                has_alpha = true;
            }
        }

        // 兼容老式 24bpp / 掩码图标：alpha 全为 0 时从 hbmMask 还原透明度，避免整张图标完全透明
        if !has_alpha {
            let mut applied_mask = false;
            if !mask_bmp.is_invalid() {
                let mut mask_bmi = BITMAPINFO {
                    bmiHeader: BITMAPINFOHEADER {
                        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                        biWidth: width as i32,
                        biHeight: -(height as i32),
                        biPlanes: 1,
                        biBitCount: 32,
                        biCompression: BI_RGB.0 as u32,
                        ..Default::default()
                    },
                    bmiColors: [RGBQUAD::default(); 1],
                };
                let mut mask_pixels = vec![0u8; (width * height * 4) as usize];
                if GetDIBits(
                    hdc,
                    mask_bmp,
                    0,
                    height,
                    Some(mask_pixels.as_mut_ptr() as *mut std::ffi::c_void),
                    &mut mask_bmi,
                    DIB_RGB_COLORS,
                ) != 0
                {
                    let mut any_opaque = false;
                    for (px, mask_px) in pixels.chunks_exact_mut(4).zip(mask_pixels.chunks_exact(4)) {
                        // Windows 图标掩码中 0 表示不透明像素，非 0 表示透明像素
                        let opaque = mask_px[0] == 0 && mask_px[1] == 0 && mask_px[2] == 0;
                        px[3] = if opaque { 255 } else { 0 };
                        if opaque { any_opaque = true; }
                    }
                    applied_mask = any_opaque;
                }
            }
            if !applied_mask {
                let has_color = pixels.chunks_exact(4).any(|px| px[0] != 0 || px[1] != 0 || px[2] != 0);
                if has_color {
                    for px in pixels.chunks_exact_mut(4) {
                        px[3] = 255;
                    }
                }
            }
        }

        let _ = ReleaseDC(HWND(0), hdc);
        cleanup();

        if !pixels.chunks_exact(4).any(|px| px[3] > 0) {
            return None;
        }

        // 编码 PNG
        let mut buf = Vec::new();
        {
            let encoder = image::codecs::png::PngEncoder::new(&mut buf);
            if encoder.write_image(&pixels, width, height, image::ColorType::Rgba8).is_err() {
                return None;
            }
        }

        Some(Base64.encode(buf))
    }

    // 从可执行文件路径提取程序图标（SHGetFileInfoW + ExtractIconExW 双兜底），带内存缓存
    unsafe fn get_exe_icon_base64(path: &str) -> Option<String> {
        let key = path.to_lowercase();
        let cache = EXE_ICON_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
        if let Ok(guard) = cache.lock() {
            if let Some(cached) = guard.get(&key) {
                return cached.clone();
            }
        }

        let wide: Vec<u16> = std::ffi::OsStr::new(path)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();

        let mut extracted: Option<String> = None;

        for flag in [SHGFI_ICON | SHGFI_LARGEICON, SHGFI_ICON | SHGFI_SMALLICON] {
            let mut shfi = SHFILEINFOW::default();
            let res = SHGetFileInfoW(
                PCWSTR(wide.as_ptr()),
                FILE_FLAGS_AND_ATTRIBUTES(0),
                Some(&mut shfi),
                std::mem::size_of::<SHFILEINFOW>() as u32,
                flag,
            );
            if res != 0 && !shfi.hIcon.is_invalid() {
                let png = hicon_to_png_base64(shfi.hIcon);
                let _ = DestroyIcon(shfi.hIcon);
                if png.is_some() {
                    extracted = png;
                    break;
                }
            }
        }

        if extracted.is_none() {
            let mut large = HICON::default();
            let mut small = HICON::default();
            let count = ExtractIconExW(PCWSTR(wide.as_ptr()), 0, Some(&mut large), Some(&mut small), 1);
            if count > 0 {
                if !large.is_invalid() {
                    extracted = hicon_to_png_base64(large);
                    let _ = DestroyIcon(large);
                }
                if !small.is_invalid() {
                    if extracted.is_none() {
                        extracted = hicon_to_png_base64(small);
                    }
                    let _ = DestroyIcon(small);
                }
            }
        }

        if let Ok(mut guard) = cache.lock() {
            if guard.len() > 256 {
                guard.clear();
            }
            guard.insert(key, extracted.clone());
        }

        extracted
    }

    // 获取窗口图标（HICON -> base64；窗口本身无图标时回退到 exe 程序图标，兼容 Electron / Chrome / 现代应用）
    unsafe fn get_window_icon_base64(hwnd: HWND, process_path: Option<&str>) -> Option<String> {
        let candidates = [
            bounded_icon_message(hwnd, ICON_BIG as usize).0,
            bounded_icon_message(hwnd, ICON_SMALL2).0,
            bounded_icon_message(hwnd, ICON_SMALL as usize).0,
            GetClassLongPtrW(hwnd, GCLP_HICON) as isize,
            GetClassLongPtrW(hwnd, GCLP_HICONSM) as isize,
        ];

        for raw in candidates {
            if raw != 0 {
                if let Some(png) = hicon_to_png_base64(HICON(raw)) {
                    return Some(png);
                }
            }
        }

        if let Some(path) = process_path {
            if let Some(png) = get_exe_icon_base64(path) {
                return Some(png);
            }
        }

        None
    }

    // 获取窗口边界（使用 DWM 扩展边界，包含窗口阴影等）
    unsafe fn get_window_bounds(hwnd: HWND) -> Option<windows::Win32::Foundation::RECT> {
        let mut rect = windows::Win32::Foundation::RECT::default();
        
        // 优先使用 DWM 扩展边界（包含阴影等视觉效果）
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut rect as *mut _ as *mut std::ffi::c_void,
            std::mem::size_of::<windows::Win32::Foundation::RECT>() as u32,
        ).is_ok() {
            return Some(rect);
        }
        
        // 回退到 GetWindowRect
        if GetWindowRect(hwnd, &mut rect).is_ok() {
            Some(rect)
        } else {
            None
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

            // 获取进程信息
            let (process_name, process_path) = unsafe { get_window_process_info(hwnd) };

            let icon = unsafe { get_window_icon_base64(hwnd, process_path.as_deref()) };

            let window_info = WindowInfo {
                id: format!("{}", hwnd.0),
                title,
                rect: RecordingRect {
                    x: rect.left,
                    y: rect.top,
                    width: (rect.right - rect.left) as u32,
                    height: (rect.bottom - rect.top) as u32,
                },
                is_minimized: unsafe { IsIconic(hwnd).as_bool() },
                is_maximized: unsafe { IsZoomed(hwnd).as_bool() },
                is_visible: unsafe { IsWindowVisible(hwnd).as_bool() },
                process_name,
                process_path,
                icon,
            };

            Ok(Some(window_info))
        }

        fn get_window_icon(&self, window_id: &str) -> Result<Option<String>, Box<dyn std::error::Error>> {
            let hwnd = HWND(window_id.parse::<isize>()?);
            let (_, process_path) = unsafe { get_window_process_info(hwnd) };
            Ok(unsafe { get_window_icon_base64(hwnd, process_path.as_deref()) })
        }
    }

    #[allow(dead_code)]
    unsafe extern "system" fn enum_window_callback(
        hwnd: HWND,
        lparam: LPARAM,
    ) -> BOOL {
        let windows = &mut *(lparam.0 as *mut Vec<WindowInfo>);

        // 目标：尽可能贴近 Alt+Tab 的“主窗口列表”，避免把后台/工具/临时窗口全列出来。
        // 规则要点：
        // - 排除 Shell 窗口
        // - 必须是可见窗口，或处于最小化状态（仍可录屏/选择）
        // - 排除 owned window（除非明确是 app window）
        // - 工具窗口默认排除（浏览器等少数例外）
        
        // 跳过 shell window
        if hwnd == GetShellWindow() {
            return BOOL::from(true);
        }

        // 获取窗口边界（使用 DWM 扩展边界，更准确）
        let rect = match get_window_bounds(hwnd) {
            Some(r) => r,
            None => return BOOL::from(true),
        };

        // 多显示器支持：检查窗口是否在任何显示器上
        // MonitorFromWindow 会返回窗口所在的显示器句柄，如果窗口不在任何显示器上则返回 NULL
        let monitor = MonitorFromWindow(hwnd, windows::Win32::Graphics::Gdi::MONITOR_DEFAULTTONULL);
        let is_on_screen = monitor.0 != 0;

        // 可见性检查：可见 or 最小化 or 在另一个屏幕上
        // 注意：IsWindowVisible 对另一个屏幕的窗口可能返回 false，所以需要额外检查
        let is_visible = IsWindowVisible(hwnd).as_bool();
        let is_iconic = IsIconic(hwnd).as_bool();

        // 检查窗口是否被 DWM cloaking（例如后台 UWP/最小化到任务栏的隐藏窗口）
        let mut cloaked: u32 = 0;
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut _ as *mut std::ffi::c_void,
            std::mem::size_of::<u32>() as u32,
        ).is_ok() {
            if cloaked != 0 {
                return BOOL::from(true);
            }
        }
        
        // 如果窗口不在任何屏幕上，且不可见且未最小化，则跳过
        if !is_on_screen && !is_visible && !is_iconic {
            return BOOL::from(true);
        }

        // 过滤掉太小的窗口（这些可能是真正隐藏的窗口）
        let width = (rect.right - rect.left) as u32;
        let height = (rect.bottom - rect.top) as u32;
        if width < 50 || height < 50 {
            return BOOL::from(true);
        }

        // 获取窗口扩展样式（用于判断是否会在任务栏显示）
        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE);
        let is_app_window = (ex_style & (WS_EX_APPWINDOW.0 as i32)) != 0;
        let is_tool_window = (ex_style & (WS_EX_TOOLWINDOW.0 as i32)) != 0;
        
        // 检查窗口层级：获取 owner 和 parent
        let owner = GetWindow(hwnd, GW_OWNER);
        let parent = GetParent(hwnd);
        
        // 任务栏窗口判断规则（更严格）：
        // 1. 必须是顶层窗口（无 parent，或 parent 是桌面）
        // 2. 如果有 owner，必须是 app window（WS_EX_APPWINDOW）
        // 3. 不能是工具窗口（除非是 app window）
        
        // 规则 1: 检查是否是顶层窗口
        // parent 为 0 或桌面窗口表示是顶层窗口
        let is_top_level = parent.0 == 0 || parent == GetDesktopWindow();
        
        // 规则 2: 如果有 owner，必须是 app window
        if owner.0 != 0 && !is_app_window {
            return BOOL::from(true);
        }
        
        // 规则 3: 工具窗口默认排除，除非是 app window（app window 会在任务栏显示）
        if is_tool_window && !is_app_window {
            // 对浏览器进程开例外（Chrome/Edge 可能使用特殊窗口样式）
            let (process_name, _) = get_window_process_info(hwnd);
            let is_browser = process_name.as_ref().map(|name| {
                let name_lower = name.to_lowercase();
                name_lower.contains("chrome") || name_lower.contains("msedge") || 
                name_lower.contains("firefox") || name_lower.contains("opera")
            }).unwrap_or(false);
            
            if !is_browser {
                return BOOL::from(true);
            }
        }
        
        // 获取进程信息（用于过滤/分组，提前获取以便在规则 4 中使用）
        let (process_name, process_path) = get_window_process_info(hwnd);
        
        // 规则 4: 保留顶层无 owner 的窗口，即便没有 WS_EX_APPWINDOW
        // 仍然排除工具窗口/黑名单/无标题等
        if !is_app_window && (!is_top_level || owner.0 != 0) {
            return BOOL::from(true);
        }
        
        // 进程名黑名单：过滤后台服务、守护进程、子窗口进程等
        if let Some(ref proc_name) = process_name {
            let name_lower = proc_name.to_lowercase();
            let blacklisted = [
                // UWP 应用宿主（不应该单独显示）
                "applicationframehost.exe",
                // WebView 子窗口
                "msedgewebview2.exe",
                "msedgewebview2host.exe",
                // Adobe 后台进程
                "adobecollabsync.exe",
                "apsdaemon.exe",
                "adobeipcbroker.exe",
                // 系统服务/通知
                "acpowernotification.exe",
                "mspcmanager.exe",
                // 输入法/更新进程
                "wetype_update.exe",
                "wetype.exe",
                // 驱动/硬件相关
                "nvdisplay.container.exe",
                "nvcontainer.exe",
                // VPN/网络工具
                "vpnui.exe",
                // 其他后台进程
                "runtimebroker.exe",
                "dwm.exe",
                "winlogon.exe",
                "csrss.exe",
                "svchost.exe",
                "explorer.exe", // 文件资源管理器本身不应该出现在列表中
            ];
            
            if blacklisted.iter().any(|&black| name_lower == black) {
                return BOOL::from(true);
            }
        }

        // 标题：尽量只保留有标题的窗口（更接近 Alt+Tab）
        // 但浏览器/部分应用可能标题获取失败，所以对浏览器进程放宽。
        let title_len = GetWindowTextLengthW(hwnd);
        let mut title = String::new();
        if title_len > 0 {
            let mut title_buf = vec![0u16; (title_len as usize).saturating_add(1).max(16)];
            let got = GetWindowTextW(hwnd, &mut title_buf);
            if got > 0 {
                title = String::from_utf16_lossy(&title_buf[..got as usize]);
            }
        }

        let is_browser = process_name.as_ref().map(|name| {
            let name_lower = name.to_lowercase();
            name_lower.contains("chrome") || name_lower.contains("msedge") ||
                name_lower.contains("firefox") || name_lower.contains("opera")
        }).unwrap_or(false);

        // 更严格：必须有标题，除非是浏览器主进程
        if title.trim().is_empty() && !is_browser {
            return BOOL::from(true);
        }
        
        // 额外检查：如果窗口标题是进程名本身（没有实际标题），可能是后台窗口
        if let Some(ref proc_name) = process_name {
            let proc_name_no_ext = proc_name.trim_end_matches(".exe").trim_end_matches(".EXE");
            if title.trim().to_lowercase() == proc_name_no_ext.to_lowercase() {
                // 标题就是进程名，可能是后台窗口，除非是浏览器
                if !is_browser {
                    return BOOL::from(true);
                }
            }
        }

        let icon = unsafe { get_window_icon_base64(hwnd, process_path.as_deref()) };

        windows.push(WindowInfo {
            id: format!("{}", hwnd.0),
            title,
            rect: RecordingRect {
                x: rect.left,
                y: rect.top,
                width,
                height,
            },
            is_minimized: is_iconic,
            is_maximized: unsafe { IsZoomed(hwnd).as_bool() },
            is_visible,
            process_name,
            process_path,
            icon,
        });

        BOOL::from(true)
    }
}

#[cfg(target_os = "macos")]
mod macos_impl {
    use super::{WindowDetector, WindowInfo};
    use crate::platform::macos;
    use crate::services::recording_service::RecordingRect;
    use core_foundation::array::CFArray;
    use core_foundation::base::{CFType, TCFType};
    use core_foundation::dictionary::CFDictionary;
    use core_foundation::number::CFNumber;
    use core_foundation::string::CFString;

    pub struct MacOSWindowDetector;

    impl MacOSWindowDetector {
        pub fn new() -> Self {
            Self
        }
    }

    type WindowDict = CFDictionary<CFString, CFType>;

    fn number(dict: &WindowDict, key: &'static str) -> Option<i64> {
        dict.find(CFString::from_static_string(key)).and_then(|value| value.downcast::<CFNumber>()).and_then(|n| n.to_i64())
    }

    fn string(dict: &WindowDict, key: &'static str) -> Option<String> {
        dict.find(CFString::from_static_string(key)).and_then(|value| value.downcast::<CFString>()).map(|s| s.to_string())
    }

    /// 屏幕上的普通窗口，按从前到后的顺序返回。
    fn list_windows() -> Vec<WindowInfo> {
        // kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements
        let raw = unsafe { macos::CGWindowListCopyWindowInfo(1 | 16, 0) };
        if raw.is_null() { return vec![]; }
        let windows: CFArray<WindowDict> = unsafe { CFArray::wrap_under_create_rule(raw as _) };
        let own_pid = std::process::id() as i64;
        let mut result = Vec::new();
        for dict in windows.iter() {
            // layer 0 是普通应用窗口；菜单栏、程序坞、浮层等在其它层。
            if number(&dict, "kCGWindowLayer") != Some(0) { continue; }
            if number(&dict, "kCGWindowOwnerPID") == Some(own_pid) { continue; }
            let Some(id) = number(&dict, "kCGWindowNumber") else { continue };
            let Some(bounds) = dict.find(CFString::from_static_string("kCGWindowBounds")) else { continue };
            let mut rect = macos::CGRect::default();
            if !unsafe { macos::CGRectMakeWithDictionaryRepresentation(bounds.as_CFTypeRef() as _, &mut rect) } { continue; }
            let (x, y, width, height) = macos::rect_to_pixels(&rect);
            if width < 40 || height < 40 { continue; }
            let owner = string(&dict, "kCGWindowOwnerName");
            // 没有“屏幕录制”权限时系统不提供窗口标题，这时退回到应用名称。
            let title = string(&dict, "kCGWindowName").filter(|t| !t.trim().is_empty()).or_else(|| owner.clone()).unwrap_or_default();
            result.push(WindowInfo {
                id: id.to_string(),
                title,
                rect: RecordingRect { x, y, width, height },
                is_minimized: false,
                is_maximized: false,
                is_visible: true,
                process_name: owner,
                process_path: None,
                icon: None,
            });
        }
        result
    }

    impl WindowDetector for MacOSWindowDetector {
        fn get_windows(&self) -> Result<Vec<WindowInfo>, Box<dyn std::error::Error>> {
            Ok(list_windows())
        }

        fn get_window_at_point(&self, x: i32, y: i32) -> Result<Option<WindowInfo>, Box<dyn std::error::Error>> {
            Ok(list_windows().into_iter().find(|w| {
                x >= w.rect.x && x < w.rect.x + w.rect.width as i32 && y >= w.rect.y && y < w.rect.y + w.rect.height as i32
            }))
        }

        fn get_window_icon(&self, _window_id: &str) -> Result<Option<String>, Box<dyn std::error::Error>> {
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

        fn get_window_icon(&self, _window_id: &str) -> Result<Option<String>, Box<dyn std::error::Error>> {
            Ok(None)
        }
    }
}

