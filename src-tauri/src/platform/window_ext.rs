use tauri::Window;

#[allow(dead_code)]
pub trait WindowExt {
    fn set_always_on_top(&self, always_on_top: bool) -> Result<(), Box<dyn std::error::Error>>;
    fn set_transparent(&self, transparent: bool) -> Result<(), Box<dyn std::error::Error>>;
    fn set_ignore_cursor_events(&self, ignore: bool) -> Result<(), Box<dyn std::error::Error>>;
}

impl WindowExt for Window {
    fn set_always_on_top(&self, always_on_top: bool) -> Result<(), Box<dyn std::error::Error>> {
        self.set_always_on_top(always_on_top)?;
        Ok(())
    }

    fn set_transparent(&self, _transparent: bool) -> Result<(), Box<dyn std::error::Error>> {
        // Tauri 窗口透明在配置中设置
        Ok(())
    }

    fn set_ignore_cursor_events(&self, ignore: bool) -> Result<(), Box<dyn std::error::Error>> {
        self.set_ignore_cursor_events(ignore)?;
        Ok(())
    }
}

