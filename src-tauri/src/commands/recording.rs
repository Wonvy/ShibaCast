use crate::services::recording_service::{RecordingMode, RecordingRect, RecordingService};
use crate::platform::mouse_hook::{create_mouse_hook, MouseButton, MouseEventType, MouseHook};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingUiStateEvent {
    pub recording: bool,
    pub paused: bool,
}

#[tauri::command]
pub fn toggle_recording_pause(app: AppHandle, state: State<'_, RecordingState>) -> Result<(), String> {
    let service = state.service.lock().map_err(|e| e.to_string())?;
    
    // 这里由 RecordingPanel 或 region-selector 触发 set_recording_ui_state 来同步 UI
    Ok(())
}

#[tauri::command]
pub fn set_recording_ui_state(app: AppHandle, recording: bool, paused: bool) -> Result<(), String> {
    let _ = app.emit("recording-state-changed", RecordingUiStateEvent { recording, paused });
    Ok(())
}

pub struct RecordingState {
    pub service: Arc<Mutex<RecordingService>>,
}

/// 控制 region-selector 窗口“仅交互区域可点”的逻辑
pub struct RegionSelectorControllerState {
    rect: Arc<Mutex<Option<RecordingRect>>>,
    running: Arc<AtomicBool>,
    hook: Arc<Mutex<Option<Box<dyn MouseHook>>>>,
    worker: Mutex<Option<thread::JoinHandle<()>>>,
}

impl RegionSelectorControllerState {
    pub fn new() -> Self {
        Self {
            rect: Arc::new(Mutex::new(None)),
            running: Arc::new(AtomicBool::new(false)),
            hook: Arc::new(Mutex::new(None)),
            worker: Mutex::new(None),
        }
    }
}

fn is_point_in_interactive_area(
    app: &AppHandle,
    mouse_x: i32,
    mouse_y: i32,
    _win_x: i32,
    _win_y: i32,
    scale_factor: f64,
    rect: &RecordingRect,
) -> bool {
    let rx = rect.x;
    let ry = rect.y;
    let rw = rect.width as i32;
    let rh = rect.height as i32;

    // 1. 明确定义工具栏区域 (必须与前端 toolbarStyle 逻辑一致)
    let tb_w = (420.0 * scale_factor).round() as i32;
    let tb_h = (45.0 * scale_factor).round() as i32;
    let margin = (8.0 * scale_factor).round() as i32;
    
    // 获取屏幕边界信息
    let mut screen_width = 1920;
    let mut screen_height = 1080;
    if let Some(win) = app.get_webview_window("region-selector") {
        if let Ok(Some(m)) = win.current_monitor() {
            screen_width = m.size().width as i32;
            screen_height = m.size().height as i32;
        }
    }

    // 计算 Y
    let tb_y = if ry + rh + tb_h + margin > screen_height {
        ry + rh - tb_h - margin
    } else {
        ry + rh + margin
    };

    // 计算 X (增加右边界适配)
    let mut tb_x = rx;
    if rx + tb_w > screen_width - margin {
        tb_x = screen_width - margin - tb_w;
    }
    tb_x = tb_x.max(margin);

    // 如果鼠标在工具栏区域，强制返回 true
    if mouse_x >= tb_x - 10 && mouse_x <= tb_x + tb_w + 10 && mouse_y >= tb_y - 10 && mouse_y <= tb_y + tb_h + 10 {
        return true;
    }

    // 2. 定义选区边框感应区 (15px)
    let band = (15.0 * scale_factor).round() as i32;
    let is_in_rect = mouse_x >= rx && mouse_x <= rx + rw && mouse_y >= ry && mouse_y <= ry + rh;
    let is_in_hole = mouse_x > rx + band && mouse_x < rx + rw - band && mouse_y > ry + band && mouse_y < ry + rh - band;

    // 只有在落在孔洞内部时，才允许穿透
    if is_in_rect && is_in_hole {
        return false;
    }

    true
}

fn start_region_selector_controller(app: AppHandle, state: &RegionSelectorControllerState) -> Result<(), String> {
    if state.running.swap(true, Ordering::SeqCst) {
        return Ok(());
    }

    {
        let mut hook_guard = state.hook.lock().map_err(|_| "Failed to lock hook state".to_string())?;
        if hook_guard.is_none() {
            let mut hook = create_mouse_hook();
            hook.start().map_err(|e| format!("Failed to start mouse hook: {}", e))?;
            *hook_guard = Some(hook);
        }
    }

    let running = state.running.clone();
    let rect = state.rect.clone();
    let hook_arc = state.hook.clone();

    let worker = thread::spawn(move || {
        let mut locked = false;
        let mut last_ignore: Option<bool> = None;
        let mut last_meta_update = std::time::Instant::now();
        let mut sf = 1.0;

        while running.load(Ordering::SeqCst) {
            let now = std::time::Instant::now();
            if now.duration_since(last_meta_update).as_millis() > 500 {
                if let Some(win) = app.get_webview_window("region-selector") {
                    sf = win.scale_factor().unwrap_or(1.0);
                }
                last_meta_update = now;
            }

            let event_opt = {
                let hook_guard = match hook_arc.lock() {
                    Ok(g) => g,
                    Err(_) => break,
                };

                if let Some(ref h) = *hook_guard {
                    match h.receiver().try_recv() {
                        Ok(e) => Some(e),
                        Err(std::sync::mpsc::TryRecvError::Empty) => None,
                        Err(std::sync::mpsc::TryRecvError::Disconnected) => break,
                    }
                } else {
                    break
                }
            };

            if let Some(e) = event_opt {
                let mouse_x = e.x;
                let mouse_y = e.y;

                let rect_opt = {
                    let g = rect.lock().ok();
                    g.and_then(|v| (*v).clone())
                };

                if rect_opt.is_none() {
                    if last_ignore != Some(true) {
                        if let Some(win) = app.get_webview_window("region-selector") {
                            let _ = win.set_ignore_cursor_events(true);
                        }
                        last_ignore = Some(true);
                    }
                    thread::sleep(Duration::from_millis(15));
                    continue;
                }

                let rect_val = rect_opt.unwrap();

                let win = match app.get_webview_window("region-selector") {
                    Some(w) => w,
                    None => {
                        thread::sleep(Duration::from_millis(20));
                        continue;
                    }
                };

                let is_over = is_point_in_interactive_area(&app, mouse_x, mouse_y, 0, 0, sf, &rect_val);

                if (matches!(e.event_type, MouseEventType::Press) || matches!(e.event_type, MouseEventType::Click)) 
                    && matches!(e.button, Some(MouseButton::Left)) {
                    if is_over {
                        locked = true;
                    }
                }
                
                if (matches!(e.event_type, MouseEventType::Release) || matches!(e.event_type, MouseEventType::DragEnd)) 
                    && matches!(e.button, Some(MouseButton::Left)) {
                    locked = false;
                }

                let should_ignore = if locked { false } else { !is_over };

                if last_ignore != Some(should_ignore) {
                    let _ = win.set_ignore_cursor_events(should_ignore);
                    last_ignore = Some(should_ignore);
                }
            } else {
                if app.get_webview_window("region-selector").is_none() {
                    break;
                }
                thread::sleep(Duration::from_millis(15));
            }
        }

        if let Some(win) = app.get_webview_window("region-selector") {
            let _ = win.set_ignore_cursor_events(true);
        }
    });

    if let Ok(mut w) = state.worker.lock() {
        *w = Some(worker);
    }

    Ok(())
}

fn stop_region_selector_controller(state: &RegionSelectorControllerState) {
    state.running.store(false, Ordering::SeqCst);

    if let Ok(mut w) = state.worker.lock() {
        if let Some(handle) = w.take() {
            let _ = handle.join();
        }
    }

    if let Ok(mut hook_guard) = state.hook.lock() {
        if let Some(mut hook) = hook_guard.take() {
            let _ = hook.stop();
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
pub struct StartRecordingRequest {
    pub mode: String,
    pub rect: Option<RecordingRect>,
    pub window_id: Option<String>,
    pub output_path: String,
    pub show_cursor: Option<bool>,
    pub quality: Option<String>,
    pub screen_id: Option<u32>,
    pub record_mouse: Option<bool>,
}

#[tauri::command]
pub fn start_recording(
    request: StartRecordingRequest,
    app: AppHandle,
    state: State<'_, RecordingState>,
    region_selector_controller: State<'_, RegionSelectorControllerState>,
) -> Result<(), String> {
    stop_region_selector_controller(region_selector_controller.inner());
    
    let mode = match request.mode.as_str() {
        "fullscreen" => RecordingMode::FullScreen,
        "region" => {
            if let Some(rect) = request.rect {
                RecordingMode::Region(rect)
            } else {
                return Err("Region mode requires rect".to_string());
            }
        }
        "window" => {
            if let Some(window_id) = request.window_id {
                RecordingMode::Window(window_id)
            } else {
                return Err("Window mode requires window_id".to_string());
            }
        }
        _ => return Err("Invalid recording mode".to_string()),
    };
    
    let show_cursor = request.show_cursor.unwrap_or(true);
    let quality = request.quality.as_deref();
    let screen_id = request.screen_id;
    let record_mouse = request.record_mouse.unwrap_or(false);
    
    let service = state.service.lock().map_err(|e| e.to_string())?;
    
    service
        .start_recording(mode, &request.output_path, show_cursor, quality, screen_id, record_mouse)
        .map_err(|e| {
            let _ = app.emit("recording-state-changed", RecordingUiStateEvent { recording: false, paused: false });
            e.to_string()
        })?;

    let _ = app.emit("recording-state-changed", RecordingUiStateEvent { recording: true, paused: false });
    Ok(())
}

#[tauri::command]
pub fn stop_recording(app: AppHandle, state: State<'_, RecordingState>) -> Result<(), String> {
    let service = state.service.lock().map_err(|e| e.to_string())?;
    service.stop_recording().map_err(|e| e.to_string())?;
    let _ = app.emit("recording-state-changed", RecordingUiStateEvent { recording: false, paused: false });
    Ok(())
}

#[tauri::command]
pub fn get_windows() -> Result<Vec<crate::platform::window_detector::WindowInfo>, String> {
    let detector = crate::platform::window_detector::create_window_detector();
    detector.get_windows().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn show_region_selector(
    app: AppHandle,
    controller: State<'_, RegionSelectorControllerState>,
) -> Result<(), String> {
    let window = app.get_webview_window("region-selector").ok_or("Region selector window not found")?;
    
    window.set_decorations(false).ok();
    window.set_always_on_top(true).ok();
    window.show().ok();
    
    #[cfg(target_os = "windows")]
    {
        let _ = window.set_fullscreen(false);
        use crate::platform::screen::create_screen_detector;
        let detector = create_screen_detector();
        if let Ok(screens) = detector.get_screens() {
            if !screens.is_empty() {
                let mut min_x = i32::MAX; let mut min_y = i32::MAX;
                let mut max_x = i32::MIN; let mut max_y = i32::MIN;
                for s in &screens {
                    min_x = min_x.min(s.x); min_y = min_y.min(s.y);
                    max_x = max_x.max(s.x + s.width as i32); max_y = max_y.max(s.y + s.height as i32);
                }
                let vw = (max_x - min_x) as u32; let vh = (max_y - min_y) as u32;
                window.set_size(tauri::Size::Physical(tauri::PhysicalSize { width: vw, height: vh })).ok();
                thread::sleep(Duration::from_millis(50));
                window.set_position(tauri::Position::Physical(tauri::PhysicalPosition { x: min_x, y: min_y })).ok();
                thread::sleep(Duration::from_millis(50));
            } else {
                window.set_fullscreen(true).ok();
            }
        } else {
            window.set_fullscreen(true).ok();
        }
    }
    
    thread::sleep(Duration::from_millis(200));
    window.set_focus().ok();
    window.set_ignore_cursor_events(true).ok();

    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE};
        if let Ok(hwnd) = window.hwnd() {
            unsafe { let _ = SetWindowDisplayAffinity(windows::Win32::Foundation::HWND(hwnd.0 as _), WDA_EXCLUDEFROMCAPTURE); }
        }
    }

    start_region_selector_controller(app.clone(), controller.inner())?;
    Ok(())
}

#[tauri::command]
pub fn set_region_selector_click_through(ignore: bool, app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("region-selector") {
        window.set_ignore_cursor_events(ignore).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn close_region_selector(app: AppHandle, controller: State<'_, RegionSelectorControllerState>) -> Result<(), String> {
    stop_region_selector_controller(controller.inner());
    if let Some(window) = app.get_webview_window("region-selector") {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn cancel_region_selection(app: AppHandle) -> Result<(), String> {
    if let Some(main_window) = app.get_webview_window("main") {
        main_window.emit("region-selection-cancelled", ()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegionSelectedEvent {
    pub rect: RecordingRect,
}

#[tauri::command]
pub fn region_selected(
    rect: RecordingRect,
    app: AppHandle,
    controller: State<'_, RegionSelectorControllerState>,
) -> Result<(), String> {
    let global_rect = {
        let sf = app.get_webview_window("region-selector").and_then(|w| w.scale_factor().ok()).unwrap_or(1.0);
        let mut min_x = 0; let mut min_y = 0;
        if let Ok(screens) = crate::platform::screen::create_screen_detector().get_screens() {
            if !screens.is_empty() {
                min_x = screens.iter().map(|s| s.x).min().unwrap_or(0);
                min_y = screens.iter().map(|s| s.y).min().unwrap_or(0);
            }
        }
        RecordingRect {
            x: min_x + (rect.x as f64 * sf).round() as i32,
            y: min_y + (rect.y as f64 * sf).round() as i32,
            width: ((rect.width as f64) * sf).round().max(1.0) as u32,
            height: ((rect.height as f64) * sf).round().max(1.0) as u32,
        }
    };
    if let Ok(mut g) = controller.rect.lock() { *g = Some(global_rect.clone()); }
    if let Some(main_window) = app.get_webview_window("main") {
        main_window.emit("region-selected", RegionSelectedEvent { rect: global_rect }).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn get_log_file_path(app: AppHandle) -> Result<String, String> {
    crate::core::logging::get_log_file_path(&app).map(|p| p.to_string_lossy().to_string()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_screens() -> Result<Vec<crate::platform::screen::ScreenInfo>, String> {
    crate::platform::screen::create_screen_detector().get_screens().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn focus_window(window_id: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{SetForegroundWindow, ShowWindow, SW_RESTORE};
        use windows::Win32::Foundation::HWND;
        let hwnd_val: isize = window_id.parse().map_err(|e| e.to_string())?;
        let hwnd = HWND(hwnd_val);
        unsafe { let _ = ShowWindow(hwnd, SW_RESTORE); if !SetForegroundWindow(hwnd).as_bool() { return Err("SetForegroundWindow failed".into()); } }
    }
    Ok(())
}

#[tauri::command]
pub fn get_window_at_point(x: i32, y: i32) -> Result<Option<crate::platform::window_detector::WindowInfo>, String> {
    crate::platform::window_detector::create_window_detector().get_window_at_point(x, y).map_err(|e| e.to_string())
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct AppInfo {
    pub name: String,
    pub icon: Option<String>,
    pub window_count: usize,
    pub windows: Vec<crate::platform::window_detector::WindowInfo>,
}

#[tauri::command]
pub async fn get_apps() -> Result<Vec<AppInfo>, String> {
    let apps_res = tauri::async_runtime::spawn_blocking(move || {
        let detector = crate::platform::window_detector::create_window_detector();
        let windows = detector.get_windows().map_err(|e| e.to_string())?;
        let filtered_windows = windows.into_iter().filter(|w| w.is_visible || w.is_minimized).filter(|w| !w.title.trim().is_empty()).collect::<Vec<_>>();
        use std::collections::HashMap;
        let mut apps_map: HashMap<String, Vec<crate::platform::window_detector::WindowInfo>> = HashMap::new();
        for window in filtered_windows {
            let app_key = window.process_name.as_ref().map(|p| p.to_lowercase()).unwrap_or_else(|| window.title.chars().take(20).collect::<String>().to_lowercase());
            apps_map.entry(app_key).or_insert_with(Vec::new).push(window);
        }
        let mut apps: Vec<AppInfo> = apps_map.into_iter().map(|(_, windows)| {
            let window = &windows[0];
            let name = if let Some(ref proc_name) = window.process_name {
                let base_name = proc_name.trim_end_matches(".exe").trim_end_matches(".EXE").to_string();
                match base_name.to_lowercase().as_str() {
                    "chrome" => "Google Chrome".to_string(), "msedge" => "Microsoft Edge".to_string(), "firefox" => "Mozilla Firefox".to_string(),
                    "code" => "Visual Studio Code".to_string(), "explorer" => "文件资源管理器".to_string(), _ => base_name,
                }
            } else { window.title.chars().take(30).collect::<String>() };
            let icon = windows.iter().find_map(|w| w.icon.clone());
            AppInfo { name, icon, window_count: windows.len(), windows }
        }).collect();
        apps.sort_by(|a, b| b.window_count.cmp(&a.window_count));
        Ok(apps)
    }).await.map_err(|e| format!("Runtime error: {}", e))?;
    apps_res
}

#[tauri::command]
pub fn get_global_mouse_position() -> Result<(i32, i32), String> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::POINT; use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut point = POINT { x: 0, y: 0 };
        unsafe { if GetCursorPos(&mut point).is_ok() { Ok((point.x, point.y)) } else { Err("Failed to get cursor position".to_string()) } }
    }
    #[cfg(not(target_os = "windows"))] { Err("Not implemented".into()) }
}

#[tauri::command]
pub fn capture_screen_region(x: i32, y: i32, width: u32, height: u32) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Graphics::Gdi::*; use windows::Win32::UI::WindowsAndMessaging::GetDesktopWindow;
        use image::{RgbaImage, ImageEncoder}; use base64::{Engine, engine::general_purpose}; use std::io::Cursor;
        unsafe {
            let hwnd = GetDesktopWindow(); let hdc_screen = GetDC(hwnd); if hdc_screen.is_invalid() { return Err("DC error".into()); }
            let hdc_mem = CreateCompatibleDC(hdc_screen); let hbitmap = CreateCompatibleBitmap(hdc_screen, width as i32, height as i32);
            let _old = SelectObject(hdc_mem, hbitmap);
            BitBlt(hdc_mem, 0, 0, width as i32, height as i32, hdc_screen, x, y, SRCCOPY).ok().map_err(|e| e.to_string())?;
            let mut bmp_info = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: width as i32, biHeight: -(height as i32), biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() }, ..Default::default() };
            let mut buffer = vec![0u8; (width * height * 4) as usize];
            GetDIBits(hdc_mem, hbitmap, 0, height, Some(buffer.as_mut_ptr() as *mut _), &mut bmp_info, DIB_RGB_COLORS);
            SelectObject(hdc_mem, _old); DeleteObject(hbitmap); DeleteDC(hdc_mem); ReleaseDC(hwnd, hdc_screen);
            let mut rgba = Vec::with_capacity(buffer.len());
            for i in (0..buffer.len()).step_by(4) { rgba.push(buffer[i+2]); rgba.push(buffer[i+1]); rgba.push(buffer[i]); rgba.push(buffer[i+3]); }
            let img = RgbaImage::from_raw(width, height, rgba).ok_or("Image error")?;
            let mut png = Vec::new(); image::codecs::png::PngEncoder::new(Cursor::new(&mut png)).write_image(&img, width, height, image::ColorType::Rgba8).ok();
            Ok(format!("data:image/png;base64,{}", general_purpose::STANDARD.encode(&png)))
        }
    }
    #[cfg(not(target_os = "windows"))] { Err("Not implemented".into()) }
}

#[tauri::command]
pub async fn capture_screen_region_raw(x: i32, y: i32, width: u32, height: u32, state: State<'_, Arc<crate::platform::screen_capture::DxgiCaptureState>>) -> Result<Option<crate::platform::screen_capture::RawRgbaFrame>, String> {
    let st = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || st.capture(x, y, width, height)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn read_log_file(app: AppHandle, lines: Option<usize>) -> Result<Vec<String>, String> {
    use std::fs; use std::io::{BufRead, BufReader};
    let path = crate::core::logging::get_log_file_path(&app).map_err(|e| e.to_string())?;
    if !path.exists() { return Ok(vec!["No log".into()]); }
    let file = fs::File::open(&path).map_err(|e| e.to_string())?;
    let all: Vec<String> = BufReader::new(file).lines().collect::<Result<_, _>>().map_err(|e| e.to_string())?;
    let n = lines.unwrap_or(100); let start = all.len().saturating_sub(n);
    Ok(all[start..].to_vec())
}
