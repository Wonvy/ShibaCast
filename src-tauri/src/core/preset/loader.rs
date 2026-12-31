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
                // 把随软件附带的内置预设装进应用数据目录（用户修改的预设也保存在那里）
                let app_data_presets = app.path()
                    .app_data_dir()
                    .map_err(|e| format!("Failed to get app data directory: {}", e))?
                    .join("presets");
                match install_builtin_presets(&resource_presets, &app_data_presets) {
                    Ok(0) => {}
                    Ok(count) => log::info!("新装入 {count} 个内置预设: {}", app_data_presets.display()),
                    Err(error) => log::warn!("装入内置预设失败: {error}"),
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

/// 记录“已经装过哪些内置预设”的文件。
const BUILTIN_MARKER: &str = ".builtin-installed.json";

/// 把随软件附带的内置预设装进用户的预设目录，返回这次新装了几个。
///
/// 每个内置预设只装一次：装过的记在标记文件里。这样软件升级带来新的内置预设时会补上，
/// 而用户改过的不会被覆盖，用户删掉的也不会又冒出来。
fn install_builtin_presets(builtin_dir: &Path, user_dir: &Path) -> Result<usize, Box<dyn std::error::Error>> {
    fs::create_dir_all(user_dir)?;
    let marker = user_dir.join(BUILTIN_MARKER);
    let mut installed: Vec<String> = fs::read(&marker).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
    let mut added = 0;
    for entry in fs::read_dir(builtin_dir)? {
        let path = entry?.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("json") { continue; }
        let Some(name) = path.file_name().and_then(|name| name.to_str()).map(str::to_string) else { continue };
        if installed.contains(&name) { continue; }
        let target = user_dir.join(&name);
        // 用户已经有同名的预设（比如旧版本手动放进去的）：保留用户的，只记下“装过了”
        if !target.exists() { fs::copy(&path, &target)?; added += 1; }
        installed.push(name);
    }
    installed.sort();
    fs::write(&marker, serde_json::to_vec_pretty(&installed)?)?;
    Ok(added)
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
    
    let mut presets: Vec<Preset> = Vec::new();
    for entry in fs::read_dir(&presets_dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("json") {
            match Preset::load_from_file(&path) {
                Ok(preset) => {
                    log::debug!("成功加载预设: {} ({})", preset.name, preset.preset_id);
                    if let Some(existing) = presets.iter_mut().find(|p| p.preset_id == preset.preset_id) {
                        if preset.mappings.len() > existing.mappings.len() {
                            *existing = preset;
                        }
                    } else {
                        presets.push(preset);
                    }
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


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_presets_are_installed_once_and_never_overwrite_or_resurrect() {
        let root = std::env::temp_dir().join(format!("shibacast-presets-{}", std::process::id()));
        let (builtin, user) = (root.join("builtin"), root.join("user"));
        fs::create_dir_all(&builtin).unwrap();
        fs::write(builtin.join("a.json"), "builtin-a").unwrap();
        fs::write(builtin.join("b.json"), "builtin-b").unwrap();
        fs::write(builtin.join(".gitkeep"), "").unwrap();
        // 用户已经有一个同名的 a.json：保留用户的
        fs::create_dir_all(&user).unwrap();
        fs::write(user.join("a.json"), "mine").unwrap();
        assert_eq!(install_builtin_presets(&builtin, &user).unwrap(), 1);
        assert_eq!(fs::read_to_string(user.join("a.json")).unwrap(), "mine");
        assert_eq!(fs::read_to_string(user.join("b.json")).unwrap(), "builtin-b");
        assert!(!user.join(".gitkeep").exists());
        // 用户删掉 b、改了 a：再次启动不会恢复也不会覆盖
        fs::remove_file(user.join("b.json")).unwrap();
        assert_eq!(install_builtin_presets(&builtin, &user).unwrap(), 0);
        assert!(!user.join("b.json").exists());
        // 升级后多了一个内置预设：只补上新的
        fs::write(builtin.join("c.json"), "builtin-c").unwrap();
        assert_eq!(install_builtin_presets(&builtin, &user).unwrap(), 1);
        assert!(user.join("c.json").exists() && !user.join("b.json").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn bundled_presets_parse_and_cover_the_common_apps() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("presets");
        let mut ids = Vec::new();
        for entry in fs::read_dir(&dir).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().and_then(|ext| ext.to_str()) != Some("json") { continue; }
            let preset = Preset::load_from_file(&path).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
            assert!(preset.mappings.len() >= 20, "{} 的快捷键太少", preset.preset_id);
            // 每个快捷键都能被查到（键名写法是匹配器认识的）
            for mapping in &preset.mappings {
                let keys = parse_key_string(&mapping.keys);
                assert!(preset.find_mapping(&keys).is_some(), "{}: {}", preset.preset_id, mapping.keys);
            }
            ids.push(preset.preset_id);
        }
        for expected in ["system-default", "photoshop", "illustrator", "powerpoint"] { assert!(ids.iter().any(|id| id == expected), "缺少 {expected}"); }
    }
}
