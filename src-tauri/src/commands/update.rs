//! 在线更新：从发布页读取最新版本的信息，下载带签名的更新包，校验后安装并重新启动。
//!
//! 更新包必须用配置里的公钥对应的私钥签名，否则不会安装。公钥没有配置时（`plugins.updater.pubkey` 为空）
//! 在线更新不可用，界面会提示改用“打开下载页面”。
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo { version: String, current_version: String, notes: Option<String>, date: Option<String> }

/// 下载进度：已下载的字节数，以及总大小（服务器没说时为 None）。
#[derive(Debug, Clone, Serialize)]
pub struct UpdateProgress { downloaded: u64, total: Option<u64> }

/// 同一时间只允许一个下载安装在进行。
static INSTALLING: AtomicBool = AtomicBool::new(false);

/// 配置里的更新签名公钥；没有配置时返回 None。
fn configured_pubkey(app: &AppHandle) -> Option<String> {
    let key = app.config().plugins.0.get("updater")?.get("pubkey")?.as_str()?.trim().to_string();
    (!key.is_empty()).then_some(key)
}

/// 在线更新是否已经配置好（有签名公钥）。界面据此决定显示“检查更新”还是只给下载页面的入口。
#[tauri::command]
pub fn update_supported(app: AppHandle) -> bool { configured_pubkey(&app).is_some() }

async fn find_update(app: &AppHandle) -> Result<Option<tauri_plugin_updater::Update>, String> {
    if configured_pubkey(app).is_none() {
        return Err(crate::tr!("这个版本还没有启用在线更新，请打开下载页面手动更新", "Online updates are not enabled in this build. Open the download page to update manually"));
    }
    let updater = app.updater().map_err(|e| crate::tr!("无法启动更新：{}", "Could not start the updater: {}", e))?;
    updater.check().await.map_err(|e| crate::tr!("无法获取更新信息：{}。请检查网络，或打开下载页面手动更新", "Could not get update information: {}. Check your network, or open the download page to update manually", e))
}

/// 检查有没有新版本。有的话返回版本号和更新说明，已经是最新时返回 None。
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    Ok(find_update(&app).await?.map(|update| UpdateInfo {
        version: update.version.clone(), current_version: update.current_version.clone(),
        notes: update.body.clone().filter(|notes| !notes.trim().is_empty()), date: update.date.map(|date| date.date().to_string()),
    }))
}

/// 下载并安装新版本，然后重新启动。下载进度通过 `update-progress` 事件发给界面。
/// 正在录制时不允许更新：安装会关掉软件，录制中的内容会中断。
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let recording = {
        let state = app.state::<crate::core::state::RecordingState>();
        let service = state.service.lock().map_err(|e| e.to_string())?;
        service.get_recording_status().map(|status| status.recording).unwrap_or(false)
    };
    if recording { return Err(crate::tr!("正在录制，请先停止录制再更新", "A recording is in progress. Stop it before updating")); }
    if INSTALLING.swap(true, Ordering::SeqCst) { return Err(crate::tr!("更新已经在进行中", "An update is already in progress")); }
    let result = async {
        let update = find_update(&app).await?.ok_or_else(|| crate::tr!("已经是最新版本", "You already have the latest version"))?;
        log::info!("开始下载更新 {} -> {}", update.current_version, update.version);
        let mut downloaded = 0u64;
        let progress_app = app.clone();
        update.download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                let _ = progress_app.emit("update-progress", UpdateProgress { downloaded, total });
            },
            || log::info!("更新下载完成，开始安装"),
        ).await.map_err(|e| crate::tr!("更新失败：{}。可以打开下载页面手动更新", "The update failed: {}. You can open the download page to update manually", e))
    }.await;
    INSTALLING.store(false, Ordering::SeqCst);
    result?;
    log::info!("更新已安装，重新启动");
    app.restart()
}
