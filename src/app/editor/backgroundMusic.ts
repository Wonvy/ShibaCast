// 背景音乐：导入、预览时跟着播放、导出时要用的参数。
// 音乐按“成片的时间”铺开：画面被剪掉一段，音乐不会跟着断。
import { computed, onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { clamp, outputToSourceTime, musicGain, musicPlayLength, segmentsDuration, sourceToOutputTime, type EditorProject, type ProjectMusic, type TimeSegment } from '@/shared/editor/model'
import { PEAKS_PER_SECOND, libraryTrack, type LibraryTrack } from '@/shared/editor/musicLibrary'
import { libraryMusicFile, loadMusicPeaks, musicPeaks } from './musicFiles'

export interface BackgroundMusicContext {
  project: Ref<EditorProject | null>
  /** 播放头（源视频的时间） */
  time: Ref<number>
  playing: Ref<boolean>
  playbackRate: Ref<number>
  exporting: Ref<boolean>
  /** 成片保留的时间段 */
  segments: ComputedRef<TimeSegment[]>
  remember: () => void
  notify: (text: string, error?: boolean) => void
  t: (key: string, params?: Record<string, string | number>) => string
}

export const AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus']
const fileName = (path: string) => path.split(/[\\/]/).pop() || path

/** 读出音频文件的时长（秒）。读不了的文件会失败。 */
export function probeDuration(path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = new Audio()
    audio.preload = 'metadata'
    const timer = setTimeout(() => reject(new Error('timeout')), 15000)
    audio.onloadedmetadata = () => { clearTimeout(timer); if (Number.isFinite(audio.duration) && audio.duration > 0) resolve(audio.duration); else reject(new Error('duration')) }
    audio.onerror = () => { clearTimeout(timer); reject(new Error('load')) }
    audio.src = convertFileSrc(path)
  })
}

export function useBackgroundMusic(context: BackgroundMusicContext) {
  const { project } = context
  let player: HTMLAudioElement | null = null, playerPath = ''
  const stop = () => { if (player && !player.paused) player.pause() }

  const activeSpeeds = () =>
    project.value?.trackVisibility?.speed === false ? [] : (project.value?.speedClips ?? [])
  const activeOutroLen = () =>
    project.value?.outroCard?.enabled ? Math.max(0, project.value.outroCard.duration) : 0

  /** 让预览里的音乐跟上播放头：播放时一起放，暂停、导出时停下。 */
  function sync() {
    const music = project.value?.music
    if (!music || context.exporting.value || !context.playing.value) { stop(); return }
    const speeds = activeSpeeds()
    const total = segmentsDuration(context.segments.value, speeds, activeOutroLen())
    const outputTime = sourceToOutputTime(context.segments.value, context.time.value, speeds)
    const gain = musicGain(music, outputTime, total)
    if (outputTime >= musicPlayLength(music, total)) { stop(); return }
    if (!player || playerPath !== music.path) { stop(); player = new Audio(convertFileSrc(music.path)); player.preload = 'auto'; playerPath = music.path }
    const position = music.loop && music.duration > 0 ? (music.offset + outputTime) % music.duration : music.offset + outputTime
    // 网页里的音量最大只能到 1；超过 1 的部分只在导出时生效
    player.volume = clamp(gain)
    player.playbackRate = context.playbackRate.value
    // 差得不多就不动它，免得一直跳、声音发卡
    if (player.paused || Math.abs(player.currentTime - position) > 0.3) player.currentTime = position
    if (player.paused) player.play().catch(() => {})
  }
  watch([context.playing, context.time, context.playbackRate, context.exporting, () => project.value?.music], sync, { deep: true })
  onBeforeUnmount(() => { stop(); player = null })

  async function importMusic() {
    const p = project.value
    if (!p || context.exporting.value) return
    const picked = await open({ multiple: false, title: context.t('media.addMusic'), filters: [{ name: context.t('media.audioFiles'), extensions: AUDIO_EXTENSIONS }] }).catch(() => null)
    const path = Array.isArray(picked) ? picked[0] : picked
    if (!path) return
    const name = fileName(String(path))
    try {
      const duration = await probeDuration(String(path))
      context.remember()
      p.music = { path: String(path), name, duration, volume: 0.5, offset: 0, fadeIn: 1, fadeOut: 2, loop: true }
      context.notify(context.t('media.musicAdded', { name }))
    } catch { context.notify(context.t('media.musicFailed', { name }), true) }
  }
  /** 正在生成要使用的内置曲目 */
  const addingMusic = ref(false)
  async function useLibraryTrack(track: LibraryTrack) {
    const p = project.value
    if (!p || context.exporting.value || addingMusic.value) return
    const name = context.t(`media.track.${track.id}`)
    addingMusic.value = true
    try {
      const { path, duration } = await libraryMusicFile(track)
      if (project.value !== p || context.exporting.value) return
      context.remember()
      // 换曲子时保留已经调好的音量和淡入淡出
      const { volume = 0.5, fadeIn = 1, fadeOut = 2, loop = true } = p.music ?? {}
      p.music = { path, name, duration, volume, offset: 0, fadeIn, fadeOut, loop, library: track.id }
      context.notify(context.t('media.musicAdded', { name }))
    } catch { context.notify(context.t('media.trackFailed', { name }), true) }
    finally { addingMusic.value = false }
  }
  /** 工程里用了内置曲目，但文件不在这台电脑上（换了电脑、清理过）：重新生成一份。 */
  async function prepareMusic(p: EditorProject | null = project.value) {
    const track = libraryTrack(p?.music?.library)
    if (!p?.music || !track) return
    try {
      const { path } = await libraryMusicFile(track)
      if (p.music?.library === track.id && p.music.path !== path) p.music.path = path
    } catch { context.notify(context.t('media.trackFailed', { name: p.music?.name ?? track.id }), true) }
  }
  // ---- 时间轴上的音乐条 ----
  watch(() => project.value?.music?.path, path => { const music = project.value?.music; if (path && music) void loadMusicPeaks(path, music.duration) }, { immediate: true })
  /** 音乐在源视频时间上从哪里铺到哪里 */
  const musicSpan = computed(() => {
    const music = project.value?.music, segments = context.segments.value
    if (!music || !segments.length) return null
    const length = musicPlayLength(music, segmentsDuration(segments, activeSpeeds()))
    return { start: segments[0].start, end: outputToSourceTime(segments, length, activeSpeeds()) }
  })
  /** 时间轴波形：每一格对应成片里那一刻真正放出来的声音，算上起点、循环、淡入淡出和音量；被剪掉的地方没有声音。 */
  const timelineLevels = computed(() => {
    const music = project.value?.music, span = musicSpan.value, peaks = musicPeaks(music?.path), segments = context.segments.value, speeds = activeSpeeds()
    if (!music || !span || !peaks?.length) return null
    const settings = { ...music }, total = segmentsDuration(segments, speeds, activeOutroLen())
    return (count: number) => {
      const levels = new Float32Array(count)
      let segment = 0, from = -1
      for (let i = 0; i < count; i++) {
        const source = span.start + (span.end - span.start) * (i + 0.5) / count
        while (segment < segments.length - 1 && source >= segments[segment].end) segment++
        if (source < segments[segment].start || source >= segments[segment].end) { from = -1; continue }
        const output = sourceToOutputTime(segments, source, speeds), position = settings.loop ? (settings.offset + output) % settings.duration : settings.offset + output
        const to = Math.floor(position * PEAKS_PER_SECOND)
        // 一格可能跨过好几个取样，取其中最响的
        if (from < 0 || to < from || to - from > 400) from = to
        let top = 0
        for (let k = from; k <= to; k++) top = Math.max(top, peaks[k] ?? 0)
        levels[i] = top * Math.min(1, musicGain(settings, output, total) * 2)
        from = to
      }
      return levels
    }
  })
  function updateMusic(patch: Partial<ProjectMusic>) {
    const music = project.value?.music
    if (!music || context.exporting.value) return
    Object.assign(music, patch)
    music.offset = clamp(music.offset, 0, Math.max(0, music.duration - 0.05))
  }
  function removeMusic() {
    const p = project.value
    if (!p?.music || context.exporting.value) return
    context.remember(); stop()
    delete p.music
  }
  /** 导出请求里的背景音乐参数；没有音乐、音量为 0 时不带。 */
  function musicForExport(): { path: string; volume: number; offset: number; fadeIn: number; fadeOut: number; loop: boolean; duration: number } | undefined {
    const music = project.value?.music
    if (!music || music.volume <= 0) return undefined
    const duration = musicPlayLength(music, segmentsDuration(context.segments.value, activeSpeeds(), activeOutroLen()))
    return duration > 0 ? { path: music.path, volume: music.volume, offset: music.offset, fadeIn: music.fadeIn, fadeOut: music.fadeOut, loop: music.loop, duration } : undefined
  }
  return { useLibraryTrack, addingMusic, prepareMusic, musicSpan, timelineLevels, importMusic, updateMusic, removeMusic, musicForExport, stopMusic: stop }
}
