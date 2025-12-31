use serde::{Deserialize, Serialize};
use windows::Win32::UI::WindowsAndMessaging::*;
use windows::Win32::Graphics::Gdi::*;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CursorImage {
    pub cursor_state: String,
    pub image_data: String, // Base64 编码的 PNG 图片
    pub hotspot_x: i32,
    pub hotspot_y: i32,
    pub width: u32,
    pub height: u32,
}

// 将 Windows HCURSOR 转换为 PNG base64
#[cfg(target_os = "windows")]
unsafe fn cursor_to_png_base64(hcursor: HCURSOR) -> Option<(String, i32, i32, u32, u32)> {
    // 获取图标信息
    let mut icon_info = ICONINFO::default();
    if GetIconInfo(hcursor, &mut icon_info).is_err() {
        return None;
    }
    
    let hotspot_x = icon_info.xHotspot;
    let hotspot_y = icon_info.yHotspot;
    
    // 获取位图信息
    let mut bitmap = BITMAP::default();
    if GetObjectW(
        icon_info.hbmColor.is_invalid().then_some(icon_info.hbmColor).unwrap_or(icon_info.hbmMask),
        std::mem::size_of::<BITMAP>() as i32,
        Some(&mut bitmap as *mut _ as *mut std::ffi::c_void),
    ) == 0 {
        if !icon_info.hbmColor.is_invalid() {
            DeleteObject(icon_info.hbmColor);
        }
        if !icon_info.hbmMask.is_invalid() {
            DeleteObject(icon_info.hbmMask);
        }
        return None;
    }
    
    let width = bitmap.bmWidth as u32;
    let height = bitmap.bmHeight as u32;
    
    // 获取设备上下文
    let hdc = GetDC(None);
    if hdc.is_invalid() || hdc.0 == 0 {
        if !icon_info.hbmColor.is_invalid() {
            DeleteObject(icon_info.hbmColor);
        }
        if !icon_info.hbmMask.is_invalid() {
            DeleteObject(icon_info.hbmMask);
        }
        return None;
    }
    
    // 创建兼容的设备上下文和位图
    let mem_dc = CreateCompatibleDC(hdc);
    if mem_dc.is_invalid() {
        ReleaseDC(None, hdc);
        if !icon_info.hbmColor.is_invalid() {
            DeleteObject(icon_info.hbmColor);
        }
        if !icon_info.hbmMask.is_invalid() {
            DeleteObject(icon_info.hbmMask);
        }
        return None;
    }
    
    // 选择位图到设备上下文
    let old_bitmap = SelectObject(mem_dc, icon_info.hbmColor.is_invalid().then_some(icon_info.hbmColor).unwrap_or(icon_info.hbmMask));
    
    // 准备 BITMAPINFO
    let mut bmp_info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width as i32,
            biHeight: -(height as i32), // 负值表示从上到下的位图
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            biSizeImage: 0,
            biXPelsPerMeter: 0,
            biYPelsPerMeter: 0,
            biClrUsed: 0,
            biClrImportant: 0,
        },
        bmiColors: [RGBQUAD::default(); 1],
    };
    
    // 分配缓冲区
    let buffer_size = (width * height * 4) as usize;
    let mut buffer = vec![0u8; buffer_size];
    
    // 获取位图数据
    if GetDIBits(
        hdc,
        icon_info.hbmColor.is_invalid().then_some(icon_info.hbmColor).unwrap_or(icon_info.hbmMask),
        0,
        height,
        Some(buffer.as_mut_ptr() as *mut std::ffi::c_void),
        &mut bmp_info,
        DIB_RGB_COLORS,
    ) == 0 {
        SelectObject(mem_dc, old_bitmap);
        DeleteDC(mem_dc);
        ReleaseDC(None, hdc);
        if !icon_info.hbmColor.is_invalid() {
            DeleteObject(icon_info.hbmColor);
        }
        if !icon_info.hbmMask.is_invalid() {
            DeleteObject(icon_info.hbmMask);
        }
        return None;
    }
    
    // 清理资源
    SelectObject(mem_dc, old_bitmap);
    DeleteDC(mem_dc);
    ReleaseDC(None, hdc);
    if !icon_info.hbmColor.is_invalid() {
        DeleteObject(icon_info.hbmColor);
    }
    if !icon_info.hbmMask.is_invalid() {
        DeleteObject(icon_info.hbmMask);
    }
    
    // 转换为 PNG（使用 image crate）
    match image::RgbaImage::from_raw(width, height, buffer) {
        Some(img) => {
            let mut png_data = Vec::new();
            use image::ImageEncoder;
            let encoder = image::codecs::png::PngEncoder::new(&mut png_data);
            let pixels = img.into_raw();
            if encoder.write_image(&pixels, width, height, image::ColorType::Rgba8).is_ok() {
                use base64::{Engine as _, engine::general_purpose::STANDARD};
                Some((
                    STANDARD.encode(&png_data),
                    hotspot_x as i32,
                    hotspot_y as i32,
                    width,
                    height,
                ))
            } else {
                None
            }
        }
        None => None,
    }
}

#[tauri::command]
#[cfg(target_os = "windows")]
pub fn get_system_cursor_image(cursor_state: String) -> Result<Option<CursorImage>, String> {
    unsafe {
        use windows::Win32::UI::WindowsAndMessaging::*;
        
        // 根据 cursor_state 加载对应的系统指针
        let hcursor_result = match cursor_state.as_str() {
            "arrow" => LoadCursorW(None, IDC_ARROW),
            "i_beam" | "ibeam" => LoadCursorW(None, IDC_IBEAM),
            "wait" => LoadCursorW(None, IDC_WAIT),
            "cross" => LoadCursorW(None, IDC_CROSS),
            "up_arrow" | "uparrow" => LoadCursorW(None, IDC_UPARROW),
            "size" => LoadCursorW(None, IDC_SIZE),
            "size_nwse" | "size_n_w_s_e" | "sizenwse" => LoadCursorW(None, IDC_SIZENWSE),
            "size_nesw" | "size_n_e_s_w" | "sizenesw" => LoadCursorW(None, IDC_SIZENESW),
            "size_we" | "size_w_e" | "sizewe" => LoadCursorW(None, IDC_SIZEWE),
            "size_ns" | "size_n_s" | "sizens" => LoadCursorW(None, IDC_SIZENS),
            "size_all" | "sizeall" => LoadCursorW(None, IDC_SIZEALL),
            "no" => LoadCursorW(None, IDC_NO),
            "hand" => LoadCursorW(None, IDC_HAND),
            "app_starting" | "appstarting" => LoadCursorW(None, IDC_APPSTARTING),
            "help" => LoadCursorW(None, IDC_HELP),
            _ => return Ok(None),
        };
        
        let hcursor = match hcursor_result {
            Ok(h) => h,
            Err(_) => return Ok(None),
        };
        
        match cursor_to_png_base64(hcursor) {
            Some((image_data, hotspot_x, hotspot_y, width, height)) => {
                log::info!("成功获取系统指针图片: {} ({}x{}, hotspot: {}, {})", 
                    cursor_state, width, height, hotspot_x, hotspot_y);
                Ok(Some(CursorImage {
                    cursor_state,
                    image_data,
                    hotspot_x,
                    hotspot_y,
                    width,
                    height,
                }))
            }
            None => {
                log::warn!("无法获取系统指针图片: {}", cursor_state);
                Ok(None)
            }
        }
    }
}

#[tauri::command]
#[cfg(not(target_os = "windows"))]
pub fn get_system_cursor_image(_cursor_state: String) -> Result<Option<CursorImage>, String> {
    Ok(None)
}
