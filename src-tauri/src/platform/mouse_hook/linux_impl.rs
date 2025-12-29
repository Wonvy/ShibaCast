use crate::platform::mouse_hook::{MouseEvent, MouseHook};
use std::sync::mpsc;

pub struct LinuxMouseHook {
    receiver: mpsc::Receiver<MouseEvent>,
}

impl LinuxMouseHook {
    pub fn new() -> Self {
        let (_sender, receiver) = mpsc::channel();
        Self { receiver }
    }
}

impl MouseHook for LinuxMouseHook {
    fn start(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        // TODO: 使用 X11 或 libinput API 实现 Linux 鼠标钩子
        Ok(())
    }

    fn stop(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        Ok(())
    }

    fn receiver(&self) -> &mpsc::Receiver<MouseEvent> {
        &self.receiver
    }
}





