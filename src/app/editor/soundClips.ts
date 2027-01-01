// 声音片段：配音、提示音、别的录音。放在时间轴上的某一刻，可以移动、裁短、调音量、淡入淡出。
// 起点跟着画面走（源视频的时间）；开始放之后按成片的时间连续播放，中间剪掉画面不会让声音断开。
import { computed, onBeforeUnmount, watch, type ComputedRef, type Ref } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { MAX_SOUND_CLIPS, clamp, makeId, outputToSourceTime, segmentsDuration, soundGain, sourceToOutputTime, type EditorProject, type SoundClip, type SpeedClip, type TimeSegment } from '@/shared/editor/model'
import { AUDIO_EXTENSIONS, probeDuration } from './backgroundMusic'
import { PEAKS_PER_SECOND } from '@/shared/editor/musicLibrary'
import { loadMusicPeaks, musicPeaks } from './musicFiles'

export interface SoundClipsContext {
  project: Ref<EditorProject | null>
  time: Ref<number>
  duration: ComputedRef<number>
  playing: Ref<boolean>
  playbackRate: Ref<number>
  exporting: Ref<boolean>
  segments: ComputedRef<TimeSegment[]>
  speeds: () => SpeedClip[]
  outro: () => number
  selected: Ref<string | null>
  remember: () => void
  notify: (text: string, error?: boolean) => void
  t: (key: string, params?: Record<string, string | number>) => string
  startPointerOperation: (move: (event: PointerEvent) => void, onFinish?: () => void) => void
}
export interface ExportSound { path: string; at: number; offset: number; duration: number; volume: number; fadeIn: number; fadeOut: number }
export const MIN_SOUND = 0.1

export function useSoundClips(context: SoundClipsContext) {
  const { project, t } = context
  const sounds = computed<SoundClip[]>(() => [...(project.value?.sounds ?? [])].sort((a, b) => a.start - b.start))
  const selectedSound = computed(() => sounds.value.find(sound => sound.id === context.selected.value))
  const find = (id: string) => project.value?.sounds?.find(sound => sound.id === id)
  const editable = () => !!project.value && !context.exporting.value
  const output = (source: number) => sourceToOutputTime(context.segments.value, source, context.speeds())
  const source = (time: number) => outputToSourceTime(context.segments.value, time, context.speeds())

  /** 波形的每一格对应那一刻真正放出来的声音，算上裁剪、变速、音量和淡入淡出 */
  function levelsOf(sound: SoundClip, end: number) {
    const peaks = musicPeaks(sound.path), segments = context.segments.value, speeds = context.speeds()
    if (!peaks?.length) return null
    const from = sourceToOutputTime(segments, sound.start, speeds)
    return (count: number) => {
      const levels = new Float32Array(count)
      for (let i = 0; i < count; i++) {
        const [at, next] = [i, i + 1].map(step => sourceToOutputTime(segments, sound.start + (end - sound.start) * step / count, speeds) - from)
        let top = 0
        for (let k = Math.floor((sound.offset + at) * PEAKS_PER_SECOND), last = Math.min(k + 400, Math.floor((sound.offset + next) * PEAKS_PER_SECOND)); k <= last; k++) top = Math.max(top, peaks[k] ?? 0)
        levels[i] = top * Math.min(1, soundGain(sound, at))
      }
      return levels
    }
  }
  /** 每个声音在时间轴上占的范围（源视频时间）和所在的行：互相重叠的分到不同的行 */
  const layout = computed(() => {
    const ends: number[] = []
    return sounds.value.map(sound => {
      const from = output(sound.start), end = Math.max(sound.start + 0.05, source(from + sound.length))
      let row = ends.findIndex(last => last <= sound.start + 1e-6)
      if (row < 0) row = ends.length
      ends[row] = end
      return { sound, row, start: sound.start, end, levels: levelsOf({ ...sound }, end) }
    })
  })
  const rowCount = computed(() => layout.value.reduce((most, item) => Math.max(most, item.row + 1), 0))

  // ---------- 预览 ----------
  const players = new Map<string, { audio: HTMLAudioElement; path: string }>()
  const stopPlayer = (id: string) => { const player = players.get(id); if (player) { player.audio.pause(); player.audio.removeAttribute('src'); players.delete(id) } }
  function sync() {
    const list = project.value?.sounds ?? [], active = !context.exporting.value && context.playing.value
    for (const id of [...players.keys()]) if (!list.some(sound => sound.id === id)) stopPlayer(id)
    const now = active ? output(context.time.value) : 0
    for (const sound of list) {
      const at = now - output(sound.start), existing = players.get(sound.id)
      if (!active || at < 0 || at >= sound.length || sound.muted) { if (existing && !existing.audio.paused) existing.audio.pause(); continue }
      if (existing && existing.path !== sound.path) stopPlayer(sound.id)
      let player = players.get(sound.id)
      if (!player) { player = { audio: new Audio(convertFileSrc(sound.path)), path: sound.path }; player.audio.preload = 'auto'; players.set(sound.id, player) }
      const { audio } = player, position = sound.offset + at
      // 网页里的音量最大只能到 1；超过 1 的部分只在导出时生效
      audio.volume = clamp(soundGain(sound, at)); audio.playbackRate = context.playbackRate.value
      if (audio.paused || Math.abs(audio.currentTime - position) > 0.3) audio.currentTime = position
      if (audio.paused) audio.play().catch(() => {})
    }
  }
  watch([context.playing, context.time, context.playbackRate, context.exporting, () => project.value?.sounds], sync, { deep: true })
  onBeforeUnmount(() => { for (const id of [...players.keys()]) stopPlayer(id) })
  watch(() => (project.value?.sounds ?? []).map(sound => sound.path).join('\n'), () => { for (const sound of project.value?.sounds ?? []) void loadMusicPeaks(sound.path, sound.duration) }, { immediate: true })

  // ---------- 添加和修改 ----------
  async function importSounds() {
    const p = project.value
    if (!p || !editable()) return
    const picked = await open({ multiple: true, title: t('sound.import'), filters: [{ name: t('media.audioFiles'), extensions: AUDIO_EXTENSIONS }] }).catch(() => null)
    const paths = (Array.isArray(picked) ? picked : picked ? [picked] : []).map(String)
    if (!paths.length) return
    const loaded: SoundClip[] = [], failed: string[] = []
    // 从播放头开始，选了几个就一个接一个排下去
    let at = output(Math.min(context.time.value, Math.max(0, context.duration.value - 0.01)))
    for (const path of paths) {
      const name = path.split(/[\\/]/).pop() || path
      try {
        const duration = await probeDuration(path)
        loaded.push({ id: makeId(), path, name, duration, start: Math.min(source(at), Math.max(0, context.duration.value - 0.01)), offset: 0, length: duration, volume: 1, fadeIn: 0, fadeOut: 0 })
        at += duration
      } catch { failed.push(name) }
    }
    if (project.value !== p || !editable()) return
    const room = MAX_SOUND_CLIPS - (p.sounds?.length ?? 0), added = loaded.slice(0, room)
    if (added.length) {
      context.remember(); if (!p.sounds) p.sounds = []; p.sounds.push(...added); context.selected.value = added[0].id
      context.notify(added.length === 1 ? t('sound.added', { name: added[0].name }) : t('sound.addedCount', { count: added.length }))
    }
    if (loaded.length > room) context.notify(t('sound.limit', { count: MAX_SOUND_CLIPS }), true)
    if (failed.length) context.notify(t('media.musicFailed', { name: failed.join('、') }), true)
  }
  /** 保证各个数值互相合得上：不超出文件，淡入淡出不超过片段长度 */
  function tidy(sound: SoundClip) {
    sound.offset = clamp(sound.offset, 0, Math.max(0, sound.duration - MIN_SOUND))
    sound.length = clamp(sound.length, Math.min(MIN_SOUND, sound.duration), sound.duration - sound.offset)
    sound.start = clamp(sound.start, 0, Math.max(0, context.duration.value - 0.01))
    sound.volume = clamp(sound.volume, 0, 2)
    sound.fadeIn = clamp(sound.fadeIn, 0, sound.length); sound.fadeOut = clamp(sound.fadeOut, 0, sound.length - sound.fadeIn)
  }
  function updateSound(id: string, patch: Partial<SoundClip>) { const sound = find(id); if (sound && editable()) { Object.assign(sound, patch); tidy(sound) } }
  function removeSound(id: string) {
    const p = project.value
    if (!p?.sounds || !editable()) return
    context.remember(); stopPlayer(id)
    p.sounds = p.sounds.filter(sound => sound.id !== id)
    if (!p.sounds.length) delete p.sounds
    if (context.selected.value === id) context.selected.value = null
  }
  /** 在播放头处把一个声音切成两段，之后可以分别移动或删掉 */
  function splitSound(id: string) {
    const sound = find(id), p = project.value
    if (!sound || !p?.sounds || !editable()) return
    const at = output(context.time.value) - output(sound.start)
    if (at < MIN_SOUND || sound.length - at < MIN_SOUND) { context.notify(t('sound.splitHint'), true); return }
    if (p.sounds.length >= MAX_SOUND_CLIPS) { context.notify(t('sound.limit', { count: MAX_SOUND_CLIPS }), true); return }
    context.remember()
    const rest: SoundClip = { ...sound, id: makeId(), start: context.time.value, offset: sound.offset + at, length: sound.length - at, fadeIn: 0 }
    sound.length = at; sound.fadeOut = 0
    tidy(sound); tidy(rest); p.sounds.push(rest); context.selected.value = rest.id
  }
  /** 在时间轴上拖：中间是移动，两端是裁掉开头或结尾。perSecond 是时间轴上一秒有多少像素。 */
  function dragSound(event: PointerEvent, id: string, edge: 'move' | 'start' | 'end', perSecond: number) {
    const sound = find(id)
    if (!sound || event.button !== 0) return
    context.selected.value = id
    if (!editable() || !(perSecond > 0)) return
    const from = event.clientX, initial = { ...sound }, begin = output(initial.start)
    let moved = false
    context.startPointerOperation(move => {
      const pixels = move.clientX - from
      if (!moved && Math.abs(pixels) < 3) return
      if (!moved) { moved = true; context.remember() }
      const target = find(id)
      if (!target) return
      if (edge === 'move') target.start = initial.start + pixels / perSecond
      else if (edge === 'end') target.length = output(source(begin + initial.length) + pixels / perSecond) - begin
      else {
        // 拖开头时结尾不动：起点往后多少，就从文件里跳过多少；不能往前超过文件开头
        const start = clamp(initial.start + pixels / perSecond, 0, context.duration.value), shift = clamp(output(start) - begin, -initial.offset, initial.length - MIN_SOUND)
        target.start = source(begin + shift); target.offset = initial.offset + shift; target.length = initial.length - shift
      }
      tidy(target)
    })
  }
  /** 导出请求里的声音；静音、音量为 0 或者起点已经被剪到成片之外的不带。 */
  function soundsForExport(): ExportSound[] {
    const total = segmentsDuration(context.segments.value, context.speeds(), context.outro())
    return sounds.value.filter(sound => !sound.muted && sound.volume > 0).flatMap(sound => {
      const at = output(sound.start), duration = Math.min(sound.length, total - at)
      // 结尾超出成片时提前截断，淡出也跟着收在片尾
      return duration > 0.01 ? [{ path: sound.path, at, offset: sound.offset, duration, volume: sound.volume, fadeIn: Math.min(sound.fadeIn, duration), fadeOut: Math.min(sound.fadeOut, duration) }] : []
    })
  }
  return { sounds, selectedSound, soundLayout: layout, soundRows: rowCount, importSounds, updateSound, removeSound, splitSound, dragSound, soundsForExport }
}
