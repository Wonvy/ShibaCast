use crate::core::app_state::get_app_state_from_handle;
use crate::core::preset::loader::Preset;
use crate::core::preset::matcher::PresetMatcher;
use crate::services::session_service::SessionService;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, State};

#[tauri::command]
pub fn list_presets(app: AppHandle) -> Result<Vec<Preset>, String> {
    crate::core::preset::loader::list_presets(Some(&app))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_preset(file_path: String, app: AppHandle) -> Result<Preset, String> {
    use std::fs;
    
    let source_path = PathBuf::from(&file_path);
    
    // 加载预设文件
    let preset = Preset::load_from_file(&source_path)
        .map_err(|e| format!("Failed to load preset: {}", e))?;
    
    // 获取预设目录
    let presets_dir = crate::core::preset::loader::get_presets_dir(Some(&app))
        .map_err(|e| format!("Failed to get presets directory: {}", e))?;
    
    // 确保 presets 目录存在
    if !presets_dir.exists() {
        fs::create_dir_all(&presets_dir)
            .map_err(|e| format!("Failed to create presets directory: {}", e))?;
    }
    
    // 生成目标文件路径（使用预设ID作为文件名）
    let target_path = presets_dir.join(format!("{}.json", preset.preset_id));
    
    // 如果源文件不在 presets 目录中，则复制文件
    if source_path != target_path {
        fs::copy(&source_path, &target_path)
            .map_err(|e| format!("Failed to copy preset file: {}", e))?;
        log::info!("预设已导入: {} -> {}", source_path.display(), target_path.display());
    }
    
    Ok(preset)
}

#[tauri::command]
pub fn set_active_preset(
    preset_id: Option<String>,
    app: AppHandle,
    session_service: State<'_, Mutex<Option<SessionService>>>,
) -> Result<(), String> {
    let app_state = get_app_state_from_handle(&app)?;
    let presets = crate::core::preset::loader::list_presets(Some(&app))
        .map_err(|e| e.to_string())?;
    
    let mut matcher = PresetMatcher::new(presets);
    matcher.set_active_preset(preset_id.as_deref());
    
    {
        let guard = session_service.lock().map_err(|e| e.to_string())?;
        let svc = guard.as_ref().ok_or_else(|| "SessionService not initialized".to_string())?;
        svc.set_preset_matcher(matcher);
    }
    
    *app_state.current_preset.write().unwrap() = preset_id.and_then(|id| {
        crate::core::preset::loader::list_presets(Some(&app))
            .ok()?
            .into_iter()
            .find(|p| p.preset_id == id)
    });
    
    Ok(())
}

#[tauri::command]
pub fn get_active_preset(app: AppHandle) -> Result<Option<Preset>, String> {
    let state = get_app_state_from_handle(&app)?;
    let preset = state.current_preset.read().unwrap().clone();
    Ok(preset)
}

#[tauri::command]
pub fn update_enabled_presets(
    preset_ids: Vec<String>,
    app: AppHandle,
    session_service: State<'_, Mutex<Option<SessionService>>>,
) -> Result<(), String> {
    let all_presets = crate::core::preset::loader::list_presets(Some(&app))
        .map_err(|e| e.to_string())?;
    
    // 只使用启用的预设创建 matcher
    let enabled_presets: Vec<Preset> = all_presets
        .into_iter()
        .filter(|p| preset_ids.contains(&p.preset_id))
        .collect();
    
    let matcher = PresetMatcher::new(enabled_presets);
    
    {
        let guard = session_service.lock().map_err(|e| e.to_string())?;
        let svc = guard.as_ref().ok_or_else(|| "SessionService not initialized".to_string())?;
        svc.set_preset_matcher(matcher);
    }
    
    Ok(())
}

#[tauri::command]
pub fn save_preset(preset: Preset, app: AppHandle) -> Result<(), String> {
    use std::fs;
    
    // 获取预设目录
    let presets_dir = crate::core::preset::loader::get_presets_dir(Some(&app))
        .map_err(|e| format!("Failed to get presets directory: {}", e))?;
    
    // 确保 presets 目录存在
    if !presets_dir.exists() {
        fs::create_dir_all(&presets_dir)
            .map_err(|e| format!("Failed to create presets directory: {}", e))?;
    }
    
    // 生成文件路径（使用预设ID作为文件名）
    let file_path = presets_dir.join(format!("{}.json", preset.preset_id));
    
    // 保存预设到文件
    preset.save_to_file(&file_path)
        .map_err(|e| format!("Failed to save preset: {}", e))?;
    
    log::info!("预设已保存: {}", file_path.display());
    Ok(())
}

#[tauri::command]
pub async fn increment_mapping_click_count(
    preset_id: String,
    keys: String,
    app: AppHandle,
) -> Result<(), String> {
    // 获取预设目录
    let presets_dir = crate::core::preset::loader::get_presets_dir(Some(&app))
        .map_err(|e| format!("Failed to get presets directory: {}", e))?;
    
    // 加载预设文件
    let file_path = presets_dir.join(format!("{}.json", preset_id));
    if !file_path.exists() {
        return Err("Preset file not found".to_string());
    }
    
    let mut preset = Preset::load_from_file(&file_path)
        .map_err(|e| format!("Failed to load preset: {}", e))?;
    
    // 查找并更新映射的点击次数
    // 需要规范化按键字符串进行匹配
    let key_str = keys.to_lowercase();
    let normalized_keys: Vec<String> = key_str.split('+').map(|s| s.trim().to_string()).collect();
    let normalized_key_str = {
        let mut sorted = normalized_keys.clone();
        sorted.sort();
        sorted.join("+")
    };
    
    if let Some(mapping) = preset.mappings.iter_mut().find(|m| {
        let m_keys: Vec<String> = m.keys.split('+').map(|s| s.trim().to_lowercase()).collect();
        let mut m_sorted = m_keys.clone();
        m_sorted.sort();
        m_sorted.join("+") == normalized_key_str
    }) {
        mapping.click_count = Some(mapping.click_count.unwrap_or(0) + 1);
        
        // 保存预设
        preset.save_to_file(&file_path)
            .map_err(|e| format!("Failed to save preset: {}", e))?;
    }
    
    Ok(())
}
