use crate::core::app_state::AppState;
use crate::core::event_bus::{AppEvent, EventBus};
use crate::core::preset::matcher::PresetMatcher;
use crate::core::timeline::{TimelineEvent, TimelineWriter};
use crate::platform::active_app::create_active_app_detector;
use crate::platform::keyboard_hook::{create_keyboard_hook, ChordDetector, KeyboardHook};
use crate::platform::mouse_hook::{create_mouse_hook, MouseHook};
use chrono::Utc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

pub struct SessionService {
    app_state: AppState,
    event_bus: Arc<Mutex<EventBus>>,
    keyboard_hook: Arc<Mutex<Option<Box<dyn KeyboardHook>>>>,
    mouse_hook: Arc<Mutex<Option<Box<dyn MouseHook>>>>,
    timeline_writer: Arc<Mutex<Option<TimelineWriter>>>,
    preset_matcher: Arc<Mutex<Option<PresetMatcher>>>,
    chord_detector: Arc<Mutex<ChordDetector>>,
    app_handle: AppHandle,
}

impl SessionService {
    pub fn new(app_state: AppState, event_bus: Arc<Mutex<EventBus>>, app_handle: AppHandle) -> Self {
        let chord_detector = ChordDetector::new(120);
        Self {
            app_state,
            event_bus,
            keyboard_hook: Arc::new(Mutex::new(None)),
            mouse_hook: Arc::new(Mutex::new(None)),
            timeline_writer: Arc::new(Mutex::new(None)),
            preset_matcher: Arc::new(Mutex::new(None)),
            chord_detector: Arc::new(Mutex::new(chord_detector)),
            app_handle,
        }
    }

    pub fn start_listening(&self) -> Result<(), Box<dyn std::error::Error>> {
        // 检查是否已在运行
        if *self.app_state.session_active.read().unwrap() {
            return Ok(());
        }

        // 创建会话 ID
        let session_id = Utc::now().format("%Y%m%d_%H%M%S").to_string();
        
        // 初始化时间线写入器
        // 按键记录文件只是附带的：写不了也照常监听和显示按键，只在日志里留一条警告
        let mut writer = TimelineWriter::new(session_id.clone());
        match writer.start() {
            Ok(()) => *self.timeline_writer.lock().unwrap() = Some(writer),
            Err(error) => { log::warn!("无法创建按键记录文件，本次监听不保存记录: {error}"); *self.timeline_writer.lock().unwrap() = None; }
        }

        // 启动键盘监听
        self.chord_detector.lock().unwrap().reset();
        let mut hook = create_keyboard_hook();
        hook.start()?;
        *self.keyboard_hook.lock().unwrap() = Some(hook);

        // 启动鼠标监听（用于 Screencast Keys 显示）
        let mut mouse_hook = create_mouse_hook();
        mouse_hook.start()?;
        *self.mouse_hook.lock().unwrap() = Some(mouse_hook);

        // 设置会话状态
        *self.app_state.session_active.write().unwrap() = true;
        *self.app_state.session_paused.write().unwrap() = false;

        // 启动事件处理循环
        self.start_event_loop()?;

        // 发送事件
        self.event_bus.lock().unwrap().emit(AppEvent::SessionStateChanged {
            active: true,
            paused: false,
        })?;

        Ok(())
    }

    pub fn stop_listening(&self) -> Result<(), Box<dyn std::error::Error>> {
        if !*self.app_state.session_active.read().unwrap() {
            return Ok(());
        }

        // 先更新状态，避免 stop() 卡住时事件循环无法退出
        *self.app_state.session_active.write().unwrap() = false;
        *self.app_state.session_paused.write().unwrap() = false;

        // 停止键盘监听
        if let Some(mut hook) = self.keyboard_hook.lock().unwrap().take() {
            hook.stop()?;
        }

        // 停止鼠标监听
        if let Some(mut hook) = self.mouse_hook.lock().unwrap().take() {
            hook.stop()?;
        }

        // 停止时间线写入
        if let Some(mut writer) = self.timeline_writer.lock().unwrap().take() {
            writer.stop()?;
        }

        // 发送事件
        self.event_bus.lock().unwrap().emit(AppEvent::SessionStateChanged {
            active: false,
            paused: false,
        })?;

        Ok(())
    }

    pub fn pause_listening(&self) -> Result<(), Box<dyn std::error::Error>> {
        *self.app_state.session_paused.write().unwrap() = true;
        self.event_bus.lock().unwrap().emit(AppEvent::SessionStateChanged {
            active: *self.app_state.session_active.read().unwrap(),
            paused: true,
        })?;
        Ok(())
    }

    pub fn resume_listening(&self) -> Result<(), Box<dyn std::error::Error>> {
        *self.app_state.session_paused.write().unwrap() = false;
        self.event_bus.lock().unwrap().emit(AppEvent::SessionStateChanged {
            active: *self.app_state.session_active.read().unwrap(),
            paused: false,
        })?;
        Ok(())
    }

    fn start_event_loop(&self) -> Result<(), Box<dyn std::error::Error>> {
        let hook = self.keyboard_hook.clone();
        let mouse_hook = self.mouse_hook.clone();
        let timeline_writer = self.timeline_writer.clone();
        let event_bus = self.event_bus.clone();
        let preset_matcher = self.preset_matcher.clone();
        let chord_detector = self.chord_detector.clone();
        let app_state = self.app_state.clone();
        let app_handle = self.app_handle.clone();

        std::thread::spawn(move || {
            let active_app_detector = create_active_app_detector();
            let mut last_app_id: Option<String> = None;

            loop {
                // 检查会话是否还在运行
                if !*app_state.session_active.read().unwrap() {
                    break;
                }

                // 检查是否暂停
                if *app_state.session_paused.read().unwrap() {
                    std::thread::sleep(Duration::from_millis(100));
                    continue;
                }

                // 检查前台应用变化
                if let Ok(app_info) = active_app_detector.get_active_app() {
                    if last_app_id.as_ref() != Some(&app_info.app_id) {
                        last_app_id = Some(app_info.app_id.clone());
                        
                        // 尝试切换 preset
                        if let Ok(mut matcher_guard) = preset_matcher.lock() {
                            if let Some(matcher) = matcher_guard.as_mut() {
                                let preset_id = matcher.find_preset_by_app_id(&app_info.app_id)
                                    .map(|p| p.preset_id.clone());
                                if let Some(id) = preset_id {
                                    matcher.set_active_preset(Some(&id));
                                }
                            }
                        }

                        let _ = event_bus.lock().unwrap().emit(AppEvent::ActiveAppChanged {
                            app_id: app_info.app_id,
                            app_name: app_info.app_name,
                        });
                    }
                }

                // 处理键盘事件
                if let Ok(hook_guard) = hook.lock() {
                    if let Some(hook) = hook_guard.as_ref() {
                        while let Ok(key_event) = hook.receiver().try_recv() {
                            let current_time = SystemTime::now()
                                .duration_since(UNIX_EPOCH)
                                .unwrap()
                                .as_secs_f64();

                            // 处理组合键检测
                            let mut events = chord_detector.lock().unwrap()
                                .process_event(key_event, current_time);

                            // 应用 preset 映射
                            if let Ok(matcher_guard) = preset_matcher.lock() {
                                if let Some(matcher) = matcher_guard.as_ref() {
                                    let app_handle_clone = app_handle.clone();
                                    for event in &mut events {
                                        if let Some((mapping, preset_id, keys_str)) = matcher.match_keys(event.keys()) {
                                            match event {
                                                TimelineEvent::KeyDown { label, .. }
                                                | TimelineEvent::Chord { label, .. } => {
                                                    *label = Some(mapping.label.clone());
                                                }
                                                _ => {}
                                            }
                                            
                                            // 异步增加点击次数（不阻塞事件处理）
                                            let preset_id_clone = preset_id.clone();
                                            let keys_str_clone = keys_str.clone();
                                            let app_handle_for_click = app_handle_clone.clone();
                                            tauri::async_runtime::spawn(async move {
                                                if let Err(e) = crate::commands::preset::increment_mapping_click_count(
                                                    preset_id_clone,
                                                    keys_str_clone,
                                                    app_handle_for_click,
                                                ).await {
                                                    log::warn!("Failed to increment click count: {}", e);
                                                }
                                            });
                                        }
                                    }
                                }
                            }

                            // 写入时间线
                            if let Ok(mut writer_guard) = timeline_writer.lock() {
                                if let Some(writer) = writer_guard.as_mut() {
                                    for event in &events {
                                        let _ = writer.write_event(event);
                                    }
                                }
                            }

                            // 发送事件到 UI
                            for event in events {
                                let _ = event_bus.lock().unwrap().emit(AppEvent::KeyEvent {
                                    event,
                                });
                            }
                        }
                    }
                }

                // 处理鼠标事件（用于 Screencast Keys 显示）
                if let Ok(mouse_hook_guard) = mouse_hook.lock() {
                    if let Some(mouse_hook_ref) = mouse_hook_guard.as_ref() {
                        while let Ok(mouse_event) = mouse_hook_ref.receiver().try_recv() {
                            // 只发送点击、滚轮等操作事件，不发送移动事件
                            match mouse_event.event_type {
                                crate::platform::mouse_hook::MouseEventType::Click
                                | crate::platform::mouse_hook::MouseEventType::DoubleClick
                                | crate::platform::mouse_hook::MouseEventType::RightClick
                                | crate::platform::mouse_hook::MouseEventType::MiddleClick
                                | crate::platform::mouse_hook::MouseEventType::Wheel
                                | crate::platform::mouse_hook::MouseEventType::WheelHorizontal
                                | crate::platform::mouse_hook::MouseEventType::XButton1Click
                                | crate::platform::mouse_hook::MouseEventType::XButton2Click
                                | crate::platform::mouse_hook::MouseEventType::DragStart
                                | crate::platform::mouse_hook::MouseEventType::DragEnd => {
                                    // 发送所有操作事件，包括 DragStart（用于长按）和 DragEnd（用于鼠标弹起）
                                    if let Err(e) = event_bus.lock().unwrap().emit(AppEvent::MouseEvent {
                                        event: mouse_event.clone(),
                                    }) {
                                        log::error!("[SessionService] Failed to emit mouse event: {}", e);
                                    }
                                }
                                _ => {
                                    // log::debug!("[SessionService] Ignoring mouse event type: {:?}", mouse_event.event_type);
                                }
                            }
                        }
                    } else {
                        log::warn!("[SessionService] Mouse hook is None");
                    }
                } else {
                    log::warn!("[SessionService] Failed to lock mouse hook");
                }

                std::thread::sleep(Duration::from_millis(10));
            }
        });

        Ok(())
    }

    pub fn set_preset_matcher(&self, matcher: PresetMatcher) {
        *self.preset_matcher.lock().unwrap() = Some(matcher);
    }
}

