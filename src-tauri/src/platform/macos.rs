//! macOS 平台公共部分：CoreGraphics FFI、显示器枚举、坐标换算、事件监听线程。
//!
//! 坐标约定：macOS 的全局坐标是“点”（左上角为原点）。应用其余部分沿用 Windows 的
//! “物理像素”约定，这里统一换算为 `像素 = 点 × 该显示器缩放`，与 tao/Tauri 的物理坐标一致。

use std::ffi::c_void;
use std::sync::atomic::{AtomicPtr, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
pub struct CGPoint { pub x: f64, pub y: f64 }
#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
pub struct CGSize { pub width: f64, pub height: f64 }
#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
pub struct CGRect { pub origin: CGPoint, pub size: CGSize }

pub type CGEventRef = *mut c_void;
type CFMachPortRef = *mut c_void;
type CFRunLoopRef = *mut c_void;
type CFRunLoopSourceRef = *mut c_void;
type CGEventTapCallBack = extern "C" fn(proxy: *mut c_void, event_type: u32, event: CGEventRef, user_info: *mut c_void) -> CGEventRef;

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGGetActiveDisplayList(max: u32, displays: *mut u32, count: *mut u32) -> i32;
    fn CGDisplayBounds(display: u32) -> CGRect;
    fn CGMainDisplayID() -> u32;
    fn CGDisplayCopyDisplayMode(display: u32) -> *mut c_void;
    fn CGDisplayModeGetPixelWidth(mode: *mut c_void) -> usize;
    fn CGDisplayModeGetPixelHeight(mode: *mut c_void) -> usize;
    fn CGDisplayModeRelease(mode: *mut c_void);
    fn CGEventTapCreate(tap: u32, place: u32, options: u32, events: u64, callback: CGEventTapCallBack, user_info: *mut c_void) -> CFMachPortRef;
    fn CGEventTapEnable(tap: CFMachPortRef, enable: bool);
    fn CGEventCreate(source: *mut c_void) -> CGEventRef;
    pub fn CGEventGetLocation(event: CGEventRef) -> CGPoint;
    pub fn CGEventGetIntegerValueField(event: CGEventRef, field: u32) -> i64;
    pub fn CGEventGetFlags(event: CGEventRef) -> u64;
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
    fn CGPreflightListenEventAccess() -> bool;
    fn CGRequestListenEventAccess() -> bool;
    pub fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> *const c_void;
    pub fn CGRectMakeWithDictionaryRepresentation(dict: *const c_void, rect: *mut CGRect) -> bool;
}

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    static kCFRunLoopCommonModes: *const c_void;
    fn CFMachPortCreateRunLoopSource(allocator: *const c_void, port: CFMachPortRef, order: isize) -> CFRunLoopSourceRef;
    fn CFRunLoopGetCurrent() -> CFRunLoopRef;
    fn CFRunLoopAddSource(rl: CFRunLoopRef, source: CFRunLoopSourceRef, mode: *const c_void);
    fn CFRunLoopRun();
    fn CFRunLoopStop(rl: CFRunLoopRef);
    fn CFRelease(cf: *const c_void);
}

// ---------- 权限 ----------

pub fn has_screen_capture_access() -> bool { unsafe { CGPreflightScreenCaptureAccess() } }
/// 弹出系统授权提示（每次安装只会弹一次），返回当前是否已授权。
pub fn request_screen_capture_access() -> bool { unsafe { CGRequestScreenCaptureAccess() } }
pub fn has_input_monitoring_access() -> bool { unsafe { CGPreflightListenEventAccess() } }
pub fn request_input_monitoring_access() -> bool { unsafe { CGRequestListenEventAccess() } }
pub fn has_accessibility_access() -> bool { unsafe { AXIsProcessTrusted() } }

// ---------- 显示器 ----------

#[derive(Debug, Clone)]
pub struct Display {
    /// CGGetActiveDisplayList 中的序号；FFmpeg avfoundation 的 “Capture screen N” 使用同一顺序。
    pub index: u32,
    pub is_main: bool,
    /// 全局坐标（点）
    pub bounds: CGRect,
    pub scale: f64,
    /// 物理像素尺寸
    pub pixel_width: u32,
    pub pixel_height: u32,
}

impl Display {
    /// 该显示器左上角的物理像素坐标。
    pub fn pixel_origin(&self) -> (i32, i32) {
        ((self.bounds.origin.x * self.scale).round() as i32, (self.bounds.origin.y * self.scale).round() as i32)
    }
    fn contains_point(&self, x: f64, y: f64) -> bool {
        x >= self.bounds.origin.x && x < self.bounds.origin.x + self.bounds.size.width
            && y >= self.bounds.origin.y && y < self.bounds.origin.y + self.bounds.size.height
    }
}

fn query_displays() -> Vec<Display> {
    unsafe {
        let mut ids = [0u32; 16];
        let mut count = 0u32;
        if CGGetActiveDisplayList(ids.len() as u32, ids.as_mut_ptr(), &mut count) != 0 { return vec![]; }
        let main = CGMainDisplayID();
        ids[..count as usize].iter().enumerate().map(|(index, &id)| {
            let bounds = CGDisplayBounds(id);
            let mode = CGDisplayCopyDisplayMode(id);
            let (pixel_width, pixel_height) = if mode.is_null() {
                (bounds.size.width as u32, bounds.size.height as u32)
            } else {
                let size = (CGDisplayModeGetPixelWidth(mode) as u32, CGDisplayModeGetPixelHeight(mode) as u32);
                CGDisplayModeRelease(mode);
                size
            };
            let scale = if bounds.size.width > 0.0 && pixel_width > 0 { pixel_width as f64 / bounds.size.width } else { 1.0 };
            Display { index: index as u32, is_main: id == main, bounds, scale, pixel_width, pixel_height }
        }).collect()
    }
}

/// 显示器列表（带 1 秒缓存，事件回调里每次鼠标移动都会用到）。
pub fn displays() -> Vec<Display> {
    static CACHE: Mutex<Option<(Instant, Vec<Display>)>> = Mutex::new(None);
    let mut cache = match CACHE.lock() { Ok(cache) => cache, Err(_) => return query_displays() };
    if let Some((at, list)) = cache.as_ref() {
        if at.elapsed() < Duration::from_secs(1) && !list.is_empty() { return list.clone(); }
    }
    let list = query_displays();
    *cache = Some((Instant::now(), list.clone()));
    list
}

/// 全局“点”坐标 → 物理像素坐标。
pub fn point_to_pixels(x: f64, y: f64) -> (i32, i32) {
    let list = displays();
    let display = list.iter().find(|d| d.contains_point(x, y)).or_else(|| list.iter().find(|d| d.is_main)).or_else(|| list.first());
    match display {
        Some(d) => {
            let (ox, oy) = d.pixel_origin();
            (ox + ((x - d.bounds.origin.x) * d.scale).round() as i32, oy + ((y - d.bounds.origin.y) * d.scale).round() as i32)
        }
        None => (x.round() as i32, y.round() as i32),
    }
}

/// “点”矩形 → 物理像素矩形（按矩形中心所在的显示器换算）。
pub fn rect_to_pixels(rect: &CGRect) -> (i32, i32, u32, u32) {
    let list = displays();
    let (cx, cy) = (rect.origin.x + rect.size.width / 2.0, rect.origin.y + rect.size.height / 2.0);
    let scale = list.iter().find(|d| d.contains_point(cx, cy)).or_else(|| list.iter().find(|d| d.is_main)).map(|d| d.scale).unwrap_or(1.0);
    let (x, y) = point_to_pixels(rect.origin.x, rect.origin.y);
    (x, y, (rect.size.width * scale).round().max(0.0) as u32, (rect.size.height * scale).round().max(0.0) as u32)
}

/// 当前鼠标位置（物理像素）。
pub fn cursor_position() -> Option<(i32, i32)> {
    unsafe {
        let event = CGEventCreate(std::ptr::null_mut());
        if event.is_null() { return None; }
        let point = CGEventGetLocation(event);
        CFRelease(event as *const c_void);
        Some(point_to_pixels(point.x, point.y))
    }
}

/// 与 CMClockGetHostTimeClock 同源的单调时钟（秒）。avfoundation 采集帧的时间戳使用这个时钟。
pub fn host_clock_seconds() -> f64 {
    extern "C" { fn clock_gettime_nsec_np(clock_id: u32) -> u64; }
    const CLOCK_UPTIME_RAW: u32 = 8;
    unsafe { clock_gettime_nsec_np(CLOCK_UPTIME_RAW) as f64 / 1e9 }
}

// ---------- 事件监听 ----------

pub const EVENT_LEFT_MOUSE_DOWN: u32 = 1;
pub const EVENT_LEFT_MOUSE_UP: u32 = 2;
pub const EVENT_RIGHT_MOUSE_DOWN: u32 = 3;
pub const EVENT_RIGHT_MOUSE_UP: u32 = 4;
pub const EVENT_MOUSE_MOVED: u32 = 5;
pub const EVENT_LEFT_MOUSE_DRAGGED: u32 = 6;
pub const EVENT_RIGHT_MOUSE_DRAGGED: u32 = 7;
pub const EVENT_KEY_DOWN: u32 = 10;
pub const EVENT_KEY_UP: u32 = 11;
pub const EVENT_FLAGS_CHANGED: u32 = 12;
pub const EVENT_SCROLL_WHEEL: u32 = 22;
pub const EVENT_OTHER_MOUSE_DOWN: u32 = 25;
pub const EVENT_OTHER_MOUSE_UP: u32 = 26;
pub const EVENT_OTHER_MOUSE_DRAGGED: u32 = 27;
const EVENT_TAP_DISABLED_BY_TIMEOUT: u32 = 0xFFFF_FFFE;
const EVENT_TAP_DISABLED_BY_USER_INPUT: u32 = 0xFFFF_FFFF;

pub const FIELD_MOUSE_BUTTON_NUMBER: u32 = 3;
pub const FIELD_KEYBOARD_KEYCODE: u32 = 9;
pub const FIELD_SCROLL_DELTA_AXIS_1: u32 = 11;
pub const FIELD_SCROLL_DELTA_AXIS_2: u32 = 12;

pub fn event_mask(types: &[u32]) -> u64 { types.iter().fold(0u64, |mask, t| mask | (1u64 << t)) }

type Handler = Box<dyn Fn(u32, CGEventRef) + Send + 'static>;
struct TapContext { handler: Handler, port: AtomicPtr<c_void> }

extern "C" fn tap_callback(_proxy: *mut c_void, event_type: u32, event: CGEventRef, user_info: *mut c_void) -> CGEventRef {
    let context = unsafe { &*(user_info as *const TapContext) };
    if event_type == EVENT_TAP_DISABLED_BY_TIMEOUT || event_type == EVENT_TAP_DISABLED_BY_USER_INPUT {
        // 系统在回调过慢或安全输入时会停用监听，这里重新启用。
        let port = context.port.load(Ordering::SeqCst);
        if !port.is_null() { unsafe { CGEventTapEnable(port, true) }; }
    } else {
        (context.handler)(event_type, event);
    }
    event
}

struct RunLoopHandle(CFRunLoopRef);
unsafe impl Send for RunLoopHandle {}

/// 只监听、不拦截的全局事件监听线程。丢弃时自动停止。
pub struct EventTap { run_loop: RunLoopHandle, thread: Option<thread::JoinHandle<()>> }

impl EventTap {
    pub fn start(mask: u64, handler: impl Fn(u32, CGEventRef) + Send + 'static) -> Result<Self, String> {
        // 没有“输入监控”权限时系统仍会创建监听，但不会送来任何事件：这里主动触发授权提示。
        if !has_input_monitoring_access() {
            request_input_monitoring_access();
            log::warn!("尚未获得“输入监控”权限，键盘/鼠标事件可能收不到；请在“系统设置 > 隐私与安全性 > 输入监控”中允许 ShibaCast 后重启应用");
        }
        let (ready_tx, ready_rx) = mpsc::channel::<Result<RunLoopHandle, String>>();
        let handler: Handler = Box::new(handler);
        let thread = thread::spawn(move || unsafe {
            let context = Arc::new(TapContext { handler, port: AtomicPtr::new(std::ptr::null_mut()) });
            // kCGSessionEventTap = 1, kCGHeadInsertEventTap = 0, kCGEventTapOptionListenOnly = 1
            let port = CGEventTapCreate(1, 0, 1, mask, tap_callback, Arc::as_ptr(&context) as *mut c_void);
            if port.is_null() {
                let _ = ready_tx.send(Err(permission_hint()));
                return;
            }
            context.port.store(port, Ordering::SeqCst);
            let source = CFMachPortCreateRunLoopSource(std::ptr::null(), port, 0);
            let run_loop = CFRunLoopGetCurrent();
            CFRunLoopAddSource(run_loop, source, kCFRunLoopCommonModes);
            CGEventTapEnable(port, true);
            let _ = ready_tx.send(Ok(RunLoopHandle(run_loop)));
            CFRunLoopRun();
            CGEventTapEnable(port, false);
            CFRelease(source as *const c_void);
            CFRelease(port as *const c_void);
            drop(context);
        });
        match ready_rx.recv_timeout(Duration::from_secs(5)) {
            Ok(Ok(run_loop)) => Ok(Self { run_loop, thread: Some(thread) }),
            Ok(Err(error)) => { let _ = thread.join(); Err(error) }
            Err(_) => Err(crate::tr!("启动输入监听超时", "Timed out starting input monitoring").to_string()),
        }
    }
}

impl Drop for EventTap {
    fn drop(&mut self) {
        unsafe { CFRunLoopStop(self.run_loop.0) };
        if let Some(thread) = self.thread.take() { let _ = thread.join(); }
    }
}

fn permission_hint() -> String {
    // 触发系统授权提示，方便用户直接在弹窗里跳转到设置。
    request_input_monitoring_access();
    crate::tr!("无法监听键盘/鼠标：请在“系统设置 > 隐私与安全性”的“输入监控”和“辅助功能”中允许 ShibaCast，然后重新启动应用", "Cannot monitor the keyboard/mouse: allow ShibaCast under Input Monitoring (输入监控) and Accessibility in System Settings > Privacy & Security, then restart the app").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires a real macOS desktop session"]
    fn desktop_probe_reports_displays_cursor_and_permissions() {
        let list = displays();
        println!("displays: {list:#?}");
        assert!(!list.is_empty());
        assert_eq!(list.iter().filter(|d| d.is_main).count(), 1);
        for display in &list { assert!(display.scale >= 1.0 && display.pixel_width > 0 && display.pixel_height > 0); }
        println!("cursor: {:?}", cursor_position());
        println!("screen capture: {}, input monitoring: {}, accessibility: {}", has_screen_capture_access(), has_input_monitoring_access(), has_accessibility_access());
        let windows = crate::platform::window_detector::create_window_detector().get_windows().unwrap();
        println!("windows: {}", windows.len());
        for window in windows.iter().take(5) { println!("  {} {:?} {:?}", window.id, window.process_name, window.rect); }
        let clock = host_clock_seconds();
        assert!(clock > 0.0 && host_clock_seconds() >= clock);
    }

    #[test]
    fn event_mask_sets_one_bit_per_event_type() {
        assert_eq!(event_mask(&[EVENT_KEY_DOWN, EVENT_KEY_UP]), (1 << 10) | (1 << 11));
    }
}
