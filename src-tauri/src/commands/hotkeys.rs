//! 录制用的全局快捷键：开始/停止、暂停/继续。在任何程序里按下都有效。
//! 按哪些键由前端保存并在启动时交过来；按下后做什么在这里决定，录制中不依赖主窗口。
use std::collections::BTreeSet;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcut, Shortcut, ShortcutState};

use crate::core::state::RecordingState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Action { Toggle, Pause }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Effect { Start, CancelCountdown, Stop, TogglePause, Nothing }

/// 按下快捷键后该做什么。倒数期间再按一次“开始/停止”就是取消。
fn decide(action: Action, recording: bool, counting_down: bool) -> Effect {
    match (action, recording) {
        (Action::Toggle, true) => Effect::Stop,
        (Action::Toggle, false) if counting_down => Effect::CancelCountdown,
        (Action::Toggle, false) => Effect::Start,
        (Action::Pause, true) => Effect::TogglePause,
        (Action::Pause, false) => Effect::Nothing,
    }
}

/// 当前注册成功的快捷键。保存录屏时据此把它们从按键记录里去掉。
static ACTIVE: Mutex<Vec<(String, Shortcut)>> = Mutex::new(Vec::new());
static LAST_TOGGLE: Mutex<Option<Instant>> = Mutex::new(None);
/// 短时间内连按两次“开始/停止”只算一次，免得刚停下又重新开始。
const TOGGLE_DEBOUNCE: Duration = Duration::from_millis(400);

/// 每个动作的注册结果：None 表示成功或没有设置，"invalid" 是无法识别，"taken" 是被其他程序占用。
#[derive(Debug, Default, Serialize)]
pub struct HotkeyErrors { toggle: Option<&'static str>, pause: Option<&'static str> }

/// 换成新的一组快捷键；传 None 表示不使用。前端保证不会同时调用。
#[tauri::command]
pub async fn set_recording_hotkeys(app: AppHandle, toggle: Option<String>, pause: Option<String>) -> Result<HotkeyErrors, String> {
    let Some(manager) = app.try_state::<GlobalShortcut<tauri::Wry>>() else { return Ok(HotkeyErrors::default()) };
    let previous = ACTIVE.lock().map(|mut active| std::mem::take(&mut *active)).unwrap_or_default();
    for (text, shortcut) in previous {
        if let Err(error) = manager.unregister(shortcut) { log::warn!("取消快捷键 {text} 失败: {error}"); }
    }
    let register = |text: Option<String>, action: Action| -> Option<&'static str> {
        let text = text.filter(|text| !text.trim().is_empty())?;
        let Ok(shortcut) = text.parse::<Shortcut>() else { return Some("invalid") };
        let result = manager.on_shortcut(shortcut, move |app, _, event| {
            if event.state == ShortcutState::Pressed { pressed(app.clone(), action); }
        });
        match result {
            Ok(()) => { if let Ok(mut active) = ACTIVE.lock() { active.push((text, shortcut)); } None }
            Err(error) => { log::warn!("注册快捷键 {text} 失败: {error}"); Some("taken") }
        }
    };
    Ok(HotkeyErrors { toggle: register(toggle, Action::Toggle), pause: register(pause, Action::Pause) })
}

fn pressed(app: AppHandle, action: Action) {
    if action == Action::Toggle {
        let Ok(mut last) = LAST_TOGGLE.lock() else { return };
        if last.is_some_and(|at| at.elapsed() < TOGGLE_DEBOUNCE) { return; }
        *last = Some(Instant::now());
    }
    tauri::async_runtime::spawn(async move {
        let service = app.state::<RecordingState>().service.clone();
        // 状态查询会短暂占用录制服务，所以稍等一下再试；一直占用说明正在启动或保存，这次按键不算。
        let recording = tauri::async_runtime::spawn_blocking(move || {
            for _ in 0..25 {
                if let Ok(service) = service.try_lock() { return service.get_recording_status().ok().map(|status| status.recording); }
                std::thread::sleep(Duration::from_millis(20));
            }
            None
        }).await.ok().flatten();
        let Some(recording) = recording else { log::info!("录制正在启动或保存，忽略快捷键"); return };
        let counting_down = app.get_webview_window("countdown").and_then(|window| window.is_visible().ok()).unwrap_or(false);
        let effect = decide(action, recording, counting_down);
        log::info!("快捷键 {action:?} -> {effect:?}");
        let result = match effect {
            Effect::Start => { let _ = app.emit_to("main", "recording-hotkey", "start"); Ok(()) }
            // 倒数可能是主窗口发起的，也可能是选区工具条发起的，都通知到
            Effect::CancelCountdown => { let _ = app.emit("recording-hotkey", "cancel"); Ok(()) }
            Effect::Stop => { let state = app.state::<RecordingState>(); super::recording::stop_recording(app.clone(), state).await }
            Effect::TogglePause => super::recording::toggle_pause(app.clone()).await,
            Effect::Nothing => Ok(()),
        };
        if let Err(error) = result {
            log::error!("快捷键操作失败: {error}");
            let _ = app.emit("recording-notice", serde_json::json!({ "message": error }));
        }
    });
}

/// 按键记录里的一次按下或松开。
pub trait KeyRecord { fn key(&self) -> &str; fn is_down(&self) -> bool; }

/// 去掉按键记录里的录制快捷键，否则成片结尾会出现“停止录制”的按键提示。
pub fn strip_recording_hotkeys<T: KeyRecord + Clone>(events: &[T]) -> Vec<T> {
    let hotkeys: Vec<_> = ACTIVE.lock().map(|active| active.iter().map(|(text, _)| chord(text)).collect()).unwrap_or_default();
    strip_chords(events, &hotkeys)
}

type Chord = (BTreeSet<&'static str>, String);

/// 把 "Ctrl+Alt+KeyR" 和 "AltLeft+ControlLeft+R" 这两种写法统一成同一个组合。
fn chord(label: &str) -> Chord {
    let (mut modifiers, mut key) = (BTreeSet::new(), String::new());
    for part in label.split('+') {
        match modifier(part) {
            Some(name) => { modifiers.insert(name); }
            None => key = part.trim_start_matches("Key").trim_start_matches("Digit").to_uppercase(),
        }
    }
    (modifiers, key)
}

fn modifier(key: &str) -> Option<&'static str> {
    [("Control", "ctrl"), ("Ctrl", "ctrl"), ("Alt", "alt"), ("Option", "alt"), ("Shift", "shift"), ("Meta", "meta"), ("Win", "meta"), ("Super", "meta"), ("Cmd", "meta"), ("Command", "meta")]
        .iter().find(|(prefix, _)| key.starts_with(prefix)).map(|(_, name)| *name)
}

fn strip_chords<T: KeyRecord + Clone>(events: &[T], hotkeys: &[Chord]) -> Vec<T> {
    if hotkeys.is_empty() { return events.to_vec(); }
    let is_hotkey: Vec<bool> = events.iter().map(|event| hotkeys.contains(&chord(event.key()))).collect();
    let mut drop = is_hotkey.clone();
    // 为了按快捷键而按下的修饰键也一起去掉；同一次按住期间还用在别的组合键上的保留
    for index in (0..events.len()).filter(|&index| is_hotkey[index] && events[index].is_down()) {
        for part in events[index].key().split('+').filter(|part| modifier(part).is_some()) {
            let Some(down) = (0..index).rev().find(|&i| events[i].key() == part) else { continue };
            if !events[down].is_down() { continue; }
            let up = (index + 1..events.len()).find(|&i| events[i].key() == part);
            let shared = (down + 1..up.unwrap_or(events.len()))
                .any(|i| !is_hotkey[i] && events[i].is_down() && events[i].key().contains('+') && events[i].key().split('+').any(|other| other == part));
            if !shared { drop[down] = true; if let Some(up) = up { drop[up] = true; } }
        }
    }
    events.iter().zip(drop).filter(|(_, drop)| !drop).map(|(event, _)| event.clone()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    impl KeyRecord for (&'static str, bool) { fn key(&self) -> &str { self.0 } fn is_down(&self) -> bool { self.1 } }

    #[test]
    fn hotkey_effect_depends_on_what_is_happening() {
        assert_eq!(decide(Action::Toggle, false, false), Effect::Start);
        assert_eq!(decide(Action::Toggle, false, true), Effect::CancelCountdown);
        assert_eq!(decide(Action::Toggle, true, false), Effect::Stop);
        assert_eq!(decide(Action::Pause, true, false), Effect::TogglePause);
        assert_eq!(decide(Action::Pause, false, false), Effect::Nothing);
        assert_eq!(decide(Action::Pause, false, true), Effect::Nothing);
    }

    #[test]
    fn default_and_letter_hotkeys_parse() {
        for text in ["Ctrl+Alt+F9", "Ctrl+Alt+F10", "Ctrl+Shift+KeyR", "Super+Alt+Digit1", "F8"] { assert!(text.parse::<Shortcut>().is_ok(), "{text}"); }
        assert_eq!(chord("Ctrl+Alt+KeyR"), chord("AltLeft+ControlRight+R"));
        assert_eq!(chord("Super+Digit1"), chord("MetaLeft+1"));
    }

    #[test]
    fn stop_hotkey_is_removed_from_the_recorded_keys() {
        let hotkeys = [chord("Ctrl+Alt+F9")];
        let events = [("ControlLeft", true), ("ControlLeft+C", true), ("ControlLeft+C", false), ("ControlLeft", false),
            ("ControlLeft", true), ("AltLeft", true), ("AltLeft+ControlLeft+F9", true)];
        assert_eq!(strip_chords(&events, &hotkeys), events[..4]);
        // 按住 Ctrl 先复制、再按快捷键：Ctrl+C 和它的 Ctrl 要留下，只去掉 Alt 和快捷键本身
        let held = [("ControlLeft", true), ("ControlLeft+C", true), ("ControlLeft+C", false), ("AltLeft", true),
            ("AltLeft+ControlLeft+F9", true), ("AltLeft+ControlLeft+F9", false), ("AltLeft", false), ("ControlLeft", false)];
        assert_eq!(strip_chords(&held, &hotkeys), [held[0], held[1], held[2], held[7]]);
        // 多按了一个修饰键就是别的快捷键，不能动
        let other = [("ShiftLeft", true), ("AltLeft+ControlLeft+ShiftLeft+F9", true)];
        assert_eq!(strip_chords(&other, &hotkeys), other);
        assert_eq!(strip_chords(&events, &[]), events);
    }
}
