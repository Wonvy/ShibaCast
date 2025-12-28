use crate::core::preset::loader::Preset;
use crate::core::preset::loader::PresetMapping;

pub struct PresetMatcher {
    presets: Vec<Preset>,
    current_preset: Option<Preset>,
}

impl PresetMatcher {
    pub fn new(presets: Vec<Preset>) -> Self {
        Self {
            presets,
            current_preset: None,
        }
    }

    pub fn set_active_preset(&mut self, preset_id: Option<&str>) {
        self.current_preset = preset_id.and_then(|id| {
            self.presets.iter().find(|p| p.preset_id == id).cloned()
        });
    }

    pub fn match_keys(&self, keys: &[String]) -> Option<&PresetMapping> {
        // 1. 只尝试当前激活程序的预设
        if let Some(mapping) = self.current_preset.as_ref().and_then(|p| p.find_mapping(keys)) {
            return Some(mapping);
        }
        
        // 2. 如果没匹配到，尝试系统默认预设 (preset_id 为 "system-default")
        if let Some(system_preset) = self.presets.iter().find(|p| p.preset_id == "system-default") {
            if let Some(mapping) = system_preset.find_mapping(keys) {
                return Some(mapping);
            }
        }

        // 不再尝试其他无关的启用预设，防止快捷键污染
        None
    }

    pub fn find_preset_by_app_id(&mut self, app_id: &str) -> Option<&Preset> {
        // 从完整路径中提取exe文件名（不区分大小写）
        let current_exe_name = std::path::Path::new(app_id)
            .file_name()
            .and_then(|n| n.to_str())
            .map(|s| s.to_lowercase());
        
        // 查找匹配的预设：匹配exe文件名（不区分大小写）
        let preset = self.presets.iter().find(|p| {
            // 如果预设的exe_path是文件名（不包含路径分隔符），则直接匹配文件名
            if let Some(ref exe_path) = p.exe_path {
                let preset_exe_name = exe_path.to_lowercase();
                // 如果exe_path不包含路径分隔符，说明是纯文件名
                if !preset_exe_name.contains('/') && !preset_exe_name.contains('\\') {
                    if let Some(ref current_name) = &current_exe_name {
                        return preset_exe_name == *current_name;
                    }
                } else {
                    // 如果包含路径分隔符，提取文件名进行匹配
                    let preset_file_name = std::path::Path::new(exe_path)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(|s| s.to_lowercase());
                    if let (Some(ref current), Some(ref preset_name)) = (&current_exe_name, &preset_file_name) {
                        return current == preset_name;
                    }
                }
            }
            // 也支持通过app_id匹配（向后兼容）
            p.app_id.as_ref().map(|id| id.to_lowercase() == app_id.to_lowercase()).unwrap_or(false)
        });
        
        // 如果找到了，设置为当前预设；如果没找到，清空当前预设（这样会回退到系统默认）
        self.current_preset = preset.cloned();
        
        preset
    }
}

