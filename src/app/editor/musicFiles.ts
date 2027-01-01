// 背景音乐的文件和波形：内置曲目用到时才生成并存成 WAV；波形按音乐文件缓存。
import { reactive } from 'vue'
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { encodeStereoWav, renderTrack, trackFileId, trackSeconds, wavePeaks, type LibraryTrack, type RenderedMusic } from '@/shared/editor/musicLibrary'

/** 各音乐文件的波形（每秒 PEAKS_PER_SECOND 格）；null 表示读不出来 */
const peaksByPath = reactive<Record<string, Float32Array | null>>({})
/** 太长的音频整个解码会占掉大量内存，不画波形 */
const MAX_WAVEFORM_SECONDS = 20 * 60
const WAVEFORM_RATE = 8000
const pending = new Set<string>()

export const musicPeaks = (path: string | undefined): Float32Array | null => (path ? peaksByPath[path] : null) ?? null
/** 在后台读出一个音乐文件的波形；已经有了就不重复读。 */
export async function loadMusicPeaks(path: string, duration: number) {
  if (path in peaksByPath || pending.has(path)) return
  if (duration > MAX_WAVEFORM_SECONDS) { peaksByPath[path] = null; return }
  pending.add(path)
  try {
    const response = await fetch(convertFileSrc(path))
    if (!response.ok) throw new Error(String(response.status))
    const audio = await new OfflineAudioContext(1, 1, WAVEFORM_RATE).decodeAudioData(await response.arrayBuffer())
    peaksByPath[path] = wavePeaks(Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c)), audio.sampleRate)
  } catch { peaksByPath[path] = null }
  finally { pending.delete(path) }
}

// 刚生成的几首留在内存里：试听完点“使用”不用再等一遍
const rendered = new Map<string, Promise<RenderedMusic>>()
export function renderedTrack(track: LibraryTrack): Promise<RenderedMusic> {
  let result = rendered.get(track.id)
  if (!result) {
    result = renderTrack(track)
    rendered.set(track.id, result)
    result.catch(() => rendered.delete(track.id))
    if (rendered.size > 3) rendered.delete(rendered.keys().next().value!)
  }
  return result
}

/** 内置曲目的文件位置；还没有就生成一份。 */
export async function libraryMusicFile(track: LibraryTrack): Promise<{ path: string; duration: number }> {
  const id = trackFileId(track), duration = trackSeconds(track)
  const existing = await invoke<string | null>('library_music_path', { id })
  if (existing) return { path: existing, duration }
  const music = await renderedTrack(track)
  const path = await invoke<string>('save_library_music', encodeStereoWav(music), { headers: { 'x-music-id': id } })
  peaksByPath[path] = wavePeaks([music.left, music.right], music.sampleRate)
  return { path, duration }
}
