//! Snapshot the actual pointer, including application-specific cursors. Work is
//! performed off the low-level hook so PNG encoding never blocks system input.
#[cfg(windows)]
use crate::platform::mouse_hook::{CursorSnapshot, MouseEvent, MouseEventType, current_cursor_state};
#[cfg(target_os = "macos")]
use crate::platform::mouse_hook::{CursorSnapshot, MouseEvent, MouseEventType};

#[derive(Default)]
pub struct CursorSampler {
    last: Option<(isize, bool)>,
    /// 系统指针的高清图，同一种指针只读一次文件
    #[cfg(windows)]
    sharp: std::collections::HashMap<&'static str, Option<String>>,
}

impl CursorSampler {
    #[cfg(windows)]
    pub fn sample(&mut self, timestamp: u64) -> Option<MouseEvent> { unsafe {
        use windows::Win32::UI::WindowsAndMessaging::*;
        let mut info = CURSORINFO { cbSize: std::mem::size_of::<CURSORINFO>() as u32, ..Default::default() };
        GetCursorInfo(&mut info).ok()?;
        let visible = info.flags.0 & CURSOR_SHOWING.0 != 0;
        let key = (info.hCursor.0, visible);
        if self.last == Some(key) { return None; }
        let state = current_cursor_state();
        let mut snapshot = if visible { snapshot(info.hCursor)? } else { CursorSnapshot { image_data: String::new(), width: 1, height: 1, hotspot_x: 0, hotspot_y: 0, visible: false } };
        // 屏幕上的指针只有 32 像素，放大会糊；换成指针文件里的高清图，尺寸和热点仍按屏幕上的算
        if let Some(name) = visible.then(|| state.as_ref().and_then(scheme_name)).flatten() {
            if let Some(image) = self.sharp.entry(name).or_insert_with(|| sharp_scheme_cursor(name).map(|sharp| sharp.image_data)) { snapshot.image_data = image.clone(); }
        }
        self.last = Some(key);
        Some(MouseEvent { event_type: MouseEventType::Move, x: info.ptScreenPos.x, y: info.ptScreenPos.y,
            timestamp, button: None, delta: None, cursor_state: state, cursor_image: Some(snapshot) })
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

/// 指针类型在注册表 `Control Panel\Cursors` 里的名字。
#[cfg(windows)]
fn scheme_name(state: &crate::platform::mouse_hook::CursorState) -> Option<&'static str> {
    use crate::platform::mouse_hook::CursorState::*;
    Some(match state {
        Arrow => "Arrow", IBeam => "IBeam", Wait => "Wait", Cross => "Crosshair", UpArrow => "UpArrow",
        SizeNWSE => "SizeNWSE", SizeNESW => "SizeNESW", SizeWE => "SizeWE", SizeNS => "SizeNS", SizeAll => "SizeAll",
        No => "No", Hand => "Hand", AppStarting => "AppStarting", Help => "Help", Size | Unknown => return None,
    })
}

/// 读取当前指针方案里某个指针的 128 像素版本。方案没有给它指定文件（例如默认的文本光标）时返回 None。
#[cfg(windows)]
fn sharp_scheme_cursor(name: &str) -> Option<CursorSnapshot> { unsafe {
    use windows::{core::{w, HSTRING}, Win32::{System::Registry::*, UI::WindowsAndMessaging::*}};
    let mut path = [0u16; 1024];
    let mut bytes = std::mem::size_of_val(&path) as u32;
    // RRF_RT_REG_SZ 会顺便展开 %SystemRoot% 之类的变量
    RegGetValueW(HKEY_CURRENT_USER, w!("Control Panel\\Cursors"), &HSTRING::from(name), RRF_RT_REG_SZ, None, Some(path.as_mut_ptr().cast()), Some(&mut bytes)).ok()?;
    let length = path.iter().position(|&c| c == 0).unwrap_or(path.len());
    if length == 0 { return None; }
    let handle = LoadImageW(None, &HSTRING::from_wide(&path[..length]).ok()?, IMAGE_CURSOR, 128, 128, LR_LOADFROMFILE).ok()?;
    let cursor = HCURSOR(handle.0);
    let result = snapshot(cursor);
    let _ = DestroyCursor(cursor);
    result
} }

/// 某种系统指针的高清图，给以前录的视频用。
#[cfg(windows)]
pub fn sharp_cursor(state: &crate::platform::mouse_hook::CursorState) -> Option<CursorSnapshot> { sharp_scheme_cursor(scheme_name(state)?) }
#[cfg(not(windows))]
pub fn sharp_cursor(_: &crate::platform::mouse_hook::CursorState) -> Option<crate::platform::mouse_hook::CursorSnapshot> { None }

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

    #[test]
    fn scheme_cursors_load_at_high_resolution_when_the_scheme_has_a_file() {
        use crate::platform::mouse_hook::CursorState;
        use base64::Engine;
        // 方案可能没有指定文件（例如精简系统、远程桌面），那时应当安静地返回 None
        for state in [CursorState::Arrow, CursorState::Hand, CursorState::SizeNWSE] {
            let Some(sharp) = sharp_cursor(&state) else { continue };
            assert_eq!((sharp.width, sharp.height), (128, 128));
            let bytes = base64::engine::general_purpose::STANDARD.decode(sharp.image_data).unwrap();
            let image = image::load_from_memory(&bytes).unwrap().to_rgba8();
            assert!(image.pixels().any(|p| p[3] > 0) && image.pixels().any(|p| p[3] == 0));
        }
        // 方案指定了指针文件时必须读得到高清图，不能悄悄退回小图
        let scheme = std::process::Command::new("reg").args(["query", "HKCU\\Control Panel\\Cursors", "/v", "Arrow"]).output().unwrap();
        if String::from_utf8_lossy(&scheme.stdout).to_lowercase().contains(".cur") { assert!(sharp_cursor(&CursorState::Arrow).is_some()); }
        assert!(sharp_cursor(&CursorState::Unknown).is_none());
        assert!(sharp_scheme_cursor("NoSuchCursor").is_none());
    }
}
