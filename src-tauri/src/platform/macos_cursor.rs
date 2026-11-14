//! macOS：读取系统当前显示的鼠标指针（图像、热点、是否可见）。
//!
//! 录制时鼠标不烧进画面，而是把指针图像随事件保存下来，这样编辑器能还原
//! 手型、文本光标、调整大小等指针变化。Windows 的对应实现在 services/cursor_capture.rs。
//!
//! 没有采集“指针是否隐藏”：系统提供的 CGCursorIsVisible 只反映本进程自己的隐藏计数，
//! 实测在指针明明可见时也会返回 false，用它会让编辑器把指针错误地隐藏掉。

use crate::platform::mouse_hook::CursorSnapshot;
use objc2::encode::{Encode, Encoding};
use objc2::runtime::AnyObject;
use objc2::{class, msg_send};
use std::ffi::{c_char, c_void};

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct NSPoint { x: f64, y: f64 }
unsafe impl Encode for NSPoint { const ENCODING: Encoding = Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]); }

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct NSSize { width: f64, height: f64 }
unsafe impl Encode for NSSize { const ENCODING: Encoding = Encoding::Struct("CGSize", &[f64::ENCODING, f64::ENCODING]); }

extern "C" {
    fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
}

/// 指针“版本号”：系统每次换指针都会变。这是一个未公开的系统函数，运行时查找；
/// 找不到时返回 None，调用方退回到比较指针的尺寸和热点。
fn cursor_seed() -> Option<i32> {
    const RTLD_DEFAULT: *mut c_void = -2isize as *mut c_void;
    static SYMBOL: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    let address = *SYMBOL.get_or_init(|| unsafe { dlsym(RTLD_DEFAULT, c"CGSCurrentCursorSeed".as_ptr()) as usize });
    if address == 0 { return None; }
    let function: extern "C" fn() -> i32 = unsafe { std::mem::transmute(address) };
    Some(function())
}

/// 当前指针的标识，用来判断指针有没有变化（不需要每次都读取图像）。
pub fn current_key() -> isize {
    if let Some(seed) = cursor_seed() { return seed as isize; }
    objc2::rc::autoreleasepool(|_| unsafe {
        let cursor: *mut AnyObject = msg_send![class!(NSCursor), currentSystemCursor];
        if cursor.is_null() { return 0; }
        let hotspot: NSPoint = msg_send![cursor, hotSpot];
        let image: *mut AnyObject = msg_send![cursor, image];
        let size: NSSize = if image.is_null() { NSSize::default() } else { msg_send![image, size] };
        ((hotspot.x * 16.0) as isize) << 40 | ((hotspot.y * 16.0) as isize) << 24 | ((size.width as isize) << 12) | size.height as isize
    })
}

/// 读取当前指针的图像。`scale` 是显示器缩放（Retina 为 2），输出尺寸和热点都换算成物理像素，
/// 与录制画面使用同一单位。
pub fn snapshot(scale: f64) -> Option<CursorSnapshot> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let (tiff, size, hotspot) = objc2::rc::autoreleasepool(|_| unsafe {
        let cursor: *mut AnyObject = msg_send![class!(NSCursor), currentSystemCursor];
        if cursor.is_null() { return None; }
        let image: *mut AnyObject = msg_send![cursor, image];
        if image.is_null() { return None; }
        let size: NSSize = msg_send![image, size];
        let hotspot: NSPoint = msg_send![cursor, hotSpot];
        let data: *mut AnyObject = msg_send![image, TIFFRepresentation];
        if data.is_null() { return None; }
        let bytes: *const u8 = msg_send![data, bytes];
        let length: usize = msg_send![data, length];
        if bytes.is_null() || length == 0 || length > 16 * 1024 * 1024 { return None; }
        Some((std::slice::from_raw_parts(bytes, length).to_vec(), size, hotspot))
    })?;
    let decoded = image::load_from_memory_with_format(&tiff, image::ImageFormat::Tiff).ok()?.to_rgba8();
    let width = (size.width * scale).round().clamp(1.0, 512.0) as u32;
    let height = (size.height * scale).round().clamp(1.0, 512.0) as u32;
    // 指针图像可能自带 1x / 2x 两种分辨率，统一缩放到“点尺寸 × 显示器缩放”。
    let rgba = if decoded.width() == width && decoded.height() == height { decoded }
        else { image::imageops::resize(&decoded, width, height, image::imageops::FilterType::Triangle) };
    let mut png = std::io::Cursor::new(Vec::new());
    rgba.write_to(&mut png, image::ImageOutputFormat::Png).ok()?;
    Some(CursorSnapshot {
        image_data: STANDARD.encode(png.into_inner()), width, height,
        hotspot_x: (hotspot.x * scale).round().clamp(0.0, width as f64 - 1.0) as i32,
        hotspot_y: (hotspot.y * scale).round().clamp(0.0, height as f64 - 1.0) as i32,
        visible: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires a real macOS desktop session"]
    fn current_cursor_snapshot_has_pixels_and_a_hotspot_inside_the_image() {
        use base64::Engine;
        println!("seed available: {}, key: {}", cursor_seed().is_some(), current_key());
        for scale in [1.0, 2.0] {
            let snap = snapshot(scale).expect("the system cursor image should be readable");
            println!("scale {scale}: {}x{} hotspot ({}, {})", snap.width, snap.height, snap.hotspot_x, snap.hotspot_y);
            let bytes = base64::engine::general_purpose::STANDARD.decode(&snap.image_data).unwrap();
            if let Ok(folder) = std::env::var("SHIBACAST_CURSOR_DUMP") { std::fs::write(format!("{folder}/cursor-{scale}x.png"), &bytes).unwrap(); }
            let image = image::load_from_memory(&bytes).unwrap().to_rgba8();
            assert_eq!((image.width(), image.height()), (snap.width, snap.height));
            assert!(image.pixels().any(|p| p[3] > 0), "cursor image is fully transparent");
            assert!(snap.hotspot_x >= 0 && snap.hotspot_x < snap.width as i32);
            assert!(snap.hotspot_y >= 0 && snap.hotspot_y < snap.height as i32);
        }
        assert_eq!(current_key(), current_key());
    }
}
