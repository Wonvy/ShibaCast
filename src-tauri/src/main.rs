// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod core;
mod platform;
mod services;

use crate::commands::preset::PresetState;
use crate::commands::session::SessionState;
use crate::core::event_bus::EventBus;
use crate::services::session_service::SessionService;
use std::sync::{Arc, Mutex};
use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // 初始化应用状态
            core::app_state::init_app_state(app.handle().clone())?;
            let app_state = core::app_state::get_app_state();
            
            // 初始化事件总线
            let event_bus = Arc::new(Mutex::new(EventBus::new()));
            {
                let mut bus = event_bus.lock().unwrap();
                bus.set_app_handle(app.handle().clone());
            }
            
            // 初始化会话服务
            let session_service = Arc::new(Mutex::new(SessionService::new(
                app_state.clone(),
                event_bus.clone(),
                app.handle().clone(),
            )));
            
            // 管理状态
            app.manage(SessionState {
                service: session_service.clone(),
                event_bus: event_bus.clone(),
            });
            
            app.manage(PresetState {
                session_service,
            });
            
            // 设置窗口事件监听
            setup_window_handlers(app)?;
            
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
            commands::export::export_srt,
            commands::debug::get_active_app,
            commands::recording::start_recording,
            commands::recording::stop_recording,
            commands::recording::get_windows,
            commands::recording::show_region_selector,
            commands::recording::close_region_selector,
            commands::recording::cancel_region_selection,
            commands::recording::region_selected,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

fn setup_window_handlers(_app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    // 窗口处理逻辑（已移除 overlay 窗口）
    Ok(())
}

