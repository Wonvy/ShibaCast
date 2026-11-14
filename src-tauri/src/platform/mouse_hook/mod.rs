use serde::{Deserialize, Serialize};
use std::sync::mpsc;

#[cfg(target_os = "windows")]
mod windows_impl;

#[cfg(target_os = "macos")]
mod macos_impl;

#[cfg(target_os = "linux")]
mod linux_impl;

pub trait MouseHook: Send {
    fn start(&mut self) -> Result<(), Box<dyn std::error::Error>>;
    fn stop(&mut self) -> Result<(), Box<dyn std::error::Error>>;
    fn receiver(&self) -> &mpsc::Receiver<MouseEvent>;
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MouseEvent {
    pub event_type: MouseEventType,
    pub x: i32,
    pub y: i32,
    pub timestamp: u64, // 相对于录制开始的时间戳（毫秒）
    pub button: Option<MouseButton>,
    pub delta: Option<i32>, // 用于滚轮事件
    pub cursor_state: Option<CursorState>, // 鼠标指针状态
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor_image: Option<CursorSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CursorSnapshot {
    pub image_data: String, pub width: u32, pub height: u32, pub hotspot_x: i32, pub hotspot_y: i32, pub visible: bool,
}

#[cfg(target_os = "windows")]
pub fn current_cursor_state() -> Option<CursorState> { unsafe { windows_impl::get_cursor_state() } }

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CursorState {
    Arrow,        // 箭头
    IBeam,        // 文本选择（I型）
    Wait,         // 等待（沙漏）
    Cross,        // 十字
    UpArrow,      // 向上箭头
    Size,         // 调整大小
    SizeNWSE,     // 左上-右下调整
    SizeNESW,     // 右上-左下调整
    SizeWE,       // 水平调整
    SizeNS,       // 垂直调整
    SizeAll,      // 移动
    No,           // 禁止
    Hand,         // 手型
    AppStarting,  // 应用启动
    Help,         // 帮助
    Unknown,      // 未知类型
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MouseEventType {
    Move,
    Click,
    DoubleClick,
    RightClick,
    MiddleClick,
    Wheel,
    WheelHorizontal,  // 水平滚轮
    XButton1Click,   // 侧键1点击
    XButton2Click,   // 侧键2点击
    DragStart,
    DragEnd,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MouseButton {
    Left,
    Right,
    Middle,
    XButton1,  // 鼠标侧键1（前进）
    XButton2,  // 鼠标侧键2（后退）
}

#[cfg(target_os = "windows")]
pub fn create_mouse_hook() -> Box<dyn MouseHook> {
    Box::new(windows_impl::WindowsMouseHook::new())
}

#[cfg(target_os = "macos")]
pub fn create_mouse_hook() -> Box<dyn MouseHook> {
    Box::new(macos_impl::MacOSMouseHook::new())
}

#[cfg(target_os = "linux")]
pub fn create_mouse_hook() -> Box<dyn MouseHook> {
    Box::new(linux_impl::LinuxMouseHook::new())
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
pub fn create_mouse_hook() -> Box<dyn MouseHook> {
    Box::new(UnsupportedMouseHook)
}

#[allow(dead_code)]
struct UnsupportedMouseHook;

impl MouseHook for UnsupportedMouseHook {
    fn start(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        Ok(())
    }

    fn stop(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        Ok(())
    }

    fn receiver(&self) -> &mpsc::Receiver<MouseEvent> {
        panic!("Unsupported platform")
    }
}

// 检测双击事件（需要在应用层实现，因为 Windows 钩子不直接提供双击事件）
// 目前没有调用方：双击由编辑器根据点击时间间隔判断。保留以备悬浮窗使用。
#[allow(dead_code)]
pub struct DoubleClickDetector {
    last_click_time: Option<std::time::Instant>,
    last_click_pos: Option<(i32, i32)>,
    double_click_threshold: std::time::Duration,
    double_click_distance: i32,
}

#[allow(dead_code)]
impl DoubleClickDetector {
    pub fn new() -> Self {
        Self {
            last_click_time: None,
            last_click_pos: None,
            double_click_threshold: std::time::Duration::from_millis(500), // 500ms 内算双击
            double_click_distance: 5, // 5像素内算同一位置
        }
    }

    pub fn process_click(&mut self, event: &MouseEvent) -> Option<MouseEvent> {
        if matches!(event.event_type, MouseEventType::Click) {
            let now = std::time::Instant::now();
            
            if let Some(last_time) = self.last_click_time {
                if let Some((last_x, last_y)) = self.last_click_pos {
                    let time_diff = now.duration_since(last_time);
                    let distance = ((event.x - last_x).pow(2) + (event.y - last_y).pow(2)) as f64;
                    let distance = distance.sqrt() as i32;
                    
                    if time_diff < self.double_click_threshold && distance < self.double_click_distance {
                        // 检测到双击
                        self.last_click_time = None;
                        self.last_click_pos = None;
                        return Some(MouseEvent {
                            event_type: MouseEventType::DoubleClick,
                            x: event.x,
                            y: event.y,
                            timestamp: event.timestamp,
                            button: event.button.clone(),
                            delta: None,
                            cursor_state: event.cursor_state.clone(),
                            cursor_image: event.cursor_image.clone(),
                        });
                    }
                }
            }
            
            self.last_click_time = Some(now);
            self.last_click_pos = Some((event.x, event.y));
        }
        
        None
    }
}

