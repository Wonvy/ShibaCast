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
        // 先尝试当前预设
        if let Some(mapping) = self.current_preset.as_ref().and_then(|p| p.find_mapping(keys)) {
            return Some(mapping);
        }
        
        // 如果当前预设没有匹配，尝试所有启用的预设
        for preset in &self.presets {
            if let Some(mapping) = preset.find_mapping(keys) {
                return Some(mapping);
            }
        }
        
        None
    }

    pub fn find_preset_by_app_id(&mut self, app_id: &str) -> Option<&Preset> {
        // 查找匹配的预设并设置为当前预设
        let preset = self.presets.iter().find(|p| {
            p.app_id.as_ref().map(|id| id == app_id).unwrap_or(false)
        })?;
        
        // 设置为当前预设
        self.current_preset = Some(preset.clone());
        
        Some(preset)
    }
}

