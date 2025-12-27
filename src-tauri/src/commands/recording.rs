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
pub fn set_recording_ui_state(app: AppHandle, recording: bool, paused: bool) -> Result<(), String> {
    let _ = app.emit(
        "recording-state-changed",
        RecordingUiStateEvent { recording, paused },
    );
    Ok(())
}

pub struct RecordingState {
    pub service: Arc<Mutex<RecordingService>>,
}

/// 控制 region-selector 窗口“仅交互区域可点”的逻辑：
/// - 默认窗口点击穿透（不影响下层窗口操作）
/// - 鼠标在控制点/边框/中间图标附近时，自动取消点击穿透以便拖拽
/// - 鼠标左键按下后，保持不穿透直到松开，避免拖拽过程中被重新穿透打断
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
    mouse_x: i32,
    mouse_y: i32,
    _window_x: i32,
    _window_y: i32,
    scale_factor: f64,
    rect: &RecordingRect,
) -> bool {
    // 前端 CSS 常量（单位：CSS px）
    // 提升易用性：更大的控制点/边框热区（需要与 RegionSelectorView.vue 保持一致）
    let handle_size_css: f64 = 16.0;
    let handle_offset_css: f64 = 6.0;
    let icon_size_css: f64 = 28.0;
    let border_band_css: f64 = 14.0; // selection-resize-border 的厚度
    // 左下角工具栏（录制/停止/窗口拾取）
    let toolbar_pad_css: f64 = 8.0;
    let toolbar_gap_css: f64 = 8.0; // 工具栏放到框外时，与边框的间距
    // 注意：前端工具栏现在包含 3 个按钮 + “选择应用”下拉框（min 120px / max 200px）
    // 命中测试必须覆盖下拉框，否则会出现“选择应用点不到/穿透”的问题。
    let toolbar_btn_w_css: f64 = 28.0;
    let toolbar_btn_count: f64 = 3.0;
    let toolbar_item_gap_css: f64 = 6.0; // .selection-toolbar { gap: 6px }
    let toolbar_container_pad_css: f64 = 6.0; // .selection-toolbar { padding: 6px }
    let app_selector_margin_left_css: f64 = 6.0; // .app-selector-wrapper { margin-left: 6px }
    let app_selector_max_w_css: f64 = 200.0; // .app-selector { max-width: 200px }
    let toolbar_w_css: f64 =
        toolbar_container_pad_css * 2.0
        + toolbar_btn_w_css * toolbar_btn_count
        + toolbar_item_gap_css * 3.0 // btn1-btn2, btn2-btn3, btn3-select
        + app_selector_margin_left_css
        + app_selector_max_w_css;
    let toolbar_h_css: f64 = 28.0 + 6.0 * 2.0;
    // 下拉框展开时（原生/系统菜单）会超出工具栏自身高度；
    // 为避免鼠标移动到选项列表后又被重新“穿透”导致无法选择，给工具栏一个纵向缓冲热区。
    let toolbar_dropdown_extra_css: f64 = 260.0;

    // 重要：这里的 rect 来自前端 region-selector，并且我们会以“虚拟桌面全局物理像素坐标”
    // 传入（用于 DXGI/GDI/FFmpeg 录制与放大镜）。
    //
    // mouse_x / mouse_y 本身也是全局物理像素（来自全局鼠标钩子），因此命中测试应直接用
    // rect 的全局物理像素值，而不是再叠加 window_x/window_y 或再次乘以 scale_factor。
    //
    // scale_factor 仍用于把“CSS 热区尺寸”换算成更接近物理像素的热区大小（改善手感）。
    let rx = rect.x;
    let ry = rect.y;
    let rw = rect.width as i32;
    let rh = rect.height as i32;

    if rw <= 0 || rh <= 0 {
        return false;
    }

    let handle_half = ((handle_size_css * scale_factor).round() as i32).max(8) / 2;
    let icon_half = ((icon_size_css * scale_factor).round() as i32).max(12) / 2;
    let off = (handle_offset_css * scale_factor).round() as i32;
    let band = (border_band_css * scale_factor).round() as i32;
    let tb_pad = (toolbar_pad_css * scale_factor).round() as i32;
    let tb_gap = (toolbar_gap_css * scale_factor).round() as i32;
    let tb_w = (toolbar_w_css * scale_factor).round() as i32;
    let tb_h = (toolbar_h_css * scale_factor).round() as i32;
    let tb_dd = (toolbar_dropdown_extra_css * scale_factor).round() as i32;

    // 中间移动图标：以中心点为基准命中
    let cx = rx + rw / 2;
    let cy = ry + rh / 2;
    if (mouse_x - cx).abs() <= icon_half && (mouse_y - cy).abs() <= icon_half {
        return true;
    }

    // 左下角工具栏命中：
    // - fullscreen 初始状态：工具栏在框内（left/bottom = 8px）
    // - 普通选区：工具栏在框外（bottom 负值），因此需要把“框外区域”也算交互区
    // 框内：top-left = (rx + tb_pad, ry + rh - tb_pad - tb_h)
    let tb_in_left = rx + tb_pad;
    let tb_in_top = ry + rh - tb_pad - tb_h;
    let hit_tb_in = mouse_x >= tb_in_left
        && mouse_x <= tb_in_left + tb_w
        && mouse_y >= tb_in_top
        && mouse_y <= tb_in_top + tb_h;
    let hit_tb_in_dropdown_band = mouse_x >= tb_in_left
        && mouse_x <= tb_in_left + tb_w
        && mouse_y >= tb_in_top - tb_dd
        && mouse_y <= tb_in_top + tb_h + tb_dd;

    // 框外：top-left = (rx, ry + rh + tb_gap)
    let tb_out_left = rx;
    let tb_out_top = ry + rh + tb_gap;
    let hit_tb_out = mouse_x >= tb_out_left
        && mouse_x <= tb_out_left + tb_w
        && mouse_y >= tb_out_top
        && mouse_y <= tb_out_top + tb_h;
    let hit_tb_out_dropdown_band = mouse_x >= tb_out_left
        && mouse_x <= tb_out_left + tb_w
        && mouse_y >= tb_out_top - tb_dd
        && mouse_y <= tb_out_top + tb_h + tb_dd;

    if hit_tb_in || hit_tb_out || hit_tb_in_dropdown_band || hit_tb_out_dropdown_band {
        return true;
    }

    // 8 个控制点：以控制点中心为基准命中
    // Vue 侧 handle 的定位是“距离边缘 off”，但命中用中心点更自然：off + handle_half
    let cx_off = off + handle_half;
    let points = [
        (rx + cx_off, ry + cx_off),                      // nw
        (rx + rw / 2, ry + cx_off),                      // n
        (rx + rw - cx_off, ry + cx_off),                 // ne
        (rx + cx_off, ry + rh / 2),                      // w
        (rx + rw - cx_off, ry + rh / 2),                 // e
        (rx + cx_off, ry + rh - cx_off),                 // sw
        (rx + rw / 2, ry + rh - cx_off),                 // s
        (rx + rw - cx_off, ry + rh - cx_off),            // se
    ];

    for (px, py) in points {
        if (mouse_x - px).abs() <= handle_half && (mouse_y - py).abs() <= handle_half {
            return true;
        }
    }

    // 边框拖拽区域（用于“区域模式”的边框调整）
    // 上边
    if mouse_x >= rx && mouse_x <= rx + rw && mouse_y >= ry - band / 2 && mouse_y <= ry + band / 2 {
        return true;
    }
    // 下边
    if mouse_x >= rx && mouse_x <= rx + rw && mouse_y >= ry + rh - band / 2 && mouse_y <= ry + rh + band / 2 {
        return true;
    }
    // 左边
    if mouse_y >= ry && mouse_y <= ry + rh && mouse_x >= rx - band / 2 && mouse_x <= rx + band / 2 {
        return true;
    }
    // 右边
    if mouse_y >= ry && mouse_y <= ry + rh && mouse_x >= rx + rw - band / 2 && mouse_x <= rx + rw + band / 2 {
        return true;
    }

    false
}

fn start_region_selector_controller(app: AppHandle, state: &RegionSelectorControllerState) -> Result<(), String> {
    // 已在运行则直接返回
    if state.running.swap(true, Ordering::SeqCst) {
        return Ok(());
    }

    // 初始化并启动鼠标钩子（注意：该项目的 WindowsMouseHook 使用全局静态变量，只允许单实例运行）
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

        while running.load(Ordering::SeqCst) {
            // 尝试从 hook 读取事件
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

                // 读取当前 rect
                let rect_opt = {
                    let g = rect.lock().ok();
                    g.and_then(|v| (*v).clone())
                };

                // 如果没有 rect，就保持完全穿透
                if rect_opt.is_none() {
                    if let Some(win) = app.get_webview_window("region-selector") {
                        let _ = win.set_ignore_cursor_events(true);
                    }
                    last_ignore = Some(true);
                    thread::sleep(Duration::from_millis(5));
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

                // 获取窗口屏幕位置与缩放
                let (wx, wy, sf) = match (win.outer_position(), win.scale_factor()) {
                    (Ok(pos), Ok(sf)) => (pos.x, pos.y, sf),
                    _ => (0, 0, 1.0),
                };

                let is_over = is_point_in_interactive_area(mouse_x, mouse_y, wx, wy, sf, &rect_val);

                // 锁定逻辑：左键按下时如果命中交互区域，则锁定到左键松开
                if matches!(e.event_type, MouseEventType::Click) && matches!(e.button, Some(MouseButton::Left)) {
                    if is_over {
                        locked = true;
                    }
                }
                if matches!(e.event_type, MouseEventType::DragEnd) && matches!(e.button, Some(MouseButton::Left)) {
                    locked = false;
                }

                let should_ignore = if locked { false } else { !is_over };

                if last_ignore != Some(should_ignore) {
                    // 只在状态变化时输出，避免刷屏：用于排查“命中测试一直失败导致无法拖拽/点不到”
                    log::debug!(
                        "[region-selector hit] mouse=({},{}), rect=({},{} {}x{}), sf={:.3}, locked={}, is_over={}, ignore={}",
                        mouse_x,
                        mouse_y,
                        rect_val.x,
                        rect_val.y,
                        rect_val.width,
                        rect_val.height,
                        sf,
                        locked,
                        is_over,
                        should_ignore
                    );
                    let _ = win.set_ignore_cursor_events(should_ignore);
                    last_ignore = Some(should_ignore);
                }
            } else {
                thread::sleep(Duration::from_millis(5));
            }
        }

        // 退出时恢复穿透（避免残留）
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

    // 停止并释放 hook，避免与录制时的鼠标钩子冲突
    if let Ok(mut hook_guard) = state.hook.lock() {
        if let Some(mut hook) = hook_guard.take() {
            let _ = hook.stop();
        }
    }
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
    app: AppHandle,
    state: State<'_, RecordingState>,
    region_selector_controller: State<'_, RegionSelectorControllerState>,
) -> Result<(), String> {
    log::info!("收到开始录制请求 - 模式: {}, 输出路径: {}", request.mode, request.output_path);

    // 开始录制前，确保 region-selector 控制线程与鼠标钩子已停止，避免 Windows 钩子单实例冲突
    stop_region_selector_controller(region_selector_controller.inner());
    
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
    
    service
        .start_recording(mode, &request.output_path, show_cursor, quality, screen_id, record_mouse)
        .map_err(|e| {
            log::error!("启动录制失败: {}", e);
            // 尝试同步 UI：录制失败则回到未录制状态
            let _ = app.emit(
                "recording-state-changed",
                RecordingUiStateEvent {
                    recording: false,
                    paused: false,
                },
            );
            e.to_string()
        })?;

    // 同步 UI：录制开始
    let _ = app.emit(
        "recording-state-changed",
        RecordingUiStateEvent {
            recording: true,
            paused: false,
        },
    );

    Ok(())
}

#[tauri::command]
pub fn stop_recording(app: AppHandle, state: State<'_, RecordingState>) -> Result<(), String> {
    log::info!("收到停止录制请求");
    let service = state.service.lock()
        .map_err(|e| {
            log::error!("锁定录制服务失败: {}", e);
            format!("Failed to lock recording service: {}", e)
        })?;
    service
        .stop_recording()
        .map_err(|e| {
            log::error!("停止录制失败: {}", e);
            e.to_string()
        })?;

    // 同步 UI：录制停止
    let _ = app.emit(
        "recording-state-changed",
        RecordingUiStateEvent {
            recording: false,
            paused: false,
        },
    );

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
    // 如果窗口不存在，尝试创建它
    let window = if let Some(w) = app.get_webview_window("region-selector") {
        w
    } else {
        // 窗口不存在，尝试从配置创建
        // 注意：在 Tauri 2.0 中，窗口应该在配置中定义，但如果不存在，我们可以尝试创建
        return Err("Region selector window not found. Please ensure the window is defined in tauri.conf.json".to_string());
    };
    
    log::debug!("显示区域选择器窗口");
    
    // 检查窗口是否已经可见
    let is_visible = window.is_visible().unwrap_or(false);
    log::debug!("窗口当前可见状态: {}", is_visible);
    
    // 先设置窗口属性，再显示
    // 禁用标题栏（装饰）
    window.set_decorations(false)
        .map_err(|e| {
            log::error!("设置窗口装饰失败: {}", e);
            e.to_string()
        })?;
    
    log::debug!("窗口装饰已禁用");
    
    // 确保窗口显示在最前面（必须在显示前设置）
    window.set_always_on_top(true)
        .map_err(|e| {
            log::warn!("设置窗口置顶失败: {}", e);
            // 不返回错误，继续执行
        })
        .ok();
    
    log::debug!("窗口已设置为置顶");
    
    // 先显示窗口
    window.show()
        .map_err(|e| {
            log::error!("显示窗口失败: {}", e);
            e.to_string()
        })?;
    
    log::debug!("窗口已调用 show()");
    
    // 多显示器支持：让窗口覆盖整个虚拟桌面（所有屏幕）
    // set_fullscreen(true) 只覆盖主屏幕，我们需要手动设置窗口位置和大小
    #[cfg(target_os = "windows")]
    {
        // 关键：确保不是 fullscreen，否则 Windows/tao 可能会把它锁死在单屏，导致“拖不到右屏/仍被裁剪”
        // 并且 set_size/set_position 看似成功但实际 viewport 仍是主屏大小。
        let _ = window.set_fullscreen(false);

        use crate::platform::screen::create_screen_detector;
        
        let detector = create_screen_detector();
        if let Ok(screens) = detector.get_screens() {
            if screens.len() > 0 {
                // 计算虚拟桌面边界
                let mut min_x = i32::MAX;
                let mut min_y = i32::MAX;
                let mut max_x = i32::MIN;
                let mut max_y = i32::MIN;
                
                for screen in &screens {
                    min_x = min_x.min(screen.x);
                    min_y = min_y.min(screen.y);
                    max_x = max_x.max(screen.x + screen.width as i32);
                    max_y = max_y.max(screen.y + screen.height as i32);
                }
                
                let virtual_width = (max_x - min_x) as u32;
                let virtual_height = (max_y - min_y) as u32;
                
                log::debug!("虚拟桌面边界: x={}, y={}, width={}, height={}", min_x, min_y, virtual_width, virtual_height);
                
                // 设置窗口位置和大小以覆盖整个虚拟桌面
                // 注意：需要先设置大小，再设置位置，确保窗口能正确覆盖
                window.set_size(tauri::Size::Physical(tauri::PhysicalSize {
                    width: virtual_width,
                    height: virtual_height,
                }))
                .map_err(|e| {
                    log::warn!("设置窗口大小失败: {}", e);
                    e.to_string()
                })?;
                
                // 等待一下，确保大小设置生效
                std::thread::sleep(std::time::Duration::from_millis(50));
                
                window.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
                    x: min_x,
                    y: min_y,
                }))
                .map_err(|e| {
                    log::warn!("设置窗口位置失败: {}", e);
                    e.to_string()
                })?;
                
                // 再次等待，确保位置设置生效
                std::thread::sleep(std::time::Duration::from_millis(50));
                
                log::debug!("窗口已设置为覆盖整个虚拟桌面: 位置=({}, {}), 大小={}x{}", min_x, min_y, virtual_width, virtual_height);
            } else {
                // 没有屏幕信息，回退到全屏
                window.set_fullscreen(true)
                    .map_err(|e| {
                        log::error!("设置全屏失败: {}", e);
                        e.to_string()
                    })?;
                log::debug!("窗口已设置为全屏（回退模式）");
            }
        } else {
            // 获取屏幕信息失败，回退到全屏
            window.set_fullscreen(true)
                .map_err(|e| {
                    log::error!("设置全屏失败: {}", e);
                    e.to_string()
                })?;
            log::debug!("窗口已设置为全屏（回退模式）");
        }
    }
    
    #[cfg(not(target_os = "windows"))]
    {
        // 非 Windows 平台使用全屏
        window.set_fullscreen(true)
            .map_err(|e| {
                log::error!("设置全屏失败: {}", e);
                e.to_string()
            })?;
        log::debug!("窗口已设置为全屏");
    }
    
    // 等待窗口完全显示
    std::thread::sleep(std::time::Duration::from_millis(200));
    
    // 设置焦点，确保窗口在最前面
    window.set_focus()
        .map_err(|e| {
            log::warn!("设置窗口焦点失败: {}", e);
            // 不返回错误，继续执行
        })
        .ok();
    
    log::debug!("窗口焦点已设置");
    
    // 再次确保窗口在最前面
    window.set_always_on_top(true)
        .map_err(|e| {
            log::warn!("再次设置窗口置顶失败: {}", e);
        })
        .ok();
    
    // 最后再次显示窗口，确保可见
    window.show()
        .map_err(|e| {
            log::warn!("再次显示窗口失败: {}", e);
        })
        .ok();
    
    // 检查窗口最终可见状态
    let final_visible = window.is_visible().unwrap_or(false);
    log::debug!("窗口最终可见状态: {}", final_visible);
    
    log::debug!("窗口显示流程完成");

    // 默认开启窗口点击穿透；具体是否需要接收鼠标事件由 Rust 侧全局鼠标钩子动态决定
    // （前端无法在穿透开启时接收 mouseenter/mousedown，因此必须由后端判断）
    window.set_ignore_cursor_events(true)
        .map_err(|e| {
            log::error!("设置点击穿透失败: {}", e);
            e.to_string()
        })?;

    // 启动控制线程（如果已启动则是 no-op）
    start_region_selector_controller(app.clone(), controller.inner())?;
    
    log::info!("区域选择器窗口已显示");
    
    Ok(())
}

#[tauri::command]
pub fn set_region_selector_click_through(ignore: bool, app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("region-selector") {
        window.set_ignore_cursor_events(ignore)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn close_region_selector(
    app: AppHandle,
    controller: State<'_, RegionSelectorControllerState>,
) -> Result<(), String> {
    // 先停控制线程与鼠标钩子，避免资源占用/影响其他功能
    stop_region_selector_controller(controller.inner());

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
pub fn region_selected(
    rect: RecordingRect,
    app: AppHandle,
    controller: State<'_, RegionSelectorControllerState>,
) -> Result<(), String> {
    // 前端 region-selector 传入的是“窗口内 CSS 坐标”（逻辑像素，原点为 region-selector 左上角）。
    // 这里我们直接计算虚拟桌面的 minX/minY 作为原点，不再依赖 win.outer_position()，
    // 因为后者在多屏且 DPI 缩放不一致时，返回的值可能导致数百像素的偏移。
    let global_rect = {
        let sf = app.get_webview_window("region-selector")
            .and_then(|w| w.scale_factor().ok())
            .unwrap_or(1.0);

        // 获取虚拟桌面原点
        let mut min_x = 0;
        let mut min_y = 0;
        use crate::platform::screen::create_screen_detector;
        if let Ok(screens) = create_screen_detector().get_screens() {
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

    // 更新控制器中的当前 rect（用于命中测试）
    if let Ok(mut g) = controller.rect.lock() {
        *g = Some(global_rect.clone());
    }

    // 发送选择结果到主窗口
    if let Some(main_window) = app.get_webview_window("main") {
        main_window.emit("region-selected", RegionSelectedEvent { rect: global_rect })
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
pub fn focus_window(window_id: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{SetForegroundWindow, ShowWindow, SW_RESTORE};
        use windows::Win32::Foundation::HWND;

        let hwnd_val: isize = window_id.parse::<isize>().map_err(|e| e.to_string())?;
        let hwnd = HWND(hwnd_val);

        unsafe {
            // 先恢复窗口（如果最小化）
            let _ = ShowWindow(hwnd, SW_RESTORE);
            // 再置前
            if !SetForegroundWindow(hwnd).as_bool() {
                return Err("SetForegroundWindow failed".into());
            }
        }
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        // 非 Windows 平台暂不支持
        Ok(())
    }
}

#[tauri::command]
pub fn get_window_at_point(x: i32, y: i32) -> Result<Option<crate::platform::window_detector::WindowInfo>, String> {
    let detector = crate::platform::window_detector::create_window_detector();
    detector.get_window_at_point(x, y)
        .map_err(|e| e.to_string())
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct AppInfo {
    pub name: String,
    pub icon: Option<String>, // base64 encoded icon
    pub window_count: usize,
    pub windows: Vec<crate::platform::window_detector::WindowInfo>,
}

#[tauri::command]
pub fn get_apps() -> Result<Vec<AppInfo>, String> {
    let detector = crate::platform::window_detector::create_window_detector();
    let windows = detector.get_windows()
        .map_err(|e| e.to_string())?
        .into_iter()
        // 只保留可见或最小化的窗口，避免后台/隐藏窗口
        .filter(|w| w.is_visible || w.is_minimized)
        // 必须有标题
        .filter(|w| !w.title.trim().is_empty())
        .collect::<Vec<_>>();
    
    // 按进程名分组（更准确的方式）
    use std::collections::HashMap;
    let mut apps_map: HashMap<String, Vec<crate::platform::window_detector::WindowInfo>> = HashMap::new();
    
    for window in windows {
        // 优先使用进程名，如果没有则回退到窗口标题
        let app_name = if let Some(ref proc_name) = window.process_name {
            // 移除.exe扩展名，并转换为友好的显示名称
            let name = proc_name
                .trim_end_matches(".exe")
                .trim_end_matches(".EXE")
                .to_string();
            
            // 将一些常见进程名转换为更友好的显示名
            let friendly_name = match name.as_str() {
                "chrome" => "Google Chrome",
                "msedge" => "Microsoft Edge",
                "firefox" => "Mozilla Firefox",
                "code" => "Visual Studio Code",
                "devenv" => "Visual Studio",
                "notepad" => "记事本",
                "notepad++" => "Notepad++",
                "winword" => "Microsoft Word",
                "excel" => "Microsoft Excel",
                "powerpnt" => "Microsoft PowerPoint",
                "outlook" => "Microsoft Outlook",
                "explorer" => "文件资源管理器",
                _ => &name,
            };
            friendly_name.to_string()
        } else {
            // 回退：从窗口标题提取应用名
            if let Some(pos) = window.title.find(" - ") {
                window.title[..pos].to_string()
            } else if let Some(pos) = window.title.find(" | ") {
                window.title[..pos].to_string()
            } else {
                // 如果标题太长，只取前30个字符
                if window.title.len() > 30 {
                    format!("{}...", &window.title[..30])
                } else {
                    window.title.clone()
                }
            }
        };
        
        apps_map.entry(app_name).or_insert_with(Vec::new).push(window);
    }
    
    // 转换为 AppInfo 列表
    let mut apps: Vec<AppInfo> = apps_map.into_iter().map(|(name, windows)| {
        let icon = windows.iter().find_map(|w| w.icon.clone());
        AppInfo {
            name,
            icon,
            window_count: windows.len(),
            windows,
        }
    }).collect();
    
    // 按窗口数量排序（窗口多的在前）
    apps.sort_by(|a, b| b.window_count.cmp(&a.window_count));
    
    Ok(apps)
}

#[tauri::command]
pub fn get_global_mouse_position() -> Result<(i32, i32), String> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::POINT;
        use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
        
        let mut point = POINT { x: 0, y: 0 };
        unsafe {
            if GetCursorPos(&mut point).is_ok() {
                Ok((point.x, point.y))
            } else {
                Err("Failed to get cursor position".to_string())
            }
        }
    }
    
    #[cfg(not(target_os = "windows"))]
    {
        Err("Not implemented for this platform".to_string())
    }
}

#[tauri::command]
pub fn capture_screen_region(x: i32, y: i32, width: u32, height: u32) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Graphics::Gdi::{
            GetDC, ReleaseDC, CreateCompatibleDC, CreateCompatibleBitmap, SelectObject,
            BitBlt, DeleteObject, DeleteDC, SRCCOPY, GetDIBits,
            BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, BI_RGB
        };
        use windows::Win32::UI::WindowsAndMessaging::GetDesktopWindow;
        use image::{RgbaImage, ImageEncoder};
        use base64::{Engine, engine::general_purpose};
        use std::io::Cursor;

        unsafe {
            // 获取桌面窗口的 DC
            let hwnd = GetDesktopWindow();
            let hdc_screen = GetDC(hwnd);
            if hdc_screen.is_invalid() {
                return Err("Failed to get screen DC".to_string());
            }

            // 创建兼容的 DC 和位图
            let hdc_mem = CreateCompatibleDC(hdc_screen);
            if hdc_mem.is_invalid() {
                ReleaseDC(hwnd, hdc_screen);
                return Err("Failed to create compatible DC".to_string());
            }

            let hbitmap = CreateCompatibleBitmap(hdc_screen, width as i32, height as i32);
            if hbitmap.is_invalid() {
                DeleteDC(hdc_mem);
                ReleaseDC(hwnd, hdc_screen);
                return Err("Failed to create compatible bitmap".to_string());
            }

            // 选择位图到内存 DC
            let _old_bitmap = SelectObject(hdc_mem, hbitmap);

            // 复制屏幕区域到位图
            let result = BitBlt(
                hdc_mem,
                0,
                0,
                width as i32,
                height as i32,
                hdc_screen,
                x,
                y,
                SRCCOPY,
            );

            if result.is_err() {
                SelectObject(hdc_mem, _old_bitmap);
                DeleteObject(hbitmap);
                DeleteDC(hdc_mem);
                ReleaseDC(hwnd, hdc_screen);
                return Err("Failed to copy screen region".to_string());
            }

            // 准备 BITMAPINFO 结构
            let mut bmp_info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width as i32,
                    biHeight: -(height as i32), // 负值表示从上到下的位图
                    biPlanes: 1,
                    biBitCount: 32, // 32位 RGBA
                    biCompression: BI_RGB.0,
                    biSizeImage: 0,
                    biXPelsPerMeter: 0,
                    biYPelsPerMeter: 0,
                    biClrUsed: 0,
                    biClrImportant: 0,
                },
                bmiColors: [windows::Win32::Graphics::Gdi::RGBQUAD::default(); 1],
            };

            // 分配缓冲区来存储位图数据
            let buffer_size = (width * height * 4) as usize; // RGBA = 4 bytes per pixel
            let mut buffer: Vec<u8> = vec![0; buffer_size];

            // 使用 GetDIBits 获取位图数据
            let lines_copied = GetDIBits(
                hdc_mem,
                hbitmap,
                0,
                height,
                Some(buffer.as_mut_ptr() as *mut std::ffi::c_void),
                &mut bmp_info,
                DIB_RGB_COLORS,
            );

            // 清理资源
            SelectObject(hdc_mem, _old_bitmap);
            DeleteObject(hbitmap);
            DeleteDC(hdc_mem);
            ReleaseDC(hwnd, hdc_screen);

            if lines_copied == 0 {
                return Err("Failed to get bitmap bits".to_string());
            }

            // 将 BGRA 转换为 RGBA（Windows 位图是 BGRA 格式）
            let mut rgba_buffer: Vec<u8> = Vec::with_capacity(buffer_size);
            for i in (0..buffer_size).step_by(4) {
                rgba_buffer.push(buffer[i + 2]); // R
                rgba_buffer.push(buffer[i + 1]); // G
                rgba_buffer.push(buffer[i]);     // B
                rgba_buffer.push(buffer[i + 3]); // A
            }

            // 创建图像
            let img = match RgbaImage::from_raw(width, height, rgba_buffer) {
                Some(img) => img,
                None => return Err("Failed to create image from buffer".to_string()),
            };

            // 编码为 PNG 并转换为 base64
            let mut png_data = Vec::new();
            {
                let encoder = image::codecs::png::PngEncoder::new(Cursor::new(&mut png_data));
                let raw_data = img.into_raw();
                // 使用 write_image 替代已弃用的 encode 方法
                if let Err(e) = encoder.write_image(
                    &raw_data,
                    width,
                    height,
                    image::ColorType::Rgba8,
                ) {
                    return Err(format!("Failed to encode PNG: {}", e));
                }
            }

            // 转换为 base64 data URL
            let base64_str = general_purpose::STANDARD.encode(&png_data);
            Ok(format!("data:image/png;base64,{}", base64_str))
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err("Screen capture not implemented for this platform".to_string())
    }
}

/// DXGI Desktop Duplication（Windows）：返回原始 RGBA 像素（base64），用于放大镜高帧率/低延迟渲染。
#[tauri::command]
pub async fn capture_screen_region_raw(
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    state: State<'_, Arc<crate::platform::screen_capture::DxgiCaptureState>>,
) -> Result<Option<crate::platform::screen_capture::RawRgbaFrame>, String> {
    let st = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || st.capture(x, y, width, height))
        .await
        .map_err(|e| format!("Join error: {}", e))?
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

