#[cfg(target_os = "macos")]
pub mod macos;
#[cfg(target_os = "macos")]
pub mod macos_cursor;
pub mod ffmpeg;
pub mod paths;
pub mod disk;
pub mod keyboard_hook;
pub mod mouse_hook;
pub mod active_app;
pub mod permissions;
pub mod screen;
pub mod screen_capture;
pub mod window_detector;
pub mod window_ext;

