use crate::core::timeline::TimelineEvent;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportOptions {
    pub session_id: String,
    pub format: ExportFormat,
    pub subtitle_duration_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum ExportFormat {
    SRT,
    ASS,
}

pub struct ExportService;

impl ExportService {
    pub fn export_srt(
        &self,
        options: ExportOptions,
    ) -> Result<PathBuf, Box<dyn std::error::Error>> {
        let timeline_path = PathBuf::from("sessions")
            .join(&options.session_id)
            .join("timeline.jsonl");

        if !timeline_path.exists() {
            return Err(format!("Timeline file not found: {:?}", timeline_path).into());
        }

        let file = File::open(&timeline_path)?;
        let reader = BufReader::new(file);

        let mut events: Vec<TimelineEvent> = Vec::new();
        for line in reader.lines() {
            let line = line?;
            if let Ok(event) = serde_json::from_str::<TimelineEvent>(&line) {
                events.push(event);
            }
        }

        // 生成 SRT
        let output_dir = PathBuf::from("exports").join(&options.session_id);
        std::fs::create_dir_all(&output_dir)?;
        let output_path = output_dir.join("subtitles.srt");

        let mut output_file = File::create(&output_path)?;
        let duration_sec = options.subtitle_duration_ms as f64 / 1000.0;

        let mut subtitle_index = 1;
        for event in events {
            if let TimelineEvent::Chord { t, keys, label, .. } = event {
                let start_time = format_timestamp(t);
                let end_time = format_timestamp(t + duration_sec);
                
                let text = if let Some(label) = label {
                    format!("{} — {}", keys.join("+"), label)
                } else {
                    keys.join("+")
                };

                writeln!(output_file, "{}", subtitle_index)?;
                writeln!(output_file, "{} --> {}", start_time, end_time)?;
                writeln!(output_file, "{}", text)?;
                writeln!(output_file)?;
                
                subtitle_index += 1;
            }
        }

        Ok(output_path)
    }
}

fn format_timestamp(seconds: f64) -> String {
    let total_ms = (seconds * 1000.0) as u64;
    let hours = total_ms / 3600000;
    let minutes = (total_ms % 3600000) / 60000;
    let secs = (total_ms % 60000) / 1000;
    let millis = total_ms % 1000;
    
    format!("{:02}:{:02}:{:02},{:03}", hours, minutes, secs, millis)
}

