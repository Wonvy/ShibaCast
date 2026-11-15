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
        // 按键记录放在用户的数据目录里。以前写的是相对路径 “sessions/…”：安装版从访达或开始菜单启动时，
        // 当前目录是不可写的 “/” 或安装目录，文件建不出来，“开启监听”就直接失败了。
        let sessions_dir = crate::platform::paths::app_data_dir().join("sessions").join(&session_id);
        if let Err(error) = std::fs::create_dir_all(&sessions_dir) { log::warn!("无法创建按键记录文件夹 {}: {error}", sessions_dir.display()); }
        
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

