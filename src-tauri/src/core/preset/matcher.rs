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
        self.current_preset.as_ref()?.find_mapping(keys)
    }

    pub fn find_preset_by_app_id(&self, app_id: &str) -> Option<&Preset> {
        self.presets.iter().find(|p| {
            p.app_id.as_ref().map(|id| id == app_id).unwrap_or(false)
        })
    }
}

