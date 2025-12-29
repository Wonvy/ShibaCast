use crate::platform::mouse_hook::{MouseEvent, MouseHook};
use std::sync::mpsc;

pub struct MacOSMouseHook {
    receiver: mpsc::Receiver<MouseEvent>,
}

impl MacOSMouseHook {
    pub fn new() -> Self {
        let (_sender, receiver) = mpsc::channel();
        Self { receiver }
    }
}

impl MouseHook for MacOSMouseHook {
    fn start(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        // TODO: 使用 CGEventTap API 实现 macOS 鼠标钩子
        Ok(())
    }

    fn stop(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        Ok(())
    }

    fn receiver(&self) -> &mpsc::Receiver<MouseEvent> {
        &self.receiver
    }
}





