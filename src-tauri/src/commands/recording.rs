use crate::services::recording_service::{RecordingMode, RecordingRect};
#[cfg(not(target_os = "windows"))]
use crate::platform::mouse_hook::{create_mouse_hook, MouseButton, MouseEventType, MouseHook};
use crate::core::state::RecordingState;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingUiStateEvent {
    pub recording: bool,
    pub paused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingStoppedEvent {
    pub output_path: String,
}

/// 这台电脑上可用的硬件编码器名称（没有时为空字符串）。Windows 上第一次调用会试编码几帧，可能要一两秒。
#[tauri::command]
pub async fn detect_hardware_encoder(state: State<'_, RecordingState>) -> Result<String, String> {
    let service = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let ffmpeg = service.lock().map_err(|e| e.to_string())?.ffmpeg_path();
        Ok(crate::services::recording_service::RecordingService::hardware_encoder(&ffmpeg))
    }).await.map_err(|e| e.to_string())?
}

/// 后端主动告诉界面的一句话（例如磁盘快满时自动停止了录制）。
#[derive(Debug, Clone, Serialize)]
pub struct RecordingNoticeEvent {
    pub message: String,
}

/// 录制中磁盘空间快用完：停止并保存，然后告诉用户原因。由后台的状态检查线程调用。
pub fn stop_for_low_disk(app: &AppHandle, free: u64) {
    let app = app.clone();
    thread::spawn(move || {
        let service = app.state::<RecordingState>().service.clone();
        let result = match service.lock() { Ok(service) => service.stop_recording().map_err(|e| e.to_string()), Err(error) => Err(error.to_string()) };
        crate::update_recording_icons(&app, false);
        let _ = app.emit("recording-state-changed", RecordingUiStateEvent { recording: false, paused: false });
        let free = crate::platform::disk::format_bytes(free);
        let message = match result {
            Ok(output_path) => {
                if !output_path.is_empty() { let _ = app.emit("recording-stopped", RecordingStoppedEvent { output_path }); }
                crate::tr!("磁盘空间只剩 {}，录制已自动停止并保存", "Only {} of disk space is left, so the recording was stopped and saved", free)
            }
            Err(error) => crate::tr!("磁盘空间只剩 {}，录制已自动停止，但保存时出错：{}", "Only {} of disk space is left, so the recording was stopped, but saving failed: {}", free, error),
        };
        log::warn!("{message}");
        let _ = app.emit("recording-notice", RecordingNoticeEvent { message });
    });
}

#[tauri::command]
pub async fn get_recording_status(app: AppHandle, state: State<'_, RecordingState>) -> Result<crate::services::recording_service::RecordingStatus, String> {
    let service = state.service.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let status = match service.try_lock() {
            Ok(service) => service.get_recording_status()?,
            Err(std::sync::TryLockError::WouldBlock) => crate::services::recording_service::RecordingStatus { recording: true, paused: false, output_path: None, capture_rect: None, busy: true },
            Err(error) => return Err(error.to_string()),
        };
        // “忙”只表示这一瞬间拿不到录制服务（另一个窗口正好也在查询，或者正在开始 / 保存），并不代表真的在录制。
        // 这种不确定的结果不能广播出去：主窗口收到“正在录制”会把自己收起来，
        // 而窗口从任务栏恢复时几个定时查询会挤在一起，很容易撞上，表现就是点了任务栏窗口又立刻消失。
        if !status.busy {
            let _ = app.emit("recording-state-changed", RecordingUiStateEvent { recording: status.recording, paused: status.paused });
        }
        Ok(status)
    }).await.map_err(|e| e.to_string())?
}

/// 暂停 / 继续录制。暂停会把当前这一段收尾保存，继续时开始新的一段，停止时自动拼成一个文件。
#[tauri::command]
pub async fn toggle_recording_pause(app: AppHandle, state: State<'_, RecordingState>) -> Result<(), String> {
    set_paused(app, state.service.clone(), None).await
}

/// 界面请求切换到“录制中”或“暂停”状态。
#[tauri::command]
pub async fn set_recording_ui_state(app: AppHandle, state: State<'_, RecordingState>, recording: bool, paused: bool) -> Result<(), String> {
    if !recording {
        let status = get_recording_status(app.clone(), state).await?;
        let _ = app.emit("recording-state-changed", RecordingUiStateEvent { recording: status.recording, paused: status.paused });
        return Ok(());
    }
    set_paused(app, state.service.clone(), Some(paused)).await
}

/// 托盘菜单和快捷键用：在暂停和继续之间切换。
pub async fn toggle_pause(app: AppHandle) -> Result<(), String> {
    let service = app.state::<RecordingState>().service.clone();
    set_paused(app, service, None).await
}

/// `paused` 为 None 时在暂停和继续之间切换。
async fn set_paused(app: AppHandle, service: Arc<Mutex<crate::services::recording_service::RecordingService>>, paused: Option<bool>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let service = service.lock().map_err(|e| e.to_string())?;
        let status = service.get_recording_status()?;
        if !status.recording { return Err(crate::tr!("当前没有正在进行的录制", "No recording is in progress")); }
        let target = paused.unwrap_or(!status.paused);
        let result = if target == status.paused { Ok(()) }
            else if target { service.pause_recording().map_err(|e| e.to_string()) }
            else { service.resume_recording().map_err(|e| e.to_string()) };
        // 不管成功与否，都把真实状态告诉界面
        let actual = service.get_recording_status()?;
        drop(service);
        crate::update_recording_icons(&app, actual.recording);
        let _ = app.emit("recording-state-changed", RecordingUiStateEvent { recording: actual.recording, paused: actual.paused });
        result
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn set_region_selector_rect(app: AppHandle, rect: RecordingRect) -> Result<(), String> {
    // macOS 的选区窗口一次只能铺在一台显示器上：选区落在哪台显示器，就把窗口挪到哪台。
    #[cfg(target_os = "macos")]
    {
        let displays = crate::platform::macos::displays();
        if let Some(display) = macos_display_containing(&displays, &rect) {
            let changed = MACOS_SELECTOR_DISPLAY.lock().map(|mut current| current.replace(display.index) != Some(display.index)).unwrap_or(false);
            if changed {
                if let Some(win) = app.get_webview_window("region-selector") {
                    if win.is_visible().unwrap_or(false) { macos_place_selector(&win, display); }
                }
            }
        }
    }
    let _ = app.emit("set-region-selector-rect", rect);
    Ok(())
}

/// 把选区窗口裁剪成只剩 `rects` 这些矩形（物理像素，相对窗口内容区左上角），并把真实 DOM 交互热区同步给穿透控制器。
///
/// Windows 上同时调用 `SetWindowRgn` 裁剪窗口，防止显卡透明合成偶尔失效时整屏变白；
/// 所有平台都会把 `toolbar_rects` 与 `hit_rects` 存入 `RegionSelectorControllerState`，
/// 让全局鼠标穿透控制器精确对齐前端居中胶囊工具栏，彻底解决“上方录屏工具条看得见点不到”的问题。
#[tauri::command]
pub fn set_region_selector_shape(
    app: AppHandle,
    controller: State<'_, RegionSelectorControllerState>,
    rects: Vec<[i32; 4]>,
    toolbar_rects: Option<Vec<[i32; 4]>>,
    hit_rects: Option<Vec<[i32; 4]>>,
    shaped: Option<bool>,
) -> Result<(), String> {
    let sanitize = |items: Vec<[i32; 4]>| -> Vec<[i32; 4]> {
        items
            .into_iter()
            .filter(|[_, _, w, h]| *w > 0 && *h > 0 && *w <= 100_000 && *h <= 100_000)
            .take(64)
            .collect()
    };
    let rects = sanitize(rects);
    let raw_toolbar = sanitize(toolbar_rects.unwrap_or_default());
    let raw_hits = sanitize(hit_rects.unwrap_or_else(|| rects.clone()));

    let mut client_screen_origin: Option<(i32, i32)> = None;

    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::{HWND, POINT, RECT};
        use windows::Win32::Graphics::Gdi::{ClientToScreen, CombineRgn, CreateRectRgn, DeleteObject, SetWindowRgn, HRGN, RGN_OR};
        use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
        let win = app.get_webview_window("region-selector").ok_or("Window not found")?;
        let hwnd = HWND(win.hwnd().map_err(|e| e.to_string())?.0 as _);
        let apply_shape = shaped.unwrap_or(true);
        unsafe {
            let mut window_rect = RECT::default();
            let mut client_origin = POINT::default();
            let has_coords = GetWindowRect(hwnd, &mut window_rect).is_ok() && ClientToScreen(hwnd, &mut client_origin).as_bool();
            if has_coords {
                client_screen_origin = Some((client_origin.x, client_origin.y));
            }
            if !apply_shape || rects.is_empty() {
                SetWindowRgn(hwnd, HRGN::default(), true);
            } else if !has_coords {
                SetWindowRgn(hwnd, HRGN::default(), true);
                log::warn!("[region-selector] 无法确定窗口坐标，暂不裁剪窗口");
            } else {
                // 窗口区域的坐标相对整个窗口（含不可见边框），前端给的是相对内容区的：加上两者的差
                let (dx, dy) = (client_origin.x - window_rect.left, client_origin.y - window_rect.top);
                let region = CreateRectRgn(0, 0, 0, 0);
                for &[x, y, w, h] in &rects {
                    let part = CreateRectRgn(x + dx, y + dy, x + dx + w, y + dy + h);
                    CombineRgn(region, region, part, RGN_OR);
                    let _ = DeleteObject(part);
                }
                // 设置成功后区域归系统所有；失败时自己释放
                if SetWindowRgn(hwnd, region, true) == 0 { let _ = DeleteObject(region); }
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = shaped;
        if let Some(win) = app.get_webview_window("region-selector") {
            if let Ok(pos) = win.inner_position().or_else(|_| win.outer_position()) {
                client_screen_origin = Some((pos.x, pos.y));
            }
        }
    }

    if let Ok(mut shape) = controller.shape.lock() {
        *shape = SelectorShape { origin: client_screen_origin.or(shape.origin), toolbar: raw_toolbar, handles: raw_hits };
    }
    Ok(())
}

/// 选区窗口当前铺在哪台显示器上（CGGetActiveDisplayList 里的序号）；None 表示还没定过，用主显示器。
#[cfg(target_os = "macos")]
static MACOS_SELECTOR_DISPLAY: Mutex<Option<u32>> = Mutex::new(None);

/// 选区中心所在的显示器。
#[cfg(target_os = "macos")]
fn macos_display_containing<'a>(displays: &'a [crate::platform::macos::Display], rect: &RecordingRect) -> Option<&'a crate::platform::macos::Display> {
    let (cx, cy) = (rect.x as i64 + rect.width as i64 / 2, rect.y as i64 + rect.height as i64 / 2);
    displays.iter().find(|d| {
        let (ox, oy) = d.pixel_origin();
        cx >= ox as i64 && cx < ox as i64 + d.pixel_width as i64 && cy >= oy as i64 && cy < oy as i64 + d.pixel_height as i64
    })
}

/// 把选区窗口铺满指定显示器，并把这台显示器的物理原点同步给前端。
#[cfg(target_os = "macos")]
fn macos_place_selector(win: &tauri::WebviewWindow, display: &crate::platform::macos::Display) {
    let (x, y) = display.pixel_origin();
    let position = tauri::Position::Physical(tauri::PhysicalPosition { x, y });
    // 先移过去再设尺寸：两台显示器缩放比例不同时，尺寸要按目标显示器的比例换算；之后再对一次位置。
    win.set_position(position).ok();
    win.set_size(tauri::Size::Physical(tauri::PhysicalSize { width: display.pixel_width, height: display.pixel_height })).ok();
    win.set_position(position).ok();
    let _ = win.emit("region-selector-origin-sync", [x, y]);
}

/// 前端上报的可点区域：物理像素，相对窗口内容区左上角。
#[derive(Debug, Clone, Default)]
struct SelectorShape {
    /// 上报那一刻内容区左上角在屏幕上的位置。Windows 上窗口显示后还会被挪动，命中判断时会重新读取。
    origin: Option<(i32, i32)>,
    toolbar: Vec<[i32; 4]>,
    handles: Vec<[i32; 4]>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SelectorHit { Toolbar, Handle, Outside }

impl SelectorShape {
    fn hit(&self, origin: (i32, i32), mouse: (i32, i32), pad: i32) -> SelectorHit {
        let (x, y) = (mouse.0 - origin.0, mouse.1 - origin.1);
        if point_in_rects(x, y, &self.toolbar, pad) { SelectorHit::Toolbar }
        else if point_in_rects(x, y, &self.handles, 0) { SelectorHit::Handle }
        else { SelectorHit::Outside }
    }
}

/// 正在运行的穿透控制线程。每个线程有自己的停止标记，旧线程不会因为新线程启动而“复活”。
struct SelectorWorker { alive: Arc<AtomicBool>, handle: thread::JoinHandle<()> }

pub struct RegionSelectorControllerState {
    shape: Arc<Mutex<SelectorShape>>,
    worker: Mutex<Option<SelectorWorker>>,
    /// 显示 / 收起选区窗口依次执行，不能交错。
    window_ops: Mutex<()>,
    /// 最近一次显示 / 收起请求的编号：几个请求挤在一起时，以最后一个为准。
    latest_request: AtomicU64,
}

impl RegionSelectorControllerState {
    pub fn new() -> Self {
        Self {
            shape: Arc::new(Mutex::new(SelectorShape::default())),
            worker: Mutex::new(None),
            window_ops: Mutex::new(()),
            latest_request: AtomicU64::new(0),
        }
    }

    fn new_request(&self) -> u64 { self.latest_request.fetch_add(1, Ordering::SeqCst) + 1 }
    fn is_latest(&self, request: u64) -> bool { self.latest_request.load(Ordering::SeqCst) == request }

    /// 控制线程已经在跑时什么也不做；没有启动过、已停止或意外退出时启动一个新的。
    fn start_worker(&self, spawn: impl FnOnce(Arc<AtomicBool>) -> Result<thread::JoinHandle<()>, String>) -> Result<(), String> {
        let mut worker = self.worker.lock().map_err(|_| "Lock error")?;
        if worker.as_ref().is_some_and(|w| w.alive.load(Ordering::SeqCst) && !w.handle.is_finished()) { return Ok(()); }
        let alive = Arc::new(AtomicBool::new(true));
        let handle = spawn(alive.clone())?;
        *worker = Some(SelectorWorker { alive, handle });
        Ok(())
    }

    fn stop_worker(&self) {
        // 先取出来再等待，等待期间不占着锁。
        let worker = self.worker.lock().ok().and_then(|mut worker| worker.take());
        if let Some(SelectorWorker { alive, handle }) = worker {
            alive.store(false, Ordering::SeqCst);
            let _ = handle.join();
        }
    }
}

fn point_in_rects(mouse_x: i32, mouse_y: i32, rects: &[[i32; 4]], pad: i32) -> bool {
    rects.iter().any(|&[x, y, w, h]| {
        mouse_x >= x - pad && mouse_x <= x + w + pad && mouse_y >= y - pad && mouse_y <= y + h + pad
    })
}

/// 选区窗口此刻该不该接收鼠标。按住鼠标时保持原样：在工具条上按下后拖出去不会断开；
/// 从别处按住拖过工具条（拖窗口、选文字）也不会被它截住。
fn next_interactive(current: bool, over: bool, pressed: bool) -> bool {
    if pressed { current } else { over }
}

/// 录制中（以及正在开始/停止时）选框手柄不可用，保持穿透。
fn handles_locked(app: &AppHandle) -> bool {
    app.try_state::<RecordingState>().map(|state| {
        match state.service.try_lock() {
            Ok(service) => service.get_recording_status().map(|s| s.recording).unwrap_or(false),
            Err(_) => true,
        }
    }).unwrap_or(false)
}

/// 鼠标位置和左键状态的来源。
/// Windows 上直接查询系统，不用鼠标钩子：程序卡顿时系统会悄悄摘掉钩子，之后工具条就一直点不到。
#[cfg(target_os = "windows")]
struct PointerSource;

#[cfg(target_os = "windows")]
impl PointerSource {
    fn new() -> Result<Self, String> { Ok(Self) }

    fn read(&mut self) -> Option<((i32, i32), bool)> {
        use windows::Win32::Foundation::POINT;
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
        use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetSystemMetrics, SM_SWAPBUTTON};
        let mut point = POINT::default();
        unsafe {
            GetCursorPos(&mut point).ok()?;
            // 这里读到的是物理按键：左右键对调时，主键是右边那个
            let primary = if GetSystemMetrics(SM_SWAPBUTTON) != 0 { VK_RBUTTON } else { VK_LBUTTON };
            Some(((point.x, point.y), GetAsyncKeyState(primary.0 as i32) < 0))
        }
    }
}

#[cfg(not(target_os = "windows"))]
struct PointerSource { hook: Box<dyn MouseHook>, position: Option<(i32, i32)>, pressed: bool }

#[cfg(not(target_os = "windows"))]
impl PointerSource {
    fn new() -> Result<Self, String> {
        let mut hook = create_mouse_hook();
        hook.start().map_err(|e| e.to_string())?;
        #[cfg(target_os = "macos")]
        let position = crate::platform::macos::cursor_position();
        #[cfg(not(target_os = "macos"))]
        let position = None;
        Ok(Self { hook, position, pressed: false })
    }

    fn read(&mut self) -> Option<((i32, i32), bool)> {
        while let Ok(event) = self.hook.receiver().try_recv() {
            self.position = Some((event.x, event.y));
            if matches!(event.button, Some(MouseButton::Left)) {
                match event.event_type {
                    MouseEventType::Click => self.pressed = true,
                    MouseEventType::DragEnd => self.pressed = false,
                    _ => {}
                }
            }
        }
        self.position.map(|position| (position, self.pressed))
    }
}

#[cfg(not(target_os = "windows"))]
impl Drop for PointerSource {
    fn drop(&mut self) { let _ = self.hook.stop(); }
}

/// 没有生效时，隔多久再设置一次穿透状态。
const SELECTOR_RETRY: Duration = Duration::from_millis(200);

/// 切换选区窗口的鼠标穿透，不改变焦点。
/// 窗口库自带的 set_ignore_cursor_events 在 Windows 上每次都会重新“显示并激活”窗口：鼠标只是经过工具条，
/// 焦点就被抢走，别的窗口里刚展开的下拉框会立刻关掉。这里直接改窗口样式，放到主线程执行，不等它完成。
fn set_selector_click_through(win: &tauri::WebviewWindow, ignore: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{
            GetWindowLongW, SetWindowLongW, SetWindowPos, GWL_EXSTYLE, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
        };
        let hwnd = win.hwnd().map_err(|e| e.to_string())?.0 as isize;
        win.run_on_main_thread(move || unsafe {
            let hwnd = HWND(hwnd);
            let old = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            let new = click_through_style(old, ignore);
            if new == old { return; }
            SetWindowLongW(hwnd, GWL_EXSTYLE, new as i32);
            let _ = SetWindowPos(hwnd, HWND(0), 0, 0, 0, 0, SWP_NOZORDER | SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED);
        }).map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "windows"))]
    { win.set_ignore_cursor_events(ignore).map_err(|e| e.to_string()) }
}

/// 穿透需要“透明”和“分层”两个扩展样式一起出现（和窗口库的做法一致），其它样式原样保留。
#[cfg(target_os = "windows")]
fn click_through_style(style: u32, ignore: bool) -> u32 {
    use windows::Win32::UI::WindowsAndMessaging::{WS_EX_LAYERED, WS_EX_TRANSPARENT};
    let bits = WS_EX_TRANSPARENT.0 | WS_EX_LAYERED.0;
    if ignore { style | bits } else { style & !bits }
}

fn start_region_selector_controller(app: AppHandle, state: &RegionSelectorControllerState) -> Result<(), String> {
    let win = app.get_webview_window("region-selector").ok_or("Window not found")?;
    #[cfg(target_os = "windows")]
    let hwnd = win.hwnd().map_err(|e| e.to_string())?.0 as isize;
    let shape = state.shape.clone();
    state.start_worker(move |alive| {
        let mut pointer = PointerSource::new()?;
        Ok(thread::spawn(move || {
            let mut interactive = false;
            // 上一次设置的穿透状态和时间
            let mut sent: Option<(bool, Instant)> = None;
            while alive.load(Ordering::SeqCst) {
                // 窗口位置、缩放和实际穿透状态都直接问系统，不经过主线程：主线程忙的时候也能及时响应。
                #[cfg(target_os = "windows")]
                let (live_origin, scale, actual_ignore) = {
                    use windows::Win32::Foundation::{HWND, POINT};
                    use windows::Win32::Graphics::Gdi::ClientToScreen;
                    use windows::Win32::UI::HiDpi::GetDpiForWindow;
                    use windows::Win32::UI::WindowsAndMessaging::{GetWindowLongW, GWL_EXSTYLE, WS_EX_TRANSPARENT};
                    let hwnd = HWND(hwnd);
                    let mut origin = POINT::default();
                    unsafe {
                        (
                            ClientToScreen(hwnd, &mut origin).as_bool().then_some((origin.x, origin.y)),
                            GetDpiForWindow(hwnd).max(96) as f64 / 96.0,
                            Some(GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TRANSPARENT.0 != 0),
                        )
                    }
                };
                #[cfg(not(target_os = "windows"))]
                let (live_origin, scale, actual_ignore): (Option<(i32, i32)>, f64, Option<bool>) = (None, win.scale_factor().unwrap_or(1.0), None);

                if let Some((mouse, pressed)) = pointer.read() {
                    // 只留 1 个逻辑像素的余量，避免工具条旁边的控件被一起挡住。
                    let pad = scale.round().max(1.0) as i32;
                    // 命中区域完全以前端上报的位置为准；还没上报时一律穿透，不能凭估算挡住用户桌面上的控件。
                    let hit = shape.lock().ok()
                        .and_then(|shape| live_origin.or(shape.origin).map(|origin| shape.hit(origin, mouse, pad)))
                        .unwrap_or(SelectorHit::Outside);
                    let over = match hit {
                        SelectorHit::Toolbar => true,
                        SelectorHit::Handle => !handles_locked(&app),
                        SelectorHit::Outside => false,
                    };
                    interactive = next_interactive(interactive, over, pressed);
                    let ignore = !interactive;
                    let applied = actual_ignore.map_or(sent.is_some_and(|(last, _)| last == ignore), |actual| actual == ignore);
                    let waiting = sent.is_some_and(|(last, at)| last == ignore && at.elapsed() < SELECTOR_RETRY);
                    if !applied && !waiting {
                        let _ = set_selector_click_through(&win, ignore);
                        sent = Some((ignore, Instant::now()));
                    }
                }
                thread::sleep(Duration::from_millis(10));
            }
        }))
    })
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
    pub record_keyboard: Option<bool>, // 是否记录键盘事件
    pub record_all_keys: Option<bool>, // 记录所有按键
    pub record_modifier_keys_only: Option<bool>, // 仅记录组合键（如 Ctrl+C、Alt+Tab）
    pub framerate: Option<String>, // 帧率：30, 60, 24 等
    pub encoder: Option<String>, // 编码器：libx264, libx265, vp9 等
    pub bitrate: Option<String>, // 比特率：high, medium, low
    pub audio: Option<String>, // 音频：system, microphone, both, none
    pub resolution: Option<String>, // source, 1080p, 1440p, 2160p
}

#[tauri::command]
pub async fn start_recording(
    request: StartRecordingRequest,
    app: AppHandle,
    state: State<'_, RecordingState>,
    _rsc: State<'_, RegionSelectorControllerState>,
) -> Result<(), String> {
    let mode = match request.mode.as_str() {
        "fullscreen" => RecordingMode::FullScreen,
        "region" => {
            if let Some(r) = request.rect {
                RecordingMode::Region(r)
            } else {
                return Err("Rect required".into());
            }
        }
        "window" => {
            if let Some(id) = request.window_id {
                RecordingMode::Window(id)
            } else {
                return Err("ID required".into());
            }
        }
        _ => return Err("Invalid mode".into()),
    };

    let svc = state.service.clone();
    let app_inner = app.clone();
    
    // 在阻塞线程中运行录制启动逻辑，避免卡顿 UI
    tauri::async_runtime::spawn_blocking(move || {
        // 重要：在区域录制模式下，我们不再停止 RegionSelectorController。
        // 因为用户仍然需要通过区域选择器的工具栏来点击“停止录制”。
        // 且由于我们已经重构了 mouse_hook 以支持多监听器，这两者现在可以共存。
        
        // 只有在非区域录制模式下，才考虑停止（如果用户是从区域选择器切过去的）
        if !matches!(mode, RecordingMode::Region(_)) {
            if let Some(rsc_state) = app_inner.try_state::<RegionSelectorControllerState>() {
                rsc_state.stop_worker();
            }
        }

        let svc_lock = svc.lock().map_err(|e| e.to_string())?;
        svc_lock.start_recording(
            mode,
            &request.output_path,
            request.show_cursor.unwrap_or(false),
            request.quality.as_deref(),
            request.screen_id,
            request.record_mouse.unwrap_or(true),
            request.record_keyboard.unwrap_or(true),
            request.record_all_keys.unwrap_or(false),
            request.record_modifier_keys_only.unwrap_or(true),
            request.framerate.as_deref(),
            request.encoder.as_deref(),
            request.bitrate.as_deref(),
            request.audio.as_deref(),
            request.resolution.as_deref(),
        ).map_err(|e| {
            let actual = svc_lock.get_recording_status().map(|s| s.recording).unwrap_or(false);
            let _ = app_inner.emit("recording-state-changed", RecordingUiStateEvent { recording: actual, paused: false });
            e.to_string()
        })?;
        if let Some(rect) = svc_lock.get_recording_status()?.capture_rect { let _ = app_inner.emit("set-region-selector-rect", rect); }
        
        drop(svc_lock);
        crate::update_recording_icons(&app_inner, true);
        let _ = app_inner.emit("recording-state-changed", RecordingUiStateEvent { recording: true, paused: false });
        Ok::<(), String>(())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn stop_recording(app: AppHandle, state: State<'_, RecordingState>) -> Result<(), String> {
    let svc = state.service.clone();
    let app_inner = app.clone();
    
    // 在阻塞线程中运行停止逻辑，避免 UI 无响应
    tauri::async_runtime::spawn_blocking(move || {
        let svc_lock = svc.lock().map_err(|e| e.to_string())?;
        let result = svc_lock.stop_recording().map_err(|e| e.to_string());
        drop(svc_lock);
        crate::update_recording_icons(&app_inner, false);
        let _ = app_inner.emit("recording-state-changed", RecordingUiStateEvent { recording: false, paused: false });
        let output_path = result?;
        if !output_path.is_empty() {
            let _ = app_inner.emit("recording-stopped", RecordingStoppedEvent { output_path });
        }
        Ok::<(), String>(())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_windows() -> Result<Vec<crate::platform::window_detector::WindowInfo>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        crate::platform::window_detector::create_window_detector()
            .get_windows()
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn show_region_selector(app: AppHandle, controller: State<'_, RegionSelectorControllerState>) -> Result<(), String> {
    let request = controller.new_request();
    let _window_ops = controller.window_ops.lock().map_err(|_| "Lock error")?;
    if !controller.is_latest(request) { return Ok(()); }
    let win = app.get_webview_window("region-selector").ok_or("Window not found")?;
    #[cfg(target_os = "windows")]
    let mut desired: Option<(i32, i32, u32, u32)> = None;
    win.set_background_color(Some(tauri::window::Color(0, 0, 0, 0))).ok();
    // 重要：先完成尺寸/位置/穿透等设置，再 show()
    // 否则在 Windows 上全屏透明窗口在首次显示/缩放时，WebView 可能会先以默认白底合成一帧，造成“全屏白一下”的闪烁。
    win.set_decorations(false).ok();
    win.set_always_on_top(true).ok();
    #[cfg(target_os = "windows")]
    {
        win.set_fullscreen(false).ok();
        if let Ok(screens) = crate::platform::screen::create_screen_detector().get_screens() {
            if !screens.is_empty() {
                let (mut min_x, mut min_y, mut max_x, mut max_y) = (i32::MAX, i32::MAX, i32::MIN, i32::MIN);
                for s in &screens { min_x = min_x.min(s.x); min_y = min_y.min(s.y); max_x = max_x.max(s.x + s.width as i32); max_y = max_y.max(s.y + s.height as i32); }

                // 额外校验：Windows 的“虚拟屏幕”系统指标（在多屏/负坐标下更接近真实虚拟桌面边界）
                // 若这两套边界不一致，说明存在 DPI/坐标系差异或枚举缺失，会直接导致 region-selector 覆盖范围偏移。
                #[cfg(target_os = "windows")]
                {
                    use windows::Win32::UI::WindowsAndMessaging::{
                        GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
                    };
                    unsafe {
                        let sys_x = GetSystemMetrics(SM_XVIRTUALSCREEN);
                        let sys_y = GetSystemMetrics(SM_YVIRTUALSCREEN);
                        let sys_w = GetSystemMetrics(SM_CXVIRTUALSCREEN);
                        let sys_h = GetSystemMetrics(SM_CYVIRTUALSCREEN);
                        if sys_w > 0 && sys_h > 0 {
                            let sys_max_x = sys_x + sys_w;
                            let sys_max_y = sys_y + sys_h;
                            // 使用“并集”，避免任一来源缺失导致覆盖不全/偏移
                            min_x = min_x.min(sys_x);
                            min_y = min_y.min(sys_y);
                            max_x = max_x.max(sys_max_x);
                            max_y = max_y.max(sys_max_y);
                            log::info!(
                                "[region-selector] virtual bounds: monitors=({},{})->({},{}) sys=({},{})->({},{})",
                                screens.iter().map(|s| s.x).min().unwrap_or(0),
                                screens.iter().map(|s| s.y).min().unwrap_or(0),
                                screens.iter().map(|s| s.x + s.width as i32).max().unwrap_or(0),
                                screens.iter().map(|s| s.y + s.height as i32).max().unwrap_or(0),
                                sys_x, sys_y, sys_max_x, sys_max_y
                            );
                        }
                    }
                }

                let w = (max_x - min_x).max(1) as u32;
                let h = (max_y - min_y).max(1) as u32;
                let x = min_x;
                let y = min_y;

                // 修正：在 Windows 10/11 上，由于不可见的 8px 边框，
                // 我们将窗口整体左移 8px 并外扩，使 Webview 的内容区域正好对齐物理屏幕边缘。
                #[cfg(target_os = "windows")]
                let (x, w, h) = (x - 8, w + 16, h + 8);

                desired = Some((min_x, min_y, (max_x - min_x) as u32, (max_y - min_y) as u32));
                win.set_size(tauri::Size::Physical(tauri::PhysicalSize { width: w, height: h })).ok();
                win.set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y })).ok();

                {
                    use windows::Win32::Foundation::HWND;
                    use windows::Win32::UI::WindowsAndMessaging::{
                        SetWindowPos, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_FRAMECHANGED,
                    };
                    if let Ok(hwnd_raw) = win.hwnd() {
                        let hwnd = HWND(hwnd_raw.0 as _);
                        unsafe {
                            let _ = SetWindowPos(
                                hwnd,
                                HWND(-1), // HWND_TOPMOST
                                x,
                                y,
                                w as i32,
                                h as i32,
                                SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_FRAMECHANGED,
                            );
                        }
                    }
                }
            }
        }
    }
    // macOS：窗口不能跨显示器铺开，覆盖主显示器；并把这台显示器的物理原点同步给前端。
    #[cfg(target_os = "macos")]
    {
        let displays = crate::platform::macos::displays();
        // 上次选区所在的显示器（已经拔掉时退回主显示器）
        let wanted = MACOS_SELECTOR_DISPLAY.lock().ok().and_then(|current| *current);
        if let Some(display) = displays.iter().find(|d| Some(d.index) == wanted).or_else(|| displays.iter().find(|d| d.is_main)).or_else(|| displays.first()) {
            macos_place_selector(&win, display);
        }
        // 尽量不让选区边框和工具栏出现在录制画面里。
        win.set_content_protected(true).ok();
        // 透明窗口的系统投影是按“当时画出来的内容轮廓”生成的，工具栏一移动就会在原处留下一圈残影。
        // 工具栏自己有 CSS 投影，这里把系统投影关掉。（Windows 不动：那边的位置校准依赖现有的窗口边框。）
        win.set_shadow(false).ok();
    }
    // 先设置穿透，避免显示过程中短暂拦截鼠标事件
    win.set_ignore_cursor_events(true).ok();
    // 最后再显示窗口，减少首次显示合成闪烁
    win.show().ok();

    // 打印一次 show() 后的真实位置/尺寸（用于排查“覆盖范围向右偏移”）
    #[cfg(target_os = "windows")]
    {
        if let (Ok(pos), Ok(size)) = (win.outer_position(), win.outer_size()) {
            log::info!(
                "[region-selector] after show(): outer_position=({},{}), outer_size=({},{})",
                pos.x,
                pos.y,
                size.width,
                size.height
            );
        } else {
            log::warn!("[region-selector] after show(): failed to read outer_position/outer_size");
        }
    }

    // 关键：Windows 上窗口 show() 后 tao/系统可能异步调整位置（尤其是负坐标场景）。
    // 这里进行几次强制回填，直到窗口真实位置对齐到虚拟桌面 minX/minY，避免“整体向右偏移”。
    #[cfg(target_os = "windows")]
    if let Some((min_x, min_y, original_w, original_h)) = desired {
        let win_retry = win.clone();
        tauri::async_runtime::spawn(async move {
            use std::time::Duration;
            use windows::Win32::Foundation::HWND;
            use windows::Win32::UI::WindowsAndMessaging::{
                SetWindowPos, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_FRAMECHANGED,
            };

            let x = min_x - 8;
            let y = min_y;
            let w = original_w + 16;
            let h = original_h + 8;

            for _ in 0..12 {
                // Do not invalidate the visible WebView when its bounds already match.
                if let (Ok(pos), Ok(size)) = (win_retry.outer_position(), win_retry.outer_size()) {
                    if pos.x == x && pos.y == y && size.width == w && size.height == h {
                        let _ = win_retry.emit("region-selector-origin-sync", [min_x, min_y]);
                        break;
                    }
                }
                if let Ok(hwnd_raw) = win_retry.hwnd() {
                    let hwnd = HWND(hwnd_raw.0 as _);
                    unsafe {
                        let _ = SetWindowPos(
                            hwnd,
                            HWND(-1),
                            x,
                            y,
                            w as i32,
                            h as i32,
                            SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_FRAMECHANGED,
                        );
                    }
                }

                // 同步给前端真实的可见物理原点
                let _ = win_retry.emit("region-selector-origin-sync", [min_x, min_y]);
                
                if let Ok(pos) = win_retry.outer_position() {
                    if pos.x == x && pos.y == y {
                        break;
                    }
                }

                std::thread::sleep(Duration::from_millis(30));
            }
        });
    }
    // 主窗口可见且聚焦时不抢夺焦点，避免启动或切换模式时打断主面板点击
    let main_focused = app
        .get_webview_window("main")
        .and_then(|m| m.is_focused().ok())
        .unwrap_or(false);
    if !main_focused {
        win.set_focus().ok();
    }
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE};
        if let Ok(hwnd) = win.hwnd() { unsafe { let _ = SetWindowDisplayAffinity(windows::Win32::Foundation::HWND(hwnd.0 as _), WDA_EXCLUDEFROMCAPTURE); } }
    }
    start_region_selector_controller(app.clone(), controller.inner())?;
    Ok(())
}

#[tauri::command] pub fn set_region_selector_click_through(ignore: bool, app: AppHandle) -> Result<(), String> { if let Some(w) = app.get_webview_window("region-selector") { set_selector_click_through(&w, ignore)?; } Ok(()) }
#[tauri::command]
pub async fn close_region_selector(
    app: AppHandle,
    controller: State<'_, RegionSelectorControllerState>,
) -> Result<(), String> {
    let request = controller.new_request();
    let app_inner = app.clone();
    // 停止和隐藏都放到阻塞线程中，避免主线程卡顿
    tauri::async_runtime::spawn_blocking(move || {
        let controller = app_inner.state::<RegionSelectorControllerState>();
        let _window_ops = controller.window_ops.lock().map_err(|_| "Lock error")?;
        // 刚要收起又要求显示：以后来的显示为准
        if !controller.is_latest(request) { return Ok(()); }
        controller.stop_worker();
        if let Some(w) = app_inner.get_webview_window("region-selector") {
            w.hide().map_err(|e| e.to_string())?;
        }
        Ok::<(), String>(())
    })
    .await
    .map_err(|e| e.to_string())??;

    // 录制途中收起了选区窗口：工具条跟着没了，换成悬浮控制条，保证始终有地方可以停止。
    let recording = app.try_state::<RecordingState>()
        .and_then(|state| state.service.try_lock().ok().and_then(|service| service.get_recording_status().ok()))
        .map(|status| status.recording)
        .unwrap_or(false);
    if recording { crate::sync_record_bar(&app, true); }
    Ok(())
}
#[tauri::command] pub fn cancel_region_selection(app: AppHandle) -> Result<(), String> { if let Some(m) = app.get_webview_window("main") { m.emit("region-selection-cancelled", ()).map_err(|e| e.to_string())?; } Ok(()) }

#[derive(Debug, Clone, Serialize, Deserialize)] pub struct RegionSelectedEvent { pub rect: RecordingRect }
#[tauri::command] pub fn region_selected(rect: RecordingRect, app: AppHandle) -> Result<(), String> {
    let global_rect = {
        let mut sf = 1.0;
        let (mut origin_x, mut origin_y) = (0i32, 0i32);

        if let Some(w) = app.get_webview_window("region-selector") {
            sf = w.scale_factor().unwrap_or(1.0);
            
            // 修正：在 Windows 上，由于我们使用了 x-8 偏移，
            // 真实的可见区域原点（即屏幕边缘）就是计算出的 min_x。
            if let Ok(screens) = crate::platform::screen::create_screen_detector().get_screens() {
                if !screens.is_empty() {
                    origin_x = screens.iter().map(|s| s.x).min().unwrap_or(0);
                    origin_y = screens.iter().map(|s| s.y).min().unwrap_or(0);
                }
            } else if let Ok(pos) = w.outer_position() {
                origin_x = pos.x + 8;
                origin_y = pos.y;
            }
            
            log::info!("[region-selected] window origin (calibrated): ({}, {}), sf: {}", origin_x, origin_y, sf);
        } else if let Ok(screens) = crate::platform::screen::create_screen_detector().get_screens() {
            if !screens.is_empty() {
                origin_x = screens.iter().map(|s| s.x).min().unwrap_or(0);
                origin_y = screens.iter().map(|s| s.y).min().unwrap_or(0);
            }
        }

        let rect_x_phys = (rect.x as f64 * sf).round() as i32;
        let rect_y_phys = (rect.y as f64 * sf).round() as i32;
        let global_x = origin_x + rect_x_phys;
        let global_y = origin_y + rect_y_phys;

        log::info!(
            "[region-selected] local: ({}, {}), phys_offset: ({}, {}), global: ({}, {})",
            rect.x, rect.y, rect_x_phys, rect_y_phys, global_x, global_y
        );

        RecordingRect {
            x: global_x,
            y: global_y,
            width: ((rect.width as f64) * sf).round().max(1.0) as u32,
            height: ((rect.height as f64) * sf).round().max(1.0) as u32,
        }
    };
    if let Some(m) = app.get_webview_window("main") { m.emit("region-selected", RegionSelectedEvent { rect: global_rect }).map_err(|e| e.to_string())?; }
    Ok(())
}

#[tauri::command] 
pub fn open_folder(path: String) -> Result<(), String> {
    // 其它系统上把相对路径（默认的 recordings）解析到实际位置，并确保文件夹存在。
    #[cfg(not(target_os = "windows"))]
    let path = {
        let resolved = crate::platform::paths::resolve_user_path(&path);
        let _ = std::fs::create_dir_all(&resolved);
        resolved.to_string_lossy().into_owned()
    };
    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        // Windows: 使用 explorer 打开文件夹
        Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to open folder: {}", e))?;
    }
    #[cfg(target_os = "macos")]
    {
        use std::process::Command;
        Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to open folder: {}", e))?;
    }
    #[cfg(target_os = "linux")]
    {
        use std::process::Command;
        Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to open folder: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub fn open_folder_and_select_file(file_path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        // Windows: 使用 explorer /select,文件路径 来打开文件夹并选中文件
        Command::new("explorer")
            .arg("/select,")
            .arg(&file_path)
            .spawn()
            .map_err(|e| format!("Failed to open folder and select file: {}", e))?;
    }
    #[cfg(target_os = "macos")]
    {
        use std::process::Command;
        // macOS: 使用 open -R 来打开文件夹并选中文件
        Command::new("open")
            .arg("-R")
            .arg(&file_path)
            .spawn()
            .map_err(|e| format!("Failed to open folder and select file: {}", e))?;
    }
    #[cfg(target_os = "linux")]
    {
        use std::process::Command;
        use std::path::Path;
        // Linux: 先获取文件所在目录，然后打开目录
        if let Some(parent) = Path::new(&file_path).parent() {
            Command::new("xdg-open")
                .arg(parent)
                .spawn()
                .map_err(|e| format!("Failed to open folder: {}", e))?;
        } else {
            return Err("Invalid file path".into());
        }
    }
    Ok(())
}

/// 一段录屏的附属文件：和视频同目录、名字是“视频文件名 + .后缀”的文件
/// （鼠标/键盘记录、采集信息、单独的音轨、自动保存的工程）。
fn sidecar_files(video: &std::path::Path) -> Vec<std::path::PathBuf> {
    let (Some(parent), Some(name)) = (video.parent(), video.file_name().map(|name| name.to_string_lossy().into_owned())) else { return Vec::new() };
    let prefix = format!("{name}.");
    std::fs::read_dir(parent).map(|entries| entries.flatten()
        .filter(|entry| entry.file_name().to_string_lossy().starts_with(&prefix) && entry.path().is_file())
        .map(|entry| entry.path()).collect()).unwrap_or_default()
}

#[tauri::command]
pub fn delete_video(video_path: String, mouse_data_path: Option<String>) -> Result<(), String> {
    use std::fs;
    use std::path::Path;
    let video = Path::new(&video_path);
    // 先收集附属文件，再删视频
    let mut extras = sidecar_files(video);
    if let Some(mouse_path) = mouse_data_path { let mouse_path = std::path::PathBuf::from(mouse_path); if !extras.contains(&mouse_path) { extras.push(mouse_path); } }
    if video.exists() {
        fs::remove_file(video).map_err(|e| crate::tr!("无法删除视频文件：{}", "Could not delete the video file: {}", e))?;
        log::info!("已删除视频文件: {}", video_path);
    }
    // 附属文件删不掉不算失败：视频已经删了，只记日志
    for extra in extras {
        if !extra.exists() { continue; }
        match fs::remove_file(&extra) {
            Ok(()) => log::info!("已删除附属文件: {}", extra.display()),
            Err(error) => log::warn!("删除附属文件失败（跳过）: {} - {}", extra.display(), error),
        }
    }
    Ok(())
}

/// 重命名一段录屏：视频和它的附属文件一起改名，返回新的视频路径。
/// `new_name` 不含扩展名，扩展名保持不变。
#[tauri::command]
pub fn rename_video(video_path: String, new_name: String) -> Result<String, String> {
    use std::fs;
    use std::path::Path;
    let video = Path::new(&video_path);
    let new_name = new_name.trim();
    if new_name.is_empty() { return Err(crate::tr!("名称不能为空", "The name cannot be empty")); }
    if new_name.starts_with('.') || new_name.ends_with('.') || new_name.chars().any(|c| matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control()) {
        return Err(crate::tr!("名称不能包含 / \\ : * ? \" < > | 这些字符，也不能以点开头或结尾", "The name cannot contain / \\ : * ? \" < > | and cannot start or end with a dot"));
    }
    if !video.is_file() { return Err(crate::tr!("找不到这个视频文件", "The video file could not be found")); }
    let parent = video.parent().ok_or_else(|| crate::tr!("找不到这个视频文件", "The video file could not be found"))?;
    let old_file = video.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
    let new_file = match video.extension() { Some(extension) => format!("{new_name}.{}", extension.to_string_lossy()), None => new_name.to_string() };
    if new_file == old_file { return Ok(video_path); }
    let target = parent.join(&new_file);
    // 只改大小写时目标“存在”其实是同一个文件（Windows 和 macOS 默认不区分大小写）
    if target.exists() && new_file.to_lowercase() != old_file.to_lowercase() {
        return Err(crate::tr!("已经有一个叫“{}”的文件", "A file named \"{}\" already exists", new_file));
    }
    let extras = sidecar_files(video);
    fs::rename(video, &target).map_err(|e| crate::tr!("无法重命名：{}", "Could not rename: {}", e))?;
    let new_path = target.to_string_lossy().into_owned();
    for extra in extras {
        let suffix = extra.file_name().map(|name| name.to_string_lossy()[old_file.len()..].to_string()).unwrap_or_default();
        let renamed = parent.join(format!("{new_file}{suffix}"));
        if let Err(error) = fs::rename(&extra, &renamed) { log::warn!("附属文件改名失败（跳过）: {} - {}", extra.display(), error); continue; }
        // 自动保存的工程里记着视频路径，一起改过来，免得打开时要重新定位
        if suffix.ends_with(".shibacast.json") {
            if let Ok(mut project) = fs::read(&renamed).map_err(|e| e.to_string()).and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).map_err(|e| e.to_string())) {
                if project.pointer("/source/path").and_then(|value| value.as_str()).is_some() {
                    project["source"]["path"] = serde_json::Value::String(new_path.clone());
                    if let Ok(bytes) = serde_json::to_vec_pretty(&project) { let _ = fs::write(&renamed, bytes); }
                }
            }
        }
    }
    log::info!("已重命名视频: {} -> {}", video_path, new_path);
    Ok(new_path)
}

#[tauri::command] 
pub async fn get_video_list(app: AppHandle, folder_path: Option<String>) -> Result<Vec<VideoInfo>, String> {
    use std::fs;
    use std::path::Path;
    
    // 确定要扫描的文件夹路径（未指定时使用默认的 recordings 文件夹）
    let base_dir = crate::platform::paths::resolve_user_path(folder_path.as_deref().unwrap_or("recordings"));

    // 上次崩溃或断电时没录完的录像，先补上收尾工作再列出来
    {
        use crate::services::recording_service::{recover_unfinished, RECOVERY_IDLE};
        let (ffmpeg, folder) = (crate::platform::ffmpeg::find_tool(&app, "ffmpeg"), base_dir.clone());
        let recovered = tauri::async_runtime::spawn_blocking(move || recover_unfinished(&ffmpeg, &folder, RECOVERY_IDLE)).await.unwrap_or_default();
        if !recovered.is_empty() { let _ = app.emit("recordings-recovered", &recovered); }
    }
    
    log::info!("扫描视频文件夹: {}", base_dir.display());
    
    let mut videos = Vec::new();
    
    // 如果文件夹不存在，返回空列表
    if !base_dir.exists() {
        log::warn!("录制文件夹不存在: {}", base_dir.display());
        return Ok(videos);
    }
    
    if let Ok(entries) = fs::read_dir(&base_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if let Some(ext) = path.extension() {
                let ext_str = ext.to_string_lossy().to_lowercase();
                if ext_str == "mp4" || ext_str == "mkv" || ext_str == "webm" {
                    if let Ok(metadata) = entry.metadata() {
                        let name = path.file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or("unknown")
                            .to_string();
                        
                        let mouse_data_path = format!("{}.mouse.json", path.to_string_lossy());
                        let has_mouse_data = Path::new(&mouse_data_path).exists();
                        
                        videos.push(VideoInfo {
                            path: path.to_string_lossy().to_string(),
                            name,
                            size: metadata.len(),
                            modified: metadata.modified()
                                .ok()
                                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                                .map(|d| d.as_millis() as u64)
                                .unwrap_or(0),
                            has_mouse_data,
                            mouse_data_path: if has_mouse_data { Some(mouse_data_path) } else { None },
                        });
                    }
                }
            }
        }
    }
    
    // 按修改时间倒序排序
    videos.sort_by(|a, b| b.modified.cmp(&a.modified));
    
    Ok(videos)
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct VideoInfo {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub modified: u64,
    pub has_mouse_data: bool,
    pub mouse_data_path: Option<String>,
}

#[tauri::command]
pub async fn open_video_player(app: AppHandle, video_path: String, mouse_data_path: Option<String>) -> Result<(), String> {
    let window_label = "video-player";
    
    log::info!("打开视频播放器: {}", video_path);
    
    // 获取或动态创建窗口
    let window = if let Some(win) = app.get_webview_window(window_label) {
        win
    } else {
        log::info!("视频播放器窗口未预先创建，正在动态创建...");
        
        // 使用 URL 参数传递视频路径，确保窗口重新创建时也能正确加载
        use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
        let encode_path = |s: &str| -> String {
            utf8_percent_encode(s, NON_ALPHANUMERIC).to_string()
        };
        
        let url = if let Some(mouse_path) = &mouse_data_path {
            format!("video-player.html?video={}&mouse={}", 
                encode_path(&video_path),
                encode_path(mouse_path))
        } else {
            format!("video-player.html?video={}", encode_path(&video_path))
        };
        
        let window = tauri::WebviewWindowBuilder::new(
            &app,
            window_label,
            tauri::WebviewUrl::App(url.into())
        )
        .title("ShibaCast")
        .inner_size(1280.0, 720.0)
        .resizable(true)
        .build()
        .map_err(|e| crate::tr!("无法创建视频播放器窗口: {}", "Could not create the editor window: {}", e))?;
        
        // 设置窗口关闭事件处理（隐藏而不是销毁）
        let app_clone = app.clone();
        let window_label_clone = window_label.to_string();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                log::info!("视频播放器窗口关闭请求（动态创建），隐藏窗口而不销毁");
                api.prevent_close();
                if let Some(win) = app_clone.get_webview_window(&window_label_clone) {
                    let _ = win.hide();
                }
            }
        });
        
        window
    };
    
    // 显示并聚焦窗口
    window.show().map_err(|e| format!("Failed to show window: {}", e))?;
    window.set_focus().map_err(|e| format!("Failed to focus window: {}", e))?;
    
    // 延迟发送事件，确保窗口已完全加载且监听器已设置好
    // 对于新窗口，需要等待 Vue 组件挂载完成
    // 对于已存在的窗口，也需要等待监听器重新设置
    let video_path_clone = video_path.clone();
    let mouse_path_clone = mouse_data_path.clone();
    let app_clone = app.clone();
    let window_label_clone = window_label.to_string();
    
    // 延迟发送，确保窗口已加载（对于新窗口和重新显示的窗口）
    std::thread::spawn(move || {
        // 先等待窗口完全显示
        std::thread::sleep(std::time::Duration::from_millis(300));
        
        // 发送多次，确保能收到（第一次可能监听器还没设置好）
        for delay_ms in [0, 200, 500] {
            std::thread::sleep(std::time::Duration::from_millis(delay_ms));
            if let Some(win) = app_clone.get_webview_window(&window_label_clone) {
                if let Err(e) = win.emit("video-path", &video_path_clone) {
                    log::warn!("发送视频路径失败 (delay {}ms): {}", delay_ms, e);
                } else {
                    log::debug!("成功发送视频路径 (delay {}ms)", delay_ms);
                }
                if let Some(ref mouse_path) = mouse_path_clone {
                    if let Err(e) = win.emit("mouse-data-path", mouse_path) {
                        log::warn!("发送鼠标数据路径失败 (delay {}ms): {}", delay_ms, e);
                    } else {
                        log::debug!("成功发送鼠标数据路径 (delay {}ms)", delay_ms);
                    }
                }
            }
        }
    });
    
    Ok(())
}

#[tauri::command]
pub fn read_file(path: String) -> Result<String, String> {
    use std::fs;
    fs::read_to_string(&path).map_err(|e| format!("Failed to read file: {}", e))
}

#[tauri::command]
pub fn convert_mkv_to_mp4(app: AppHandle, input_path: String) -> Result<String, String> {
    use std::process::Command;
    use std::path::Path;
    
    log::info!("开始转换 MKV 到 MP4: {}", input_path);
    
    // 查找 ffmpeg 路径（复用 recording_service 的逻辑）
    let ffmpeg_path = find_ffmpeg_path(&app);
    
    // 生成输出路径（同目录下，扩展名改为 .mp4）
    let input = Path::new(&input_path);
    let output_path = input.with_extension("mp4");
    
    // 如果输出文件已存在，询问是否覆盖（这里直接覆盖，或者可以加时间戳）
    if output_path.exists() {
        log::warn!("输出文件已存在，将被覆盖: {}", output_path.display());
    }
    
    // 构建 ffmpeg 命令（重新编码为 WebView 兼容格式）
    // -movflags +faststart: 把 moov 移到文件头，WebView/流式播放更稳定
    // -vf scale: 确保宽度和高度都是偶数（libx264 要求）
    let mut cmd = Command::new(&ffmpeg_path);
    cmd.arg("-i")
        .arg(&input_path)
        .arg("-vf")
        .arg("scale='trunc(iw/2)*2:trunc(ih/2)*2'")  // 确保尺寸是偶数
        .arg("-c:v")
        .arg("libx264")
        .arg("-preset")
        .arg("ultrafast")
        .arg("-crf")
        .arg("23")
        .arg("-pix_fmt")
        .arg("yuv420p")
        .arg("-c:a")
        .arg("aac")
        .arg("-ac")
        .arg("2")
        .arg("-ar")
        .arg("48000")
        .arg("-b:a")
        .arg("128k")
        .arg("-movflags")
        .arg("+faststart")
        .arg("-avoid_negative_ts")
        .arg("make_zero")
        .arg("-y")
        .arg(&output_path);
    
    log::debug!("执行命令（重新编码）: {:?}", cmd);
    
    // 执行转换
    let output = cmd.output().map_err(|e| {
        crate::tr!("执行 ffmpeg 失败: {} (请确保 ffmpeg 可用)", "Could not run ffmpeg: {} (make sure ffmpeg is available)", e)
    })?;
    
    // 检查转换是否成功
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        log::error!("ffmpeg 转换失败: {}", stderr);
        // 删除可能不完整的输出文件
        if output_path.exists() {
            if let Err(e) = std::fs::remove_file(&output_path) {
                log::warn!("删除不完整的输出文件失败: {}: {}", output_path.display(), e);
            } else {
                log::info!("已删除不完整的输出文件: {}", output_path.display());
            }
        }
        return Err(crate::tr!("转换失败: {}", "Conversion failed: {}", stderr));
    }
    
    // 验证输出文件是否存在且大小合理
    if let Ok(metadata) = std::fs::metadata(&output_path) {
        if metadata.len() == 0 {
            // 删除大小为 0 的文件
            let _ = std::fs::remove_file(&output_path);
            return Err(crate::tr!("转换后的文件大小为 0，转换可能失败", "The converted file is empty; the conversion may have failed").to_string());
        }
        log::info!("转换完成，文件大小: {} bytes", metadata.len());
    } else {
        return Err(crate::tr!("转换后的文件不存在", "The converted file does not exist").to_string());
    }
    
    // 如果存在原始的鼠标数据文件，复制一份并重命名为新路径
    let original_mouse_data_path = format!("{}.mouse.json", input_path);
    let new_mouse_data_path = format!("{}.mouse.json", output_path.to_string_lossy());
    
    if Path::new(&original_mouse_data_path).exists() {
        match std::fs::copy(&original_mouse_data_path, &new_mouse_data_path) {
            Ok(_) => {
                log::info!("已复制鼠标数据文件: {} -> {}", original_mouse_data_path, new_mouse_data_path);
            }
            Err(e) => {
                log::warn!("复制鼠标数据文件失败: {} -> {}: {}", original_mouse_data_path, new_mouse_data_path, e);
                // 不返回错误，因为视频转换已经成功，鼠标数据文件复制失败不影响视频播放
            }
        }
    }
    
    let output_str = output_path.to_string_lossy().to_string();
    log::info!("转换完成: {}", output_str);
    
    Ok(output_str)
}

#[tauri::command]
pub fn transcode_to_playable_mp4(app: AppHandle, input_path: String) -> Result<String, String> {
    use std::path::Path;
    use std::process::Command;

    log::info!("开始转码为可播放 MP4: {}", input_path);

    let ffmpeg_path = find_ffmpeg_path(&app);
    let input = Path::new(&input_path);
    
    // 检查输入文件是否存在
    if !input.exists() {
        return Err(crate::tr!("输入文件不存在: {}", "The input file does not exist: {}", input_path));
    }
    
    // 检查输入文件大小（如果为 0 或太小，可能是损坏的文件）
    if let Ok(metadata) = std::fs::metadata(&input_path) {
        if metadata.len() == 0 {
            return Err(crate::tr!("输入文件大小为 0，文件可能已损坏: {}", "The input file is empty and may be damaged: {}", input_path));
        }
    }

    let ext = input
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();

    // 如果输入已经是 mp4，为避免覆盖原文件，输出为 *_playable.mp4
    let output_path = if ext == "mp4" {
        let stem = input
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("video");
        let parent = input.parent().unwrap_or_else(|| Path::new("."));
        parent.join(format!("{}_playable.mp4", stem))
    } else {
        input.with_extension("mp4")
    };

    let mut cmd = Command::new(&ffmpeg_path);
    cmd.arg("-i")
        .arg(&input_path)
        .arg("-vf")
        .arg("scale='trunc(iw/2)*2:trunc(ih/2)*2'")  // 确保尺寸是偶数
        .arg("-c:v")
        .arg("libx264")
        .arg("-preset")
        .arg("ultrafast")
        .arg("-crf")
        .arg("23")
        .arg("-pix_fmt")
        .arg("yuv420p")
        .arg("-c:a")
        .arg("aac")
        .arg("-ac")
        .arg("2")
        .arg("-ar")
        .arg("48000")
        .arg("-b:a")
        .arg("128k")
        .arg("-movflags")
        .arg("+faststart")
        .arg("-avoid_negative_ts")
        .arg("make_zero")
        .arg("-y")
        .arg(&output_path);

    log::debug!("执行命令（转码可播放）: {:?}", cmd);

    let output = cmd.output().map_err(|e| crate::tr!("执行 ffmpeg 失败: {}", "Could not run ffmpeg: {}", e))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        log::error!("ffmpeg 转码失败: {}", stderr);
        // 删除可能不完整的输出文件
        if output_path.exists() {
            if let Err(e) = std::fs::remove_file(&output_path) {
                log::warn!("删除不完整的输出文件失败: {}: {}", output_path.display(), e);
            } else {
                log::info!("已删除不完整的输出文件: {}", output_path.display());
            }
        }
        return Err(crate::tr!("转码失败: {}", "Transcoding failed: {}", stderr));
    }

    if let Ok(metadata) = std::fs::metadata(&output_path) {
        if metadata.len() == 0 {
            // 删除大小为 0 的文件
            let _ = std::fs::remove_file(&output_path);
            return Err(crate::tr!("转码后的文件大小为 0，转码可能失败", "The transcoded file is empty; transcoding may have failed").to_string());
        }
        log::info!("转码完成，文件大小: {} bytes", metadata.len());
    } else {
        return Err(crate::tr!("转码后的文件不存在", "The transcoded file does not exist").to_string());
    }

    Ok(output_path.to_string_lossy().to_string())
}

fn find_ffmpeg_path(app_handle: &AppHandle) -> std::path::PathBuf {
    crate::platform::ffmpeg::find_tool(app_handle, "ffmpeg")
}

#[tauri::command] pub fn get_log_file_path(app: AppHandle) -> Result<String, String> { crate::core::logging::get_log_file_path(&app).map(|p| p.to_string_lossy().to_string()).map_err(|e| e.to_string()) }
#[tauri::command] pub fn get_screens() -> Result<Vec<crate::platform::screen::ScreenInfo>, String> { crate::platform::screen::create_screen_detector().get_screens().map_err(|e| e.to_string()) }
#[cfg_attr(not(target_os = "windows"), allow(unused_variables))]
#[tauri::command] pub fn focus_window(id: String) -> Result<(), String> {
    #[cfg(target_os = "windows")] { use windows::Win32::UI::WindowsAndMessaging::{SetForegroundWindow, ShowWindow, SW_RESTORE}; use windows::Win32::Foundation::HWND; let val: isize = id.parse::<isize>().map_err(|e| e.to_string())?; let hwnd = HWND(val); unsafe { let _ = ShowWindow(hwnd, SW_RESTORE); if !SetForegroundWindow(hwnd).as_bool() { return Err("Failed".into()); } } }
    Ok(())
}
#[tauri::command] pub fn get_window_at_point(x: i32, y: i32) -> Result<Option<crate::platform::window_detector::WindowInfo>, String> { crate::platform::window_detector::create_window_detector().get_window_at_point(x, y).map_err(|e| e.to_string()) }
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)] pub struct AppInfo { pub name: String, pub icon: Option<String>, pub window_count: usize, pub windows: Vec<crate::platform::window_detector::WindowInfo> }
#[tauri::command] pub async fn get_apps() -> Result<Vec<AppInfo>, String> {
    let res = tauri::async_runtime::spawn_blocking(move || {
        let det = crate::platform::window_detector::create_window_detector();
        let wins = det.get_windows().map_err(|e| e.to_string())?;
        let filtered = wins.into_iter().filter(|w| w.is_visible && !w.is_minimized).filter(|w| !w.title.trim().is_empty()).collect::<Vec<_>>();
        use std::collections::HashMap;
        let mut map: HashMap<String, Vec<crate::platform::window_detector::WindowInfo>> = HashMap::new();
        for w in filtered { let key = w.process_name.as_ref().map(|p| p.to_lowercase()).unwrap_or_else(|| w.title.chars().take(20).collect::<String>().to_lowercase()); map.entry(key).or_insert_with(Vec::new).push(w); }
        let mut apps: Vec<AppInfo> = map.into_iter().map(|(_, ws)| {
            let win = &ws[0];
            let name = if let Some(ref p) = win.process_name { let b = p.trim_end_matches(".exe").trim_end_matches(".EXE").to_string(); match b.to_lowercase().as_str() { "chrome" => "Google Chrome".to_string(), "msedge" => "Microsoft Edge".to_string(), "firefox" => "Mozilla Firefox".to_string(), "code" => "Visual Studio Code".to_string(), "explorer" => crate::tr!("文件资源管理器", "File Explorer"), _ => b } } else { win.title.chars().take(30).collect::<String>() };
            AppInfo { name, icon: ws.iter().find_map(|w| w.icon.clone()), window_count: ws.len(), windows: ws }
        }).collect();
        // 顺序要固定：列表每隔几秒刷新一次，顺序乱变时很容易点错
        apps.sort_by_cached_key(|app| (std::cmp::Reverse(app.window_count), app.name.to_lowercase())); Ok(apps)
    }).await.map_err(|e| e.to_string())?; res
}
#[tauri::command] pub fn get_global_mouse_position() -> Result<(i32, i32), String> { #[cfg(target_os = "windows")] { use windows::Win32::Foundation::POINT; use windows::Win32::UI::WindowsAndMessaging::GetCursorPos; let mut p = POINT { x: 0, y: 0 }; unsafe { if GetCursorPos(&mut p).is_ok() { Ok((p.x, p.y)) } else { Err("Failed".into()) } } } #[cfg(target_os = "macos")] { crate::platform::macos::cursor_position().ok_or_else(|| "Failed".to_string()) } #[cfg(not(any(target_os = "windows", target_os = "macos")))] { Err("Not implemented".into()) } }
#[cfg_attr(not(target_os = "windows"), allow(unused_variables))]
#[tauri::command] pub fn capture_screen_region(x: i32, y: i32, width: u32, height: u32) -> Result<String, String> {
    #[cfg(target_os = "windows")] {
        use windows::Win32::Graphics::Gdi::*; use windows::Win32::UI::WindowsAndMessaging::GetDesktopWindow; use image::{ImageEncoder, RgbaImage}; use base64::{Engine, engine::general_purpose}; use std::io::Cursor;
        unsafe {
            let hwnd = GetDesktopWindow(); let hdc = GetDC(hwnd); let hdc_mem = CreateCompatibleDC(hdc); let hbmp = CreateCompatibleBitmap(hdc, width as i32, height as i32); let _old = SelectObject(hdc_mem, hbmp);
            BitBlt(hdc_mem, 0, 0, width as i32, height as i32, hdc, x, y, SRCCOPY).map_err(|e| e.to_string())?;
            let mut info = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: width as i32, biHeight: -(height as i32), biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() }, ..Default::default() };
            let mut buf = vec![0u8; (width * height * 4) as usize]; GetDIBits(hdc_mem, hbmp, 0, height, Some(buf.as_mut_ptr() as *mut _), &mut info, DIB_RGB_COLORS);
            SelectObject(hdc_mem, _old); DeleteObject(hbmp); DeleteDC(hdc_mem); ReleaseDC(hwnd, hdc);
            let mut rgba = Vec::with_capacity(buf.len()); for i in (0..buf.len()).step_by(4) { rgba.push(buf[i+2]); rgba.push(buf[i+1]); rgba.push(buf[i]); rgba.push(buf[i+3]); }
            let img = RgbaImage::from_raw(width, height, rgba).ok_or("Error")?; let mut png = Vec::new(); let _ = image::codecs::png::PngEncoder::new(Cursor::new(&mut png)).write_image(&img, width, height, image::ColorType::Rgba8); Ok(format!("data:image/png;base64,{}", general_purpose::STANDARD.encode(&png)))
        }
    } #[cfg(not(target_os = "windows"))] { Err("Not implemented".into()) }
}
/// 放大镜取样目前只有 Windows 实现；其它平台返回空帧，前端会跳过绘制。
#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub async fn capture_screen_region_raw(_x: i32, _y: i32, _width: u32, _height: u32) -> Result<Option<crate::platform::screen_capture::RawRgbaFrame>, String> {
    Ok(None)
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub async fn capture_screen_region_raw(
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    state: State<'_, Arc<crate::platform::screen_capture::DxgiCaptureState>>,
) -> Result<Option<crate::platform::screen_capture::RawRgbaFrame>, String> {
    // 放大镜/小区域采样：优先走 GDI（更稳定，支持跨屏/边界填充，不会出现“只显示一半/拉伸”）
    if width > 0 && height > 0 && width <= 512 && height <= 512 {
        return Ok(Some(capture_screen_region_raw_gdi_padded(x, y, width, height)?));
    }

    let st = state.inner().clone();
    let captured = tauri::async_runtime::spawn_blocking(move || st.capture(x, y, width, height))
        .await
        .map_err(|e| e.to_string())?;

    match captured {
        Ok(frame) => Ok(frame),
        // DXGI 在部分机器/环境下会初始化失败（0x80070057）：失败时用 GDI 抓取，返回同样的 RawRgbaFrame。
        Err(error) => {
            log::debug!("DXGI 取样失败，改用 GDI: {error}");
            Ok(Some(capture_screen_region_raw_gdi_padded(x, y, width, height)?))
        }
    }
}

#[cfg(target_os = "windows")]
fn capture_screen_region_raw_gdi_padded(
    x: i32,
    y: i32,
    width: u32,
    height: u32,
) -> Result<crate::platform::screen_capture::RawRgbaFrame, String> {
    use base64::{engine::general_purpose, Engine as _};
    use windows::Win32::Foundation::{RECT, COLORREF};
    use windows::Win32::Graphics::Gdi::*;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetDesktopWindow, GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
        SM_YVIRTUALSCREEN,
    };

    if width == 0 || height == 0 {
        return Err("Invalid capture size".into());
    }

    // 虚拟桌面边界（支持负坐标）
    let vx = unsafe { GetSystemMetrics(SM_XVIRTUALSCREEN) };
    let vy = unsafe { GetSystemMetrics(SM_YVIRTUALSCREEN) };
    let vw = unsafe { GetSystemMetrics(SM_CXVIRTUALSCREEN) };
    let vh = unsafe { GetSystemMetrics(SM_CYVIRTUALSCREEN) };
    let vb = RECT {
        left: vx,
        top: vy,
        right: vx + vw,
        bottom: vy + vh,
    };

    // 请求区域
    let req = RECT {
        left: x,
        top: y,
        right: x + width as i32,
        bottom: y + height as i32,
    };

    // 交集（超出部分填黑）
    let inter_left = req.left.max(vb.left);
    let inter_top = req.top.max(vb.top);
    let inter_right = req.right.min(vb.right);
    let inter_bottom = req.bottom.min(vb.bottom);
    let inter_w = (inter_right - inter_left).max(0);
    let inter_h = (inter_bottom - inter_top).max(0);

    unsafe {
        let hwnd = GetDesktopWindow();
        let hdc = GetDC(hwnd);
        let hdc_mem = CreateCompatibleDC(hdc);
        let hbmp = CreateCompatibleBitmap(hdc, width as i32, height as i32);
        let old = SelectObject(hdc_mem, hbmp);

        // 先清空为黑色
        let black = CreateSolidBrush(COLORREF(0));
        let full = RECT {
            left: 0,
            top: 0,
            right: width as i32,
            bottom: height as i32,
        };
        FillRect(hdc_mem, &full, black);
        DeleteObject(black);

        if inter_w > 0 && inter_h > 0 {
            let dst_x = inter_left - req.left;
            let dst_y = inter_top - req.top;
            if let Err(be) = BitBlt(
                hdc_mem,
                dst_x,
                dst_y,
                inter_w,
                inter_h,
                hdc,
                inter_left,
                inter_top,
                SRCCOPY,
            ) {
                SelectObject(hdc_mem, old);
                DeleteObject(hbmp);
                DeleteDC(hdc_mem);
                ReleaseDC(hwnd, hdc);
                return Err(format!("GDI BitBlt failed: {}", be));
            }
        }

        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width as i32,
                biHeight: -(height as i32),
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut buf = vec![0u8; (width * height * 4) as usize];
        GetDIBits(
            hdc_mem,
            hbmp,
            0,
            height,
            Some(buf.as_mut_ptr() as *mut _),
            &mut info,
            DIB_RGB_COLORS,
        );

        SelectObject(hdc_mem, old);
        DeleteObject(hbmp);
        DeleteDC(hdc_mem);
        ReleaseDC(hwnd, hdc);

        // BGRA -> RGBA（固定宽高，保证前端不会因为裁剪而变形）
        let mut rgba = vec![0u8; buf.len()];
        for i in (0..buf.len()).step_by(4) {
            rgba[i] = buf[i + 2];
            rgba[i + 1] = buf[i + 1];
            rgba[i + 2] = buf[i];
            rgba[i + 3] = buf[i + 3];
        }

        Ok(crate::platform::screen_capture::RawRgbaFrame {
            width,
            height,
            rgba_base64: general_purpose::STANDARD.encode(&rgba),
        })
    }
}
#[tauri::command] pub fn read_log_file(app: AppHandle, lines: Option<usize>) -> Result<Vec<String>, String> { use std::fs; use std::io::{BufRead, BufReader}; let path = crate::core::logging::get_log_file_path(&app).map_err(|e| e.to_string())?; if !path.exists() { return Ok(vec!["No log".into()]); } let file = fs::File::open(&path).map_err(|e| e.to_string())?; let all: Vec<String> = BufReader::new(file).lines().collect::<Result<_, _>>().map_err(|e| e.to_string())?; let n = lines.unwrap_or(100); let start = all.len().saturating_sub(n); Ok(all[start..].to_vec()) }

#[cfg(test)]
mod region_selector_tests {
    #[cfg(target_os = "windows")]
    #[test]
    fn click_through_only_touches_its_own_style_bits() {
        let plain = 0x0000_0108; // 置顶 + 窗口边缘
        let through = super::click_through_style(plain, true);
        assert_eq!(through, plain | 0x20 | 0x8_0000);
        assert_eq!(super::click_through_style(through, true), through);
        assert_eq!(super::click_through_style(through, false), plain);
    }

    use super::*;

    fn idle_worker(alive: Arc<AtomicBool>) -> Result<thread::JoinHandle<()>, String> {
        Ok(thread::spawn(move || while alive.load(Ordering::SeqCst) { thread::sleep(Duration::from_millis(1)) }))
    }

    #[test]
    fn hit_areas_follow_the_window_after_it_moves() {
        let shape = SelectorShape { origin: Some((0, 0)), toolbar: vec![[100, 50, 200, 36]], handles: vec![[400, 200, 16, 16]] };
        assert_eq!(shape.hit((0, 0), (150, 60), 1), SelectorHit::Toolbar);
        assert_eq!(shape.hit((-1920, 30), (150, 60), 1), SelectorHit::Outside);
        assert_eq!(shape.hit((-1920, 30), (-1770, 90), 1), SelectorHit::Toolbar);
        assert_eq!(shape.hit((-1920, 30), (-1512, 238), 1), SelectorHit::Handle);
        assert_eq!(SelectorShape::default().hit((0, 0), (0, 0), 1), SelectorHit::Outside);
    }

    #[test]
    fn a_pressed_button_keeps_the_current_owner_of_the_drag() {
        assert!(next_interactive(false, true, false));
        assert!(next_interactive(true, false, true), "从工具条拖出去不能断开");
        assert!(!next_interactive(false, true, true), "从别处拖过来不能被截住");
        assert!(!next_interactive(true, false, false));
    }

    #[test]
    fn the_worker_survives_overlapping_start_and_stop() {
        let state = Arc::new(RegionSelectorControllerState::new());
        let threads: Vec<_> = (0..8).map(|i| {
            let state = state.clone();
            thread::spawn(move || for _ in 0..40 { if i % 2 == 0 { state.start_worker(idle_worker).unwrap() } else { state.stop_worker() } })
        }).collect();
        for thread in threads { thread.join().unwrap(); }
        state.start_worker(idle_worker).unwrap();
        let running = || state.worker.lock().unwrap().as_ref().is_some_and(|w| w.alive.load(Ordering::SeqCst) && !w.handle.is_finished());
        assert!(running());
        state.stop_worker();
        assert!(!running());
    }

    #[test]
    fn a_worker_that_died_is_replaced() {
        let state = RegionSelectorControllerState::new();
        state.start_worker(|_| Ok(thread::spawn(|| {}))).unwrap();
        while !state.worker.lock().unwrap().as_ref().unwrap().handle.is_finished() { thread::sleep(Duration::from_millis(1)); }
        state.start_worker(idle_worker).unwrap();
        assert!(!state.worker.lock().unwrap().as_ref().unwrap().handle.is_finished());
        state.stop_worker();
    }

    #[test]
    fn only_the_last_show_or_hide_request_counts() {
        let state = RegionSelectorControllerState::new();
        let (hide, show) = (state.new_request(), state.new_request());
        assert!(!state.is_latest(hide));
        assert!(state.is_latest(show));
    }
}

#[cfg(test)]
mod library_tests {
    use super::*;

    #[test]
    fn renaming_a_recording_moves_its_sidecar_files_and_deleting_removes_them() {
        let dir = std::env::temp_dir().join(format!("shibacast-library-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let video = dir.join("a.mp4");
        std::fs::write(&video, b"video").unwrap();
        std::fs::write(dir.join("a.mp4.mouse.json"), b"[]").unwrap();
        std::fs::write(dir.join("a.mp4.shibacast.json"), format!(r#"{{"source":{{"path":{:?}}}}}"#, video.to_string_lossy())).unwrap();
        // 名字相近的另一段录屏不能被牵连
        std::fs::write(dir.join("a.mp4x.mp4"), b"other").unwrap();
        std::fs::write(dir.join("b.mp4"), b"taken").unwrap();

        assert!(rename_video(video.to_string_lossy().into_owned(), "b".into()).is_err());
        assert!(rename_video(video.to_string_lossy().into_owned(), "x/y".into()).is_err());
        let renamed = rename_video(video.to_string_lossy().into_owned(), " 演示 ".into()).unwrap();
        assert_eq!(std::path::Path::new(&renamed), dir.join("演示.mp4"));
        assert!(!video.exists() && dir.join("演示.mp4.mouse.json").is_file() && dir.join("a.mp4x.mp4").is_file());
        let project: serde_json::Value = serde_json::from_slice(&std::fs::read(dir.join("演示.mp4.shibacast.json")).unwrap()).unwrap();
        assert_eq!(project["source"]["path"], renamed);

        delete_video(renamed, None).unwrap();
        let mut left: Vec<String> = std::fs::read_dir(&dir).unwrap().flatten().map(|entry| entry.file_name().to_string_lossy().into_owned()).collect();
        left.sort();
        assert_eq!(left, ["a.mp4x.mp4", "b.mp4"]);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
