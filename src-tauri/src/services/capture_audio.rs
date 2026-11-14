//! WASAPI shared-mode capture. Each endpoint is written to its own WAV and kept
//! as a source asset; the recorder muxes independent tracks after video capture.
use std::path::Path;
use std::sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

pub struct AudioRecording {
    running: Arc<AtomicBool>,
    worker: Option<JoinHandle<Result<(), String>>>,
    pub path: String,
    pub label: String,
}

impl AudioRecording {
    pub fn start(path: &Path, loopback: bool, origin: Instant) -> Result<Self, String> {
        let running = Arc::new(AtomicBool::new(true));
        let flag = running.clone();
        let output = path.to_path_buf();
        let (ready_tx, ready_rx) = mpsc::sync_channel(1);
        let worker = thread::spawn(move || capture(&output, loopback, origin, flag, ready_tx));
        let mut recording = Self {
            running, worker: Some(worker), path: path.to_string_lossy().into_owned(),
            label: if loopback { "system" } else { "microphone" }.into(),
        };
        match ready_rx.recv_timeout(Duration::from_secs(5)) {
            Ok(Ok(())) => Ok(recording),
            Ok(Err(error)) => { let _ = recording.stop(); Err(error) }
            Err(error) => { let _ = recording.stop(); Err(format!("音频设备启动失败: {error}")) }
        }
    }

    pub fn stop(&mut self) -> Result<(), String> {
        self.running.store(false, Ordering::SeqCst);
        match self.worker.take() {
            Some(worker) => worker.join().map_err(|_| "音频采集线程异常退出".to_string())?,
            None => Ok(()),
        }
    }
}

impl Drop for AudioRecording {
    fn drop(&mut self) { let _ = self.stop(); }
}

#[cfg(all(test, target_os = "windows"))]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires a real Windows default audio endpoint"]
    fn native_loopback_writes_valid_wav() {
        let folder = std::env::temp_dir().join(format!("shibacast-audio-smoke-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("loopback.wav");
        let mut capture = AudioRecording::start(&path, true, Instant::now()).unwrap();
        thread::sleep(Duration::from_millis(250));
        capture.stop().unwrap();
        let wave = std::fs::read(&path).unwrap();
        assert_eq!(&wave[..4], b"RIFF");
        assert_eq!(&wave[8..12], b"WAVE");
        assert_eq!(u32::from_le_bytes(wave[4..8].try_into().unwrap()) as usize + 8, wave.len());
        let fmt_len = u32::from_le_bytes(wave[16..20].try_into().unwrap()) as usize;
        let data = 20 + fmt_len;
        assert_eq!(&wave[data..data + 4], b"data");
        assert!(wave.len() > data + 8);
        std::fs::remove_file(&path).unwrap();
        std::fs::remove_dir(&folder).unwrap();
    }
}

#[cfg(not(target_os = "windows"))]
fn capture(_: &Path, _: bool, _: Instant, _: Arc<AtomicBool>, ready: mpsc::SyncSender<Result<(), String>>) -> Result<(), String> {
    let error = "独立音频轨录制目前支持 Windows 10/11".to_string();
    let _ = ready.send(Err(error.clone()));
    Err(error)
}

#[cfg(target_os = "windows")]
fn capture(path: &Path, loopback: bool, origin: Instant, running: Arc<AtomicBool>, ready: mpsc::SyncSender<Result<(), String>>) -> Result<(), String> {
    use std::fs::File;
    use std::io::{Seek, SeekFrom, Write};
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::*;
    use windows::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};

    struct ComScope;
    impl Drop for ComScope { fn drop(&mut self) { unsafe { CoUninitialize(); } } }
    let mut started = false;
    let result = (|| -> Result<(), String> { unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).map_err(|e| e.to_string())?;
        let _com = ComScope;
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
        let endpoint = enumerator.GetDefaultAudioEndpoint(if loopback { eRender } else { eCapture }, eConsole).map_err(|e| format!("无法打开默认音频设备: {e}"))?;
        let client: IAudioClient = endpoint.Activate(CLSCTX_ALL, None).map_err(|e| e.to_string())?;
        let format_ptr = client.GetMixFormat().map_err(|e| e.to_string())?;
        let format = *format_ptr;
        let format_bytes = std::slice::from_raw_parts(format_ptr.cast::<u8>(), 18 + format.cbSize as usize).to_vec();
        let initialized = client.Initialize(AUDCLNT_SHAREMODE_SHARED, if loopback { AUDCLNT_STREAMFLAGS_LOOPBACK } else { 0 }, 1_000_000, 0, format_ptr, None);
        CoTaskMemFree(Some(format_ptr.cast()));
        initialized.map_err(|e| format!("无法初始化音频采集: {e}"))?;
        let capture: IAudioCaptureClient = client.GetService().map_err(|e| e.to_string())?;
        let block = format.nBlockAlign as u64;
        let rate = format.nSamplesPerSec as u64;
        if block == 0 || rate == 0 { return Err("音频设备返回无效格式".into()); }
        let mut file = File::create(path).map_err(|e| e.to_string())?;
        let fmt_len = format_bytes.len() as u32;
        let data_offset = 12 + 8 + fmt_len as u64 + 8;
        file.write_all(b"RIFF\0\0\0\0WAVEfmt ").map_err(|e| e.to_string())?;
        file.write_all(&fmt_len.to_le_bytes()).map_err(|e| e.to_string())?;
        file.write_all(&format_bytes).map_err(|e| e.to_string())?;
        file.write_all(b"data\0\0\0\0").map_err(|e| e.to_string())?;
        let mut frequency = 0i64;
        let mut qpc = 0i64;
        QueryPerformanceFrequency(&mut frequency).map_err(|e| e.to_string())?;
        QueryPerformanceCounter(&mut qpc).map_err(|e| e.to_string())?;
        let qpc_origin = qpc as f64 * 10_000_000.0 / frequency as f64 - origin.elapsed().as_secs_f64() * 10_000_000.0;
        client.Start().map_err(|e| e.to_string())?;
        started = true;
        let _ = ready.send(Ok(()));
        let mut written_frames = 0u64;
        let silence = vec![0u8; (rate / 10 * block) as usize];
        let write_silence = |file: &mut File, mut frames: u64| -> Result<(), String> {
            while frames > 0 {
                let count = frames.min(silence.len() as u64 / block);
                file.write_all(&silence[..(count * block) as usize]).map_err(|e| e.to_string())?;
                frames -= count;
            }
            Ok(())
        };
        let capture_result = (|| -> Result<(), String> {
            loop {
                while capture.GetNextPacketSize().map_err(|e| e.to_string())? > 0 {
                    let (mut data, mut frames, mut flags, mut packet_qpc) = (std::ptr::null_mut(), 0, 0, 0u64);
                    capture.GetBuffer(&mut data, &mut frames, &mut flags, None, Some(&mut packet_qpc)).map_err(|e| e.to_string())?;
                    let packet_result = (|| -> Result<(), String> {
                        // Device timestamps preserve silence and align both devices to the video clock.
                        let timestamp_error = flags & AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR.0 as u32 != 0;
                        let target = if timestamp_error { written_frames } else { (((packet_qpc as f64 - qpc_origin).max(0.0) / 10_000_000.0) * rate as f64).round() as u64 };
                        if target > written_frames { write_silence(&mut file, target - written_frames)?; written_frames = target; }
                        let skip = written_frames.saturating_sub(target).min(frames as u64);
                        let count = frames as u64 - skip;
                        if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null() { write_silence(&mut file, count)?; }
                        else { file.write_all(std::slice::from_raw_parts(data.add((skip * block) as usize), (count * block) as usize)).map_err(|e| e.to_string())?; }
                        written_frames += count;
                        Ok(())
                    })();
                    capture.ReleaseBuffer(frames).map_err(|e| e.to_string())?;
                    packet_result?;
                }
                if !running.load(Ordering::SeqCst) { break; }
                // Loopback can stop delivering packets during silence. Retain wall-clock silence.
                let elapsed = origin.elapsed().as_secs_f64();
                let safe_frames = ((elapsed - 0.2).max(0.0) * rate as f64) as u64;
                if safe_frames > written_frames { write_silence(&mut file, safe_frames - written_frames)?; written_frames = safe_frames; }
                if written_frames * block > u32::MAX as u64 - data_offset { return Err("音频源超过 WAV 的 4GB 上限，请分段录制".into()); }
                thread::sleep(Duration::from_millis(5));
            }
            let end = (origin.elapsed().as_secs_f64() * rate as f64) as u64;
            if end > written_frames { write_silence(&mut file, end - written_frames)?; written_frames = end; }
            Ok(())
        })();
        let _ = client.Stop();
        let bytes = written_frames * block;
        file.seek(SeekFrom::Start(4)).map_err(|e| e.to_string())?;
        file.write_all(&((data_offset + bytes - 8) as u32).to_le_bytes()).map_err(|e| e.to_string())?;
        file.seek(SeekFrom::Start(data_offset - 4)).map_err(|e| e.to_string())?;
        file.write_all(&(bytes as u32).to_le_bytes()).map_err(|e| e.to_string())?;
        file.flush().map_err(|e| e.to_string())?;
        capture_result
    }})();
    if !started { let _ = ready.send(result.clone()); }
    result
}
