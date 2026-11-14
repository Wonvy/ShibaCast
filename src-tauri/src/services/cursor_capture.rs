//! Snapshot the actual pointer, including application-specific cursors. Work is
//! performed off the low-level hook so PNG encoding never blocks system input.
#[cfg(windows)]
use crate::platform::mouse_hook::{CursorSnapshot, MouseEvent, MouseEventType, current_cursor_state};
#[cfg(target_os = "macos")]
use crate::platform::mouse_hook::{CursorSnapshot, MouseEvent, MouseEventType};

#[derive(Default)]
pub struct CursorSampler { last: Option<(isize, bool)> }

impl CursorSampler {
    #[cfg(windows)]
    pub fn sample(&mut self, timestamp: u64) -> Option<MouseEvent> { unsafe {
        use windows::Win32::UI::WindowsAndMessaging::*;
        let mut info = CURSORINFO { cbSize: std::mem::size_of::<CURSORINFO>() as u32, ..Default::default() };
        GetCursorInfo(&mut info).ok()?;
        let visible = info.flags.0 & CURSOR_SHOWING.0 != 0;
        let key = (info.hCursor.0, visible);
        if self.last == Some(key) { return None; }
        let snapshot = if visible { snapshot(info.hCursor)? } else { CursorSnapshot { image_data: String::new(), width: 1, height: 1, hotspot_x: 0, hotspot_y: 0, visible: false } };
        self.last = Some(key);
        Some(MouseEvent { event_type: MouseEventType::Move, x: info.ptScreenPos.x, y: info.ptScreenPos.y,
            timestamp, button: None, delta: None, cursor_state: current_cursor_state(), cursor_image: Some(snapshot) })
    } }
    /// macOS：指针变化时返回一个带指针图像的事件。
    #[cfg(target_os = "macos")]
    pub fn sample(&mut self, timestamp: u64) -> Option<MouseEvent> {
        use crate::platform::{macos, macos_cursor};
        let key = (macos_cursor::current_key(), true);
        if self.last == Some(key) { return None; }
        let (x, y) = macos::cursor_position()?;
        // 指针所在显示器的缩放：指针图像和录制画面都以物理像素为单位。
        let displays = macos::displays();
        let scale = displays.iter().find(|d| { let (ox, oy) = d.pixel_origin(); x >= ox && x < ox + d.pixel_width as i32 && y >= oy && y < oy + d.pixel_height as i32 })
            .or_else(|| displays.iter().find(|d| d.is_main)).map(|d| d.scale).unwrap_or(1.0);
        let snapshot: CursorSnapshot = macos_cursor::snapshot(scale)?;
        self.last = Some(key);
        Some(MouseEvent { event_type: MouseEventType::Move, x, y, timestamp, button: None, delta: None, cursor_state: None, cursor_image: Some(snapshot) })
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    pub fn sample(&mut self, _: u64) -> Option<crate::platform::mouse_hook::MouseEvent> { None }
}

#[cfg(windows)]
unsafe fn snapshot(cursor: windows::Win32::UI::WindowsAndMessaging::HCURSOR) -> Option<CursorSnapshot> {
    use windows::Win32::{Graphics::Gdi::*, UI::WindowsAndMessaging::*};
    use base64::{engine::general_purpose::STANDARD, Engine};
    let mut icon = ICONINFO::default();
    GetIconInfo(cursor, &mut icon).ok()?;
    let mut bitmap = BITMAP::default();
    let monochrome = icon.hbmColor.is_invalid();
    let handle = if monochrome { icon.hbmMask } else { icon.hbmColor };
    let result = (|| {
        if GetObjectW(handle, std::mem::size_of::<BITMAP>() as i32, Some((&mut bitmap as *mut BITMAP).cast())) == 0 { return None; }
        let width = bitmap.bmWidth as u32;
        let height = bitmap.bmHeight as u32 / if monochrome { 2 } else { 1 };
        if width == 0 || height == 0 || width > 512 || height > 512 { return None; }
        // Drawing on black and white backgrounds recovers alpha even for legacy
        // monochrome cursors, whose native bitmap contains no alpha channel.
        let render = |background: u8| -> Option<Vec<u8>> {
            let screen = GetDC(None);
            let dc = CreateCompatibleDC(screen);
            let mut data = std::ptr::null_mut();
            let format = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width as i32, biHeight: -(height as i32), biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() }, ..Default::default() };
            let dib = CreateDIBSection(screen, &format, DIB_RGB_COLORS, &mut data, None, 0).ok();
            let Some(dib) = dib else { DeleteDC(dc); ReleaseDC(None, screen); return None; };
            let previous = SelectObject(dc, dib);
            let pixels = std::slice::from_raw_parts_mut(data.cast::<u8>(), (width * height * 4) as usize);
            pixels.fill(background);
            let drawn = DrawIconEx(dc, 0, 0, HICON(cursor.0), width as i32, height as i32, 0, None, DI_NORMAL).is_ok();
            let output = drawn.then(|| pixels.to_vec());
            SelectObject(dc, previous); DeleteObject(dib); DeleteDC(dc); ReleaseDC(None, screen);
            output
        };
        let black = render(0)?;
        let white = render(255)?;
        let mut rgba = Vec::with_capacity(black.len());
        for (b, w) in black.chunks_exact(4).zip(white.chunks_exact(4)) {
            let difference = (0..3).map(|i| w[i].saturating_sub(b[i]) as u32).sum::<u32>() / 3;
            let alpha = 255 - difference;
            let channel = |i: usize| if alpha == 0 { 0 } else { (b[i] as u32 * 255 / alpha).min(255) as u8 };
            rgba.extend_from_slice(&[channel(2), channel(1), channel(0), alpha as u8]);
        }
        let image = image::RgbaImage::from_raw(width, height, rgba)?;
        let mut png = std::io::Cursor::new(Vec::new());
        image.write_to(&mut png, image::ImageOutputFormat::Png).ok()?;
        Some(CursorSnapshot { image_data: STANDARD.encode(png.into_inner()), width, height,
            hotspot_x: icon.xHotspot as i32, hotspot_y: icon.yHotspot as i32, visible: true })
    })();
    if !icon.hbmColor.is_invalid() { DeleteObject(icon.hbmColor); }
    if !icon.hbmMask.is_invalid() { DeleteObject(icon.hbmMask); }
    result
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    fn native_cursor_snapshots_include_pixels_and_hotspot() { unsafe {
        use windows::Win32::UI::WindowsAndMessaging::*;
        use base64::Engine;
        for kind in [IDC_ARROW, IDC_IBEAM, IDC_HAND, IDC_SIZENWSE] {
            let snap = snapshot(LoadCursorW(None, kind).unwrap()).unwrap();
            let bytes = base64::engine::general_purpose::STANDARD.decode(snap.image_data).unwrap();
            let image = image::load_from_memory(&bytes).unwrap().to_rgba8();
            assert!(image.pixels().any(|p| p[3] > 0));
            assert!(snap.hotspot_x >= 0 && snap.hotspot_x < snap.width as i32);
        }
    } }
}
