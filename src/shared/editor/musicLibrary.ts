// 内置背景音乐：和弦、节奏、旋律和音色全部由这里的代码生成，不含任何第三方的录音、采样或曲谱，
// 所以可以放心用在商业视频里。用到哪首才生成哪首，成品保存成普通的 WAV 文件。

export type MusicCategory = 'lofi' | 'tech' | 'upbeat' | 'corporate' | 'calm' | 'cinematic'
export const MUSIC_CATEGORIES: MusicCategory[] = ['lofi', 'tech', 'upbeat', 'corporate', 'calm', 'cinematic']

type Instrument = 'keys' | 'piano' | 'pad' | 'strings' | 'pluck' | 'guitar' | 'bell'
type ChordPattern = 'hold' | 'offbeat' | 'arp8' | 'arp16' | 'pulse'
export interface LibraryTrack {
  id: string; category: MusicCategory; bpm: number
  /** 小节数，每小节四拍 */
  bars: number
  /** 每小节一个和弦，循环使用 */
  chords: string[]
  /** 旋律使用的五声音阶：主音和大小调 */
  scale: [root: number, mode: 'major' | 'minor']
  /** 伴奏层：乐器、弹法、音量 */
  layers: Array<[Instrument, ChordPattern, number]>
  bass: 'none' | 'long' | 'pulse' | 'bounce'
  drums: 'none' | 'lofi' | 'four' | 'pop' | 'light' | 'epic'
  lead?: [Instrument, number]
  swing?: number
  crackle?: boolean
  seed: number
}

export const MUSIC_TRACKS: LibraryTrack[] = [
  { id: 'lofi-window', category: 'lofi', bpm: 78, bars: 16, chords: ['Dm7', 'G7', 'Cmaj7', 'Am7'], scale: [60, 'major'], layers: [['keys', 'hold', 0.9], ['pad', 'hold', 0.25]], bass: 'long', drums: 'lofi', lead: ['bell', 0.45], swing: 0.16, crackle: true, seed: 11 },
  { id: 'lofi-latte', category: 'lofi', bpm: 84, bars: 16, chords: ['Fmaj7', 'Em7', 'Dm7', 'Cmaj7'], scale: [60, 'major'], layers: [['keys', 'offbeat', 0.9], ['pad', 'hold', 0.3]], bass: 'bounce', drums: 'lofi', lead: ['guitar', 0.55], swing: 0.2, crackle: true, seed: 23 },
  { id: 'lofi-stroll', category: 'lofi', bpm: 72, bars: 16, chords: ['Am9', 'Dm9', 'G7', 'Cmaj9'], scale: [57, 'minor'], layers: [['keys', 'hold', 0.8], ['guitar', 'arp8', 0.4]], bass: 'long', drums: 'lofi', lead: ['keys', 0.5], swing: 0.14, crackle: true, seed: 37 },
  { id: 'tech-pulse', category: 'tech', bpm: 112, bars: 24, chords: ['Am', 'F', 'C', 'G'], scale: [57, 'minor'], layers: [['pluck', 'arp16', 0.6], ['pad', 'hold', 0.45]], bass: 'pulse', drums: 'four', lead: ['bell', 0.3], seed: 41 },
  { id: 'tech-orbit', category: 'tech', bpm: 100, bars: 20, chords: ['Em9', 'Cmaj7', 'G', 'D'], scale: [64, 'minor'], layers: [['pluck', 'arp8', 0.6], ['pad', 'hold', 0.6]], bass: 'pulse', drums: 'light', lead: ['pluck', 0.35], seed: 53 },
  { id: 'tech-grid', category: 'tech', bpm: 124, bars: 24, chords: ['Dm', 'Dm', 'Bb', 'C'], scale: [62, 'minor'], layers: [['pluck', 'arp16', 0.55], ['bell', 'arp8', 0.2], ['pad', 'hold', 0.35]], bass: 'pulse', drums: 'four', seed: 67 },
  { id: 'upbeat-sunny', category: 'upbeat', bpm: 116, bars: 24, chords: ['C', 'G', 'Am', 'F'], scale: [60, 'major'], layers: [['guitar', 'offbeat', 0.8], ['piano', 'hold', 0.4]], bass: 'bounce', drums: 'pop', lead: ['bell', 0.5], seed: 71 },
  { id: 'upbeat-jump', category: 'upbeat', bpm: 126, bars: 24, chords: ['F', 'G', 'Em', 'Am'], scale: [60, 'major'], layers: [['pluck', 'offbeat', 0.75], ['guitar', 'arp8', 0.45]], bass: 'bounce', drums: 'four', lead: ['pluck', 0.45], seed: 83 },
  { id: 'upbeat-street', category: 'upbeat', bpm: 104, bars: 20, chords: ['G', 'D', 'Em', 'C'], scale: [67, 'major'], layers: [['keys', 'offbeat', 0.8], ['guitar', 'arp8', 0.4]], bass: 'bounce', drums: 'pop', lead: ['guitar', 0.55], swing: 0.08, seed: 97 },
  { id: 'corporate-steady', category: 'corporate', bpm: 108, bars: 24, chords: ['D', 'A', 'Bm', 'G'], scale: [62, 'major'], layers: [['piano', 'arp8', 0.65], ['guitar', 'pulse', 0.3], ['strings', 'hold', 0.35]], bass: 'long', drums: 'light', seed: 101 },
  { id: 'corporate-vision', category: 'corporate', bpm: 96, bars: 20, chords: ['C', 'Em', 'F', 'G'], scale: [60, 'major'], layers: [['piano', 'hold', 0.7], ['pluck', 'arp8', 0.35], ['pad', 'hold', 0.45]], bass: 'long', drums: 'light', lead: ['bell', 0.35], seed: 113 },
  { id: 'corporate-launch', category: 'corporate', bpm: 120, bars: 24, chords: ['F', 'C', 'Dm', 'Bb'], scale: [65, 'major'], layers: [['guitar', 'pulse', 0.45], ['piano', 'arp8', 0.55], ['strings', 'hold', 0.4]], bass: 'pulse', drums: 'pop', lead: ['piano', 0.45], seed: 127 },
  { id: 'calm-lake', category: 'calm', bpm: 66, bars: 12, chords: ['Cmaj9', 'Am9', 'Fmaj9', 'G6'], scale: [60, 'major'], layers: [['pad', 'hold', 0.9], ['bell', 'arp8', 0.22]], bass: 'long', drums: 'none', lead: ['piano', 0.4], seed: 131 },
  { id: 'calm-cloud', category: 'calm', bpm: 60, bars: 12, chords: ['Gmaj9', 'Em9', 'Cmaj9', 'D6'], scale: [67, 'major'], layers: [['strings', 'hold', 0.6], ['pad', 'hold', 0.6], ['keys', 'arp8', 0.35]], bass: 'long', drums: 'none', seed: 149 },
  { id: 'calm-glow', category: 'calm', bpm: 72, bars: 12, chords: ['Fmaj7', 'C', 'Dm7', 'Bbmaj7'], scale: [65, 'major'], layers: [['piano', 'arp8', 0.6], ['pad', 'hold', 0.6]], bass: 'long', drums: 'none', lead: ['bell', 0.3], seed: 151 },
  { id: 'cinematic-horizon', category: 'cinematic', bpm: 80, bars: 16, chords: ['Am', 'F', 'C', 'G'], scale: [57, 'minor'], layers: [['strings', 'hold', 0.85], ['piano', 'arp8', 0.45]], bass: 'long', drums: 'epic', seed: 163 },
  { id: 'cinematic-rise', category: 'cinematic', bpm: 92, bars: 20, chords: ['Dm', 'Bb', 'F', 'C'], scale: [62, 'minor'], layers: [['strings', 'pulse', 0.5], ['strings', 'hold', 0.6], ['pad', 'hold', 0.35]], bass: 'pulse', drums: 'epic', lead: ['strings', 0.45], seed: 173 },
  { id: 'cinematic-story', category: 'cinematic', bpm: 70, bars: 12, chords: ['Em', 'C', 'G', 'D'], scale: [64, 'minor'], layers: [['piano', 'hold', 0.7], ['strings', 'hold', 0.6]], bass: 'long', drums: 'none', lead: ['piano', 0.55], seed: 181 },
]
export const libraryTrack = (id: string | undefined) => MUSIC_TRACKS.find(track => track.id === id)
export const trackSeconds = (track: LibraryTrack) => track.bars * 4 * 60 / track.bpm
/** 改了生成方式就加一，旧文件不会被误用 */
const LIBRARY_VERSION = 1
export const trackFileId = (track: LibraryTrack) => `${track.id}-v${LIBRARY_VERSION}`

// ---------- 乐理 ----------
const NOTE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const QUALITY: Record<string, number[]> = { '': [0, 4, 7], m: [0, 3, 7], 6: [0, 4, 7, 9], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], m9: [0, 3, 7, 10, 14], maj9: [0, 4, 7, 11, 14] }
const PENTATONIC = { major: [0, 2, 4, 7, 9], minor: [0, 3, 5, 7, 10] }

/** 和弦名换成根音（0–11）和各音到根音的距离。 */
export function parseChord(name: string): { root: number; intervals: number[] } {
  const match = /^([A-G])(b|#)?(.*)$/.exec(name), intervals = match && QUALITY[match[3]]
  if (!match || !intervals) throw new Error(`unknown chord ${name}`)
  return { root: (NOTE[match[1]] + (match[2] === 'b' ? 11 : match[2] === '#' ? 1 : 0)) % 12, intervals }
}
/** 把和弦音放到中音区，并且离上一个和弦尽量近，换和弦时才连贯。 */
export function voiceChord(name: string, previous?: number[]): number[] {
  const { root, intervals } = parseChord(name), center = previous ? previous.reduce((a, b) => a + b, 0) / previous.length : 61
  return intervals.map(interval => { const pitch = (root + interval) % 12; return pitch + 12 * Math.round((center - pitch) / 12) }).sort((a, b) => a - b)
}
const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
function randomFrom(seed: number) {
  let state = seed * 2654435761 >>> 0 || 1
  return () => { state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0; return state / 0x100000000 }
}

// ---------- 打击乐：先算成短音频，再按节奏摆放 ----------
type DrumKind = 'kick' | 'snare' | 'clap' | 'hat' | 'open' | 'shaker' | 'boom'
function drumSamples(kind: DrumKind, rate: number, random: () => number, cutoff?: number): Float32Array {
  const length = { kick: 0.45, snare: 0.28, clap: 0.3, hat: 0.06, open: 0.28, shaker: 0.09, boom: 1.6 }[kind], out = new Float32Array(Math.round(length * rate))
  let phase = 0, low = 0, previous = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / rate, noise = random() * 2 - 1
    low += (noise - low) * 0.35
    const high = noise - previous; previous = noise
    if (kind === 'kick') { phase += (46 + 110 * Math.exp(-t * 32)) / rate; out[i] = Math.sin(phase * Math.PI * 2) * Math.exp(-t * 9) + low * 0.25 * Math.exp(-t * 220) }
    else if (kind === 'boom') { phase += (38 + 60 * Math.exp(-t * 14)) / rate; out[i] = Math.sin(phase * Math.PI * 2) * Math.exp(-t * 3) + low * 0.35 * Math.exp(-t * 16) }
    else if (kind === 'snare') { phase += 185 / rate; out[i] = Math.sin(phase * Math.PI * 2) * 0.45 * Math.exp(-t * 26) + (noise * 0.5 + low * 0.3) * Math.exp(-t * 19) }
    else if (kind === 'clap') { const burst = t < 0.03 ? Math.exp(-(t % 0.01) * 300) : Math.exp(-(t - 0.03) * 24); out[i] = (noise - low) * 0.7 * burst }
    else if (kind === 'shaker') out[i] = high * 0.35 * Math.sin(Math.min(1, t / 0.09) * Math.PI)
    else out[i] = high * 0.4 * Math.exp(-t * (kind === 'open' ? 14 : 75))
    // 末尾收到零，不留咔哒声
    out[i] *= Math.min(1, (out.length - i) / (rate * 0.004))
  }
  if (cutoff) { const k = 1 - Math.exp(-2 * Math.PI * cutoff / rate); let smooth = 0; for (let i = 0; i < out.length; i++) out[i] = smooth += (out[i] - smooth) * k }
  return out
}
/** 一小节十六格的鼓点：[鼓, 第几格, 力度] */
const DRUM_PATTERNS: Record<Exclude<LibraryTrack['drums'], 'none'>, Array<[DrumKind, number, number]>> = {
  lofi: [['kick', 0, 0.85], ['kick', 7, 0.45], ['kick', 10, 0.7], ['snare', 4, 0.5], ['snare', 12, 0.55], ...[0, 2, 4, 6, 8, 10, 12, 14].map((s, i): [DrumKind, number, number] => ['hat', s, i % 2 ? 0.22 : 0.34])],
  four: [...[0, 4, 8, 12].map((s): [DrumKind, number, number] => ['kick', s, 0.85]), ['clap', 4, 0.42], ['clap', 12, 0.45], ...[2, 6, 10, 14].map((s): [DrumKind, number, number] => ['open', s, 0.26]), ...[0, 3, 4, 7, 8, 11, 12, 15].map((s): [DrumKind, number, number] => ['hat', s, 0.18])],
  pop: [['kick', 0, 0.9], ['kick', 6, 0.55], ['kick', 8, 0.8], ['snare', 4, 0.6], ['clap', 4, 0.3], ['snare', 12, 0.62], ['clap', 12, 0.32], ...[0, 2, 4, 6, 8, 10, 12, 14].map((s, i): [DrumKind, number, number] => ['hat', s, i % 2 ? 0.34 : 0.24])],
  light: [['kick', 0, 0.6], ['kick', 8, 0.55], ['clap', 12, 0.24], ...[0, 2, 4, 6, 8, 10, 12, 14].map((s, i): [DrumKind, number, number] => ['shaker', s, i % 2 ? 0.5 : 0.3])],
  epic: [['boom', 0, 0.8], ['boom', 10, 0.5], ['boom', 12, 0.6]],
}

// ---------- 合成 ----------
export interface RenderedMusic { left: Float32Array; right: Float32Array; sampleRate: number }
const SAMPLE_RATE = 44100
/** 曲子结尾后面留多少秒给没响完的音和混响 */
const TAIL = 9
/** 同时合成几个音 */
const PARALLEL = 4

/** 发声：给一个音频环境，返回各种音色的弹奏方法。 */
function instruments(ctx: BaseAudioContext, beat: number) {
  const envelope = (out: AudioNode, t: number, attack: number, peak: number, hold: number, release: number) => {
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(peak, t + attack)
    gain.gain.setValueAtTime(peak, t + Math.max(attack, hold)); gain.gain.linearRampToValueAtTime(0, t + Math.max(attack, hold) + release)
    gain.connect(out); return gain
  }
  const struck = (out: AudioNode, t: number, peak: number, decay: number) => {
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(peak, t + 0.004)
    gain.gain.exponentialRampToValueAtTime(peak * 0.001, t + decay); gain.gain.linearRampToValueAtTime(0, t + decay + 0.01)
    gain.connect(out); return gain
  }
  const tone = (out: AudioNode, type: OscillatorType, hz: number, t: number, end: number, detune = 0) => {
    const osc = ctx.createOscillator(); osc.type = type; osc.frequency.value = hz; osc.detune.value = detune
    osc.connect(out); osc.start(t); osc.stop(end); return osc
  }
  /** 调频：用一个音去抖动另一个音的频率，得到电钢琴、钟琴一类的音色 */
  const fm = (out: AudioNode, hz: number, ratio: number, depth: number, t: number, decay: number, peak: number) => {
    const carrier = tone(struck(out, t, peak, decay), 'sine', hz, t, t + decay + 0.02), amount = struck(carrier.frequency as unknown as AudioNode, t, hz * depth, decay * 0.45)
    tone(amount, 'sine', hz * ratio, t, t + decay + 0.02)
  }
  const play = (instrument: Instrument, out: AudioNode, midi: number, t: number, length: number, velocity: number) => {
    const hz = frequency(midi), v = velocity
    if (instrument === 'keys') { fm(out, hz, 1, 0.9 * v, t, Math.max(0.5, length * 1.1), 0.22 * v); fm(out, hz, 14, 0.12 * v, t, 0.25, 0.05 * v) }
    else if (instrument === 'bell') { fm(out, hz * 2, 3.5, 0.8 * v, t, 1.5, 0.12 * v) }
    else if (instrument === 'piano') {
      const decay = Math.min(3.5, Math.max(1, length * 1.4)) * 2 ** ((60 - midi) / 36)
      for (const [partial, level] of [[1, 1], [2, 0.42], [3, 0.2], [4, 0.1], [5, 0.05]]) tone(struck(out, t, 0.2 * v * level, decay / partial ** 0.6), 'sine', hz * partial * (1 + 0.0004 * partial * partial), t, t + decay + 0.02)
    }
    else if (instrument === 'pluck' || instrument === 'guitar') {
      const decay = instrument === 'pluck' ? 0.35 : 0.7, filter = ctx.createBiquadFilter(), gain = struck(out, t, 0.2 * v, decay)
      filter.type = 'lowpass'; filter.Q.value = instrument === 'pluck' ? 4 : 1
      filter.frequency.setValueAtTime(Math.min(9000, hz * (instrument === 'pluck' ? 9 : 7)), t); filter.frequency.exponentialRampToValueAtTime(hz * 1.4, t + decay * 0.8)
      filter.connect(gain); tone(filter, 'sawtooth', hz, t, t + decay + 0.02, -4); tone(filter, instrument === 'pluck' ? 'square' : 'triangle', hz, t, t + decay + 0.02, 5)
    }
    else {
      const strings = instrument === 'strings', short = length < beat, attack = short ? 0.02 : strings ? 0.35 : 0.6, filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'; filter.frequency.value = strings ? 2200 : 1100; filter.Q.value = 0.3
      filter.connect(envelope(out, t, attack, (strings ? 0.06 : 0.07) * v, length, short ? 0.12 : 0.9))
      const end = t + Math.max(attack, length) + 1
      for (const detune of [-9, 0, 8]) tone(filter, 'sawtooth', hz, t, end, detune)
    }
  }
  const bass = (out: AudioNode, midi: number, length: number) => {
    const gain = envelope(out, 0, 0.012, 0.3, length, 0.07), edge = ctx.createGain()
    edge.gain.value = 0.35; edge.connect(gain)
    tone(gain, 'sine', frequency(midi), 0, length + 0.1); tone(edge, 'triangle', frequency(midi) * 2, 0, length + 0.1)
  }
  return { play, bass }
}
type Voices = ReturnType<typeof instruments>
interface Bus { pan: number; level: number; wet: number; cutoff?: number }
/** 一个音：什么时候、从哪条声部出来、怎么发声。key 相同的音听起来一样，只需要合成一次。 */
interface Sound { time: number; bus: Bus; key: string; gain: number; samples?: Float32Array; seconds?: number; make?: (voices: Voices, out: AudioNode) => void }
/** 一个音从弹下到完全消失要多久 */
function soundSeconds(instrument: Instrument, midi: number, length: number, beat: number): number {
  switch (instrument) {
    case 'keys': return Math.max(0.5, length * 1.1) + 0.05
    case 'bell': return 1.55
    case 'piano': return Math.min(3.5, Math.max(1, length * 1.4)) * 2 ** ((60 - midi) / 36) + 0.05
    case 'pluck': return 0.4
    case 'guitar': return 0.75
    default: return Math.max(length < beat ? 0.02 : 0.6, length) + 1
  }
}

/** 编曲：只排出所有的音，不发声。 */
function arrange(track: LibraryTrack): Sound[] {
  const sounds: Sound[] = [], random = randomFrom(track.seed), beat = 60 / track.bpm, step = beat / 4
  const bus = (pan: number, level: number, wet: number, cutoff?: number): Bus => ({ pan, level, wet, cutoff })
  const play = (instrument: Instrument, out: Bus, midi: number, time: number, length: number, velocity: number) => {
    const v = Math.round(velocity * 20) / 20
    sounds.push({ time, bus: out, gain: 1, key: `${instrument}|${midi}|${length.toFixed(3)}|${v}|${out.cutoff ?? ''}`, seconds: soundSeconds(instrument, midi, length, beat),
      make: (voices, node) => voices.play(instrument, node, midi, 0, length, v) })
  }

  // ---- 结构：开头只有伴奏，随后鼓和旋律进来；长一点的曲子中间再收一次 ----
  const intro = track.bars >= 16 ? 4 : 2, breakAt = track.bars >= 20 ? track.bars - 8 : -1
  const full = (bar: number) => bar >= intro && !(bar >= breakAt && bar < breakAt + 2 && breakAt > 0)
  const swing = (position: number) => position % 4 === 2 ? (track.swing ?? 0) * beat : 0
  const voicings: number[][] = []
  for (let bar = 0; bar < track.bars; bar++) voicings.push(voiceChord(track.chords[bar % track.chords.length], voicings[bar - 1]))

  track.layers.forEach(([instrument, pattern, level], index) => {
    const warm = track.category === 'lofi' ? 2400 : undefined
    const out = bus(pattern === 'hold' ? 0 : index % 2 ? 0.35 : -0.3, level, instrument === 'pad' || instrument === 'strings' || instrument === 'bell' ? 0.5 : 0.28, warm)
    for (let bar = 0; bar < track.bars; bar++) {
      const t = bar * 4 * beat, chord = voicings[bar]
      if (pattern === 'hold') chord.forEach((note, i) => play(instrument, out, note, t + (instrument === 'keys' || instrument === 'piano' ? i * 0.012 : 0), 4 * beat * 0.94, 0.85 - i * 0.05))
      else if (pattern === 'offbeat') for (const s of [2, 6, 10, 14]) chord.forEach(note => play(instrument, out, note, t + s * step + swing(s), beat * 0.45, s === 6 || s === 14 ? 0.75 : 0.55))
      else if (pattern === 'pulse') for (let s = 0; s < 16; s += 2) for (const note of [chord[0], chord[Math.min(2, chord.length - 1)]]) play(instrument, out, note, t + s * step, step * 1.5, s % 8 === 0 ? 0.8 : 0.5)
      else {
        const every = pattern === 'arp16' ? 1 : 2, ladder = [...chord, chord[0] + 12, chord[1] + 12]
        for (let s = 0, i = 0; s < 16; s += every, i++) {
          // 在音阶梯上来回走，而不是总从头开始
          const span = ladder.length * 2 - 2, at = (i + bar * 3) % span, note = ladder[at < ladder.length ? at : span - at]
          play(instrument, out, note + (pattern === 'arp16' && !full(bar) ? 0 : pattern === 'arp16' ? 12 * (bar % 2) : 0), t + s * step + (every === 2 ? swing(s) : 0), step * every * 1.6, s % 4 === 0 ? 0.8 : 0.5 + random() * 0.15)
        }
      }
    }
  })

  if (track.bass !== 'none') {
    const out = bus(0, 0.62, 0.04, 900)
    const note = (midi: number, time: number, length: number, v: number) => sounds.push({ time, bus: out, gain: v, key: `bass|${midi}|${length.toFixed(3)}`, seconds: length + 0.15,
      make: ({ bass }, node) => bass(node, midi, length) })
    for (let bar = track.category === 'calm' ? 0 : Math.min(2, intro); bar < track.bars; bar++) {
      const { root, intervals } = parseChord(track.chords[bar % track.chords.length]), low = 36 + root - (root > 7 ? 12 : 0), fifth = low + intervals[2], t = bar * 4 * beat
      if (track.bass === 'long') { note(low, t, beat * 2.4, 0.9); if (track.category !== 'calm') note(bar % 2 ? fifth : low, t + 2.5 * beat + swing(2), beat * 1.2, 0.7) }
      else if (track.bass === 'pulse') for (let s = 0; s < 16; s += 2) note(low + (s === 14 && bar % 2 ? 12 : 0), t + s * step, step * 1.5, s % 4 === 0 ? 0.65 : 0.85)
      else for (const [s, pitch, v] of [[0, low, 1], [3, low, 0.6], [6, low + 12, 0.7], [8, fifth, 0.85], [11, fifth, 0.55], [14, low + 12, 0.7]]) note(pitch, t + s * step + swing(s), step * 1.5, v)
    }
  }

  if (track.drums !== 'none') {
    const out = bus(0, track.drums === 'lofi' ? 0.55 : 0.6, track.drums === 'epic' ? 0.35 : 0.06, track.drums === 'lofi' ? 5200 : undefined), samples = new Map<DrumKind, Float32Array>()
    for (let bar = intro; bar < track.bars; bar++) if (full(bar)) for (const [kind, s, velocity] of DRUM_PATTERNS[track.drums]) {
      if (!samples.has(kind)) samples.set(kind, drumSamples(kind, SAMPLE_RATE, random, out.cutoff))
      sounds.push({ time: bar * 4 * beat + s * step + swing(s), bus: out, gain: velocity * (0.92 + random() * 0.16), key: kind, samples: samples.get(kind)! })
    }
  }

  if (track.lead) {
    const [instrument, level] = track.lead, out = bus(0.15, level, 0.45, track.category === 'lofi' ? 3200 : undefined), [root, mode] = track.scale
    const ladder = [0, 12].flatMap(octave => PENTATONIC[mode].map(interval => root + interval + octave)).map(note => note + (root < 60 ? 12 : 0))
    // 先编一句两小节的旋律，之后重复它，只改结尾；重复才会让人记住
    const phrase = () => { const notes: Array<[number, number]> = []; let at = 2 + Math.floor(random() * 4); for (let s = 0; s < 32;) { notes.push([s, at]); s += [2, 4, 4, 6, 8][Math.floor(random() * 5)]; at = Math.max(0, Math.min(ladder.length - 1, at + Math.floor(random() * 5) - 2)) } return notes.slice(0, 7) }
    const a = phrase(), b = phrase()
    for (let bar = intro, count = 0; bar + 1 < track.bars; bar += 2, count++) {
      if (!full(bar)) continue
      const theme = count % 4 === 2 ? b : a
      theme.forEach(([s, at], i) => {
        const chord = voicings[bar + (s >= 16 ? 1 : 0)].map(note => note % 12)
        let note = ladder[at]
        // 强拍和句尾落在和弦音上
        if (s % 8 === 0 || i === theme.length - 1) note = ladder.reduce((best, candidate) => chord.includes(candidate % 12) && (!chord.includes(best % 12) || Math.abs(candidate - ladder[at]) < Math.abs(best - ladder[at])) ? candidate : best, note)
        const next = theme[i + 1]?.[0] ?? 32
        play(instrument, out, note, bar * 4 * beat + s * step + swing(s), Math.min(8, next - s) * step, s % 8 === 0 ? 0.85 : 0.65)
      })
    }
  }

  return sounds
}

/** 老唱片的底噪和零星的噼啪声 */
function vinylNoise(length: number, random: () => number): Float32Array {
  const data = new Float32Array(length)
  let low = 0
  for (let i = 0; i < length; i++) {
    low += (random() * 2 - 1 - low) * 0.12; data[i] += low * 0.012
    if (random() < 0.00008) { const level = 0.04 + random() * 0.08; for (let k = 0; k < 24 && i + k < length; k++) data[i + k] += (random() * 2 - 1) * level * (1 - k / 24) }
  }
  return data
}

/** 生成一首曲子。首尾相接，循环播放听不出接缝。 */
export async function renderTrack(track: LibraryTrack): Promise<RenderedMusic> {
  const seconds = trackSeconds(track), beat = 60 / track.bpm, sounds = arrange(track), random = randomFrom(track.seed + 1000)
  // 一样的音只合成一次，再按时间叠起来。整首的几千个音一起排进音频环境会耗尽内存，也慢得多
  const unique = new Map(sounds.filter(sound => sound.make).map(sound => [sound.key, sound])), notes = new Map<string, Float32Array>(), queue = [...unique.values()]
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let sound = queue.pop(); sound; sound = queue.pop()) {
      const ctx = new OfflineAudioContext(1, Math.ceil(sound.seconds! * SAMPLE_RATE), SAMPLE_RATE)
      let out: AudioNode = ctx.destination
      if (sound.bus.cutoff) { const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = sound.bus.cutoff; filter.Q.value = 0.4; filter.connect(out); out = filter }
      sound.make!(instruments(ctx, beat), out)
      notes.set(sound.key, (await ctx.startRendering()).getChannelData(0))
    }
  }))
  // 四条声道依次是干声左右、送进混响的左右
  const length = Math.ceil((seconds + TAIL) * SAMPLE_RATE), mix = new AudioBuffer({ numberOfChannels: 4, length, sampleRate: SAMPLE_RATE }), parts = [0, 1, 2, 3].map(c => mix.getChannelData(c))
  for (const { time, bus, key, gain, samples } of sounds) {
    const data = samples ?? notes.get(key)!, at = Math.round(time * SAMPLE_RATE), angle = (bus.pan + 1) * Math.PI / 4, level = gain * bus.level
    const gains = [Math.cos(angle) * level, Math.sin(angle) * level, Math.cos(angle) * level * bus.wet, Math.sin(angle) * level * bus.wet]
    for (let c = 0; c < 4; c++) { const to = parts[c], g = gains[c], end = Math.min(data.length, length - at); for (let i = 0; i < end; i++) to[at + i] += data[i] * g }
  }
  if (track.crackle) { const noise = vinylNoise(Math.round(seconds * SAMPLE_RATE), random); for (const c of [0, 1]) { const to = parts[c]; for (let i = 0; i < noise.length; i++) to[i] += noise[i] } }

  // 整首一起过混响和压缩
  const ctx = new OfflineAudioContext(2, length, SAMPLE_RATE), source = ctx.createBufferSource(), splitter = ctx.createChannelSplitter(4), dry = ctx.createChannelMerger(2), wet = ctx.createChannelMerger(2)
  const master = ctx.createDynamicsCompressor(), reverb = ctx.createConvolver(), reverbLevel = ctx.createGain(), spacious = track.category === 'calm' || track.category === 'cinematic'
  master.threshold.value = -16; master.ratio.value = 2.5; master.attack.value = 0.01; master.release.value = 0.22
  const impulse = ctx.createBuffer(2, Math.round(SAMPLE_RATE * (spacious ? 2.8 : 1.5)), SAMPLE_RATE)
  for (let c = 0; c < 2; c++) {
    const data = impulse.getChannelData(c)
    let low = 0
    for (let i = 0; i < data.length; i++) { low += (random() * 2 - 1 - low) * 0.45; data[i] = low * (1 - i / data.length) ** 3.2 }
  }
  reverb.buffer = impulse; reverbLevel.gain.value = spacious ? 0.9 : 0.5
  source.buffer = mix; source.connect(splitter)
  for (const c of [0, 1]) { splitter.connect(dry, c, c); splitter.connect(wet, c + 2, c) }
  dry.connect(master); wet.connect(reverb).connect(reverbLevel).connect(master); // 去掉听不见的超低频，高频提亮一点
  const rumble = ctx.createBiquadFilter(), air = ctx.createBiquadFilter()
  rumble.type = 'highpass'; rumble.frequency.value = 30; rumble.Q.value = 0.7
  air.type = 'highshelf'; air.frequency.value = 3500; air.gain.value = track.category === 'lofi' ? 2 : 5
  master.connect(rumble).connect(air).connect(ctx.destination)
  source.start(0)
  const rendered = await ctx.startRendering()
  const total = Math.round(seconds * SAMPLE_RATE), channels = [0, 1].map(c => {
    const data = rendered.getChannelData(c), out = data.slice(0, total)
    // 结尾没响完的余音叠回开头，循环时才接得上
    for (let i = total; i < data.length; i++) out[i - total] += data[i]
    return out
  })
  let peak = 0, energy = 0
  for (const data of channels) for (let i = 0; i < data.length; i++) { const v = Math.abs(data[i]); if (v > peak) peak = v; energy += v * v }
  const rms = Math.sqrt(energy / (total * 2)), gain = Math.min(0.89 / (peak || 1), 0.13 / (rms || 1))
  for (const data of channels) for (let i = 0; i < data.length; i++) data[i] *= gain
  return { left: channels[0], right: channels[1], sampleRate: SAMPLE_RATE }
}

/** 编码成 16 位立体声 WAV。 */
export function encodeStereoWav({ left, right, sampleRate }: RenderedMusic): Uint8Array {
  const bytes = new Uint8Array(44 + left.length * 4), view = new DataView(bytes.buffer)
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i++) bytes[at + i] = value.charCodeAt(i) }
  text(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true)
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, left.length * 4, true)
  for (let i = 0, at = 44; i < left.length; i++, at += 4) {
    view.setInt16(at, Math.max(-1, Math.min(1, left[i])) * 32767, true); view.setInt16(at + 2, Math.max(-1, Math.min(1, right[i])) * 32767, true)
  }
  return bytes
}

/** 波形：每秒多少格，每格取这一小段里的最大响度（0 ~ 1）。 */
export const PEAKS_PER_SECOND = 40
export function wavePeaks(channels: Float32Array[], sampleRate: number): Float32Array {
  const size = sampleRate / PEAKS_PER_SECOND, peaks = new Float32Array(Math.ceil((channels[0]?.length ?? 0) / size))
  for (const data of channels) for (let i = 0; i < peaks.length; i++) {
    let top = peaks[i]
    for (let k = Math.floor(i * size), end = Math.min(data.length, Math.floor((i + 1) * size)); k < end; k++) { const v = Math.abs(data[k]); if (v > top) top = v }
    peaks[i] = top
  }
  return peaks
}
