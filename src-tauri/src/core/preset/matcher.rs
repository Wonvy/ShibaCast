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
        // 查找匹配的预设
        let preset = self.presets.iter().find(|p| {
            p.app_id.as_ref().map(|id| id == app_id).unwrap_or(false) ||
            p.exe_path.as_ref().map(|path| path.to_lowercase() == app_id.to_lowercase()).unwrap_or(false)
        });
        
        // 如果找到了，设置为当前预设；如果没找到，清空当前预设（这样会回退到系统默认）
        self.current_preset = preset.cloned();
        
        preset
    }
}

