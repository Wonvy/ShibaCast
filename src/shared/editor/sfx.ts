import {
  clamp,
  DEFAULT_WHOOSH_VOLUME,
  defaultAutoSfx,
  keptSegments,
  sourceToOutputTime,
  type AutoSfxSettings,
  type EditorProject,
  type SpeedClip,
  type TimeSegment,
} from './model'

export type SfxKind = 'key' | 'click-left' | 'click-right' | 'whoosh'

export interface SfxEvent {
  /** 成片时间轴上的触发秒数 */
  time: number
  kind: SfxKind
  /** 细微音高倍率（0.92 ~ 1.1），让连续打字自然灵动不机械 */
  pitch: number
  /** 相对增益（0 ~ 1.2） */
  gain: number
}

function hashPitch(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0
  }
  return 0.93 + ((h % 1000) / 1000) * 0.15
}

const isPureModifier = (key: string) =>
  /^(Control|Ctrl|Shift|Alt|Option|Meta|Win|Cmd|Command)(Left|Right)?$/i.test(key.trim())

/**
 * 从工程的键鼠原始记录、镜头缩放、三维片段、变速区间与剪切转场中提取成片时间轴上的自动音效事件列表。
 */
export function collectProjectSfxEvents(
  project: EditorProject,
  segments?: TimeSegment[],
  speedClips?: ReadonlyArray<SpeedClip>,
): SfxEvent[] {
  const sfx: AutoSfxSettings = project.sfx ?? defaultAutoSfx()
  if (!sfx.enabled || sfx.volume <= 0.001) return []

  const kept = segments ?? keptSegments(project.source.duration, project.trim, project.cuts ?? [])
  const speeds = speedClips ?? (project.trackVisibility?.speed === false ? [] : (project.speedClips ?? []))
  const inKept = (srcTime: number) => kept.some(s => srcTime >= s.start - 1e-4 && srcTime <= s.end + 1e-4)
  const toOut = (srcTime: number) => sourceToOutputTime(kept, srcTime, speeds)

  const events: SfxEvent[] = []

  // 1. 键盘打字敲击音（自动过滤长按连发与过密重触发）
  if (sfx.typing && project.originalKeys.length) {
    const held = new Set<string>()
    let lastKeyOutTime = -Infinity
    for (const k of project.originalKeys) {
      const id = k.key.toLowerCase()
      if (!k.isDown) {
        held.delete(id)
        continue
      }
      if (held.has(id)) continue
      held.add(id)
      if (isPureModifier(k.key)) continue
      if (!inKept(k.time)) continue
      const outT = toOut(k.time)
      if (outT - lastKeyOutTime < 0.028) continue
      lastKeyOutTime = outT
      events.push({
        time: outT,
        kind: 'key',
        pitch: hashPitch(`${k.key}-${events.length}`),
        gain: 0.78,
      })
    }
  }

  // 2. 鼠标点击微动音
  if (sfx.clicks && project.trackVisibility?.clicks !== false) {
    let lastClickOut = -Infinity
    for (const c of project.clicks) {
      if (!c.enabled || !inKept(c.time)) continue
      const outT = toOut(c.time)
      if (outT - lastClickOut < 0.03) continue
      lastClickOut = outT
      events.push({
        time: outT,
        kind: c.button === 'right' ? 'click-right' : 'click-left',
        pitch: c.button === 'right' ? 0.92 : 1.0,
        gain: 0.9,
      })
    }
  }

  // 3. 镜头推拉 / 3D 片段 / 快进 / 转场 / 片尾落版风声（Whoosh）
  const whooshVolume = clamp(sfx.whooshVolume ?? DEFAULT_WHOOSH_VOLUME)
  if (sfx.whoosh && whooshVolume > 0.001) {
    const whooshTimes: Array<{ time: number; pitch: number; gain: number }> = []
    if (project.trackVisibility?.cameras !== false) {
      for (const cam of project.cameras) {
        if (!cam.enabled || cam.zoom < 1.22) continue
        if (inKept(cam.start)) whooshTimes.push({ time: toOut(cam.start), pitch: 1.04, gain: 0.68 })
        if (cam.transitionOut > 0.14 && inKept(cam.end - cam.transitionOut)) {
          whooshTimes.push({ time: toOut(cam.end - cam.transitionOut), pitch: 0.88, gain: 0.55 })
        }
      }
    }
    if (project.trackVisibility?.scene3d !== false) {
      for (const sc of project.scene3dClips ?? []) {
        if (sc.enabled && inKept(sc.start)) {
          whooshTimes.push({ time: toOut(sc.start), pitch: 0.96, gain: 0.65 })
        }
      }
    }
    for (const sp of speeds) {
      if (sp.enabled && sp.speed >= 1.5 && inKept(sp.start)) {
        whooshTimes.push({ time: toOut(sp.start), pitch: 1.12, gain: 0.72 })
      }
    }
    if (project.cutTransition && project.cutTransition !== 'none' && kept.length > 1) {
      for (let i = 1; i < kept.length; i++) {
        whooshTimes.push({ time: toOut(kept[i].start), pitch: 1.0, gain: 0.65 })
      }
    }
    if (project.outroCard?.enabled && kept.length) {
      const bodyEnd = toOut(kept[kept.length - 1].end)
      whooshTimes.push({ time: bodyEnd, pitch: 0.92, gain: 0.75 })
    }

    whooshTimes.sort((a, b) => a.time - b.time)
    let lastWhoosh = -Infinity
    for (const w of whooshTimes) {
      if (w.time - lastWhoosh < 0.42) continue
      lastWhoosh = w.time
      events.push({ time: w.time, kind: 'whoosh', pitch: w.pitch, gain: w.gain * whooshVolume })
    }
  }

  return events.sort((a, b) => a.time - b.time)
}

// ---------- 程序化零体积高品质拟音合成（机械键帽 / 微动点击 / 空气感转场风声） ----------
function synthesizeSampleMono(kind: SfxKind, sampleRate: number): Float32Array {
  // 确定性伪随机噪声源，确保预览与导出完全一致
  let rng = 0x9e3779b9
  const rand = () => {
    rng ^= rng << 13
    rng ^= rng >>> 17
    rng ^= rng << 5
    return ((rng >>> 0) / 0xffffffff) * 2 - 1
  }

  if (kind === 'key') {
    const dur = 0.032
    const len = Math.ceil(dur * sampleRate)
    const out = new Float32Array(len)
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate
      const snap = Math.exp(-t / 0.0024) * (0.55 * Math.sin(2 * Math.PI * 2450 * t) + 0.45 * rand())
      const thock = Math.exp(-Math.max(0, t - 0.0015) / 0.0068) * Math.sin(2 * Math.PI * 310 * t) * 0.48
      out[i] = clamp(snap + thock, -1, 1) * 0.62
    }
    return out
  }

  if (kind === 'click-left' || kind === 'click-right') {
    const dur = 0.038
    const len = Math.ceil(dur * sampleRate)
    const out = new Float32Array(len)
    const baseFreq = kind === 'click-right' ? 2550 : 3200
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate
      const down = Math.exp(-t / 0.0017) * (0.65 * Math.sin(2 * Math.PI * baseFreq * t) + 0.35 * rand())
      const upT = t - 0.017
      const up =
        upT >= 0
          ? 0.36 * Math.exp(-upT / 0.0015) * Math.sin(2 * Math.PI * (baseFreq * 0.72) * upT)
          : 0
      out[i] = clamp(down + up, -1, 1) * 0.72
    }
    return out
  }

  // 'whoosh'：双阶谐振带通扫频风声（240Hz -> 980Hz -> 200Hz）
  const dur = 0.26
  const len = Math.ceil(dur * sampleRate)
  const out = new Float32Array(len)
  let low = 0
  let band = 0
  for (let i = 0; i < len; i++) {
    const u = i / Math.max(1, len - 1)
    const env = Math.pow(Math.sin(Math.PI * u), 1.6)
    const cutoffHz = 210 + 790 * Math.sin(Math.PI * Math.pow(u, 0.82))
    const f = clamp(2 * Math.sin((Math.PI * cutoffHz) / sampleRate), 0.01, 0.85)
    const q = 0.65
    const white = rand()
    low += f * band
    const high = white - low - q * band
    band += f * high
    out[i] = clamp(band * env * 0.85, -1, 1) * 0.48
  }
  return out
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

/**
 * 合成整条成片时间轴上的自动音效 16-bit PCM WAV（Base64），供 FFmpeg 在导出 MP4 时与原声/BGM 精准混音。
 * 若未开启自动音效或无任何触发事件，返回 undefined。
 */
export function buildExportSfxWavBase64(
  project: EditorProject,
  totalOutputDuration: number,
  segments?: TimeSegment[],
  speedClips?: ReadonlyArray<SpeedClip>,
): string | undefined {
  const events = collectProjectSfxEvents(project, segments, speedClips)
  if (!events.length || !(totalOutputDuration > 0.02)) return undefined

  const sampleRate = 22050
  const masterVolume = clamp(project.sfx?.volume ?? 0.55, 0, 1.5)
  const totalSamples = Math.max(1, Math.min(sampleRate * 7200, Math.ceil(totalOutputDuration * sampleRate)))
  const mix = new Float32Array(totalSamples)

  const bank: Record<SfxKind, Float32Array> = {
    key: synthesizeSampleMono('key', sampleRate),
    'click-left': synthesizeSampleMono('click-left', sampleRate),
    'click-right': synthesizeSampleMono('click-right', sampleRate),
    whoosh: synthesizeSampleMono('whoosh', sampleRate),
  }

  for (const ev of events) {
    const startIdx = Math.round(ev.time * sampleRate)
    if (startIdx >= totalSamples) continue
    const src = bank[ev.kind]
    const step = clamp(ev.pitch, 0.75, 1.35)
    const gain = ev.gain * masterVolume
    const outLen = Math.floor((src.length - 1) / step)
    for (let i = 0; i < outLen; i++) {
      const dst = startIdx + i
      if (dst < 0 || dst >= totalSamples) continue
      const pos = i * step
      const k = Math.floor(pos)
      const frac = pos - k
      const sample = src[k] + (src[k + 1] - src[k]) * frac
      mix[dst] += sample * gain
    }
  }

  // 封装标准 RIFF WAVE 16-bit PCM 单声道头（44 字节）
  const dataBytes = totalSamples * 2
  const wav = new Uint8Array(44 + dataBytes)
  const view = new DataView(wav.buffer)
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) wav[offset + i] = text.charCodeAt(i)
  }
  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // 1 channel
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeAscii(36, 'data')
  view.setUint32(40, dataBytes, true)

  for (let i = 0; i < totalSamples; i++) {
    // 柔和软限幅防削波
    const s = Math.tanh(mix[i])
    view.setInt16(44 + i * 2, Math.round(clamp(s, -1, 1) * 32767), true)
  }
  return uint8ToBase64(wav)
}

/** 预览播放实时 WebAudio 拟音播放器。 */
export function createLiveSfxPlayer() {
  let ctx: AudioContext | null = null
  let buffers: Record<SfxKind, AudioBuffer> | null = null

  function ensureAudio(): { ctx: AudioContext; buffers: Record<SfxKind, AudioBuffer> } | null {
    if (typeof window === 'undefined') return null
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    if (!ctx) ctx = new AudioCtx()
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    if (!buffers) {
      const rate = ctx.sampleRate
      const makeBuf = (kind: SfxKind) => {
        const pcm = synthesizeSampleMono(kind, rate)
        const buf = ctx!.createBuffer(1, pcm.length, rate)
        buf.getChannelData(0).set(pcm)
        return buf
      }
      buffers = {
        key: makeBuf('key'),
        'click-left': makeBuf('click-left'),
        'click-right': makeBuf('click-right'),
        whoosh: makeBuf('whoosh'),
      }
    }
    return { ctx, buffers }
  }

  function triggerWindow(events: ReadonlyArray<SfxEvent>, fromOutTime: number, toOutTime: number, masterVolume: number) {
    if (toOutTime <= fromOutTime || toOutTime - fromOutTime > 0.45 || masterVolume <= 0.001) return
    let audio: ReturnType<typeof ensureAudio> | null = null
    for (const ev of events) {
      if (ev.time <= fromOutTime) continue
      if (ev.time > toOutTime) break
      audio ??= ensureAudio()
      if (!audio) return
      const src = audio.ctx.createBufferSource()
      const gain = audio.ctx.createGain()
      src.buffer = audio.buffers[ev.kind]
      src.playbackRate.value = clamp(ev.pitch, 0.75, 1.35)
      gain.gain.value = clamp(ev.gain * masterVolume, 0, 1.5)
      src.connect(gain)
      gain.connect(audio.ctx.destination)
      src.start()
    }
  }

  function dispose() {
    if (ctx) {
      void ctx.close().catch(() => {})
      ctx = null
      buffers = null
    }
  }

  return { triggerWindow, dispose }
}
