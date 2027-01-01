//! Non-destructive editor persistence and a frame-accurate MP4 encoder.
//! The frontend uses the same canvas renderer for preview and exported frames.
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, State};

const MAX_JSON_BYTES: u64 = 128 * 1024 * 1024;
static EXPORT_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Default)]
pub struct EditorExportState {
    jobs: Mutex<HashMap<String, Arc<ExportJob>>>,
}

struct FrameWriter {
    stdin: Option<ChildStdin>,
    next_frame: u32,
}

struct ExportJob {
    child: Mutex<Child>,
    writer: Mutex<FrameWriter>,
    cancelled: AtomicBool,
    finishing: AtomicBool,
    frame_bytes: usize,
    frame_count: u32,
    output: PathBuf,
    temporary: PathBuf,
    log_path: PathBuf,
    sfx_temp: Option<PathBuf>,
    /// 导出 GIF 时：编码器先生成临时 MP4，结束时再用这个 ffmpeg 转成 GIF。
    gif_ffmpeg: Option<PathBuf>,
}

impl Drop for ExportJob {
    fn drop(&mut self) {
        if let Ok(child) = self.child.get_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let _ = fs::remove_file(&self.temporary);
        let _ = fs::remove_file(&self.log_path);
        if let Some(sfx) = &self.sfx_temp {
            let _ = fs::remove_file(sfx);
        }
        if self.gif_ffmpeg.is_some() { for extension in ["palette.png", "gif"] { let _ = fs::remove_file(self.temporary.with_extension(extension)); } }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorSource {
    video_path: String,
    width: u32,
    height: u32,
    duration: f64,
    fps: f64,
    cursor_baked: bool,
    mouse_events: Vec<Value>,
    keyboard_events: Vec<Value>,
    capture: Option<Value>,
    audio_tracks: usize,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    source_path: String,
    output_path: String,
    width: u32,
    height: u32,
    fps: u32,
    frame_count: u32,
    #[serde(default = "separate_audio")]
    audio_mode: String,
    /// 导出只保留源视频里的这些时间段（秒，按先后顺序、互不重叠）；画面帧就是按这些段渲染的，音轨要取同样的段。
    /// 空表示保留整段。
    #[serde(default)]
    audio_segments: Vec<[f64; 2]>,
    /// 带区间倍速的分段源视频时间 [start, end, speed]；非空时按段截取并通过 atempo 同步变速。
    #[serde(default)]
    audio_timed_segments: Vec<[f64; 3]>,
    /// 各音轨的音量（按音轨序号）：1 为原始音量，0 为静音；没有列出的音轨按 1 处理。
    #[serde(default)]
    audio_volumes: Vec<f64>,
    /// 背景音乐：铺在整个成片上（不跟着画面一起被剪），和录屏的声音混成一条音轨。
    #[serde(default)]
    music: Option<ExportMusic>,
    /// 声音片段（配音、提示音等）：各自从成片的某一刻开始放，和其它声音混成一条音轨。
    #[serde(default)]
    sounds: Vec<ExportSound>,
    /// 自动合成的键鼠与运镜音效（16-bit PCM WAV Base64）。
    #[serde(default)]
    sfx_wav_base64: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportMusic {
    path: String,
    /// 1 为原始音量
    volume: f64,
    /// 从音乐文件的第几秒开始放
    #[serde(default)]
    offset: f64,
    #[serde(default)]
    fade_in: f64,
    #[serde(default)]
    fade_out: f64,
    /// 音乐比成片短时是否循环
    #[serde(default, rename = "loop")]
    repeat: bool,
    /// 音乐在成片里一共放多长（秒）
    duration: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSound {
    path: String,
    /// 在成片的第几秒开始放
    at: f64,
    /// 从声音文件的第几秒放起
    #[serde(default)]
    offset: f64,
    /// 放多长（秒）
    duration: f64,
    volume: f64,
    #[serde(default)]
    fade_in: f64,
    #[serde(default)]
    fade_out: f64,
}

/// 一段声音的处理步骤：截到要放的长度、调音量、淡入淡出。
fn clip_steps(length: f64, volume: f64, fade_in: f64, fade_out: f64) -> Vec<String> {
    let mut steps = vec![format!("atrim=0:{length:.6}"), "asetpts=N/SR/TB".to_string()];
    if (volume - 1.0).abs() > 1e-6 { steps.push(format!("volume={:.3}", volume.clamp(0.0, 4.0))); }
    let fade_in = fade_in.clamp(0.0, length);
    if fade_in > 0.0 { steps.push(format!("afade=t=in:st=0:d={fade_in:.3}")); }
    let fade_out = fade_out.clamp(0.0, length);
    if fade_out > 0.0 { steps.push(format!("afade=t=out:st={:.3}:d={fade_out:.3}", length - fade_out)); }
    steps
}

/// 背景音乐在滤镜图里的那一段：截到要放的长度、调音量、淡入淡出，输出到 [music]。`input` 是它是第几个输入文件。
fn music_chain(input: usize, music: &ExportMusic) -> String {
    let length = music.duration.max(0.05);
    format!("[{input}:a:0]{}[music]", clip_steps(length, music.volume, music.fade_in, music.fade_out).join(","))
}

/// 有背景音乐时：录屏的各条音轨先混成一条，再和音乐混在一起（各自保持设定的音量，不再自动压低）。
fn audio_plan_with_music(tracks: usize, segments: &[[f64; 2]], volumes: &[f64], music_input: usize, music: &ExportMusic) -> AudioPlan {
    let chain = music_chain(music_input, music);
    let base = if tracks == 0 { AudioPlan { filter: None, maps: vec![] } } else { audio_plan("mix", tracks, segments, volumes) };
    // 录屏没有声音（或全部静音）：只有音乐
    if base.maps.is_empty() { return AudioPlan { filter: Some(chain), maps: vec!["[music]".into()] }; }
    let (prefix, voice) = match &base.filter {
        Some(filter) => (format!("{filter};"), base.maps[0].clone()),
        None => (String::new(), "[1:a:0]".to_string()),
    };
    AudioPlan {
        filter: Some(format!("{prefix}{chain};{voice}[music]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[final]")),
        maps: vec!["[final]".into()],
    }
}

/// 导出时音轨怎么处理：可选的滤镜图，加上要映射到输出文件的音频流。
#[derive(Debug, PartialEq)]
struct AudioPlan { filter: Option<String>, maps: Vec<String> }

/// 没有裁剪也没有调音量时，沿用最简单的映射；否则每条音轨先按保留的时间段截取、调音量，再混音或分别输出。
fn audio_plan(mode: &str, tracks: usize, segments: &[[f64; 2]], volumes: &[f64]) -> AudioPlan {
    let volume = |index: usize| volumes.get(index).copied().filter(|v| v.is_finite()).unwrap_or(1.0).clamp(0.0, 4.0);
    let adjusted = !segments.is_empty() || volumes.iter().any(|v| (*v - 1.0).abs() > 1e-6);
    if !adjusted {
        return if mode == "mix" && tracks > 1 {
            let inputs: String = (0..tracks).map(|index| format!("[1:a:{index}]")).collect();
            AudioPlan { filter: Some(format!("{inputs}amix=inputs={tracks}:duration=longest:dropout_transition=0[aout]")), maps: vec!["[aout]".into()] }
        } else {
            AudioPlan { filter: None, maps: vec!["1:a?".into()] }
        };
    }
    // 静音的音轨直接不输出
    let active: Vec<usize> = (0..tracks).filter(|index| volume(*index) > 0.0).collect();
    if active.is_empty() { return AudioPlan { filter: None, maps: vec![] }; }
    let select = if segments.is_empty() { None } else {
        let ranges: Vec<String> = segments.iter().map(|[start, end]| format!("between(t,{start:.6},{end:.6})")).collect();
        // 截取后把时间戳重新排成连续的
        Some(format!("aselect='{}',asetpts=N/SR/TB", ranges.join("+")))
    };
    let mut chains: Vec<String> = active.iter().map(|index| {
        let mut steps: Vec<String> = select.iter().cloned().collect();
        if (volume(*index) - 1.0).abs() > 1e-6 { steps.push(format!("volume={:.3}", volume(*index))); }
        if steps.is_empty() { steps.push("anull".into()); }
        format!("[1:a:{index}]{}[a{index}]", steps.join(","))
    }).collect();
    if mode == "mix" && active.len() > 1 {
        let inputs: String = active.iter().map(|index| format!("[a{index}]")).collect();
        chains.push(format!("{inputs}amix=inputs={}:duration=longest:dropout_transition=0[aout]", active.len()));
        AudioPlan { filter: Some(chains.join(";")), maps: vec!["[aout]".into()] }
    } else {
        AudioPlan { filter: Some(chains.join(";")), maps: active.iter().map(|index| format!("[a{index}]")).collect() }
    }
}

/// FFmpeg `atempo` 单级仅接受 [0.5, 2.0]，超范围倍速自动拆为多级串联。
fn atempo_steps(speed: f64) -> Vec<String> {
    let mut s = speed.clamp(0.25, 16.0);
    let mut out = Vec::new();
    while s > 2.0 + 1e-6 {
        out.push("atempo=2.000".to_string());
        s /= 2.0;
    }
    while s < 0.5 - 1e-6 {
        out.push("atempo=0.500".to_string());
        s /= 0.5;
    }
    if (s - 1.0).abs() > 1e-4 {
        out.push(format!("atempo={s:.3}"));
    }
    out
}

/// 含有区间倍速（SpeedClip）时，对每条活动音轨按分段 `atrim` + `atempo` 变速后再拼接（`concat`）。
fn audio_plan_timed(mode: &str, tracks: usize, timed: &[[f64; 3]], volumes: &[f64]) -> AudioPlan {
    let volume = |index: usize| volumes.get(index).copied().filter(|v| v.is_finite()).unwrap_or(1.0).clamp(0.0, 4.0);
    let active: Vec<usize> = (0..tracks).filter(|index| volume(*index) > 0.0).collect();
    if active.is_empty() || timed.is_empty() {
        return AudioPlan { filter: None, maps: vec![] };
    }
    let mut chains: Vec<String> = Vec::new();
    for &track in &active {
        let mut part_labels: Vec<String> = Vec::new();
        for (p_idx, &[start, end, speed]) in timed.iter().enumerate() {
            if end <= start + 1e-6 {
                continue;
            }
            let mut steps = vec![format!("atrim={start:.6}:{end:.6}"), "asetpts=N/SR/TB".to_string()];
            steps.extend(atempo_steps(speed));
            if (volume(track) - 1.0).abs() > 1e-6 {
                steps.push(format!("volume={:.3}", volume(track)));
            }
            let label = format!("[at{track}_{p_idx}]");
            chains.push(format!("[1:a:{track}]{}{label}", steps.join(",")));
            part_labels.push(label);
        }
        if part_labels.is_empty() {
            continue;
        }
        if part_labels.len() == 1 {
            chains.push(format!("{}anull[a{track}]", part_labels[0]));
        } else {
            chains.push(format!(
                "{}concat=n={}:v=0:a=1[a{track}]",
                part_labels.join(""),
                part_labels.len()
            ));
        }
    }
    if mode == "mix" && active.len() > 1 {
        let inputs: String = active.iter().map(|index| format!("[a{index}]")).collect();
        chains.push(format!("{inputs}amix=inputs={}:duration=longest:dropout_transition=0[aout]", active.len()));
        AudioPlan { filter: Some(chains.join(";")), maps: vec!["[aout]".into()] }
    } else {
        AudioPlan { filter: Some(chains.join(";")), maps: active.iter().map(|index| format!("[a{index}]")).collect() }
    }
}

/// 在现有音轨计划（原声 / 背景音乐）之上叠加自动音效输入流 `[sfx_input:a:0]`。
fn mix_sfx_into_plan(base: AudioPlan, sfx_input: usize, total_duration: f64) -> AudioPlan {
    let sfx_chain = format!(
        "[{sfx_input}:a:0]atrim=0:{:.6},asetpts=N/SR/TB[sfx]",
        total_duration.max(0.05)
    );
    if base.maps.is_empty() {
        return AudioPlan { filter: Some(sfx_chain), maps: vec!["[sfx]".into()] };
    }
    // 若原先有多条独立音轨或单条未经过滤镜的原声，先汇成单条基准流再与 [sfx] 混合
    if base.maps.len() == 1 {
        let map0 = &base.maps[0];
        if map0 == "1:a?" || map0 == "1:a:0" {
            return AudioPlan {
                filter: Some(format!(
                    "{sfx_chain};[1:a:0][sfx]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[final_sfx]"
                )),
                maps: vec!["[final_sfx]".into()],
            };
        }
        let prefix = base.filter.map(|f| format!("{f};")).unwrap_or_default();
        return AudioPlan {
            filter: Some(format!(
                "{prefix}{sfx_chain};{map0}[sfx]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[final_sfx]"
            )),
            maps: vec!["[final_sfx]".into()],
        };
    }
    let prefix = base.filter.map(|f| format!("{f};")).unwrap_or_default();
    let all_inputs = format!("{}[sfx]", base.maps.join(""));
    let count = base.maps.len() + 1;
    AudioPlan {
        filter: Some(format!(
            "{prefix}{sfx_chain};{all_inputs}amix=inputs={count}:duration=longest:dropout_transition=0:normalize=0[final_sfx]"
        )),
        maps: vec!["[final_sfx]".into()],
    }
}

/// 把声音片段叠加到已有的声音上。`first_input` 是第一个声音片段的输入序号，后面的依次加一。
fn mix_sounds_into_plan(base: AudioPlan, first_input: usize, sounds: &[&ExportSound]) -> AudioPlan {
    if sounds.is_empty() { return base; }
    let mut parts: Vec<String> = base.filter.into_iter().collect();
    // 没有经过滤镜的原声写成映射（1:a?），放进滤镜图时要用带方括号的写法
    let mut inputs: Vec<String> = base.maps.into_iter().map(|map| if map.starts_with('[') { map } else { "[1:a:0]".to_string() }).collect();
    for (index, sound) in sounds.iter().enumerate() {
        let mut steps = clip_steps(sound.duration.max(0.01), sound.volume, sound.fade_in, sound.fade_out);
        if sound.at > 0.0 { steps.push(format!("adelay={:.0}:all=1", sound.at * 1000.0)); }
        parts.push(format!("[{}:a:0]{}[snd{index}]", first_input + index, steps.join(",")));
        inputs.push(format!("[snd{index}]"));
    }
    if inputs.len() == 1 { return AudioPlan { filter: Some(parts.join(";")), maps: inputs }; }
    parts.push(format!("{}amix=inputs={}:duration=longest:dropout_transition=0:normalize=0[with_sounds]", inputs.join(""), inputs.len()));
    AudioPlan { filter: Some(parts.join(";")), maps: vec!["[with_sounds]".into()] }
}

fn separate_audio() -> String {
    "separate".to_string()
}

fn tool_path(app: &AppHandle, name: &str) -> PathBuf {
    crate::platform::ffmpeg::find_tool(app, name)
}

fn hidden_command(program: &Path) -> Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    command
}

fn parse_rate(value: &str) -> Option<f64> {
    let mut parts = value.split('/');
    let numerator: f64 = parts.next()?.parse().ok()?;
    let denominator: f64 = parts.next().unwrap_or("1").parse().ok()?;
    let rate = numerator / denominator;
    (rate.is_finite() && rate > 0.0).then_some(rate)
}

#[derive(Debug, Clone, PartialEq)]
struct ProbedMedia {
    width: Option<u32>,
    height: Option<u32>,
    duration: Option<f64>,
    fps: Option<f64>,
    audio_tracks: usize,
}

fn parse_hms_duration(raw: &str) -> Option<f64> {
    let clean = raw.trim().trim_end_matches(',');
    if clean.eq_ignore_ascii_case("N/A") || clean.is_empty() {
        return None;
    }
    let parts: Vec<&str> = clean.split(':').collect();
    if parts.len() != 3 {
        return clean.parse::<f64>().ok().filter(|v| v.is_finite() && *v > 0.0);
    }
    let hours: f64 = parts[0].trim().parse().ok()?;
    let mins: f64 = parts[1].trim().parse().ok()?;
    let secs: f64 = parts[2].trim().parse().ok()?;
    let total = hours * 3600.0 + mins * 60.0 + secs;
    (total.is_finite() && total > 0.0).then_some(total)
}

fn parse_video_dimensions_and_fps(video_desc: &str) -> (Option<(u32, u32)>, Option<f64>) {
    let mut dims = None;
    for raw_tok in video_desc.split_whitespace() {
        let tok = raw_tok.trim_matches(|c: char| matches!(c, ',' | ';' | '[' | ']' | '(' | ')'));
        if tok.starts_with("0x") || tok.starts_with("0X") {
            continue;
        }
        if let Some((w_str, h_str)) = tok.split_once('x') {
            if let (Ok(w), Ok(h)) = (w_str.parse::<u32>(), h_str.parse::<u32>()) {
                if (2..=32768).contains(&w) && (2..=32768).contains(&h) {
                    dims = Some((w, h));
                    break;
                }
            }
        }
    }

    let mut fps = None;
    let mut tbr = None;
    for seg in video_desc.split(',') {
        let s = seg.trim();
        let s_clean = s.split('(').next().unwrap_or(s).trim();
        if let Some(num) = s_clean.strip_suffix(" fps") {
            if let Some(rate) = parse_rate(num.trim()) {
                fps = Some(rate);
                break;
            }
        } else if tbr.is_none() {
            if let Some(num) = s_clean.strip_suffix(" tbr") {
                tbr = parse_rate(num.trim());
            }
        }
    }
    (dims, fps.or(tbr))
}

fn parse_ffmpeg_probe_stderr(stderr: &str) -> Result<ProbedMedia, String> {
    if !stderr.contains("Input #0,") {
        let msg = stderr
            .lines()
            .rev()
            .find(|line| !line.trim().is_empty())
            .unwrap_or(stderr)
            .trim();
        return Err(crate::tr!("无法读取视频：{}", "Could not read the video: {}", msg));
    }

    let mut width = None;
    let mut height = None;
    let mut fps = None;
    let mut duration = None;
    let mut stream_duration = None;
    let mut audio_tracks = 0usize;

    for line in stderr.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("Output #") {
            break;
        }
        if duration.is_none() {
            if let Some(rest) = trimmed.strip_prefix("Duration:") {
                let first = rest.split(',').next().unwrap_or(rest);
                duration = parse_hms_duration(first);
            }
        }
        if stream_duration.is_none() {
            let upper = trimmed.to_ascii_uppercase();
            if upper.starts_with("DURATION") {
                if let Some((_, val)) = trimmed.split_once(':') {
                    stream_duration = parse_hms_duration(val);
                }
            }
        }
        if trimmed.starts_with("Stream #") {
            if width.is_none() {
                if let Some((_, video_desc)) = trimmed.split_once("Video:") {
                    let (dims, rate) = parse_video_dimensions_and_fps(video_desc);
                    if let Some((w, h)) = dims {
                        width = Some(w);
                        height = Some(h);
                    }
                    fps = rate;
                }
            }
            if trimmed.contains("Audio:") {
                audio_tracks += 1;
            }
        }
    }

    Ok(ProbedMedia {
        width,
        height,
        duration: duration.or(stream_duration),
        fps,
        audio_tracks,
    })
}

fn probe_using_ffmpeg(ffmpeg: &Path, source: &Path) -> Result<ProbedMedia, String> {
    let output = hidden_command(ffmpeg)
        .args(["-hide_banner", "-nostats", "-i"])
        .arg(source)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| crate::tr!("无法读取视频信息，请检查 FFmpeg 是否已安装：{}", "Could not read the video information. Check that FFmpeg is installed: {}", e))?;
    let stderr = String::from_utf8_lossy(&output.stderr);
    parse_ffmpeg_probe_stderr(&stderr)
}

fn read_json(path: &Path) -> Result<Value, String> {
    let file = File::open(path).map_err(|e| crate::tr!("无法打开 {}：{}", "Could not open {}: {}", path.display(), e))?;
    let size = file.metadata().map_err(|e| e.to_string())?.len();
    if size > MAX_JSON_BYTES {
        return Err(crate::tr!("工程或事件文件过大（上限 128 MB）", "The project or event file is too large (limit 128 MB)").into());
    }
    let mut contents = Vec::with_capacity(size as usize);
    file.take(MAX_JSON_BYTES + 1)
        .read_to_end(&mut contents)
        .map_err(|e| e.to_string())?;
    if contents.len() as u64 > MAX_JSON_BYTES {
        return Err(crate::tr!("工程或事件文件超过大小限制", "The project or event file exceeds the size limit").into());
    }
    serde_json::from_slice(&contents)
        .map_err(|e| crate::tr!("{} 的 JSON 格式无效：{}", "Invalid JSON in {}: {}", path.display(), e))
}

fn read_sidecar(source: &Path, suffix: &str) -> Result<Option<Value>, String> {
    let path = PathBuf::from(format!("{}{}", source.to_string_lossy(), suffix));
    if path.is_file() {
        read_json(&path).map(Some)
    } else {
        Ok(None)
    }
}

fn event_array(value: Option<Value>, label: &str) -> Result<Vec<Value>, String> {
    match value {
        None => Ok(Vec::new()),
        Some(Value::Array(events)) => Ok(events),
        Some(value) => value
            .get("events")
            .and_then(Value::as_array)
            .cloned()
            .ok_or_else(|| crate::tr!("{}事件文件需要包含事件数组", "The {} event file must contain an event array", label)),
    }
}

fn load_source(app: &AppHandle, video_path: &str) -> Result<EditorSource, String> {
    load_source_using_tool(&tool_path(app, "ffmpeg"), video_path)
}

fn load_source_using_tool(ffmpeg: &Path, video_path: &str) -> Result<EditorSource, String> {
    let path = fs::canonicalize(video_path).map_err(|e| crate::tr!("找不到视频文件：{}", "Video file not found: {}", e))?;
    if !path.is_file() {
        return Err(crate::tr!("请选择一个视频文件", "Choose a video file").into());
    }
    let probed = probe_using_ffmpeg(ffmpeg, &path)?;
    let (Some(width), Some(height)) = (probed.width, probed.height) else {
        return Err(crate::tr!("文件中没有视频流", "The file contains no video stream").into());
    };
    let capture = read_sidecar(&path, ".capture.json")?;
    let sidecar_duration = capture
        .as_ref()
        .and_then(|c| c.get("duration"))
        .and_then(Value::as_f64)
        .filter(|d| d.is_finite() && *d > 0.0);
    let duration = probed.duration.or(sidecar_duration).unwrap_or(0.0);
    if width == 0 || height == 0 || !duration.is_finite() || duration <= 0.0 {
        return Err(crate::tr!("视频缺少有效的尺寸或时长，请先完成录制", "The video has no valid size or duration. Finish the recording first").into());
    }
    let fps = probed.fps.unwrap_or(30.0);
    // Legacy recordings may have a pointer burned into the pixels; be conservative.
    let cursor_baked = capture
        .as_ref()
        .and_then(|c| {
            c.get("cursor_baked")
                .or_else(|| c.get("cursorBaked"))
                .or_else(|| c.get("show_cursor"))
        })
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let mouse_events = event_array(read_sidecar(&path, ".mouse.json")?, &crate::tr!("鼠标", "mouse"))?;
    let keyboard_events = event_array(read_sidecar(&path, ".keyboard.json")?, &crate::tr!("键盘", "keyboard"))?;
    Ok(EditorSource {
        video_path: path.to_string_lossy().to_string(),
        width,
        height,
        duration,
        fps,
        cursor_baked,
        mouse_events,
        keyboard_events,
        capture,
        audio_tracks: probed.audio_tracks,
    })
}

#[tauri::command]
pub async fn load_editor_source(
    app: AppHandle,
    video_path: String,
) -> Result<EditorSource, String> {
    tauri::async_runtime::spawn_blocking(move || load_source(&app, &video_path))
        .await
        .map_err(|e| e.to_string())?
}

fn unique_suffix() -> String {
    format!(
        "{}-{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis(),
        EXPORT_COUNTER.fetch_add(1, Ordering::Relaxed)
    )
}

fn validate_project(project: &Value) -> Result<(), String> {
    let version = project
        .get("schemaVersion")
        .or_else(|| project.get("version"))
        .and_then(Value::as_u64);
    if version != Some(1) {
        return Err(crate::tr!("不支持该工程版本，需要版本 1", "This project version is not supported. Version 1 is required").into());
    }
    if !project.is_object() {
        return Err(crate::tr!("工程格式无效", "The project format is invalid").into());
    }
    Ok(())
}

fn project_source(project: &Value) -> Option<&str> {
    project
        .pointer("/source/path")
        .or_else(|| project.pointer("/source/videoPath"))
        .or_else(|| project.pointer("/media/path"))
        .and_then(Value::as_str)
}

fn comparable_path(path: &Path) -> String {
    let value = path.to_string_lossy().replace("\\\\?\\", "");
    if cfg!(windows) {
        value.to_lowercase()
    } else {
        value
    }
}

fn full_output_path(path: &Path) -> Result<PathBuf, String> {
    let filename = path.file_name().ok_or(crate::tr!("请输入有效的输出文件名", "Enter a valid output file name"))?;
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let parent = fs::canonicalize(parent).map_err(|e| crate::tr!("输出文件夹不存在：{}", "The output folder does not exist: {}", e))?;
    Ok(parent.join(filename))
}

/// Publish a complete export without replacing an existing destination. Windows
/// MoveFileEx without REPLACE_EXISTING also works on FAT/exFAT and network disks.
fn publish_export(temporary: &Path, output: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        #[link(name = "kernel32")]
        extern "system" {
            fn MoveFileExW(existing: *const u16, destination: *const u16, flags: u32) -> i32;
        }
        let from: Vec<u16> = temporary.as_os_str().encode_wide().chain(Some(0)).collect();
        let to: Vec<u16> = output.as_os_str().encode_wide().chain(Some(0)).collect();
        // MOVEFILE_WRITE_THROUGH; deliberately omit MOVEFILE_REPLACE_EXISTING.
        if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0x8) } == 0 {
            return Err(crate::tr!(
                "无法保存导出文件（可能已有同名文件）：{}", "Could not save the exported file (a file with the same name may exist): {}",
                std::io::Error::last_os_error()
            ));
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        fs::hard_link(temporary, output).map_err(|e| crate::tr!("无法保存导出文件：{}", "Could not save the exported file: {}", e))?;
        fs::remove_file(temporary).map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub async fn save_editor_project(path: String, project: Value) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        validate_project(&project)?;
        let output = full_output_path(Path::new(&path))?;
        let extension = output
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if extension != "json" && extension != "shibacast" {
            return Err(crate::tr!("请使用 .shibacast 或 .json 工程扩展名", "Use the .shibacast or .json project extension").into());
        }
        if let Some(source) = project_source(&project) {
            if let Ok(source) = fs::canonicalize(source) {
                if comparable_path(&source) == comparable_path(&output) {
                    return Err(crate::tr!("工程不能覆盖原始录屏", "A project cannot overwrite the original recording").into());
                }
            }
        }
        let bytes = serde_json::to_vec_pretty(&project).map_err(|e| e.to_string())?;
        if bytes.len() as u64 > MAX_JSON_BYTES {
            return Err(crate::tr!("工程超过大小限制", "The project exceeds the size limit").into());
        }
        let temporary =
            output.with_file_name(format!(".shibacast-project-{}.tmp", unique_suffix()));
        let result = (|| {
            let mut file = OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(&temporary)
                .map_err(|e| e.to_string())?;
            file.write_all(&bytes)
                .and_then(|_| file.sync_all())
                .map_err(|e| e.to_string())?;
            drop(file);
            fs::rename(&temporary, &output).map_err(|e| crate::tr!("无法保存工程：{}", "Could not save the project: {}", e))?;
            Ok(output.to_string_lossy().to_string())
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn load_editor_project(path: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let project = read_json(Path::new(&path))?;
        validate_project(&project)?;
        Ok(project)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn validate_export_request(request: &ExportRequest) -> Result<usize, String> {
    if request.width < 2
        || request.height < 2
        || request.width > 7680
        || request.height > 7680
        || request.width % 2 != 0
        || request.height % 2 != 0
        || request.width as u64 * request.height as u64 > 3840 * 2160
    {
        return Err(crate::tr!("导出尺寸必须为偶数，最大像素数为 3840×2160（4K）", "Export dimensions must be even, up to 3840×2160 (4K)").into());
    }
    let mut previous_end = 0.0;
    for [start, end] in &request.audio_segments {
        if !start.is_finite() || !end.is_finite() || *start < previous_end || end <= start || *end > 86400.0 {
            return Err(crate::tr!("保留的时间段无效", "The kept time ranges are invalid").into());
        }
        previous_end = *end;
    }
    if request.audio_segments.len() > 2000 || request.audio_volumes.len() > 32 {
        return Err(crate::tr!("保留的时间段无效", "The kept time ranges are invalid").into());
    }
    if let Some(music) = &request.music {
        let numbers = [music.volume, music.offset, music.fade_in, music.fade_out, music.duration];
        if numbers.iter().any(|value| !value.is_finite() || *value < 0.0) || music.volume > 4.0 || music.offset > 86400.0 || music.duration > 86400.0 {
            return Err(crate::tr!("背景音乐的设置无效", "The background music settings are invalid").into());
        }
        if !Path::new(&music.path).is_file() {
            return Err(crate::tr!("找不到背景音乐文件：{}", "The background music file was not found: {}", music.path));
        }
    }
    if request.sounds.len() > 64 { return Err(crate::tr!("声音片段太多", "There are too many sound clips").into()); }
    for sound in &request.sounds {
        let numbers = [sound.at, sound.offset, sound.duration, sound.volume, sound.fade_in, sound.fade_out];
        if numbers.iter().any(|value| !value.is_finite() || *value < 0.0 || *value > 86400.0) || sound.volume > 4.0 {
            return Err(crate::tr!("声音片段的设置无效", "The sound clip settings are invalid").into());
        }
        if !Path::new(&sound.path).is_file() {
            return Err(crate::tr!("找不到声音文件：{}", "The sound file was not found: {}", sound.path));
        }
    }
    for &[start, end, speed] in &request.audio_timed_segments {
        if !start.is_finite() || !end.is_finite() || !speed.is_finite() || start < 0.0 || end <= start || !(0.25..=16.0).contains(&speed) {
            return Err(crate::tr!("变速音轨时间段无效", "Invalid timed audio segment").into());
        }
    }
    if let Some(sfx) = &request.sfx_wav_base64 {
        if sfx.len() > 64 * 1024 * 1024 {
            return Err(crate::tr!("自动音效数据过大", "Auto SFX audio payload is too large").into());
        }
    }
    if request.fps == 0 || request.fps > 60 {
        return Err(crate::tr!("导出帧率需要在 1–60 fps 之间", "The export frame rate must be between 1 and 60 fps").into());
    }
    if request.frame_count == 0 || request.frame_count as u64 > request.fps as u64 * 86400 {
        return Err(crate::tr!("导出时长需要大于零且不超过 24 小时", "The export duration must be greater than zero and at most 24 hours").into());
    }
    if !["none", "separate", "mix"].contains(&request.audio_mode.as_str()) {
        return Err(crate::tr!("音轨模式无效", "Invalid audio mode").into());
    }
    Ok(request.width as usize * request.height as usize * 4)
}

fn create_export(
    app: &AppHandle,
    request: ExportRequest,
) -> Result<(String, Arc<ExportJob>), String> {
    create_export_using_tools(
        &tool_path(app, "ffmpeg"),
        request,
    )
}

fn create_export_using_tools(
    ffmpeg: &Path,
    request: ExportRequest,
) -> Result<(String, Arc<ExportJob>), String> {
    let frame_bytes = validate_export_request(&request)?;
    let source =
        fs::canonicalize(&request.source_path).map_err(|e| crate::tr!("找不到原始视频：{}", "Original video not found: {}", e))?;
    let output = full_output_path(Path::new(&request.output_path))?;
    let extension = output.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    if extension != "mp4" && extension != "gif" {
        return Err(crate::tr!("导出文件必须使用 .mp4 或 .gif 扩展名", "The exported file must use the .mp4 or .gif extension").into());
    }
    let gif = extension == "gif";
    // GIF 没有声音
    let request = if gif { ExportRequest { audio_mode: "none".to_string(), ..request } } else { request };
    if comparable_path(&source) == comparable_path(&output) {
        return Err(crate::tr!("导出不能覆盖原始录屏，请选择新的文件名", "Export cannot overwrite the original recording. Choose a new file name").into());
    }
    if output.exists() {
        return Err(crate::tr!("导出文件已存在，请选择新的文件名", "The export file already exists. Choose a new file name").into());
    }
    let id = unique_suffix();
    let temporary = output.with_file_name(format!(".shibacast-export-{}.part.mp4", id));
    let log_path = output.with_file_name(format!(".shibacast-export-{}.log", id));
    let sfx_temp = if !gif && request.audio_mode != "none" {
        if let Some(b64) = request.sfx_wav_base64.as_ref().filter(|s| !s.is_empty()) {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(b64)
                .map_err(|e| crate::tr!("自动音效数据解码失败：{}", "Could not decode auto SFX audio: {}", e))?;
            let wav_path = output.with_file_name(format!(".shibacast-export-{}.sfx.wav", id));
            fs::write(&wav_path, &bytes)
                .map_err(|e| crate::tr!("无法写入临时音效文件：{}", "Could not write temporary SFX file: {}", e))?;
            Some(wav_path)
        } else {
            None
        }
    } else {
        None
    };
    let log_file = match OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&log_path)
    {
        Ok(f) => f,
        Err(e) => {
            if let Some(sfx) = &sfx_temp {
                let _ = fs::remove_file(sfx);
            }
            return Err(crate::tr!("输出目录不可写：{}", "The output folder is not writable: {}", e));
        }
    };
    let mut command = hidden_command(ffmpeg);
    command.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostats",
        "-n",
        "-f",
        "rawvideo",
        "-pixel_format",
        "rgba",
        "-video_size",
        &format!("{}x{}", request.width, request.height),
        "-framerate",
        &request.fps.to_string(),
        "-i",
        "pipe:0",
    ]);
    if request.audio_mode != "none" {
        command.arg("-i").arg(&source);
    }
    // 背景音乐是下一个输入；音量为 0 等于没有
    let mut next_input_idx = if request.audio_mode != "none" { 2usize } else { 1usize };
    let music = request.music.as_ref().filter(|music| request.audio_mode != "none" && music.volume > 0.0 && music.duration > 0.0);
    let music_input_idx = if let Some(music) = music {
        if music.repeat { command.args(["-stream_loop", "-1"]); }
        if music.offset > 0.0 { command.args(["-ss", &format!("{:.3}", music.offset)]); }
        command.arg("-i").arg(&music.path);
        let idx = next_input_idx;
        next_input_idx += 1;
        Some(idx)
    } else {
        None
    };
    let sfx_input_idx = if let Some(sfx_path) = &sfx_temp {
        command.arg("-i").arg(sfx_path);
        let idx = next_input_idx;
        next_input_idx += 1;
        Some(idx)
    } else {
        None
    };
    let sounds: Vec<&ExportSound> = request.sounds.iter().filter(|sound| request.audio_mode != "none" && sound.volume > 0.0 && sound.duration > 0.0).collect();
    for sound in &sounds {
        if sound.offset > 0.0 { command.args(["-ss", &format!("{:.3}", sound.offset)]); }
        command.arg("-i").arg(&sound.path);
    }
    let duration = request.frame_count as f64 / request.fps as f64;
    command.args(["-map", "0:v:0"]);
    if request.audio_mode != "none" {
        let has_speed = request.audio_timed_segments.iter().any(|seg| (seg[2] - 1.0).abs() > 1e-4);
        let adjusted = has_speed || !request.audio_segments.is_empty() || request.audio_volumes.iter().any(|volume| (*volume - 1.0).abs() > 1e-6);
        // 还要叠加别的声音：录屏的各条音轨必须先混成一条
        let mixing = music.is_some() || sfx_input_idx.is_some() || !sounds.is_empty();
        // 需要知道有几条音轨的情况：混音、自动音效、背景音乐，或者要对音轨做裁剪 / 变速 / 调音量
        let tracks = if adjusted || request.audio_mode == "mix" || mixing {
            match probe_using_ffmpeg(ffmpeg, &source) {
                Ok(probed) => probed.audio_tracks,
                Err(error) => {
                    drop(log_file);
                    let _ = fs::remove_file(&log_path);
                    if let Some(sfx) = &sfx_temp { let _ = fs::remove_file(sfx); }
                    return Err(error);
                }
            }
        } else { 0 };
        let mut plan = if has_speed {
            let base = audio_plan_timed(
                if mixing { "mix" } else { &request.audio_mode },
                tracks,
                &request.audio_timed_segments,
                &request.audio_volumes,
            );
            if let (Some(m), Some(m_idx)) = (music, music_input_idx) {
                let m_chain = music_chain(m_idx, m);
                if base.maps.is_empty() {
                    AudioPlan { filter: Some(m_chain), maps: vec!["[music]".into()] }
                } else {
                    let prefix = base.filter.map(|f| format!("{f};")).unwrap_or_default();
                    let voice = &base.maps[0];
                    AudioPlan {
                        filter: Some(format!("{prefix}{m_chain};{voice}[music]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[final]")),
                        maps: vec!["[final]".into()],
                    }
                }
            } else {
                base
            }
        } else {
            match (music, music_input_idx) {
                (Some(music), Some(m_idx)) => audio_plan_with_music(tracks, &request.audio_segments, &request.audio_volumes, m_idx, music),
                // 录屏没有声音：没有原声可以映射，只剩要叠加的声音
                _ if mixing && tracks == 0 => AudioPlan { filter: None, maps: vec![] },
                _ => audio_plan(if mixing { "mix" } else { &request.audio_mode }, tracks, &request.audio_segments, &request.audio_volumes),
            }
        };
        if let Some(sfx_idx) = sfx_input_idx {
            plan = mix_sfx_into_plan(plan, sfx_idx, duration);
        }
        plan = mix_sounds_into_plan(plan, next_input_idx, &sounds);
        if let Some(filter) = &plan.filter { command.args(["-filter_complex", filter]); }
        for map in &plan.maps { command.args(["-map", map]); }
    }
    command
        .args([
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-t",
            &format!("{:.9}", duration),
            "-movflags",
            "+faststart",
            "-f",
            "mp4",
        ])
        .arg(&temporary)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::from(log_file));
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            let _ = fs::remove_file(&log_path);
            if let Some(sfx) = &sfx_temp { let _ = fs::remove_file(sfx); }
            return Err(crate::tr!("无法启动 MP4 编码器：{}", "Could not start the MP4 encoder: {}", error));
        }
    };
    let stdin = child.stdin.take().ok_or(crate::tr!("编码器未提供输入通道", "The encoder did not provide an input channel"))?;
    Ok((
        id,
        Arc::new(ExportJob {
            child: Mutex::new(child),
            writer: Mutex::new(FrameWriter {
                stdin: Some(stdin),
                next_frame: 0,
            }),
            cancelled: AtomicBool::new(false),
            finishing: AtomicBool::new(false),
            frame_bytes,
            frame_count: request.frame_count,
            output,
            temporary,
            log_path,
            sfx_temp,
            gif_ffmpeg: gif.then(|| ffmpeg.to_path_buf()),
        }),
    ))
}

#[tauri::command]
pub async fn start_editor_export(
    app: AppHandle,
    state: State<'_, EditorExportState>,
    request: ExportRequest,
) -> Result<String, String> {
    let (id, job) = tauri::async_runtime::spawn_blocking(move || create_export(&app, request))
        .await
        .map_err(|e| e.to_string())??;
    state
        .jobs
        .lock()
        .map_err(|_| crate::tr!("导出状态不可用", "Export state is unavailable"))?
        .insert(id.clone(), job);
    Ok(id)
}

fn get_job(state: &EditorExportState, id: &str) -> Result<Arc<ExportJob>, String> {
    state
        .jobs
        .lock()
        .map_err(|_| crate::tr!("导出状态不可用", "Export state is unavailable"))?
        .get(id)
        .cloned()
        .ok_or_else(|| crate::tr!("导出任务不存在或已经结束", "The export job does not exist or has already finished").into())
}

fn encoder_error(job: &ExportJob, prefix: &str) -> String {
    let details = fs::read_to_string(&job.log_path).unwrap_or_default();
    let tail = details
        .chars()
        .rev()
        .take(2000)
        .collect::<String>()
        .chars()
        .rev()
        .collect::<String>();
    if tail.trim().is_empty() {
        prefix.to_string()
    } else {
        format!("{}：{}", prefix, tail.trim())
    }
}

/// 接收一帧画面。画面是原始的 RGBA 字节，直接作为请求体传过来（不经过 JSON 和 Base64）；
/// 导出任务的 id 和帧序号放在请求头里。以前每一帧都先编码成 Base64 文本，那一步比渲染本身慢好几倍。
#[tauri::command]
pub async fn push_editor_export_frame(
    request: tauri::ipc::Request<'_>,
    state: State<'_, EditorExportState>,
) -> Result<(), String> {
    let (export_id, frame_index, bytes) = parse_frame_request(request.headers(), request.body())?;
    let job = get_job(&state, &export_id)?;
    // 写入编码器可能要等它腾出缓冲，放到阻塞线程里做
    tauri::async_runtime::spawn_blocking(move || write_frame(&job, frame_index, &bytes))
        .await
        .map_err(|e| e.to_string())?
}

/// 从一次调用里取出导出任务编号、帧序号和画面字节。
fn parse_frame_request(headers: &tauri::http::HeaderMap, body: &tauri::ipc::InvokeBody) -> Result<(String, u32, Vec<u8>), String> {
    let header = |name: &str| headers.get(name).and_then(|value| value.to_str().ok());
    let export_id = header("x-export-id").ok_or_else(|| crate::tr!("导出帧缺少任务编号", "The export frame has no job id"))?.to_string();
    let frame_index = header("x-frame-index").and_then(|value| value.parse::<u32>().ok())
        .ok_or_else(|| crate::tr!("导出帧缺少序号", "The export frame has no index"))?;
    let wrong_format = || crate::tr!("导出帧的数据格式不正确", "The export frame data has the wrong format");
    // 正常情况下是原始字节；网页内核退回到消息通道时，字节会变成一个数字数组
    let bytes = match body {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        tauri::ipc::InvokeBody::Json(serde_json::Value::Array(values)) => values
            .iter()
            .map(|value| value.as_u64().and_then(|n| u8::try_from(n).ok()))
            .collect::<Option<Vec<u8>>>()
            .ok_or_else(wrong_format)?,
        _ => return Err(wrong_format()),
    };
    Ok((export_id, frame_index, bytes))
}

fn write_frame(job: &ExportJob, frame_index: u32, bytes: &[u8]) -> Result<(), String> {
    if job.cancelled.load(Ordering::Acquire) {
        return Err(crate::tr!("导出已取消", "Export cancelled").into());
    }
    if job.finishing.load(Ordering::Acquire) {
        return Err(crate::tr!("导出正在完成，不能再添加帧", "The export is finishing; no more frames can be added").into());
    }
    if bytes.len() != job.frame_bytes {
        return Err(crate::tr!("导出帧的尺寸与任务不一致", "The export frame size does not match the job").into());
    }
    let mut writer = job.writer.lock().map_err(|_| crate::tr!("导出输入通道不可用", "The export input channel is unavailable"))?;
    if frame_index != writer.next_frame || frame_index >= job.frame_count {
        return Err(crate::tr!("导出帧顺序不正确", "Export frames arrived out of order").into());
    }
    writer
        .stdin
        .as_mut()
        .ok_or(crate::tr!("编码器输入已关闭", "The encoder input is closed"))?
        .write_all(bytes)
        .map_err(|_| encoder_error(&job, &crate::tr!("编码器无法接收画面", "The encoder could not accept the frame")))?;
    writer.next_frame += 1;
    Ok(())
}

fn finish_job(job: &ExportJob) -> Result<String, String> {
    if job.finishing.swap(true, Ordering::AcqRel) {
        return Err(crate::tr!("导出已经在完成中", "The export is already finishing").into());
    }
    {
        let mut writer = job.writer.lock().map_err(|_| crate::tr!("导出输入通道不可用", "The export input channel is unavailable"))?;
        if writer.next_frame != job.frame_count {
            job.finishing.store(false, Ordering::Release);
            return Err(crate::tr!(
                "导出帧不完整：已收到 {} / {} 帧", "Incomplete export: received {} of {} frames",
                writer.next_frame, job.frame_count
            ));
        }
        writer.stdin.take(); // EOF lets FFmpeg flush its encoder and write the MP4 index.
    }
    let deadline = Instant::now() + Duration::from_secs(300);
    loop {
        if job.cancelled.load(Ordering::Acquire) {
            return Err(crate::tr!("导出已取消", "Export cancelled").into());
        }
        let status = job
            .child
            .lock()
            .map_err(|_| crate::tr!("编码器状态不可用", "Encoder state is unavailable"))?
            .try_wait()
            .map_err(|e| crate::tr!("无法等待编码完成：{}", "Could not wait for encoding to finish: {}", e))?;
        if let Some(status) = status {
            if !status.success() {
                return Err(encoder_error(job, &crate::tr!("MP4 编码失败", "MP4 encoding failed")));
            }
            break;
        }
        if Instant::now() >= deadline {
            let _ = job.child.lock().map(|mut child| child.kill());
            return Err(crate::tr!("MP4 编码完成超时，请重试", "Timed out finishing the MP4. Please try again").into());
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    if fs::metadata(&job.temporary).map(|m| m.len()).unwrap_or(0) == 0 {
        return Err(crate::tr!("编码器没有生成有效文件", "The encoder did not produce a valid file").into());
    }
    if job.cancelled.load(Ordering::Acquire) {
        return Err(crate::tr!("导出已取消", "Export cancelled").into());
    }
    if let Some(ffmpeg) = &job.gif_ffmpeg {
        let gif = convert_to_gif(ffmpeg, &job.temporary)?;
        if job.cancelled.load(Ordering::Acquire) {
            let _ = fs::remove_file(&gif);
            return Err(crate::tr!("导出已取消", "Export cancelled").into());
        }
        publish_export(&gif, &job.output)?;
        let _ = fs::remove_file(&job.temporary);
    } else {
        publish_export(&job.temporary, &job.output)?;
    }
    Ok(job.output.to_string_lossy().to_string())
}

/// 把导出的临时 MP4 转成 GIF。分两步：先统计整段视频生成调色板，再按调色板编码，
/// 这样颜色准确，而且不需要把所有画面同时放进内存。
fn convert_to_gif(ffmpeg: &Path, video: &Path) -> Result<PathBuf, String> {
    let palette = video.with_extension("palette.png");
    let gif = video.with_extension("gif");
    let run = |command: &mut Command| -> Result<(), String> {
        let output = command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).output()
            .map_err(|e| crate::tr!("无法启动 GIF 编码器：{}", "Could not start the GIF encoder: {}", e))?;
        if output.status.success() { return Ok(()); }
        let detail = String::from_utf8_lossy(&output.stderr);
        Err(crate::tr!("GIF 编码失败：{}", "GIF encoding failed: {}", detail.lines().last().unwrap_or("").trim()))
    };
    let result = (|| {
        run(hidden_command(ffmpeg).args(["-hide_banner", "-loglevel", "error", "-y", "-i"]).arg(video)
            .args(["-vf", "palettegen=stats_mode=diff", "-frames:v", "1", "-update", "1"]).arg(&palette))?;
        run(hidden_command(ffmpeg).args(["-hide_banner", "-loglevel", "error", "-y", "-i"]).arg(video).arg("-i").arg(&palette)
            .args(["-lavfi", "[0:v][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle", "-f", "gif"]).arg(&gif))
    })();
    let _ = fs::remove_file(&palette);
    match result {
        Ok(()) if fs::metadata(&gif).map(|m| m.len()).unwrap_or(0) > 0 => Ok(gif),
        Ok(()) => Err(crate::tr!("编码器没有生成有效文件", "The encoder did not produce a valid file").into()),
        Err(error) => { let _ = fs::remove_file(&gif); Err(error) }
    }
}

#[tauri::command]
pub async fn finish_editor_export(
    state: State<'_, EditorExportState>,
    export_id: String,
) -> Result<String, String> {
    let job = get_job(&state, &export_id)?;
    let worker_job = job.clone();
    let result = tauri::async_runtime::spawn_blocking(move || finish_job(&worker_job))
        .await
        .map_err(|e| e.to_string())?;
    // Incomplete frames may be retried, while terminal jobs are always released.
    if job.finishing.load(Ordering::Acquire) || result.is_ok() {
        state
            .jobs
            .lock()
            .map_err(|_| crate::tr!("导出状态不可用", "Export state is unavailable"))?
            .remove(&export_id);
    }
    result
}

#[tauri::command]
pub async fn cancel_editor_export(
    state: State<'_, EditorExportState>,
    export_id: String,
) -> Result<(), String> {
    let job = state
        .jobs
        .lock()
        .map_err(|_| crate::tr!("导出状态不可用", "Export state is unavailable"))?
        .remove(&export_id);
    if let Some(job) = job {
        job.cancelled.store(true, Ordering::Release);
        tauri::async_runtime::spawn_blocking(move || cancel_job(&job))
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn cancel_job(job: &ExportJob) {
    job.cancelled.store(true, Ordering::Release);
    // Kill before acquiring the writer lock: this unblocks any pipe write.
    if let Ok(mut child) = job.child.lock() {
        let _ = child.kill();
        let _ = child.wait();
    }
    if let Ok(mut writer) = job.writer.lock() {
        writer.stdin.take();
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn frames_arrive_as_raw_bytes_with_the_job_in_the_headers() {
        let mut headers = tauri::http::HeaderMap::new();
        let raw = tauri::ipc::InvokeBody::Raw(vec![7u8; 16]);
        assert!(parse_frame_request(&headers, &raw).is_err(), "缺请求头要报错");
        headers.insert("x-export-id", "job-1".parse().unwrap());
        headers.insert("x-frame-index", "12".parse().unwrap());
        assert_eq!(parse_frame_request(&headers, &raw).unwrap(), ("job-1".to_string(), 12, vec![7u8; 16]));
        // 网页内核退回到消息通道时，字节会变成数字数组
        let fallback = tauri::ipc::InvokeBody::Json(json!([0, 1, 255]));
        assert_eq!(parse_frame_request(&headers, &fallback).unwrap().2, vec![0, 1, 255]);
        for bad in [json!({"rgba": "AAAA"}), json!([0, 256]), json!([0, -1])] {
            assert!(parse_frame_request(&headers, &tauri::ipc::InvokeBody::Json(bad)).is_err());
        }
        headers.insert("x-frame-index", "abc".parse().unwrap());
        assert!(parse_frame_request(&headers, &raw).is_err());
    }

    use super::*;
    use serde_json::json;

    fn valid_request() -> ExportRequest {
        ExportRequest {
            source_path: "source.mp4".into(),
            output_path: "output.mp4".into(),
            width: 1920,
            height: 1080,
            fps: 60,
            frame_count: 600,
            audio_mode: "separate".into(),
            audio_segments: vec![],
            audio_timed_segments: vec![],
            audio_volumes: vec![],
            music: None,
            sounds: vec![], sfx_wav_base64: None,
        }
    }

    #[test]
    fn reject_invalid_export_geometry_and_rates() {
        let mut request = valid_request();
        assert_eq!(validate_export_request(&request).unwrap(), 1920 * 1080 * 4);
        request.width = 1919;
        assert!(validate_export_request(&request).is_err());
        request.width = 7680;
        request.height = 4320;
        assert!(validate_export_request(&request).is_err());
        request.width = 1920;
        request.height = 1080;
        request.fps = 61;
        assert!(validate_export_request(&request).is_err());
        request.fps = 30;
        request.frame_count = 0;
        assert!(validate_export_request(&request).is_err());
    }

    #[test]
    fn probe_rates_reject_invalid_or_nonfinite_values() {
        assert!((parse_rate("30000/1001").unwrap() - 29.97002997).abs() < 0.00001);
        assert_eq!(parse_rate("60"), Some(60.0));
        assert_eq!(parse_rate("0/0"), None);
        assert_eq!(parse_rate("60/0"), None);
        assert_eq!(parse_rate("-30/1"), None);
    }

    #[test]
    fn preserve_original_event_arrays_and_reject_bad_sidecars() {
        let events = json!([{ "x": -100, "timestamp": 123, "event_type": "click" }]);
        assert_eq!(
            event_array(Some(events.clone()), "鼠标").unwrap(),
            events.as_array().unwrap().clone()
        );
        assert_eq!(
            event_array(Some(json!({"events": events})), "鼠标")
                .unwrap()
                .len(),
            1
        );
        assert!(event_array(Some(json!({"unexpected": []})), "鼠标").is_err());
        assert!(event_array(None, "鼠标").unwrap().is_empty());
    }

    #[test]
    fn publish_never_overwrites_existing_output() {
        let directory =
            std::env::temp_dir().join(format!("shibacast-publish-test-{}", unique_suffix()));
        fs::create_dir(&directory).unwrap();
        let temporary = directory.join("temporary.mp4");
        let output = directory.join("output.mp4");
        fs::write(&temporary, b"new video").unwrap();
        fs::write(&output, b"existing video").unwrap();
        assert!(publish_export(&temporary, &output).is_err());
        assert_eq!(fs::read(&output).unwrap(), b"existing video");
        fs::remove_file(&output).unwrap();
        publish_export(&temporary, &output).unwrap();
        assert_eq!(fs::read(&output).unwrap(), b"new video");
        assert!(!temporary.exists());
        fs::remove_file(output).unwrap();
        fs::remove_dir(directory).unwrap();
    }

    #[test]
    fn parses_ffmpeg_input_banner_dimensions_fps_duration_and_audio_streams() {
        let banner = r#"Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'demo.mp4':
  Metadata:
    major_brand     : isom
  Duration: 00:01:05.50, start: 0.000000, bitrate: 4521 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080 [SAR 1:1 DAR 16:9], 4120 kb/s, 59.94 fps, 60 tbr, 15360 tbn (default)
  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706d), 48000 Hz, stereo, fltp, 192 kb/s (default)
  Stream #0:2[0x3](und): Audio: aac (LC) (mp4a / 0x6134706d), 48000 Hz, mono, fltp, 128 kb/s
At least one output file must be specified"#;
        let probed = parse_ffmpeg_probe_stderr(banner).unwrap();
        assert_eq!(probed.width, Some(1920));
        assert_eq!(probed.height, Some(1080));
        assert_eq!(probed.audio_tracks, 2);
        assert!((probed.duration.unwrap() - 65.5).abs() < 1e-6);
        assert!((probed.fps.unwrap() - 59.94).abs() < 1e-6);

        let mkv = r#"Input #0, matroska,webm, from 'live.mkv':
  Duration: N/A, start: 0.000000, bitrate: N/A
  Stream #0:0: Video: h264, yuv420p, 1280x720, 30 tbr, 1k tbn
    Metadata:
      DURATION        : 00:00:04.250000000"#;
        let mkv_probed = parse_ffmpeg_probe_stderr(mkv).unwrap();
        assert_eq!(mkv_probed.width, Some(1280));
        assert_eq!(mkv_probed.height, Some(720));
        assert_eq!(mkv_probed.fps, Some(30.0));
        assert!((mkv_probed.duration.unwrap() - 4.25).abs() < 1e-6);
        assert!(parse_ffmpeg_probe_stderr("demo.mp4: Invalid data found when processing input").is_err());
    }

    #[test]
    fn ffmpeg_export_preserves_two_audio_tracks_and_cleans_cancellation() {
        // Windows 的包在 ffmpeg/ffmpeg-8.0.1-essentials_build/bin，macOS 的在 ffmpeg/bin
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../ffmpeg");
        let bin = if cfg!(windows) { root.join("ffmpeg-8.0.1-essentials_build/bin") } else { root.join("bin") };
        let ffmpeg = bin.join(if cfg!(windows) {
            "ffmpeg.exe"
        } else {
            "ffmpeg"
        });
        // This integration check uses the project's bundled ffmpeg; ffprobe is no longer required.
        if !ffmpeg.is_file() {
            return;
        }
        let directory =
            std::env::temp_dir().join(format!("shibacast-export-test-{}", unique_suffix()));
        fs::create_dir(&directory).unwrap();
        let source = directory.join("source.mp4");
        let status = hidden_command(&ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=blue:size=160x90:rate=30",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=48000",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=880:sample_rate=48000",
                "-t",
                "1",
                "-map",
                "0:v",
                "-map",
                "1:a",
                "-map",
                "2:a",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
            ])
            .arg(&source)
            .status()
            .unwrap();
        assert!(status.success());
        let source_info = load_source_using_tool(&ffmpeg, &source.to_string_lossy()).unwrap();
        assert!(
            source_info.cursor_baked,
            "unknown baked cursor state is conservative"
        );
        let capture_sidecar = PathBuf::from(format!("{}.capture.json", source.to_string_lossy()));
        let mouse_sidecar = PathBuf::from(format!("{}.mouse.json", source.to_string_lossy()));
        let key_sidecar = PathBuf::from(format!("{}.keyboard.json", source.to_string_lossy()));
        fs::write(
            &capture_sidecar,
            serde_json::to_vec(&json!({"cursorBaked":false,"width":160,"height":90,
            "captureRect":{"x":-160,"y":0,"width":160,"height":90},"fps":30,"duration":1}))
            .unwrap(),
        )
        .unwrap();
        fs::write(
            &mouse_sidecar,
            br#"[{"event_type":"click","x":80,"y":45,"timestamp":500}]"#,
        )
        .unwrap();
        fs::write(
            &key_sidecar,
            br#"[{"key":"Ctrl","is_down":true,"timestamp_ms":500}]"#,
        )
        .unwrap();
        let source_info = load_source_using_tool(&ffmpeg, &source.to_string_lossy()).unwrap();
        assert!(!source_info.cursor_baked);
        assert_eq!(source_info.mouse_events.len(), 1);
        assert_eq!(source_info.keyboard_events.len(), 1);
        assert_eq!(source_info.audio_tracks, 2);
        assert_eq!(source_info.capture.unwrap()["captureRect"]["x"], -160);
        let output = directory.join("edited.mp4");
        let request = ExportRequest {
            source_path: source.to_string_lossy().to_string(),
            output_path: output.to_string_lossy().to_string(),
            width: 160,
            height: 90,
            fps: 30,
            frame_count: 30,
            audio_mode: "separate".into(),
            audio_segments: vec![],
            audio_timed_segments: vec![],
            audio_volumes: vec![],
            music: None,
            sounds: vec![], sfx_wav_base64: None,
        };
        let (_, job) = create_export_using_tools(&ffmpeg, request).unwrap();
        let frame = vec![128u8; 160 * 90 * 4];
        assert!(
            write_frame(&job, 1, &frame).is_err(),
            "out-of-order frames must be rejected"
        );
        assert!(
            write_frame(&job, 0, &[0u8]).is_err(),
            "wrong dimensions must be rejected"
        );
        assert!(
            finish_job(&job).is_err(),
            "incomplete export must not publish"
        );
        for index in 0..30 {
            write_frame(&job, index, &frame).unwrap();
        }
        finish_job(&job).unwrap();
        assert!(output.is_file());
        let metadata = probe_using_ffmpeg(&ffmpeg, &output).unwrap();
        assert_eq!(metadata.audio_tracks, 2);
        assert_eq!(metadata.width, Some(160));
        assert_eq!(metadata.height, Some(90));
        assert!((metadata.duration.unwrap() - 1.0).abs() < 0.08);
        drop(job);
        // 背景音乐：比成片短的音乐循环铺满，和录屏的两条音轨混成一条；录屏静音时只剩音乐
        let music_file = directory.join("music.wav");
        assert!(hidden_command(&ffmpeg).args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=880:duration=0.4"]).arg(&music_file).status().unwrap().success());
        for (name, volumes) in [("with-music.mp4", vec![]), ("music-only.mp4", vec![0.0, 0.0])] {
            let output = directory.join(name);
            let request = ExportRequest {
                source_path: source.to_string_lossy().to_string(),
                output_path: output.to_string_lossy().to_string(),
                width: 160,
                height: 90,
                fps: 30,
                frame_count: 30,
                audio_mode: "separate".into(),
                audio_segments: vec![],
                audio_timed_segments: vec![],
                audio_volumes: volumes,
                music: Some(ExportMusic { path: music_file.to_string_lossy().to_string(), volume: 0.8, offset: 0.1, fade_in: 0.2, fade_out: 0.2, repeat: true, duration: 1.0 }),
                sounds: vec![], sfx_wav_base64: None,
            };
            let (_, job) = create_export_using_tools(&ffmpeg, request).unwrap();
            for index in 0..30 { write_frame(&job, index, &frame).unwrap(); }
            finish_job(&job).unwrap();
            let metadata = probe_using_ffmpeg(&ffmpeg, &output).unwrap();
            assert_eq!(metadata.audio_tracks, 1, "{name}: 有背景音乐时只输出一条混好的音轨");
            // 0.4 秒的音乐循环之后，声音要一直持续到成片结尾附近
            let length = metadata.duration.unwrap();
            assert!((length - 1.0).abs() < 0.12, "{name}: 音轨长度 {length}");
            let detect = hidden_command(&ffmpeg).args(["-hide_banner", "-ss", "0.6", "-i"]).arg(&output).args(["-af", "volumedetect", "-f", "null", "-"]).output().unwrap();
            let report = String::from_utf8_lossy(&detect.stderr).to_string();
            let mean: f64 = report.split("mean_volume:").nth(1).and_then(|rest| rest.trim().split(' ').next()).and_then(|value| value.parse().ok()).unwrap_or(f64::NEG_INFINITY);
            assert!(mean > -60.0, "{name}: 后半段应该还有声音，实际 {mean} dB\n{report}");
        }
        // 声音片段：放在 0.5 秒处的一声，前半段安静、后半段有声音；没有声音的录屏加自动音效也能导出
        let silent = directory.join("silent.mp4");
        assert!(hidden_command(&ffmpeg).args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=30:duration=1", "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p"]).arg(&silent).status().unwrap().success());
        let loudness = |file: &Path, from: &str, length: &str| -> f64 {
            let detect = hidden_command(&ffmpeg).args(["-hide_banner", "-ss", from, "-t", length, "-i"]).arg(file).args(["-af", "volumedetect", "-f", "null", "-"]).output().unwrap();
            String::from_utf8_lossy(&detect.stderr).split("mean_volume:").nth(1).and_then(|rest| rest.trim().split(' ').next()).and_then(|value| value.parse().ok()).unwrap_or(f64::NEG_INFINITY)
        };
        let sound = ExportSound { path: music_file.to_string_lossy().to_string(), at: 0.5, offset: 0.1, duration: 0.3, volume: 1.0, fade_in: 0.0, fade_out: 0.05 };
        let wav = general_purpose_wav(&fs::read(&music_file).unwrap());
        for (name, video, volumes, sounds, sfx) in [
            ("sound-only.mp4", &silent, vec![], vec![sound.clone()], None),
            ("sound-muted.mp4", &source, vec![0.0, 0.0], vec![sound.clone()], None),
            ("sound-over.mp4", &source, vec![], vec![sound.clone(), sound.clone()], Some(wav.clone())),
            ("sfx-silent.mp4", &silent, vec![], vec![], Some(wav.clone())),
        ] {
            let output = directory.join(name);
            let request = ExportRequest {
                source_path: video.to_string_lossy().to_string(), output_path: output.to_string_lossy().to_string(),
                width: 160, height: 90, fps: 30, frame_count: 30, audio_mode: "separate".into(), audio_segments: vec![], audio_timed_segments: vec![], audio_volumes: volumes,
                music: None, sounds, sfx_wav_base64: sfx,
            };
            let (_, job) = create_export_using_tools(&ffmpeg, request).unwrap();
            for index in 0..30 { write_frame(&job, index, &frame).unwrap(); }
            finish_job(&job).unwrap();
            assert_eq!(probe_using_ffmpeg(&ffmpeg, &output).unwrap().audio_tracks, 1, "{name}");
            if name == "sound-only.mp4" || name == "sound-muted.mp4" {
                let (before, after) = (loudness(&output, "0", "0.4"), loudness(&output, "0.55", "0.2"));
                assert!(before < -60.0 && after > -40.0, "{name}: 开始前 {before} dB，开始后 {after} dB");
            }
            fs::remove_file(&output).unwrap();
        }
        fs::remove_file(&silent).unwrap();
        // 音乐文件不存在：直接报错，不开始导出
        let request = ExportRequest {
            source_path: source.to_string_lossy().to_string(),
            output_path: directory.join("missing-music.mp4").to_string_lossy().to_string(),
            width: 160, height: 90, fps: 30, frame_count: 30, audio_mode: "mix".into(), audio_segments: vec![], audio_timed_segments: vec![], audio_volumes: vec![],
            music: Some(ExportMusic { path: directory.join("nope.mp3").to_string_lossy().to_string(), volume: 1.0, offset: 0.0, fade_in: 0.0, fade_out: 0.0, repeat: false, duration: 1.0 }),
            sounds: vec![], sfx_wav_base64: None,
        };
        assert!(create_export_using_tools(&ffmpeg, request).is_err());
        // GIF：同一条流程，结束时转成 GIF，不留下临时文件
        let gif_output = directory.join("edited.gif");
        let request = ExportRequest {
            source_path: source.to_string_lossy().to_string(),
            output_path: gif_output.to_string_lossy().to_string(),
            width: 160,
            height: 90,
            fps: 10,
            frame_count: 10,
            audio_mode: "mix".into(),
            audio_segments: vec![],
            audio_timed_segments: vec![],
            audio_volumes: vec![],
            music: None,
            sounds: vec![], sfx_wav_base64: None,
        };
        let (_, job) = create_export_using_tools(&ffmpeg, request).unwrap();
        for index in 0..10 {
            write_frame(&job, index, &frame).unwrap();
        }
        finish_job(&job).unwrap();
        drop(job);
        assert!(fs::read(&gif_output).unwrap().starts_with(b"GIF8"));
        let leftovers: Vec<String> = fs::read_dir(&directory).unwrap().flatten()
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .filter(|name| name.starts_with(".shibacast-export-")).collect();
        assert!(leftovers.is_empty(), "temporary files left behind: {leftovers:?}");
        let canceled_output = directory.join("canceled.mp4");
        let request = ExportRequest {
            source_path: source.to_string_lossy().to_string(),
            output_path: canceled_output.to_string_lossy().to_string(),
            width: 160,
            height: 90,
            fps: 30,
            frame_count: 30,
            audio_mode: "mix".into(),
            audio_segments: vec![],
            audio_timed_segments: vec![],
            audio_volumes: vec![],
            music: None,
            sounds: vec![], sfx_wav_base64: None,
        };
        let (_, job) = create_export_using_tools(&ffmpeg, request).unwrap();
        write_frame(&job, 0, &frame).unwrap();
        let temporary = job.temporary.clone();
        let log_path = job.log_path.clone();
        cancel_job(&job);
        assert!(write_frame(&job, 1, &frame).is_err());
        assert!(finish_job(&job).is_err());
        drop(job);
        assert!(!canceled_output.exists());
        assert!(!temporary.exists());
        assert!(!log_path.exists());
        assert!(source.is_file(), "source must be preserved");
        fs::remove_file(source).unwrap();
        fs::remove_file(output).unwrap();
        fs::remove_file(gif_output).unwrap();
        fs::remove_file(capture_sidecar).unwrap();
        fs::remove_file(mouse_sidecar).unwrap();
        fs::remove_file(key_sidecar).unwrap();
        for name in ["music.wav", "with-music.mp4", "music-only.mp4"] { fs::remove_file(directory.join(name)).unwrap(); }
        // 除了上面这些，导出不应该留下任何别的文件
        fs::remove_dir(directory).unwrap();
    }

    fn general_purpose_wav(bytes: &[u8]) -> String {
        use base64::{engine::general_purpose, Engine as _};
        general_purpose::STANDARD.encode(bytes)
    }

    #[test]
    fn sound_clips_are_placed_and_mixed() {
        let sound = ExportSound { path: "a.mp3".into(), at: 1.5, offset: 0.0, duration: 2.0, volume: 0.5, fade_in: 0.0, fade_out: 1.0 };
        let chain = "[2:a:0]atrim=0:2.000000,asetpts=N/SR/TB,volume=0.500,afade=t=out:st=1.000:d=1.000,adelay=1500:all=1[snd0]";
        let empty = || AudioPlan { filter: None, maps: vec![] };
        // 只有一段声音：不用混音
        assert_eq!(mix_sounds_into_plan(empty(), 2, &[&sound]), AudioPlan { filter: Some(chain.into()), maps: vec!["[snd0]".into()] });
        // 原声没经过滤镜
        let plain = mix_sounds_into_plan(AudioPlan { filter: None, maps: vec!["1:a?".into()] }, 2, &[&sound]);
        assert_eq!(plain.filter.unwrap(), format!("{chain};[1:a:0][snd0]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[with_sounds]"));
        // 已经混好的声音再叠两段
        let two = mix_sounds_into_plan(AudioPlan { filter: Some("x[final]".into()), maps: vec!["[final]".into()] }, 2, &[&sound, &sound]).filter.unwrap();
        assert!(two.starts_with("x[final];[2:a:0]") && two.contains("[3:a:0]") && two.contains("[final][snd0][snd1]amix=inputs=3"), "{two}");
        // 没有声音片段时原样返回
        assert_eq!(mix_sounds_into_plan(AudioPlan { filter: None, maps: vec!["1:a?".into()] }, 2, &[]).maps, ["1:a?"]);
    }

    #[test]
    fn background_music_is_trimmed_faded_and_mixed_with_the_recording() {
        let music = ExportMusic { path: "m.mp3".into(), volume: 0.5, offset: 0.0, fade_in: 1.0, fade_out: 2.0, repeat: true, duration: 10.0 };
        assert_eq!(music_chain(2, &music), "[2:a:0]atrim=0:10.000000,asetpts=N/SR/TB,volume=0.500,afade=t=in:st=0:d=1.000,afade=t=out:st=8.000:d=2.000[music]");
        // 录屏没有声音：只输出音乐
        let alone = audio_plan_with_music(0, &[], &[], 2, &music);
        assert_eq!(alone.maps, ["[music]"]);
        assert!(!alone.filter.unwrap().contains("amix"));
        // 一条没动过的音轨：直接和音乐混
        let one = audio_plan_with_music(1, &[], &[], 2, &music);
        assert_eq!(one.maps, ["[final]"]);
        assert!(one.filter.unwrap().ends_with("[1:a:0][music]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[final]"));
        // 两条音轨、剪过一段：先各自截取再混成一条，最后加上音乐
        let two = audio_plan_with_music(2, &[[1.0, 3.0]], &[1.0, 0.5], 2, &music).filter.unwrap();
        assert!(two.contains("[a0][a1]amix=inputs=2") && two.contains("[aout][music]amix=inputs=2") && two.contains("aselect="), "{two}");
        // 录屏的音轨全部静音：只剩音乐
        assert_eq!(audio_plan_with_music(2, &[], &[0.0, 0.0], 2, &music).maps, ["[music]"]);
        // 淡入淡出不会超过音乐本身的长度；音量为 1 时不加音量滤镜
        let short = ExportMusic { volume: 1.0, fade_in: 9.0, fade_out: 9.0, duration: 2.0, ..music };
        assert_eq!(music_chain(1, &short), "[1:a:0]atrim=0:2.000000,asetpts=N/SR/TB,afade=t=in:st=0:d=2.000,afade=t=out:st=0.000:d=2.000[music]");
    }

    #[test]
    fn audio_plan_keeps_simple_mapping_until_tracks_are_cut_or_adjusted() {
        assert_eq!(audio_plan("separate", 0, &[], &[]), AudioPlan { filter: None, maps: vec!["1:a?".into()] });
        assert_eq!(audio_plan("mix", 1, &[], &[1.0]), AudioPlan { filter: None, maps: vec!["1:a?".into()] });
        let mixed = audio_plan("mix", 2, &[], &[]);
        assert_eq!(mixed.maps, vec!["[aout]".to_string()]);
        assert!(mixed.filter.unwrap().starts_with("[1:a:0][1:a:1]amix=inputs=2"));
    }

    #[test]
    fn audio_plan_cuts_segments_applies_volume_and_drops_muted_tracks() {
        let cut = audio_plan("separate", 2, &[[1.0, 2.5], [4.0, 6.0]], &[1.0, 0.5]);
        assert_eq!(cut.maps, vec!["[a0]".to_string(), "[a1]".to_string()]);
        assert_eq!(cut.filter.unwrap(), "[1:a:0]aselect='between(t,1.000000,2.500000)+between(t,4.000000,6.000000)',asetpts=N/SR/TB[a0];[1:a:1]aselect='between(t,1.000000,2.500000)+between(t,4.000000,6.000000)',asetpts=N/SR/TB,volume=0.500[a1]");
        // 静音的音轨不输出；只剩一条时混音模式也直接输出这一条
        let muted = audio_plan("mix", 2, &[], &[0.0, 1.0]);
        assert_eq!(muted, AudioPlan { filter: Some("[1:a:1]anull[a1]".into()), maps: vec!["[a1]".into()] });
        assert_eq!(audio_plan("mix", 2, &[], &[0.0, 0.0]), AudioPlan { filter: None, maps: vec![] });
        let mixed = audio_plan("mix", 2, &[[0.5, 3.0]], &[]);
        assert!(mixed.filter.unwrap().ends_with("[a0][a1]amix=inputs=2:duration=longest:dropout_transition=0[aout]"));
    }

    #[test]
    fn timed_speed_audio_chains_atempo_stages_and_mixes_auto_sfx() {
        assert_eq!(atempo_steps(1.0), Vec::<String>::new());
        assert_eq!(atempo_steps(4.0), vec!["atempo=2.000", "atempo=2.000"]);
        assert_eq!(atempo_steps(6.0), vec!["atempo=2.000", "atempo=2.000", "atempo=1.500"]);
        assert_eq!(atempo_steps(0.25), vec!["atempo=0.500", "atempo=0.500"]);

        let timed = audio_plan_timed("mix", 1, &[[0.0, 2.0, 1.0], [2.0, 6.0, 4.0]], &[1.0]);
        assert_eq!(timed.maps, vec!["[a0]".to_string()]);
        let f = timed.filter.unwrap();
        assert!(f.contains("atrim=2.000000:6.000000,asetpts=N/SR/TB,atempo=2.000,atempo=2.000[at0_1]"), "{f}");
        assert!(f.contains("[at0_0][at0_1]concat=n=2:v=0:a=1[a0]"), "{f}");

        // 无原声音轨时，自动音效单独输出为 [sfx]
        let silent_with_sfx = mix_sfx_into_plan(AudioPlan { filter: None, maps: vec![] }, 2, 4.5);
        assert_eq!(silent_with_sfx.maps, vec!["[sfx]".to_string()]);
        assert!(silent_with_sfx.filter.unwrap().contains("[2:a:0]atrim=0:4.500000"));

        // 有原声或音乐时，自动音效与现有输出流无衰减混合
        let combined = mix_sfx_into_plan(AudioPlan { filter: Some("[1:a:0]anull[a0]".into()), maps: vec!["[a0]".into()] }, 3, 5.0);
        assert_eq!(combined.maps, vec!["[final_sfx]".to_string()]);
        assert!(combined.filter.unwrap().contains("[a0][sfx]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[final_sfx]"));
    }
}
