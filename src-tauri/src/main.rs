// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod core;
mod platform;
mod services;

// State types are used in app.manage() calls, but not directly imported
use crate::commands::recording::RegionSelectorControllerState;
use crate::core::event_bus::EventBus;
use crate::services::recording_service::RecordingService;
use crate::services::session_service::SessionService;
use std::sync::{Arc, Mutex};
use tauri::{Manager, WindowEvent, menu::{Menu, MenuItem}, tray::{TrayIconBuilder, TrayIconEvent, MouseButton as TrayMouseButton}};

fn main() {
    // Windows 多显示器 + DPI：确保进程使用“物理像素坐标”（Per-Monitor v2），避免鼠标钩子/窗口位置/屏幕枚举
    // 在 125%/150% 缩放下出现坐标系不一致，导致 region-selector 命中测试失效（拖不动/点不到工具栏）。
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
        unsafe {
            let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        }
    }

    tauri::Builder::default()
        // Register first so duplicate launches exit before recorder/hooks initialize.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // Return from WM_COPYDATA immediately; window operations can send
            // messages back to the launching process and must not run in its callback.
            let handle = app.clone();
            std::thread::spawn(move || {
                if let Some(window) = handle.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            });
        }))
        // 预先管理一个“占位”的 SessionService，避免前端在 mounted 过早 invoke 导致
        // `state not managed`（setup() 还没跑完时，State 注入会失败）。
        // setup() 里会把 None 填充为 Some(SessionService)。
        .manage(Mutex::new(None::<SessionService>))
        .manage(commands::editor::EditorExportState::default())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .register_uri_scheme_protocol("media", |_app, request| {
            use std::fs::File;
            use std::io::{Read, Seek, SeekFrom};
            use tauri::http::{Response, StatusCode, header};
            use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};

            let err_resp = |status: StatusCode| {
                Response::builder().status(status).body(Vec::new()).unwrap()
            };

            // 获取 Base64 编码的路径
            let b64_path = request.uri().path().trim_start_matches('/');
            
            // 解码 Base64
            let path_bytes = match URL_SAFE_NO_PAD.decode(b64_path) {
                Ok(b) => b,
                Err(_) => return err_resp(StatusCode::BAD_REQUEST),
            };
            
            let path = match String::from_utf8(path_bytes) {
                Ok(s) => s,
                Err(_) => return err_resp(StatusCode::BAD_REQUEST),
            };
            
            let mut file = match File::open(&path) {
                Ok(f) => f,
                Err(_) => return err_resp(StatusCode::NOT_FOUND),
            };

            let metadata = match file.metadata() {
                Ok(m) => m,
                Err(_) => return err_resp(StatusCode::INTERNAL_SERVER_ERROR),
            };
            let len = metadata.len();
            
            let mut start = 0;
            let mut end = if len > 0 { len - 1 } else { 0 };
            let mut status = StatusCode::OK;

            if let Some(range) = request.headers().get("range") {
                if let Ok(range_str) = range.to_str() {
                    if range_str.starts_with("bytes=") {
                        let parts: Vec<&str> = range_str[6..].split('-').collect();
                        if let Ok(s) = parts[0].parse::<u64>() {
                            start = s;
                        }
                        if parts.len() > 1 && !parts[1].is_empty() {
                            if let Ok(e) = parts[1].parse::<u64>() {
                                end = e;
                            }
                        }
                        status = StatusCode::PARTIAL_CONTENT;
                    }
                }
            }

            if end >= len && len > 0 { end = len - 1; }
            if start > end { return err_resp(StatusCode::RANGE_NOT_SATISFIABLE); }

            let content_length = end - start + 1;
            if file.seek(SeekFrom::Start(start)).is_err() {
                return err_resp(StatusCode::INTERNAL_SERVER_ERROR);
            }
            
            let mut buffer = vec![0u8; content_length as usize];
            if file.read_exact(&mut buffer).is_err() {
                return err_resp(StatusCode::INTERNAL_SERVER_ERROR);
            }

            let mut builder = Response::builder()
                .status(status)
                .header(header::CONTENT_TYPE, "video/mp4")
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_LENGTH, content_length)
                .header("Access-Control-Allow-Origin", "*");

            if status == StatusCode::PARTIAL_CONTENT {
                builder = builder.header(header::CONTENT_RANGE, format!("bytes {}-{}/{}", start, end, len));
            }

            builder.body(buffer).unwrap()
        })
        .setup(|app| {
            // 初始化日志系统（必须在最前面）
            if let Err(e) = core::logging::init_logger(app.handle()) {
                eprintln!("警告: 日志系统初始化失败: {}", e);
            }
            
            log::info!("=== ShibaCast 应用启动 ===");
            
            // 初始化应用状态
            core::app_state::init_app_state(app.handle().clone())?;
            log::debug!("应用状态已初始化");
            let app_state = core::app_state::get_app_state();
            
            // 初始化事件总线
            let event_bus = Arc::new(Mutex::new(EventBus::new()));
            {
                let mut bus = event_bus.lock().unwrap();
                bus.set_app_handle(app.handle().clone());
            }
            log::debug!("事件总线已初始化");
            
            // 初始化会话服务
            let session_service = SessionService::new(
                app_state.clone(),
                event_bus.clone(),
                app.handle().clone(),
            );
            log::debug!("会话服务已初始化");
            
            // 管理状态
            // 直接管理 SessionService（避免 State<SessionState> 注入在某些环境下出现 TypeId/注入失败）
            // 这样命令只需要注入 State<Mutex<SessionService>>，更稳定。
            {
                let holder = app.state::<Mutex<Option<SessionService>>>();
                *holder.lock().unwrap() = Some(session_service);
            }
            
            app.manage(crate::core::state::EventBusState {
                event_bus: event_bus.clone(),
            });
            log::debug!("状态管理已设置");
            
            // 初始化录制服务
            let app_state_for_recording = core::app_state::get_app_state();
            let recording_service = Arc::new(Mutex::new(RecordingService::new(
                app_state_for_recording,
                app.handle().clone(),
            )));
            app.manage(crate::core::state::RecordingState {
                service: recording_service,
            });
            log::debug!("录制服务已初始化");

            // region-selector 交互控制状态（用于点击穿透 + 仅交互区域可拖拽）
            app.manage(RegionSelectorControllerState::new());

            // DXGI 屏幕捕获（用于放大镜，避免 PNG/base64 编解码导致闪烁/卡顿）
            #[cfg(target_os = "windows")]
            {
                app.manage(Arc::new(crate::platform::screen_capture::DxgiCaptureState::new()));
            }
            
            // 设置系统托盘
            setup_system_tray(app)?;
            
            // 设置窗口事件监听
            setup_window_handlers(app)?;
            
            // 设置主窗口在主屏幕居中（窗口初始为隐藏，设置位置后显示）
            if let Some(main_window) = app.get_webview_window("main") {
                // 设置居中位置
                if let Err(e) = center_main_window_internal(app.handle()) {
                    log::warn!("设置窗口居中位置失败: {}", e);
                }
                // Positioning failure must never leave the recording controls hidden.
                if let Err(e) = main_window.show() {
                    log::warn!("显示窗口失败: {}", e);
                }
            }
            
            // 确保视频播放器窗口已创建（虽然配置文件中已定义，但确保它存在）
            if app.get_webview_window("video-player").is_some() {
                log::debug!("视频播放器窗口已存在");
            } else {
                log::warn!("视频播放器窗口未找到，但配置文件中已定义，窗口将在首次使用时创建");
            }
            
            // 预加载指针缓存
            #[cfg(target_os = "windows")]
            {
                let app_handle = app.handle().clone();
                // 在后台异步预加载，不阻塞启动
                tauri::async_runtime::spawn(async move {
                    if let Err(e) = commands::cursor::preload_cursor_cache(app_handle) {
                        log::warn!("预加载指针缓存失败: {}", e);
                    }
                });
            }
            
            // 命令行参数 --export-diagnostics：启动后把诊断信息写到桌面然后退出（界面完全用不了时使用）
            if std::env::args().any(|arg| arg == "--export-diagnostics") {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    match commands::diagnostics::export_to_desktop(&handle) {
                        Ok(path) => println!("{}", path.display()),
                        Err(error) => eprintln!("{error}"),
                    }
                    handle.exit(0);
                });
            }

            log::info!("应用初始化完成");
            
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::system::get_setup_status,
            commands::system::request_system_permission,
            commands::system::restart_app,
            commands::system::resolve_output_folder,
            commands::system::save_text_file,
            set_tray_labels,
            commands::diagnostics::log_frontend,
            commands::diagnostics::open_log_folder,
            commands::diagnostics::export_diagnostics,
            core::i18n::set_backend_language,
            commands::editor::load_editor_source,
            commands::editor::save_editor_project,
            commands::editor::load_editor_project,
            commands::editor::start_editor_export,
            commands::editor::push_editor_export_frame,
            commands::editor::finish_editor_export,
            commands::editor::cancel_editor_export,
            commands::session::start_listening,
            commands::session::stop_listening,
            commands::session::pause_listening,
            commands::session::resume_listening,
            commands::settings::get_settings,
            commands::settings::update_settings,
            commands::preset::list_presets,
            commands::preset::import_preset,
            commands::preset::set_active_preset,
            commands::preset::get_active_preset,
            commands::preset::update_enabled_presets,
            commands::preset::save_preset,
            commands::preset::increment_mapping_click_count,
            commands::overlay::overlay_show,
            commands::overlay::overlay_hide,
            commands::overlay::overlay_set_locked,
            commands::overlay::overlay_update_layout,
            commands::overlay::overlay_set_position,
            commands::screencast_keys::screencast_keys_show,
            commands::screencast_keys::screencast_keys_hide,
            commands::screencast_keys::screencast_keys_set_click_through,
            commands::screencast_keys::screencast_keys_set_position,
            commands::screencast_keys::screencast_keys_debug_emit_mouse_event,
            commands::screencast_keys::screencast_keys_toggle_devtools,
            commands::debug::get_active_app,
            commands::debug::test_key_event,
            commands::recording::start_recording,
            commands::recording::get_recording_status,
            commands::recording::stop_recording,
            commands::recording::toggle_recording_pause,
            commands::cursor::get_system_cursor_image,
            commands::cursor::preload_cursor_cache,
            commands::cursor::get_cursor_cache_directory,
            commands::cursor::open_cursor_cache_directory,
            commands::recording::set_recording_ui_state,
            commands::recording::set_region_selector_rect,
            commands::recording::get_windows,
            commands::recording::show_region_selector,
            commands::recording::close_region_selector,
            commands::recording::cancel_region_selection,
            commands::recording::set_region_selector_click_through,
            commands::recording::region_selected,
            commands::recording::get_log_file_path,
            commands::recording::read_log_file,
            commands::recording::get_screens,
            commands::recording::capture_screen_region,
            commands::recording::capture_screen_region_raw,
            commands::recording::get_window_at_point,
            commands::recording::get_global_mouse_position,
            commands::recording::get_apps,
            commands::recording::focus_window,
            commands::recording::open_folder,
            commands::recording::open_folder_and_select_file,
            commands::recording::delete_video,
            commands::recording::get_video_list,
            commands::recording::open_video_player,
            commands::recording::read_file,
            commands::recording::convert_mkv_to_mp4,
            commands::recording::transcode_to_playable_mp4,
        ])
        .build(tauri::generate_context!())
        .map_err(|e| {
            log::error!("Tauri 应用运行失败: {}", e);
            e
        })
        .expect("error while running tauri application")
        .run(|_app, _event| {
            // macOS：关闭主窗口只是隐藏它；点击程序坞图标时要把窗口重新显示出来。
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                if let Some(window) = _app.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
        });
}

fn setup_window_handlers(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    // 监听主窗口关闭事件，阻止退出并隐藏窗口
    if let Some(main_window) = app.get_webview_window("main") {
        let app_handle = app.handle().clone();
        main_window.on_window_event(move |event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                log::info!("主窗口关闭请求，隐藏窗口而不退出应用");
                
                // 阻止窗口关闭（防止应用退出）
                api.prevent_close();
                
                // 隐藏主窗口
                if let Some(main_win) = app_handle.get_webview_window("main") {
                    if let Err(e) = main_win.hide() {
                        log::error!("隐藏主窗口失败: {}", e);
                    }
                }
                
                // 关闭 overlay 窗口
                if let Some(overlay_window) = app_handle.get_webview_window("overlay") {
                    let _ = overlay_window.close();
                }
            }
        });
    }
    
    // 监听视频播放器窗口关闭事件，改为隐藏而不是销毁
    if let Some(video_player_window) = app.get_webview_window("video-player") {
        let app_handle = app.handle().clone();
        video_player_window.on_window_event(move |event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                log::info!("视频播放器窗口关闭请求，隐藏窗口而不销毁");
                
                // 阻止窗口关闭（防止窗口被销毁）
                api.prevent_close();
                
                // 隐藏视频播放器窗口
                if let Some(video_win) = app_handle.get_webview_window("video-player") {
                    if let Err(e) = video_win.hide() {
                        log::error!("隐藏视频播放器窗口失败: {}", e);
                    }
                }
            }
        });
    }
    
    Ok(())
}

fn center_main_window_internal(app_handle: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    use crate::platform::screen::create_screen_detector;
    
    // 获取主窗口
    let main_window = app_handle.get_webview_window("main")
        .ok_or("Main window not found")?;
    
    // 获取窗口大小
    let window_size = main_window.inner_size()
        .map_err(|e| format!("Failed to get window size: {}", e))?;
    let window_width = window_size.width as i32;
    let window_height = window_size.height as i32;
    
    // 获取屏幕信息
    let detector = create_screen_detector();
    let screens = detector.get_screens()
        .map_err(|e| format!("Failed to get screens: {}", e))?;
    
    // 找到主屏幕
    let primary_screen = screens.iter()
        .find(|s| s.is_primary)
        .or_else(|| screens.first())
        .ok_or("No screen found")?;
    
    // 计算居中位置
    // 注意：ScreenInfo 中的 x, y 是屏幕在工作区中的位置
    let center_x = primary_screen.x + (primary_screen.width as i32 - window_width) / 2;
    let center_y = primary_screen.y + (primary_screen.height as i32 - window_height) / 2;
    
    // 设置窗口位置
    main_window.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
        x: center_x,
        y: center_y,
    }))
    .map_err(|e| format!("Failed to set window position: {}", e))?;
    
    log::debug!("主窗口已居中到主屏幕: ({}, {})", center_x, center_y);
    
    Ok(())
}

// 保留原函数以保持兼容性（如果需要）
#[allow(dead_code)]
fn center_main_window(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    center_main_window_internal(app.handle())
}

/// 托盘菜单项。界面语言变化时由前端调用 set_tray_labels 更新文字。
struct TrayMenuItems {
    show: MenuItem<tauri::Wry>,
    stop: MenuItem<tauri::Wry>,
    diagnostics: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

/// 录制中托盘图标的提示文字（跟随界面语言）。
static RECORDING_TOOLTIP: Mutex<String> = Mutex::new(String::new());

#[tauri::command]
fn set_tray_labels(items: tauri::State<'_, TrayMenuItems>, show: String, stop: String, diagnostics: String, quit: String, recording_tooltip: String) -> Result<(), String> {
    items.show.set_text(show).map_err(|e| e.to_string())?;
    items.diagnostics.set_text(diagnostics).map_err(|e| e.to_string())?;
    items.stop.set_text(stop).map_err(|e| e.to_string())?;
    items.quit.set_text(quit).map_err(|e| e.to_string())?;
    if let Ok(mut text) = RECORDING_TOOLTIP.lock() { *text = recording_tooltip; }
    Ok(())
}

fn setup_system_tray(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    if let Ok(mut text) = RECORDING_TOOLTIP.lock() { if text.is_empty() { *text = "ShibaCast · 正在录制".to_string(); } }
    // 创建托盘菜单
    let show = MenuItem::with_id(app, "show", "显示窗口", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop-recording", "停止录制并保存", true, None::<&str>)?;
    let diagnostics = MenuItem::with_id(app, "diagnostics", "导出诊断信息到桌面", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &stop, &diagnostics, &quit])?;
    // 保存菜单项，界面切换语言时用 set_tray_labels 更新文字。
    app.manage(TrayMenuItems { show: show.clone(), stop: stop.clone(), diagnostics: diagnostics.clone(), quit: quit.clone() });
    
    // 创建托盘图标
    let _tray = TrayIconBuilder::with_id("main-tray")
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .tooltip("ShibaCast")
        .on_menu_event(|app, event| {
            match event.id.as_ref() {
                "show" => {
                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                }
                "diagnostics" => {
                    // 界面显示不正常时也能用：直接写到桌面，并在文件管理器里选中它
                    let handle = app.clone();
                    std::thread::spawn(move || match commands::diagnostics::export_to_desktop(&handle) {
                        Ok(path) => { let _ = commands::recording::open_folder_and_select_file(path.to_string_lossy().into_owned()); }
                        Err(error) => log::error!("导出诊断信息失败: {error}"),
                    });
                }
                "quit" => {
                    log::info!("从托盘菜单退出应用");
                    let handle = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let state = handle.state::<crate::core::state::RecordingState>();
                        if let Err(error) = commands::recording::stop_recording(handle.clone(), state).await {
                            log::error!("退出前保存录屏失败: {error}");
                        }
                        handle.exit(0);
                    });
                }
                "stop-recording" => {
                    let handle = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let state = handle.state::<crate::core::state::RecordingState>();
                        if let Err(error) = commands::recording::stop_recording(handle.clone(), state).await {
                            log::error!("托盘停止录制失败: {error}");
                        }
                        if let Some(window) = handle.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    });
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button, .. } = event {
                if button == TrayMouseButton::Left {
                    let app = tray.app_handle();
                    if let Some(window) = app.get_webview_window("main") {
                        if window.is_visible().unwrap_or(false) {
                            let _ = window.hide();
                        } else {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                }
            }
        })
        .build(app)?;
    
    // Watch the backend too: recover the idle icon if the encoder exits unexpectedly.
    let handle = app.handle().clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(1));
        let state = handle.state::<crate::core::state::RecordingState>();
        let recording = {
            match state.service.try_lock() {
                Ok(service) => service.get_recording_status().ok().map(|s| s.recording),
                Err(_) => None,
            }
        };
        // Release the recorder lock before sending synchronous window messages.
        if let Some(recording) = recording { update_recording_icons(&handle, recording); }
    });
    log::info!("系统托盘已初始化");
    Ok(())
}


/// A solid red dot indicates active recording.
pub(crate) fn update_recording_icons(app: &tauri::AppHandle, recording: bool) {
    use std::sync::atomic::{AtomicBool, Ordering};
    static ACTIVE: AtomicBool = AtomicBool::new(false);
    if ACTIVE.swap(recording, Ordering::SeqCst) == recording { return; }
    let icon = if recording {
        match image::load_from_memory(include_bytes!("../icons/recording-dot.png")) {
            Ok(image) => { let rgba = image.to_rgba8(); tauri::image::Image::new_owned(rgba.into_raw(), 64, 64) }
            Err(error) => { log::error!("录制图标加载失败: {error}"); return; }
        }
    } else {
        match app.default_window_icon() { Some(icon) => icon.clone(), None => return }
    };
    if let Some(tray) = app.tray_by_id("main-tray") {
        let _ = tray.set_icon(Some(icon.clone()));
        let recording_tooltip = RECORDING_TOOLTIP.lock().map(|text| text.clone()).unwrap_or_default();
        let _ = tray.set_tooltip(Some(if recording { recording_tooltip.as_str() } else { "ShibaCast" }));
    }
    for window in app.webview_windows().values() {
        let _ = window.set_icon(icon.clone());
    }
}
