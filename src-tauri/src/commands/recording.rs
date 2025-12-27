use crate::services::recording_service::{RecordingMode, RecordingRect, RecordingService, WindowInfo};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

pub struct RecordingState {
    pub service: Arc<Mutex<RecordingService>>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct StartRecordingRequest {
    pub mode: String, // "fullscreen" | "region" | "window"
    pub rect: Option<RecordingRect>,
    pub window_id: Option<String>,
    pub output_path: String,
    pub show_cursor: Option<bool>, // 是否显示鼠标指针，默认为 true
    pub quality: Option<String>, // 清晰度：highest, high, medium, low, lowest
    pub screen_id: Option<u32>, // 多显示器支持：屏幕 ID
    pub record_mouse: Option<bool>, // 是否记录鼠标事件，默认为 false
}

#[tauri::command]
pub fn start_recording(
    request: StartRecordingRequest,
    _app: AppHandle,
    state: State<'_, RecordingState>,
) -> Result<(), String> {
    log::info!("收到开始录制请求 - 模式: {}, 输出路径: {}", request.mode, request.output_path);
    
    let mode = match request.mode.as_str() {
        "fullscreen" => RecordingMode::FullScreen,
        "region" => {
            if let Some(rect) = request.rect {
                RecordingMode::Region(rect)
            } else {
                log::error!("区域录制模式需要 rect 参数");
                return Err("Region mode requires rect".to_string());
            }
        }
        "window" => {
            if let Some(window_id) = request.window_id {
                RecordingMode::Window(window_id)
            } else {
                log::error!("窗口录制模式需要 window_id 参数");
                return Err("Window mode requires window_id".to_string());
            }
        }
        _ => {
            log::error!("无效的录制模式: {}", request.mode);
            return Err("Invalid recording mode".to_string());
        }
    };
    
    let show_cursor = request.show_cursor.unwrap_or(true);
    let quality = request.quality.as_deref();
    let screen_id = request.screen_id;
    let record_mouse = request.record_mouse.unwrap_or(false);
    
    let service = state.service.lock()
        .map_err(|e| {
            log::error!("锁定录制服务失败: {}", e);
            format!("Failed to lock recording service: {}", e)
        })?;
    
    service.start_recording(mode, &request.output_path, show_cursor, quality, screen_id, record_mouse)
        .map_err(|e| {
            log::error!("启动录制失败: {}", e);
            e.to_string()
        })
}

#[tauri::command]
pub fn stop_recording(state: State<'_, RecordingState>) -> Result<(), String> {
    log::info!("收到停止录制请求");
    let service = state.service.lock()
        .map_err(|e| {
            log::error!("锁定录制服务失败: {}", e);
            format!("Failed to lock recording service: {}", e)
        })?;
    service.stop_recording()
        .map_err(|e| {
            log::error!("停止录制失败: {}", e);
            e.to_string()
        })
}

#[tauri::command]
pub fn get_windows(state: State<'_, RecordingState>) -> Result<Vec<WindowInfo>, String> {
    let service = state.service.lock()
        .map_err(|e| format!("Failed to lock recording service: {}", e))?;
    service.get_windows()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn show_region_selector(app: AppHandle) -> Result<(), String> {
    // 如果窗口不存在，返回错误（窗口应该在配置中定义）
    // 注意：窗口可能在 setup 完成前就存在，但此时 AppState 可能还未初始化
    let window = app.get_webview_window("region-selector")
        .ok_or_else(|| "Region selector window not found".to_string())?;
    
    // 设置为全屏并显示
    window.set_fullscreen(true)
        .map_err(|e| e.to_string())?;
    window.show()
        .map_err(|e| e.to_string())?;
    window.set_focus()
        .map_err(|e| e.to_string())?;
    
    Ok(())
}

#[tauri::command]
pub fn close_region_selector(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("region-selector") {
        window.hide()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn cancel_region_selection(app: AppHandle) -> Result<(), String> {
    // 发送取消事件到主窗口
    if let Some(main_window) = app.get_webview_window("main") {
        main_window.emit("region-selection-cancelled", ())
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegionSelectedEvent {
    pub rect: RecordingRect,
}

#[tauri::command]
pub fn region_selected(rect: RecordingRect, app: AppHandle) -> Result<(), String> {
    // 发送选择结果到主窗口
    if let Some(main_window) = app.get_webview_window("main") {
        main_window.emit("region-selected", RegionSelectedEvent { rect })
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn get_log_file_path(app: AppHandle) -> Result<String, String> {
    crate::core::logging::get_log_file_path(&app)
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_screens() -> Result<Vec<crate::platform::screen::ScreenInfo>, String> {
    let detector = crate::platform::screen::create_screen_detector();
    detector.get_screens()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_window_at_point(x: i32, y: i32) -> Result<Option<crate::platform::window_detector::WindowInfo>, String> {
    let detector = crate::platform::window_detector::create_window_detector();
    detector.get_window_at_point(x, y)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn read_log_file(app: AppHandle, lines: Option<usize>) -> Result<Vec<String>, String> {
    use std::fs;
    use std::io::{BufRead, BufReader};
    
    let log_path = crate::core::logging::get_log_file_path(&app)
        .map_err(|e| format!("获取日志文件路径失败: {}", e))?;
    
    if !log_path.exists() {
        return Ok(vec!["日志文件不存在".to_string()]);
    }
    
    let file = fs::File::open(&log_path)
        .map_err(|e| format!("打开日志文件失败: {}", e))?;
    
    let reader = BufReader::new(file);
    let all_lines: Vec<String> = reader.lines()
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("读取日志文件失败: {}", e))?;
    
    let lines_to_read = lines.unwrap_or(100);
    let start = if all_lines.len() > lines_to_read {
        all_lines.len() - lines_to_read
    } else {
        0
    };
    
    Ok(all_lines[start..].to_vec())
}

