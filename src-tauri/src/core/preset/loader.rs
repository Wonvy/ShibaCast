use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::Manager;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Preset {
    pub preset_id: String,
    pub name: String,
    pub app_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app_icon: Option<String>, // 应用图标，支持base64或svg代码
    pub exe_path: Option<String>,
    pub platform: Option<String>,
    pub mappings: Vec<PresetMapping>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetMapping {
    pub keys: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,  // 具体描述
    pub action_id: Option<String>,
    pub tags: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub click_count: Option<u64>,  // 点击次数，用于统计和排序
}

impl Preset {
    pub fn load_from_file(path: &Path) -> Result<Self, Box<dyn std::error::Error>> {
        let content = fs::read_to_string(path)?;
        let preset: Preset = serde_json::from_str(&content)?;
        Ok(preset)
    }

    #[allow(dead_code)]
    pub fn save_to_file(&self, path: &Path) -> Result<(), Box<dyn std::error::Error>> {
        let content = serde_json::to_string_pretty(self)?;
        fs::write(path, content)?;
        Ok(())
    }

    pub fn find_mapping(&self, keys: &[String]) -> Option<&PresetMapping> {
        let key_str = normalize_key_string(keys);
        self.mappings.iter().find(|m| {
            normalize_key_string(&parse_key_string(&m.keys)) == key_str
        })
    }
}

fn normalize_key_string(keys: &[String]) -> String {
    let mut normalized: Vec<String> = keys.iter()
        .map(|k| normalize_key_name(k))
        .collect();
    normalized.sort();
    normalized.join("+")
}

fn normalize_key_name(key: &str) -> String {
    let key_lower = key.to_lowercase();
    // 将预设文件中的键名映射到后端返回的键名格式
    match key_lower.as_str() {
        "ctrl" | "control" | "controlleft" | "controlright" => "controlleft".to_string(),
        "alt" | "altleft" | "altright" => "altleft".to_string(),
        "shift" | "shiftleft" | "shiftright" => "shiftleft".to_string(),
        "meta" | "win" | "metaleft" | "metaright" => "metaleft".to_string(),
        "esc" | "escape" => "escape".to_string(),
        "del" | "delete" => "delete".to_string(),
        "backspace" => "backspace".to_string(),
        "enter" => "enter".to_string(),
        "tab" => "tab".to_string(),
        "space" => "space".to_string(),
        "capslock" | "caps" => "capslock".to_string(),
        "arrowup" | "up" => "arrowup".to_string(),
        "arrowdown" | "down" => "arrowdown".to_string(),
        "arrowleft" | "left" => "arrowleft".to_string(),
        "arrowright" | "right" => "arrowright".to_string(),
        // 功能键 F1-F12
        key if key.starts_with("f") && key.len() > 1 => {
            if let Ok(num) = key[1..].parse::<u8>() {
                if num >= 1 && num <= 12 {
                    return format!("f{}", num);
                }
            }
            key_lower
        }
        // 单个字符键（A-Z, 0-9）保持小写
        key if key.len() == 1 => key_lower,
        // 其他键名保持原样（已小写）
        _ => key_lower,
    }
}

fn parse_key_string(s: &str) -> Vec<String> {
    s.split('+').map(|k| k.trim().to_string()).collect()
}

fn has_json_files(dir: &Path) -> bool {
    if let Ok(mut entries) = std::fs::read_dir(dir) {
        entries.any(|entry| {
            if let Ok(entry) = entry {
                let path = entry.path();
                path.extension()
                    .and_then(|ext| ext.to_str())
                    .map(|ext| ext == "json")
                    .unwrap_or(false)
            } else {
                false
            }
        })
    } else {
        false
    }
}

pub fn get_presets_dir(app_handle: Option<&tauri::AppHandle>) -> Result<PathBuf, Box<dyn std::error::Error>> {
    // 首先尝试从当前工作目录查找（开发模式）
    let current_dir = std::env::current_dir().ok();
    if let Some(dir) = &current_dir {
        // 如果当前目录是 src-tauri，优先检查上级目录的 presets
        if dir.ends_with("src-tauri") {
            if let Some(parent) = dir.parent() {
                let parent_presets = parent.join("presets");
                if parent_presets.exists() && has_json_files(&parent_presets) {
                    log::debug!("找到上级预设目录（有文件）: {}", parent_presets.display());
                    return Ok(parent_presets);
                }
            }
        }
        
        // 检查当前目录的 presets 文件夹
        let project_presets = dir.join("presets");
        if project_presets.exists() && has_json_files(&project_presets) {
            log::debug!("找到项目预设目录（有文件）: {}", project_presets.display());
            return Ok(project_presets);
        }
    }
    
    // 如果提供了 AppHandle，尝试从资源目录查找预设（发布模式）
    if let Some(app) = app_handle {
        // 尝试从资源目录查找预设文件
        if let Ok(resource_dir) = app.path().resource_dir() {
            let resource_presets = resource_dir.join("presets");
            if resource_presets.exists() {
                log::debug!("找到资源预设目录: {}", resource_presets.display());
                // 将资源目录的预设复制到应用数据目录
                let app_data_presets = app.path()
                    .app_data_dir()
                    .map_err(|e| format!("Failed to get app data directory: {}", e))?
                    .join("presets");
                
                // 如果应用数据目录的预设目录不存在或为空，从资源目录复制
                let should_copy = !app_data_presets.exists() || 
                   std::fs::read_dir(&app_data_presets)
                       .map(|mut d| d.next().is_none())
                       .unwrap_or(true);
                if should_copy {
                    if resource_presets.exists() {
                        std::fs::create_dir_all(&app_data_presets)?;
                        log::info!("从资源目录复制预设到应用数据目录: {} -> {}", 
                                  resource_presets.display(), app_data_presets.display());
                        copy_dir_all(&resource_presets, &app_data_presets)?;
                    }
                }
                
                // 返回应用数据目录（用户修改的预设保存在这里）
                return Ok(app_data_presets);
            }
        }
        
        // 使用应用数据目录（发布模式）
        let app_data_presets = app.path()
            .app_data_dir()
            .map_err(|e| format!("Failed to get app data directory: {}", e))?
            .join("presets");
        
        log::debug!("使用应用数据预设目录: {}", app_data_presets.display());
        return Ok(app_data_presets);
    }
    
    // 如果项目目录找不到且没有 AppHandle，使用当前目录下的 presets（创建它）
    let fallback_dir = current_dir
        .unwrap_or_else(|| PathBuf::from("."))
        .join("presets");
    
    log::debug!("使用回退预设目录: {}", fallback_dir.display());
    Ok(fallback_dir)
}

fn copy_dir_all(src: &std::path::Path, dst: &std::path::Path) -> Result<(), Box<dyn std::error::Error>> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        if ty.is_dir() {
            copy_dir_all(&entry.path(), &dst.join(entry.file_name()))?;
        } else {
            std::fs::copy(&entry.path(), &dst.join(entry.file_name()))?;
        }
    }
    Ok(())
}

pub fn list_presets(app_handle: Option<&tauri::AppHandle>) -> Result<Vec<Preset>, Box<dyn std::error::Error>> {
    let presets_dir = get_presets_dir(app_handle)?;
    
    // 如果目录不存在，创建它并返回空列表
    if !presets_dir.exists() {
        std::fs::create_dir_all(&presets_dir)?;
        log::info!("创建预设目录: {}", presets_dir.display());
        return Ok(vec![]);
    }

    log::debug!("从目录加载预设: {}", presets_dir.display());
    
    let mut presets = Vec::new();
    for entry in fs::read_dir(&presets_dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("json") {
            match Preset::load_from_file(&path) {
                Ok(preset) => {
                    log::debug!("成功加载预设: {} ({})", preset.name, preset.preset_id);
                    presets.push(preset);
                }
                Err(e) => {
                    log::warn!("加载预设文件失败 {}: {}", path.display(), e);
                }
            }
        }
    }

    log::info!("共加载 {} 个预设", presets.len());
    Ok(presets)
}

