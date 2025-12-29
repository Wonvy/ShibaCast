fn main() {
    // 在开发模式下，如果 dist 目录不存在，创建一个占位目录
    // 这样可以避免 frontendDist 路径检查错误
    #[cfg(debug_assertions)]
    {
        use std::path::Path;
        let dist_path = Path::new("../dist");
        if !dist_path.exists() {
            if let Err(e) = std::fs::create_dir_all(dist_path) {
                eprintln!("Warning: Failed to create dist directory: {}", e);
            }
        }
    }
    
    tauri_build::build()
}

