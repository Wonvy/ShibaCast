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
    // 只有 Windows（WASAPI）使用；macOS 走下面的 start_microphone。
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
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
            Err(error) => { let _ = recording.stop(); Err(crate::tr!("音频设备启动失败: {error}", "Could not start the audio device: {error}")) }
        }
    }

    pub fn stop(&mut self) -> Result<(), String> {
        self.running.store(false, Ordering::SeqCst);
        match self.worker.take() {
            Some(worker) => worker.join().map_err(|_| crate::tr!("音频采集线程异常退出", "The audio capture thread stopped unexpectedly").to_string())?,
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
#[allow(dead_code)]
fn capture(_: &Path, _: bool, _: Instant, _: Arc<AtomicBool>, ready: mpsc::SyncSender<Result<(), String>>) -> Result<(), String> {
    let error = crate::tr!("系统声音采集目前只支持 Windows 10/11", "System audio capture is currently supported only on Windows 10/11").to_string();
    let _ = ready.send(Err(error.clone()));
    Err(error)
}

// ---------- macOS：通过 FFmpeg avfoundation 录制麦克风 ----------
//
// 与 Windows 实现保持同一约定：最终 WAV 的第 0 秒对应录制的 `origin` 时刻，
// 这样合并音轨时用同一个首帧偏移就能和画面对齐。

#[cfg(target_os = "macos")]
impl AudioRecording {
    /// 录制系统默认麦克风。
    pub fn start_microphone(ffmpeg: &Path, path: &Path, origin: Instant) -> Result<Self, String> {
        Self::start_ffmpeg_input(ffmpeg, None, path, origin, vec!["-f".into(), "avfoundation".into(), "-i".into(), ":default".into()], "microphone")
    }

    /// 录制系统正在播放的声音。由随应用附带的助手程序（ScreenCaptureKit）采集，FFmpeg 只负责最后的对齐。
    pub fn start_system(helper: &Path, ffmpeg: &Path, path: &Path, origin: Instant) -> Result<Self, String> {
        Self::start_ffmpeg_input(ffmpeg, Some(helper), path, origin, vec![], "system")
    }

    /// `helper` 为 None 时用 FFmpeg 按 `input` 采集；否则用助手程序采集（忽略 `input`）。
    fn start_ffmpeg_input(ffmpeg: &Path, helper: Option<&Path>, path: &Path, origin: Instant, input: Vec<String>, label: &str) -> Result<Self, String> {
        let running = Arc::new(AtomicBool::new(true));
        let flag = running.clone();
        let (ffmpeg, output, helper) = (ffmpeg.to_path_buf(), path.to_path_buf(), helper.map(Path::to_path_buf));
        let (ready_tx, ready_rx) = mpsc::sync_channel(1);
        let worker = thread::spawn(move || capture_with_ffmpeg(&ffmpeg, helper.as_deref(), &output, input, origin, flag, ready_tx));
        let mut recording = Self { running, worker: Some(worker), path: path.to_string_lossy().into_owned(), label: label.into() };
        // 首次使用时系统会弹出麦克风授权提示，等待时间放宽一些。
        match ready_rx.recv_timeout(Duration::from_secs(15)) {
            Ok(Ok(())) => Ok(recording),
            Ok(Err(error)) => { let _ = recording.stop(); Err(error) }
            Err(_) => { let _ = recording.stop(); Err(crate::tr!("麦克风启动超时：请确认已在“系统设置 > 隐私与安全性 > 麦克风”中允许 ShibaCast", "The microphone timed out while starting: make sure ShibaCast is allowed in System Settings > Privacy & Security > Microphone").into()) }
        }
    }
}

#[cfg(target_os = "macos")]
fn capture_with_ffmpeg(ffmpeg: &Path, helper: Option<&Path>, output: &Path, input: Vec<String>, origin: Instant, running: Arc<AtomicBool>, ready: mpsc::SyncSender<Result<(), String>>) -> Result<(), String> {
    use std::io::{BufRead, BufReader, Write};
    use std::process::{Command, Stdio};

    let fail = |message: String| { let _ = ready.send(Err(message.clone())); Err(message) };
    let raw = output.with_extension("raw.wav");
    // origin 时刻对应的主机时钟读数，用来换算采集起点相对 origin 的偏移。
    let origin_host = crate::platform::macos::host_clock_seconds() - origin.elapsed().as_secs_f64();
    let spawned_at = origin.elapsed();
    let mut command = match helper {
        // 助手程序：参数只有输出文件，同样用标准输入的 q 结束
        Some(helper) => { let mut command = Command::new(helper); command.arg(&raw); command }
        None => { let mut command = Command::new(ffmpeg); command.args(["-y", "-hide_banner", "-loglevel", "info"]).args(&input).args(["-vn", "-c:a", "pcm_s16le", "-ar", "48000"]).arg(&raw); command }
    };
    let mut child = match command.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn() {
        Ok(child) => child,
        Err(error) => return fail(crate::tr!("无法启动 FFmpeg 录制麦克风: {error}", "Could not start FFmpeg to record the microphone: {error}")),
    };
    let stderr = child.stderr.take().ok_or(crate::tr!("FFmpeg 错误输出不可用", "FFmpeg error output is unavailable"))?;
    let (start_tx, start_rx) = mpsc::channel::<f64>();
    let log = thread::spawn(move || {
        let mut text = String::new();
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if let Some(start) = input_start_seconds(&line) { let _ = start_tx.send(start); }
            if text.len() < 4000 { text.push_str(&line); text.push('\n'); }
        }
        text
    });
    // 等到 FFmpeg 打开设备（打印输入信息）才算就绪；进程提前退出说明设备不可用。
    let deadline = Instant::now() + Duration::from_secs(14);
    let start = loop {
        if let Ok(start) = start_rx.recv_timeout(Duration::from_millis(50)) { break start; }
        if child.try_wait().map_err(|e| e.to_string())?.is_some() {
            let detail = log.join().unwrap_or_default();
            if helper.is_some() {
                return fail(crate::tr!("无法采集系统声音：需要 macOS 13 或更高版本，并在“系统设置 > 隐私与安全性 > 屏幕录制”中允许 ShibaCast。\n{detail}", "Could not capture system audio: it needs macOS 13 or later, and ShibaCast must be allowed in System Settings > Privacy & Security > Screen Recording.\n{detail}"));
            }
            return fail(crate::tr!("无法打开麦克风：未检测到可用的音频输入设备，或没有麦克风权限。请把音频源改为“静音”，或在“系统设置 > 隐私与安全性 > 麦克风”中允许 ShibaCast。\n{detail}", "Could not open the microphone: no audio input device was found, or microphone permission is missing. Set the audio source to “None” (静音), or allow ShibaCast in System Settings > Privacy & Security > Microphone.\n{detail}"));
        }
        if Instant::now() > deadline || !running.load(Ordering::SeqCst) {
            let _ = child.kill(); let _ = child.wait();
            return fail(crate::tr!("麦克风启动超时", "The microphone timed out while starting").into());
        }
    };
    // 采集起点相对 origin 的偏移；时间戳不是主机时钟（或明显不合理）时退回到进程启动时刻。
    let offset = start - origin_host;
    let offset = if (0.0..=60.0).contains(&offset) { offset } else { spawned_at.as_secs_f64() };
    let _ = ready.send(Ok(()));

    while running.load(Ordering::SeqCst) {
        if child.try_wait().map_err(|e| e.to_string())?.is_some() { break; }
        thread::sleep(Duration::from_millis(20));
    }
    if let Some(mut stdin) = child.stdin.take() { let _ = stdin.write_all(b"q\n"); let _ = stdin.flush(); }
    let deadline = Instant::now() + Duration::from_secs(8);
    loop {
        if child.try_wait().map_err(|e| e.to_string())?.is_some() { break; }
        if Instant::now() > deadline { let _ = child.kill(); let _ = child.wait(); break; }
        thread::sleep(Duration::from_millis(20));
    }
    let _ = log.join();
    if !raw.is_file() { return Err(crate::tr!("麦克风没有录到音频数据", "The microphone recorded no audio data").into()); }

    // 在开头补上 [origin, 采集起点) 的静音，使 WAV 的时间轴从 origin 开始。
    let delay_ms = (offset * 1000.0).round() as u64;
    let padded = Command::new(ffmpeg).args(["-y", "-loglevel", "error", "-i"]).arg(&raw)
        .args(["-af", &format!("adelay={delay_ms}:all=1"), "-c:a", "pcm_s16le"]).arg(output)
        .output().map_err(|e| crate::tr!("麦克风音轨对齐失败: {e}", "Could not align the microphone track: {e}"))?;
    if !padded.status.success() {
        return Err(crate::tr!("麦克风音轨对齐失败，原始录音已保留在 {}: {}", "Could not align the microphone track. The original recording was kept at {}: {}", raw.display(), String::from_utf8_lossy(&padded.stderr)));
    }
    let _ = std::fs::remove_file(&raw);
    Ok(())
}

/// 解析 FFmpeg 输入信息行 “Duration: N/A, start: 104337.282167, bitrate: …” 里的起始时间。
#[cfg(any(target_os = "macos", test))]
fn input_start_seconds(line: &str) -> Option<f64> {
    if !line.contains("Duration:") { return None; }
    let value = line.split("start:").nth(1)?.split(',').next()?.trim().parse::<f64>().ok()?;
    value.is_finite().then_some(value)
}

#[cfg(test)]
mod start_tests {
    use super::*;

    #[test]
    fn parses_input_start_timestamp() {
        assert_eq!(input_start_seconds("  Duration: N/A, start: 104337.282167, bitrate: 1536 kb/s"), Some(104337.282167));
        assert_eq!(input_start_seconds("  Duration: N/A, start: 0.000000, bitrate: 705 kb/s"), Some(0.0));
        assert_eq!(input_start_seconds("size=      94KiB time=00:00:00.50"), None);
    }

    /// 用 FFmpeg 的合成音源代替真实麦克风，验证“录制 → 停止 → 补静音对齐”的完整流程。
    #[test]
    #[cfg(target_os = "macos")]
    #[ignore = "requires ffmpeg/bin in the project"]
    fn macos_ffmpeg_audio_track_is_padded_to_recording_origin() {
        let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
        let ffmpeg = root.join("ffmpeg/bin/ffmpeg");
        let folder = std::env::temp_dir().join(format!("shibacast-audio-smoke-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("capture.mp4.microphone.wav");
        let origin = Instant::now();
        thread::sleep(Duration::from_millis(300));
        // 关闭 -re 默认的 0.5 秒初始突发，让合成音源像真实设备一样按实时速度出数据。
        let input = ["-re", "-readrate_initial_burst", "0.001", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000"].map(String::from).to_vec();
        let mut capture = AudioRecording::start_ffmpeg_input(&ffmpeg, None, &path, origin, input, "microphone").unwrap();
        thread::sleep(Duration::from_millis(1000));
        capture.stop().unwrap();
        let elapsed = origin.elapsed().as_secs_f64();
        let wave = std::fs::read(&path).unwrap();
        assert_eq!(&wave[..4], b"RIFF");
        // 48 kHz、16 位、单声道：时长 = 数据字节数 / 96000。应覆盖从 origin 到停止的整段时间。
        let seconds = (wave.len() - 78) as f64 / 96000.0;
        println!("wav covers {seconds:.3}s of {elapsed:.3}s since origin");
        assert!(seconds > 1.1 && seconds < elapsed + 0.3, "{seconds} vs {elapsed}");
        // 开头是补上的静音。
        assert!(wave[200..2000].iter().all(|b| *b == 0));
        assert!(!folder.join("capture.mp4.microphone.raw.wav").exists());
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    #[cfg(target_os = "macos")]
    #[ignore = "requires ffmpeg/bin in the project"]
    fn macos_missing_audio_device_fails_with_guidance() {
        let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
        let path = std::env::temp_dir().join(format!("shibacast-audio-missing-{}.wav", std::process::id()));
        let input = ["-f", "avfoundation", "-i", ":shibacast-no-such-device"].map(String::from).to_vec();
        let error = AudioRecording::start_ffmpeg_input(&root.join("ffmpeg/bin/ffmpeg"), None, &path, Instant::now(), input, "microphone").err().unwrap();
        assert!(error.contains("静音"), "{error}");
    }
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
        let endpoint = enumerator.GetDefaultAudioEndpoint(if loopback { eRender } else { eCapture }, eConsole).map_err(|e| crate::tr!("无法打开默认音频设备: {e}", "Could not open the default audio device: {e}"))?;
        let client: IAudioClient = endpoint.Activate(CLSCTX_ALL, None).map_err(|e| e.to_string())?;
        let format_ptr = client.GetMixFormat().map_err(|e| e.to_string())?;
        let format = *format_ptr;
        let format_bytes = std::slice::from_raw_parts(format_ptr.cast::<u8>(), 18 + format.cbSize as usize).to_vec();
        let initialized = client.Initialize(AUDCLNT_SHAREMODE_SHARED, if loopback { AUDCLNT_STREAMFLAGS_LOOPBACK } else { 0 }, 1_000_000, 0, format_ptr, None);
        CoTaskMemFree(Some(format_ptr.cast()));
        initialized.map_err(|e| crate::tr!("无法初始化音频采集: {e}", "Could not initialise audio capture: {e}"))?;
        let capture: IAudioCaptureClient = client.GetService().map_err(|e| e.to_string())?;
        let block = format.nBlockAlign as u64;
        let rate = format.nSamplesPerSec as u64;
        if block == 0 || rate == 0 { return Err(crate::tr!("音频设备返回无效格式", "The audio device returned an invalid format").into()); }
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
                if written_frames * block > u32::MAX as u64 - data_offset { return Err(crate::tr!("音频源超过 WAV 的 4GB 上限，请分段录制", "The audio exceeds the 4 GB WAV limit. Record in shorter segments").into()); }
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
