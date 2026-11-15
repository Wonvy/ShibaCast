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
  /** 音轨从源视频的这个时间点开始取（秒）；裁剪掉开头时与画面保持一致。 */
  audioStart?: number
  audioMode: 'separate' | 'mix' | 'none'
}
export const startExport = (request: ExportRequest) => invoke<string>('start_editor_export', { request })
export const pushExportFrame = (exportId: string, frameIndex: number, rgbaBase64: string) =>
  invoke<void>('push_editor_export_frame', { exportId, frameIndex, rgbaBase64 })
export const finishExport = (exportId: string) => invoke<string>('finish_editor_export', { exportId })
export const cancelExport = (exportId: string) => invoke<void>('cancel_editor_export', { exportId })
