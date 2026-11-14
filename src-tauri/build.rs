/// macOS：把系统声音采集助手（Swift）编译到 src-tauri/helpers/。
/// 开发运行和打包（tauri.macos.conf.json 的 resources）都从这里取。
fn build_macos_helpers() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") { return; }
    let source = "macos/system-audio/main.swift";
    println!("cargo:rerun-if-changed={source}");
    let arch = match std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() { Ok("aarch64") => "arm64", _ => "x86_64" };
    let output = std::path::Path::new("helpers/shibacast-system-audio");
    if let Err(error) = std::fs::create_dir_all("helpers") { println!("cargo:warning=无法创建 helpers 目录: {error}"); return; }
    let status = std::process::Command::new("swiftc")
        .args(["-O", "-swift-version", "5", "-target", &format!("{arch}-apple-macos13.0"), source, "-o"]).arg(output).status();
    match status {
        Ok(status) if status.success() => {}
        // 没有 Swift 编译器时不中断构建：应用照常可用，只是不能录系统声音
        Ok(status) => println!("cargo:warning=系统声音采集助手编译失败（{status}），将无法录制系统声音"),
        Err(error) => println!("cargo:warning=找不到 swiftc（{error}），将无法录制系统声音"),
    }
}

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
    
    build_macos_helpers();
    tauri_build::build()
}

