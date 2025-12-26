use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Preset {
    pub preset_id: String,
    pub name: String,
    pub app_id: Option<String>,
    pub platform: Option<String>,
    pub mappings: Vec<PresetMapping>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetMapping {
    pub keys: String,
    pub label: String,
    pub action_id: Option<String>,
    pub tags: Option<Vec<String>>,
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
    let mut normalized: Vec<String> = keys.iter().map(|k| k.to_lowercase()).collect();
    normalized.sort();
    normalized.join("+")
}

fn parse_key_string(s: &str) -> Vec<String> {
    s.split('+').map(|k| k.trim().to_string()).collect()
}

pub fn list_presets() -> Result<Vec<Preset>, Box<dyn std::error::Error>> {
    let presets_dir = PathBuf::from("presets");
    if !presets_dir.exists() {
        std::fs::create_dir_all(&presets_dir)?;
        return Ok(vec![]);
    }

    let mut presets = Vec::new();
    for entry in fs::read_dir(&presets_dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("json") {
            if let Ok(preset) = Preset::load_from_file(&path) {
                presets.push(preset);
            }
        }
    }

    Ok(presets)
}

