//! 磁盘剩余空间：录制前检查，录制中空间快用完时自动停止并保存。

use std::path::Path;

/// 开始录制至少需要的剩余空间。
pub const MIN_FREE_TO_START: u64 = 500 * 1024 * 1024;
/// 录制中剩余空间低于这个值就自动停止，留出收尾（合并音轨、写索引）的余量。
pub const MIN_FREE_WHILE_RECORDING: u64 = 200 * 1024 * 1024;

/// `path` 所在磁盘当前用户可用的字节数。路径还不存在时用最近的已存在的上级目录；查不到时返回 None。
pub fn free_bytes(path: &Path) -> Option<u64> {
    let existing = path.ancestors().find(|candidate| candidate.exists())?;
    free_bytes_at(existing)
}

#[cfg(unix)]
fn free_bytes_at(path: &Path) -> Option<u64> {
    use std::os::unix::ffi::OsStrExt;
    let c_path = std::ffi::CString::new(path.as_os_str().as_bytes()).ok()?;
    let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
    if unsafe { libc::statvfs(c_path.as_ptr(), &mut stat) } != 0 { return None; }
    Some((stat.f_bavail as u64).saturating_mul(stat.f_frsize as u64))
}

#[cfg(windows)]
fn free_bytes_at(path: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    use windows::{core::PCWSTR, Win32::Storage::FileSystem::GetDiskFreeSpaceExW};
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut available = 0u64;
    unsafe { GetDiskFreeSpaceExW(PCWSTR(wide.as_ptr()), Some(&mut available as *mut u64), None, None).ok()?; }
    Some(available)
}

#[cfg(not(any(unix, windows)))]
fn free_bytes_at(_path: &Path) -> Option<u64> { None }

/// 给用户看的容量：`1.5 GB` / `320 MB`。
pub fn format_bytes(bytes: u64) -> String {
    const GB: f64 = 1024.0 * 1024.0 * 1024.0;
    const MB: f64 = 1024.0 * 1024.0;
    if bytes as f64 >= GB { format!("{:.1} GB", bytes as f64 / GB) } else { format!("{:.0} MB", bytes as f64 / MB) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn free_space_is_reported_for_existing_and_not_yet_created_folders() {
        let temp = std::env::temp_dir();
        assert!(free_bytes(&temp).is_some_and(|bytes| bytes > 0));
        assert!(free_bytes(&temp.join("shibacast-not-created").join("deeper")).is_some());
    }

    #[test]
    fn sizes_are_formatted_for_people() {
        assert_eq!(format_bytes(320 * 1024 * 1024), "320 MB");
        assert_eq!(format_bytes(1536 * 1024 * 1024), "1.5 GB");
    }
}
