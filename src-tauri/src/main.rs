// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod core;
mod platform;
mod services;

use crate::commands::debug::EventBusState;
use crate::commands::preset::PresetState;
use crate::commands::recording::RecordingState;
use crate::commands::session::SessionState;
use crate::core::event_bus::EventBus;
use crate::services::recording_service::RecordingService;
use crate::services::session_service::SessionService;
use std::sync::{Arc, Mutex};
use tauri::{Manager, WindowEvent};

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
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
            let session_service = Arc::new(Mutex::new(SessionService::new(
                app_state.clone(),
                event_bus.clone(),
                app.handle().clone(),
            )));
            log::debug!("会话服务已初始化");
            
            // 管理状态
            app.manage(SessionState {
                service: session_service.clone(),
                event_bus: event_bus.clone(),
            });
            
            app.manage(PresetState {
                session_service,
            });
            
            app.manage(EventBusState {
                event_bus: event_bus.clone(),
            });
            log::debug!("状态管理已设置");
            
            // 初始化录制服务
            let app_state_for_recording = core::app_state::get_app_state();
            let recording_service = Arc::new(Mutex::new(RecordingService::new(
                app_state_for_recording,
                app.handle().clone(),
            )));
            app.manage(RecordingState {
                service: recording_service,
            });
            log::debug!("录制服务已初始化");
            
            // 设置窗口事件监听
            setup_window_handlers(app)?;
            log::info!("应用初始化完成");
            
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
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
            commands::overlay::overlay_show,
            commands::overlay::overlay_hide,
            commands::overlay::overlay_set_locked,
            commands::overlay::overlay_update_layout,
            commands::overlay::overlay_set_position,
            commands::debug::get_active_app,
            commands::debug::test_key_event,
            commands::recording::start_recording,
            commands::recording::stop_recording,
            commands::recording::get_windows,
            commands::recording::show_region_selector,
            commands::recording::close_region_selector,
            commands::recording::cancel_region_selection,
            commands::recording::region_selected,
            commands::recording::get_log_file_path,
            commands::recording::read_log_file,
            commands::recording::get_screens,
            commands::recording::get_window_at_point,
        ])
        .run(tauri::generate_context!())
        .map_err(|e| {
            log::error!("Tauri 应用运行失败: {}", e);
            e
        })
        .expect("error while running tauri application");
}

fn setup_window_handlers(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    // 监听主窗口关闭事件，关闭时也关闭 overlay 窗口
    if let Some(main_window) = app.get_webview_window("main") {
        let app_handle = app.handle().clone();
        main_window.on_window_event(move |event| {
            if let WindowEvent::CloseRequested { .. } = event {
                log::info!("主窗口关闭请求");
                // 关闭 overlay 窗口
                if let Some(overlay_window) = app_handle.get_webview_window("overlay") {
                    let _ = overlay_window.close();
                }
            }
        });
    }
    
    Ok(())
}

