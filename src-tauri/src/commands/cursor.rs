use serde::{Deserialize, Serialize};
#[cfg(target_os = "windows")]
use std::path::PathBuf;
#[cfg(target_os = "windows")]
use std::fs;
#[cfg(target_os = "windows")]
use tauri::Manager;
#[cfg(target_os = "windows")]
use windows::Win32::UI::WindowsAndMessaging::*;
#[cfg(target_os = "windows")]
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

// 将 cursor_state 映射到 C:\Windows\Cursors 目录中的文件名
#[cfg(target_os = "windows")]
fn get_cursor_filename(cursor_state: &str) -> Option<&'static str> {
    match cursor_state {
        "arrow" => Some("aero_arrow.cur"),
        "i_beam" | "ibeam" => Some("arrow_i.cur"), // 使用 .cur 文件替代 SVG
        "wait" => Some("wait_i.cur"), // 使用 .cur 文件替代 ANI
        "cross" => Some("cross_i.cur"), // 使用 .cur 文件替代 SVG
        "up_arrow" | "uparrow" => Some("aero_up.cur"),
        "size" => Some("aero_move.cur"), // 使用 move 作为通用 size
        "size_nwse" | "size_n_w_s_e" | "sizenwse" => Some("aero_nwse.cur"),
        "size_nesw" | "size_n_e_s_w" | "sizenesw" => Some("aero_nesw.cur"),
        "size_we" | "size_w_e" | "sizewe" => Some("aero_ew.cur"),
        "size_ns" | "size_n_s" | "sizens" => Some("aero_ns.cur"),
        "size_all" | "sizeall" => Some("aero_move.cur"),
        "no" => Some("aero_unavail.cur"),
        "hand" => Some("aero_link.cur"),
        "app_starting" | "appstarting" => Some("aero_working.ani"), // 动画文件，会回退到 API
        "help" => Some("aero_helpsel.cur"),
        _ => None,
    }
}

// 获取缓存目录路径
#[cfg(target_os = "windows")]
fn get_cursor_cache_dir(app_handle: Option<&tauri::AppHandle>) -> Option<PathBuf> {
    if let Some(app) = app_handle {
        if let Ok(cache_dir) = app.path().app_cache_dir() {
            let cursor_cache = cache_dir.join("cursors");
            // 确保目录存在
            if let Err(e) = fs::create_dir_all(&cursor_cache) {
                log::warn!("无法创建缓存目录 {}: {}", cursor_cache.display(), e);
                return None;
            }
            log::debug!("光标缓存目录: {}", cursor_cache.display());
            return Some(cursor_cache);
        } else {
            log::warn!("无法获取应用缓存目录");
        }
    }
    None
}

// 获取指针缓存目录路径（用于前端显示）
#[tauri::command]
#[cfg(target_os = "windows")]
pub fn get_cursor_cache_directory(app: tauri::AppHandle) -> Result<String, String> {
    match app.path().app_cache_dir() {
        Ok(cache_dir) => {
            let cursor_cache = cache_dir.join("cursors");
            // 确保目录存在
            let _ = fs::create_dir_all(&cursor_cache);
            Ok(cursor_cache.to_string_lossy().to_string())
        }
        Err(e) => {
            log::error!("无法获取缓存目录: {}", e);
            Err(crate::tr!("无法获取缓存目录: {}", "Could not find the cache folder: {}", e))
        }
    }
}

// 打开指针缓存目录（在文件资源管理器中）
#[tauri::command]
#[cfg(target_os = "windows")]
pub fn open_cursor_cache_directory(app: tauri::AppHandle) -> Result<(), String> {
    match app.path().app_cache_dir() {
        Ok(cache_dir) => {
            let cursor_cache = cache_dir.join("cursors");
            // 确保目录存在
            let _ = fs::create_dir_all(&cursor_cache);
            
            // 使用 Windows 命令打开文件夹
            use std::process::Command;
            let path_str = cursor_cache.to_string_lossy().to_string();
            match Command::new("explorer")
                .arg(&path_str)
                .spawn() {
                Ok(_) => {
                    log::info!("已打开缓存目录: {}", path_str);
                    Ok(())
                }
                Err(e) => {
                    log::error!("无法打开缓存目录: {}", e);
                    Err(crate::tr!("无法打开缓存目录: {}", "Could not open the cache folder: {}", e))
                }
            }
        }
        Err(e) => {
            log::error!("无法获取缓存目录: {}", e);
            Err(crate::tr!("无法获取缓存目录: {}", "Could not find the cache folder: {}", e))
        }
    }
}

#[tauri::command]
#[cfg(not(target_os = "windows"))]
pub fn get_cursor_cache_directory(_app: tauri::AppHandle) -> Result<String, String> {
    Err(crate::tr!("仅 Windows 系统支持", "Only available on Windows"))
}

#[tauri::command]
#[cfg(not(target_os = "windows"))]
pub fn open_cursor_cache_directory(_app: tauri::AppHandle) -> Result<(), String> {
    Err(crate::tr!("仅 Windows 系统支持", "Only available on Windows"))
}

// 从缓存目录读取 PNG 文件
#[cfg(target_os = "windows")]
fn load_cursor_from_cache(cursor_state: &str, app_handle: Option<&tauri::AppHandle>) -> Option<(String, i32, i32, u32, u32)> {
    let cache_dir = get_cursor_cache_dir(app_handle)?;
    let cache_file = cache_dir.join(format!("{}.png", cursor_state));
    let metadata_file = cache_dir.join(format!("{}.json", cursor_state));
    
    // 检查缓存文件是否存在
    if !cache_file.exists() || !metadata_file.exists() {
        return None;
    }
    
    // 读取元数据（热点位置）
    let metadata_str = match fs::read_to_string(&metadata_file) {
        Ok(s) => s,
        Err(_) => return None,
    };
    
    let metadata: serde_json::Value = match serde_json::from_str(&metadata_str) {
        Ok(m) => m,
        Err(_) => return None,
    };
    
    let hotspot_x = metadata.get("hotspot_x")?.as_i64()? as i32;
    let hotspot_y = metadata.get("hotspot_y")?.as_i64()? as i32;
    let width = metadata.get("width")?.as_u64()? as u32;
    let height = metadata.get("height")?.as_u64()? as u32;
    
    // 读取 PNG 文件并转换为 base64
    let png_data = match fs::read(&cache_file) {
        Ok(data) => data,
        Err(_) => return None,
    };
    
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    Some((
        STANDARD.encode(&png_data),
        hotspot_x,
        hotspot_y,
        width,
        height,
    ))
}

// 保存指针到缓存目录
#[cfg(target_os = "windows")]
fn save_cursor_to_cache(
    cursor_state: &str,
    png_data: &[u8],
    hotspot_x: i32,
    hotspot_y: i32,
    width: u32,
    height: u32,
    app_handle: Option<&tauri::AppHandle>,
) -> Result<(), String> {
    let cache_dir = match get_cursor_cache_dir(app_handle) {
        Some(dir) => {
            log::debug!("缓存目录: {}", dir.display());
            dir
        }
        None => {
            log::error!("无法获取缓存目录");
            return Err(crate::tr!("无法获取缓存目录", "Could not find the cache folder"));
        }
    };
    
    // 保存 PNG 文件
    let cache_file = cache_dir.join(format!("{}.png", cursor_state));
    log::debug!("保存 PNG 文件: {}", cache_file.display());
    fs::write(&cache_file, png_data)
        .map_err(|e| crate::tr!("无法写入 PNG 文件 {}: {}", "Could not write the PNG file {}: {}", cache_file.display(), e))?;
    log::debug!("PNG 文件保存成功: {} ({} 字节)", cache_file.display(), png_data.len());
    
    // 保存元数据
    let metadata = serde_json::json!({
        "hotspot_x": hotspot_x,
        "hotspot_y": hotspot_y,
        "width": width,
        "height": height,
    });
    let metadata_file = cache_dir.join(format!("{}.json", cursor_state));
    log::debug!("保存元数据文件: {}", metadata_file.display());
    let metadata_str = serde_json::to_string_pretty(&metadata)
        .map_err(|e| crate::tr!("无法序列化元数据: {}", "Could not serialize the metadata: {}", e))?;
    fs::write(&metadata_file, &metadata_str)
        .map_err(|e| crate::tr!("无法写入元数据文件 {}: {}", "Could not write the metadata file {}: {}", metadata_file.display(), e))?;
    log::debug!("元数据文件保存成功: {}", metadata_file.display());
    
    Ok(())
}

// 从文件系统读取 .cur 文件
#[cfg(target_os = "windows")]
fn load_cursor_from_file(cursor_state: &str) -> Option<(String, i32, i32, u32, u32)> {
    let filename = get_cursor_filename(cursor_state)?;
    
    // 跳过 SVG 和 ANI 文件（image crate 无法直接解析）
    if filename.ends_with(".svg") || filename.ends_with(".ani") {
        return None;
    }
    
    // 构建文件路径
    let mut path = PathBuf::from("C:\\Windows\\Cursors");
    path.push(filename);
    
    // 读取文件
    let file_data = match std::fs::read(&path) {
        Ok(data) => data,
        Err(e) => {
            log::warn!("无法读取指针文件 {}: {}", path.display(), e);
            return None;
        }
    };
    
    // 解析 .cur 文件（ICO 格式）
    // 尝试多种方式加载：先尝试 ICO 格式，再尝试通用格式
    let img_result = image::load_from_memory_with_format(&file_data, image::ImageFormat::Ico)
        .or_else(|_| image::load_from_memory(&file_data));
    
    match img_result {
        Ok(img) => {
            let rgba_img = img.to_rgba8();
            let width = rgba_img.width();
            let height = rgba_img.height();
            
            // 尝试从 .cur 文件头读取热点位置
            // .cur 文件格式：
            // - 前 2 字节：保留字段（0x0000）
            // - 接下来 2 字节：类型（1 = ICO, 2 = CUR）
            // - 接下来 2 字节：图像数量
            // - 然后每个目录项（16字节）
            // - 对于 .cur 文件，热点位置在目录项之后，每个图像有 4 字节（x(2) + y(2)）
            let mut hotspot_x = width as i32 / 2; // 默认热点在中心
            let mut hotspot_y = height as i32 / 2;
            
            // 尝试从文件头读取热点位置
            if file_data.len() >= 26 {
                // 检查是否是有效的 CUR 文件
                // 前 2 字节应该是 0x0000（保留字段）
                // 第 3-4 字节应该是 0x0002（CUR 类型）
                if file_data[0] == 0x00 && file_data[1] == 0x00 && 
                   file_data[2] == 0x02 && file_data[3] == 0x00 {
                    // 图像数量在第 5-6 字节
                    let image_count = u16::from_le_bytes([file_data[4], file_data[5]]) as usize;
                    
                    // 热点位置在文件头(6字节) + 目录项(16字节 * image_count) 之后
                    let hotspot_offset = 6 + (16 * image_count);
                    if file_data.len() >= hotspot_offset + 4 {
                        hotspot_x = u16::from_le_bytes([file_data[hotspot_offset], file_data[hotspot_offset + 1]]) as i32;
                        hotspot_y = u16::from_le_bytes([file_data[hotspot_offset + 2], file_data[hotspot_offset + 3]]) as i32;
                    }
                }
            }
            
            // 转换为 PNG base64
            let mut png_data = Vec::new();
            use image::ImageEncoder;
            let encoder = image::codecs::png::PngEncoder::new(&mut png_data);
            let pixels = rgba_img.into_raw();
            match encoder.write_image(&pixels, width, height, image::ColorType::Rgba8) {
                Ok(_) => {
                    use base64::{Engine as _, engine::general_purpose::STANDARD};
                    Some((
                        STANDARD.encode(&png_data),
                        hotspot_x,
                        hotspot_y,
                        width,
                        height,
                    ))
                }
                Err(e) => {
                    log::warn!("无法编码 PNG: {}", e);
                    None
                }
            }
        }
        Err(e) => {
            // 静默处理：某些 .cur 文件格式特殊，无法用 image crate 解析
            // 这些文件会回退到 Windows API 方式获取，这是正常的
            log::debug!("无法用 image crate 解析指针文件 {}，将使用 Windows API: {}", path.display(), e);
            None
        }
    }
}

#[tauri::command]
#[cfg(target_os = "windows")]
pub fn get_system_cursor_image(
    cursor_state: String,
    app: tauri::AppHandle,
) -> Result<Option<CursorImage>, String> {
    // 1. 优先从缓存目录读取
    if let Some((image_data, hotspot_x, hotspot_y, width, height)) = 
        load_cursor_from_cache(&cursor_state, Some(&app)) 
    {
        log::info!("从缓存获取指针图片: {} ({}x{}, hotspot: {}, {})", 
            cursor_state, width, height, hotspot_x, hotspot_y);
        return Ok(Some(CursorImage {
            cursor_state: cursor_state.clone(),
            image_data,
            hotspot_x,
            hotspot_y,
            width,
            height,
        }));
    }
    
    // 2. 从 C:\Windows\Cursors 读取并转换
    let result = if let Some((image_data, hotspot_x, hotspot_y, width, height)) = 
        load_cursor_from_file(&cursor_state) 
    {
        // 异步保存到缓存（不阻塞当前请求）
        {
            let cursor_state_clone = cursor_state.clone();
            let app_clone = app.clone();
            let image_data_clone = image_data.clone();
            
            // 解码 base64 以获取 PNG 数据
            use base64::{Engine as _, engine::general_purpose::STANDARD};
            if let Ok(png_data) = STANDARD.decode(&image_data_clone) {
                // 在后台异步保存，不阻塞当前请求
                // 注意：需要在阻塞线程中执行，因为 save_cursor_to_cache 是同步函数
                let cursor_state_for_log = cursor_state_clone.clone();
                tauri::async_runtime::spawn(async move {
                    let result = tauri::async_runtime::spawn_blocking(move || {
                        save_cursor_to_cache(
                            &cursor_state_clone,
                            &png_data,
                            hotspot_x,
                            hotspot_y,
                            width,
                            height,
                            Some(&app_clone),
                        )
                    }).await;
                    
                    match result {
                        Ok(Ok(_)) => {
                            log::info!("异步保存指针到缓存成功: {}", cursor_state_for_log);
                        }
                        Ok(Err(e)) => {
                            log::warn!("异步保存指针到缓存失败: {}: {}", cursor_state_for_log, e);
                        }
                        Err(e) => {
                            log::warn!("异步保存指针到缓存任务失败: {}: {}", cursor_state_for_log, e);
                        }
                    }
                });
            } else {
                log::warn!("无法解码 base64 图片数据: {}", cursor_state);
            }
        }
        
        log::info!("从文件系统获取指针图片: {} ({}x{}, hotspot: {}, {})", 
            cursor_state, width, height, hotspot_x, hotspot_y);
        Some((image_data, hotspot_x, hotspot_y, width, height))
    } else {
        None
    };
    
    if let Some((image_data, hotspot_x, hotspot_y, width, height)) = result {
        return Ok(Some(CursorImage {
            cursor_state: cursor_state.clone(),
            image_data,
            hotspot_x,
            hotspot_y,
            width,
            height,
        }));
    }
    
    // 3. 如果文件系统读取失败，回退到 API 方式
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
                // 异步保存到缓存（不阻塞当前请求）
                {
                    let cursor_state_clone = cursor_state.clone();
                    let app_clone = app.clone();
                    let image_data_clone = image_data.clone();
                    
                // 解码 base64 以获取 PNG 数据
                use base64::{Engine as _, engine::general_purpose::STANDARD};
                if let Ok(png_data) = STANDARD.decode(&image_data_clone) {
                    // 在后台异步保存，不阻塞当前请求
                    // 注意：需要在阻塞线程中执行，因为 save_cursor_to_cache 是同步函数
                    let cursor_state_for_log = cursor_state_clone.clone();
                    tauri::async_runtime::spawn(async move {
                        let result = tauri::async_runtime::spawn_blocking(move || {
                            save_cursor_to_cache(
                                &cursor_state_clone,
                                &png_data,
                                hotspot_x,
                                hotspot_y,
                                width,
                                height,
                                Some(&app_clone),
                            )
                        }).await;
                        
                        match result {
                            Ok(Ok(_)) => {
                                log::info!("异步保存指针到缓存成功: {}", cursor_state_for_log);
                            }
                            Ok(Err(e)) => {
                                log::warn!("异步保存指针到缓存失败: {}: {}", cursor_state_for_log, e);
                            }
                            Err(e) => {
                                log::warn!("异步保存指针到缓存任务失败: {}: {}", cursor_state_for_log, e);
                            }
                        }
                    });
                } else {
                    log::warn!("无法解码 base64 图片数据: {}", cursor_state);
                }
                }
                
                log::info!("通过 API 获取系统指针图片: {} ({}x{}, hotspot: {}, {})", 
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

// 内部函数：同步获取并保存光标到缓存（用于预加载）
#[cfg(target_os = "windows")]
fn preload_single_cursor_sync(cursor_state: &str, app_handle: &tauri::AppHandle) -> bool {
    // 先检查缓存是否已存在
    if load_cursor_from_cache(cursor_state, Some(app_handle)).is_some() {
        log::debug!("指针 {} 已在缓存中，跳过", cursor_state);
        return true;
    }
    
    // 1. 尝试从文件系统读取
    if let Some((image_data, hotspot_x, hotspot_y, width, height)) = 
        load_cursor_from_file(cursor_state) 
    {
        // 解码 base64 以获取 PNG 数据
        use base64::{Engine as _, engine::general_purpose::STANDARD};
        if let Ok(png_data) = STANDARD.decode(&image_data) {
            if let Ok(_) = save_cursor_to_cache(
                cursor_state,
                &png_data,
                hotspot_x,
                hotspot_y,
                width,
                height,
                Some(app_handle),
            ) {
                log::debug!("预加载指针 {} 成功（从文件系统）", cursor_state);
                return true;
            } else {
                log::warn!("保存指针 {} 到缓存失败", cursor_state);
            }
        }
    }
    
    // 2. 如果文件系统读取失败，使用 Windows API
    unsafe {
        use windows::Win32::UI::WindowsAndMessaging::*;
        
        let hcursor_result = match cursor_state {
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
            _ => return false,
        };
        
        if let Ok(hcursor) = hcursor_result {
            if let Some((image_data, hotspot_x, hotspot_y, width, height)) = 
                cursor_to_png_base64(hcursor) 
            {
                // 解码 base64 以获取 PNG 数据
                use base64::{Engine as _, engine::general_purpose::STANDARD};
                if let Ok(png_data) = STANDARD.decode(&image_data) {
                    if let Ok(_) = save_cursor_to_cache(
                        cursor_state,
                        &png_data,
                        hotspot_x,
                        hotspot_y,
                        width,
                        height,
                        Some(app_handle),
                    ) {
                        log::debug!("预加载指针 {} 成功（从 Windows API）", cursor_state);
                        return true;
                    } else {
                        log::warn!("保存指针 {} 到缓存失败", cursor_state);
                    }
                }
            }
        }
    }
    
    false
}

// 批量预加载常用指针到缓存（异步，不阻塞）
#[tauri::command]
#[cfg(target_os = "windows")]
pub fn preload_cursor_cache(app_handle: tauri::AppHandle) -> Result<(), String> {
    let common_cursors = vec![
        "arrow",
        "i_beam",
        "wait",
        "cross",
        "hand",
        "size_we",
        "size_ns",
        "size_all",
        "size_nwse",
        "size_nesw",
        "no",
        "up_arrow",
        "help",
    ];
    
    log::info!("开始异步预加载指针缓存（{} 个指针）...", common_cursors.len());
    
    // 确保缓存目录存在
    if let Some(cache_dir) = get_cursor_cache_dir(Some(&app_handle)) {
        log::info!("缓存目录: {}", cache_dir.display());
    } else {
        log::error!("无法创建缓存目录");
        return Err(crate::tr!("无法创建缓存目录", "Could not create the cache folder"));
    }
    
    // 在后台异步执行预加载，不阻塞当前调用
    let app_handle_for_verify = app_handle.clone();
    tauri::async_runtime::spawn(async move {
        let mut success_count = 0;
        let mut fail_count = 0;
        
        // 在阻塞线程中执行同步预加载
        let app_handle_for_blocking = app_handle.clone();
        let result = tauri::async_runtime::spawn_blocking(move || {
            for cursor_state in common_cursors {
                if preload_single_cursor_sync(&cursor_state, &app_handle_for_blocking) {
                    success_count += 1;
                } else {
                    log::warn!("预加载指针 {} 失败", cursor_state);
                    fail_count += 1;
                }
            }
            (success_count, fail_count)
        }).await;
        
        match result {
            Ok((success, fail)) => {
                log::info!("指针缓存异步预加载完成: 成功 {}, 失败 {}", success, fail);
                
                // 验证缓存目录中是否有文件
                if let Some(cache_dir) = get_cursor_cache_dir(Some(&app_handle_for_verify)) {
                    match std::fs::read_dir(&cache_dir) {
                        Ok(entries) => {
                            let file_count: usize = entries.filter_map(|e| e.ok()).count();
                            log::info!("缓存目录 {} 中有 {} 个文件", cache_dir.display(), file_count);
                            if file_count == 0 {
                                log::warn!("警告：缓存目录为空，预加载可能未成功");
                            } else {
                                log::info!("缓存文件列表:");
                                if let Ok(entries) = std::fs::read_dir(&cache_dir) {
                                    for entry in entries.filter_map(|e| e.ok()) {
                                        if let Ok(file_name) = entry.file_name().into_string() {
                                            log::info!("  - {}", file_name);
                                        }
                                    }
                                }
                            }
                        }
                        Err(e) => {
                            log::error!("无法读取缓存目录 {}: {}", cache_dir.display(), e);
                        }
                    }
                }
            }
            Err(e) => {
                log::error!("预加载任务执行失败: {:?}", e);
            }
        }
    });
    
    // 立即返回，不等待预加载完成
    Ok(())
}

#[tauri::command]
#[cfg(not(target_os = "windows"))]
pub fn get_system_cursor_image(
    _cursor_state: String,
    _app: tauri::AppHandle,
) -> Result<Option<CursorImage>, String> {
    Ok(None)
}

#[tauri::command]
#[cfg(not(target_os = "windows"))]
pub fn preload_cursor_cache(_app_handle: tauri::AppHandle) -> Result<(), String> {
    Ok(())
}
