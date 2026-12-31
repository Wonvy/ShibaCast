// 背景音乐：导入、预览时跟着播放、导出时要用的参数。
// 音乐按“成片的时间”铺开：画面被剪掉一段，音乐不会跟着断。
import { onBeforeUnmount, watch, type ComputedRef, type Ref } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { clamp, musicGain, musicPlayLength, segmentsDuration, sourceToOutputTime, type EditorProject, type ProjectMusic, type TimeSegment } from '@/shared/editor/model'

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

const AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus']
const fileName = (path: string) => path.split(/[\\/]/).pop() || path

/** 读出音频文件的时长（秒）。读不了的文件会失败。 */
function probeDuration(path: string): Promise<number> {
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
  return { importMusic, updateMusic, removeMusic, musicForExport, stopMusic: stop }
}
