//! 摄像头画中画：一个置顶的小窗口显示摄像头画面。它就在屏幕上，所以会被一起录进视频，
//! 位置由用户拖动决定。画面由窗口里的网页通过 getUserMedia 获取，这里只管窗口本身和它的右键菜单。
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Wry};

const LABEL: &str = "camera";
pub const MIN_SIZE: u32 = 100;
pub const MAX_SIZE: u32 = 640;
/// 右键菜单项的 id 前缀；菜单事件里靠它认出是摄像头窗口的菜单。
const MENU_PREFIX: &str = "camera:";
/// 当前窗口是按什么参数创建的（边长、形状）。形状变了要重建窗口：透明与否只能在创建时决定。
static CURRENT: Mutex<Option<(u32, String)>> = Mutex::new(None);

fn normalize_shape(shape: &str) -> &'static str {
    match shape { "square" => "square", "rounded" => "rounded", _ => "circle" }
}

/// 显示摄像头窗口。`size` 是边长（逻辑像素）；`shape` 是 circle（圆形）、rounded（圆角）或 square（方形）。
/// 只改大小时就地调整并保持中心位置不动，不重建窗口，摄像头画面不会中断。
#[tauri::command]
pub async fn camera_window_show(app: AppHandle, size: u32, shape: String) -> Result<(), String> {
    let size = size.clamp(MIN_SIZE, MAX_SIZE);
    let shape = normalize_shape(&shape);
    let mut current = CURRENT.lock().map_err(|e| e.to_string())?;
    let mut previous_position = None;
    if let Some(window) = app.get_webview_window(LABEL) {
        match current.as_ref() {
            Some((old_size, old_shape)) if old_shape == shape => {
                if *old_size != size {
                    // 以窗口中心为基准缩放
                    let center = match (window.outer_position(), window.outer_size()) {
                        (Ok(position), Ok(outer)) => Some((position.x + outer.width as i32 / 2, position.y + outer.height as i32 / 2)),
                        _ => None,
                    };
                    window.set_size(tauri::LogicalSize::new(size as f64, size as f64)).map_err(|e| e.to_string())?;
                    if let (Some((cx, cy)), Ok(outer)) = (center, window.outer_size()) {
                        let _ = window.set_position(tauri::PhysicalPosition::new(cx - outer.width as i32 / 2, cy - outer.height as i32 / 2));
                    }
                    *current = Some((size, shape.to_string()));
                }
                window.show().map_err(|e| e.to_string())?;
                return Ok(());
            }
            _ => {
                // 重建时保留用户拖到的位置
                previous_position = window.outer_position().ok();
                let _ = window.destroy();
            }
        }
    }
    let transparent = shape != "square";
    let window = tauri::WebviewWindowBuilder::new(&app, LABEL, tauri::WebviewUrl::App(format!("camera.html?shape={shape}").into()))
        .title("ShibaCast")
        .inner_size(size as f64, size as f64)
        .decorations(false).resizable(false).maximizable(false).minimizable(false)
        .always_on_top(true).skip_taskbar(true).focused(false).visible(false)
        .transparent(transparent).shadow(!transparent)
        .build()
        .map_err(|e| crate::tr!("无法创建摄像头窗口：{}", "Could not create the camera window: {}", e))?;
    match previous_position {
        Some(position) => { let _ = window.set_position(position); }
        None => {
            // 默认放在主屏幕右下角
            if let (Ok(Some(monitor)), Ok(outer)) = (window.primary_monitor(), window.outer_size()) {
                let margin = (32.0 * monitor.scale_factor()) as i32;
                let x = monitor.position().x + monitor.size().width as i32 - outer.width as i32 - margin;
                let y = monitor.position().y + monitor.size().height as i32 - outer.height as i32 - margin * 3;
                let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
            }
        }
    }
    window.show().map_err(|e| e.to_string())?;
    *current = Some((size, shape.to_string()));
    Ok(())
}

/// 关闭摄像头窗口（同时释放摄像头）。
#[tauri::command]
pub async fn camera_window_hide(app: AppHandle) -> Result<(), String> {
    if let Ok(mut current) = CURRENT.lock() { *current = None; }
    if let Some(window) = app.get_webview_window(LABEL) { window.destroy().map_err(|e| e.to_string())?; }
    Ok(())
}

#[derive(Debug, Deserialize)]
pub struct CameraDevice { id: String, label: String }

/// 右键菜单要显示的内容：当前状态由摄像头窗口传过来，文字是已经翻译好的。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CameraMenuRequest {
    shape: String, size: u32, mirrored: bool, device_id: String, devices: Vec<CameraDevice>,
    /// 文字：shape / circle / rounded / square / size / small / medium / large / huge / mirror / device / close / resizeHint
    labels: std::collections::HashMap<String, String>,
}

/// 菜单里选了一项之后发给各窗口的事件。
#[derive(Debug, Clone, Serialize)]
pub struct CameraMenuEvent { pub action: String, pub value: String }

/// 在摄像头窗口上弹出右键菜单（系统原生菜单，不受小窗口大小限制）。
#[tauri::command]
pub fn camera_window_menu(app: AppHandle, window: tauri::WebviewWindow, request: CameraMenuRequest) -> Result<(), String> {
    let text = |key: &str, fallback: &str| request.labels.get(key).cloned().unwrap_or_else(|| fallback.to_string());
    let error = |e: tauri::Error| e.to_string();
    let check = |action: &str, value: &str, label: String, checked: bool| CheckMenuItem::with_id(&app, format!("{MENU_PREFIX}{action}:{value}"), label, true, checked, None::<&str>).map_err(error);

    let shape = normalize_shape(&request.shape);
    let shapes = [
        check("shape", "circle", text("circle", "圆形"), shape == "circle")?,
        check("shape", "rounded", text("rounded", "圆角"), shape == "rounded")?,
        check("shape", "square", text("square", "方形"), shape == "square")?,
    ];
    let shape_menu = Submenu::with_items(&app, text("shape", "形状"), true, &shapes.iter().map(|item| item as &dyn IsMenuItem<Wry>).collect::<Vec<_>>()).map_err(error)?;

    let sizes = [("160", "small", "小"), ("240", "medium", "中"), ("320", "large", "大"), ("400", "huge", "特大")];
    let mut size_items = Vec::new();
    for (value, key, fallback) in sizes { size_items.push(check("size", value, text(key, fallback), request.size.to_string() == value)?); }
    let hint = MenuItem::with_id(&app, format!("{MENU_PREFIX}hint"), text("resizeHint", "Ctrl + 滚轮可以连续调整大小"), false, None::<&str>).map_err(error)?;
    let separator = PredefinedMenuItem::separator(&app).map_err(error)?;
    let mut size_refs: Vec<&dyn IsMenuItem<Wry>> = size_items.iter().map(|item| item as &dyn IsMenuItem<Wry>).collect();
    size_refs.push(&separator); size_refs.push(&hint);
    let size_menu = Submenu::with_items(&app, text("size", "大小"), true, &size_refs).map_err(error)?;

    let mirror = check("mirror", if request.mirrored { "off" } else { "on" }, text("mirror", "镜像（左右翻转）"), request.mirrored)?;

    // 摄像头列表：最多列 16 个；编号用序号，避免把设备 id 放进菜单 id
    let mut device_items = Vec::new();
    for (index, device) in request.devices.iter().take(16).enumerate() {
        let label = if device.label.trim().is_empty() { format!("{} {}", text("device", "摄像头"), index + 1) } else { device.label.clone() };
        device_items.push(check("device", &index.to_string(), label, device.id == request.device_id)?);
    }
    let close = MenuItem::with_id(&app, format!("{MENU_PREFIX}close"), text("close", "关闭摄像头"), true, None::<&str>).map_err(error)?;
    let second_separator = PredefinedMenuItem::separator(&app).map_err(error)?;

    let mut items: Vec<&dyn IsMenuItem<Wry>> = vec![&shape_menu, &size_menu, &mirror];
    let device_menu;
    if device_items.len() > 1 {
        device_menu = Submenu::with_items(&app, text("device", "摄像头"), true, &device_items.iter().map(|item| item as &dyn IsMenuItem<Wry>).collect::<Vec<_>>()).map_err(error)?;
        items.push(&device_menu);
    }
    items.push(&second_separator); items.push(&close);
    let menu = Menu::with_items(&app, &items).map_err(error)?;
    window.popup_menu(&menu).map_err(error)
}

/// 处理应用里所有菜单的点击：只管摄像头窗口右键菜单的那些项，转成事件发给各窗口。
/// 形状、大小、关闭由主窗口的录制面板处理（它保存着这些设置）；镜像和切换摄像头由摄像头窗口自己处理。
pub fn handle_menu_event(app: &AppHandle, id: &str) {
    let Some(rest) = id.strip_prefix(MENU_PREFIX) else { return };
    let (action, value) = rest.split_once(':').unwrap_or((rest, ""));
    if action == "hint" { return; }
    let _ = app.emit("camera-menu", CameraMenuEvent { action: action.to_string(), value: value.to_string() });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_shapes_fall_back_to_circle() {
        assert_eq!(normalize_shape("square"), "square");
        assert_eq!(normalize_shape("rounded"), "rounded");
        assert_eq!(normalize_shape("circle"), "circle");
        assert_eq!(normalize_shape("<script>"), "circle");
    }
}
