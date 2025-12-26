use crate::core::timeline::TimelineEvent;
use std::fs::{File, OpenOptions};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};

pub struct TimelineWriter {
    file_path: PathBuf,
    writer: Option<BufWriter<File>>,
    #[allow(dead_code)]
    session_id: String,
}

impl TimelineWriter {
    pub fn new(session_id: String) -> Self {
        let sessions_dir = Path::new("sessions").join(&session_id);
        std::fs::create_dir_all(&sessions_dir).ok();
        
        let file_path = sessions_dir.join("timeline.jsonl");
        
        Self {
            file_path,
            writer: None,
            session_id,
        }
    }

    pub fn start(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        let file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.file_path)?;
        
        self.writer = Some(BufWriter::new(file));
        Ok(())
    }

    pub fn write_event(&mut self, event: &TimelineEvent) -> Result<(), Box<dyn std::error::Error>> {
        if let Some(writer) = &mut self.writer {
            let json = serde_json::to_string(event)?;
            writeln!(writer, "{}", json)?;
            writer.flush()?;
        }
        Ok(())
    }

    pub fn stop(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        if let Some(writer) = &mut self.writer {
            writer.flush()?;
        }
        self.writer = None;
        Ok(())
    }

    #[allow(dead_code)]
    pub fn session_id(&self) -> &str {
        &self.session_id
    }

    #[allow(dead_code)]
    pub fn file_path(&self) -> &Path {
        &self.file_path
    }
}

impl Drop for TimelineWriter {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}

