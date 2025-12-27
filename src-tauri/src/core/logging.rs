use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use chrono::Local;
use log::{LevelFilter, Log, Metadata, Record};
use tauri::Manager;

/// 自定义日志记录器，同时输出到控制台和文件
pub struct FileLogger {
    file: Mutex<File>,
    level: LevelFilter,
}

impl FileLogger {
    pub fn new(log_file_path: PathBuf, level: LevelFilter) -> Result<Self, Box<dyn std::error::Error>> {
        // 确保日志目录存在
        if let Some(parent) = log_file_path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        // 打开或创建日志文件（追加模式）
        let file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&log_file_path)?;

        Ok(Self {
            file: Mutex::new(file),
            level,
        })
    }

    fn format_log(&self, record: &Record) -> String {
        let timestamp = Local::now().format("%Y-%m-%d %H:%M:%S%.3f");
        format!(
            "[{}] [{}] {}: {}\n",
            timestamp,
            record.level(),
            record.target(),
            record.args()
        )
    }
}

impl Log for FileLogger {
    fn enabled(&self, metadata: &Metadata) -> bool {
        metadata.level() <= self.level
    }

    fn log(&self, record: &Record) {
        if self.enabled(record.metadata()) {
            let log_message = self.format_log(record);
            
            // 写入文件
            if let Ok(mut file) = self.file.lock() {
                let _ = file.write_all(log_message.as_bytes());
                let _ = file.flush();
            }

            // 同时输出到控制台（仅在 debug 模式下）
            #[cfg(debug_assertions)]
            {
                eprintln!("{}", log_message.trim_end());
            }
        }
    }

    fn flush(&self) {
        if let Ok(mut file) = self.file.lock() {
            let _ = file.flush();
        }
    }
}

/// 初始化日志系统
pub fn init_logger(app_handle: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    // 获取日志目录
    let log_dir = app_handle.path()
        .app_log_dir()
        .map_err(|e| format!("Failed to get app log directory: {}", e))?;
    
    // 确保日志目录存在
    std::fs::create_dir_all(&log_dir)?;

    // 创建日志文件路径（使用日期作为文件名）
    let today = Local::now().format("%Y-%m-%d");
    let log_file = log_dir.join(format!("shibacast_{}.log", today));

    // 确定日志级别
    let log_level = if cfg!(debug_assertions) {
        LevelFilter::Debug
    } else {
        // 从环境变量读取，默认为 Info
        std::env::var("RUST_LOG")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(LevelFilter::Info)
    };

    // 创建日志记录器
    let logger = FileLogger::new(log_file, log_level)?;

    // 设置日志记录器
    log::set_boxed_logger(Box::new(logger))
        .map(|()| log::set_max_level(log_level))
        .map_err(|e| format!("Failed to set logger: {}", e))?;

    log::info!("日志系统已初始化，日志目录: {}", log_dir.display());
    
    Ok(())
}

/// 获取日志文件路径（用于前端显示）
pub fn get_log_file_path(app_handle: &tauri::AppHandle) -> Result<PathBuf, Box<dyn std::error::Error>> {
    let log_dir = app_handle.path()
        .app_log_dir()
        .map_err(|e| format!("Failed to get app log directory: {}", e))?;
    
    let today = Local::now().format("%Y-%m-%d");
    Ok(log_dir.join(format!("shibacast_{}.log", today)))
}

