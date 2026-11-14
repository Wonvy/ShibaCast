//! 后端返回给界面的文字（主要是报错）的语言。
//!
//! 界面启动和切换语言时调用 `set_backend_language`。后端只内置中文和英文：
//! 界面是中文时用中文，其它语言（包括用户导入的自定义语言）一律用英文。

use std::sync::atomic::{AtomicBool, Ordering};

static ENGLISH: AtomicBool = AtomicBool::new(false);

pub fn is_english() -> bool {
    ENGLISH.load(Ordering::Relaxed)
}

pub fn set_language(code: &str) {
    ENGLISH.store(!code.to_ascii_lowercase().starts_with("zh"), Ordering::Relaxed);
}

/// 按当前语言生成一条文字：`tr!("中文 {变量}", "English {variable}")`。
/// 两个字符串使用相同的占位符，写法与 `format!` 相同。
#[macro_export]
macro_rules! tr {
    ($zh:literal, $en:literal $(, $arg:expr)* $(,)?) => {
        if $crate::core::i18n::is_english() { format!($en $(, $arg)*) } else { format!($zh $(, $arg)*) }
    };
}

#[tauri::command]
pub fn set_backend_language(code: String) {
    set_language(&code);
}

#[cfg(test)]
mod tests {
    #[test]
    fn tr_formats_in_the_default_language_with_arguments() {
        // 测试进程里不切换语言（全局状态会影响其它测试），只验证默认的中文和参数替换。
        let name = "ffmpeg";
        assert_eq!(crate::tr!("未找到 {name}", "{name} not found"), "未找到 ffmpeg");
        assert_eq!(crate::tr!("第 {} 项", "Item {}", 3), "第 3 项");
        assert_eq!(crate::tr!("没有参数", "No arguments"), "没有参数");
    }
}
