import { invoke } from '@tauri-apps/api/core'

export interface EditorSourceInfo {
  videoPath: string
  width: number
  height: number
  duration: number
  fps: number
  cursorBaked: boolean
  mouseEvents: unknown[]
  keyboardEvents: unknown[]
  capture: Record<string, unknown> | null
  audioTracks: number
}

export const loadSource = (videoPath: string) => invoke<EditorSourceInfo>('load_editor_source', { videoPath })
export const loadProjectFile = (path: string) => invoke<unknown>('load_editor_project', { path })
export const saveProjectFile = (path: string, project: unknown) => invoke<string>('save_editor_project', { path, project })
export interface ExportRequest {
  sourcePath: string
  outputPath: string
  width: number
  height: number
  fps: number
  frameCount: number
  /** 导出保留的时间段（源视频时间，秒）；音轨按同样的段截取。空数组表示整段。 */
  audioSegments?: Array<[number, number]>
  /** 带倍速的分段源视频时间 [start, end, speed]；有区间变速时按每段倍速做 atempo 变速拼接。 */
  audioTimedSegments?: Array<[number, number, number]>
  /** 各音轨的音量（按音轨序号），0 为静音。 */
  audioVolumes?: number[]
  audioMode: 'separate' | 'mix' | 'none'
  /** 背景音乐：duration 是它在成片里一共放多长（秒）。有音乐时所有声音混成一条音轨。 */
  music?: { path: string; volume: number; offset: number; fadeIn: number; fadeOut: number; loop: boolean; duration: number }
  /** 声音片段：at 是它在成片里第几秒开始，offset 是从文件的第几秒放起，duration 是放多长。有声音片段时所有声音混成一条音轨。 */
  sounds?: Array<{ path: string; at: number; offset: number; duration: number; volume: number; fadeIn: number; fadeOut: number }>
  /** 自动合成的键鼠与运镜音效（16-bit PCM WAV Base64）。存在时与原声及背景音乐自动混音。 */
  sfxWavBase64?: string
}
export const startExport = (request: ExportRequest) => invoke<string>('start_editor_export', { request })
/** 把一帧画面（原始 RGBA 字节）交给后端的编码器。字节直接作为请求体传，不经过 JSON 和 Base64；任务 id 和帧序号放在请求头里。 */
export const pushExportFrame = (exportId: string, frameIndex: number, rgba: Uint8Array) =>
  invoke<void>('push_editor_export_frame', rgba, { headers: { 'x-export-id': exportId, 'x-frame-index': String(frameIndex) } })
export const finishExport = (exportId: string) => invoke<string>('finish_editor_export', { exportId })
export const cancelExport = (exportId: string) => invoke<void>('cancel_editor_export', { exportId })
