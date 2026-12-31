// 录制前后的本机设置：录制时是否隐藏主窗口、录完之后做什么、新工程是否自动启用三维展示或三维运镜预设。
// 设置界面在 RecordingPanel，实际执行在 MainView（它在任何标签页下都存在）。
import type { Scene3DPresetId } from './editor/model'

export const HIDE_MAIN_KEY = 'recording_hide_main'
export const AFTER_RECORDING_KEY = 'recording_after'
export const DEFAULT_3D_PRESET_KEY = 'recording_default_3d_preset'

export type AfterRecording = 'stay' | 'editor' | 'folder'
export type Default3DPreset = Exclude<Scene3DPresetId, 'custom'>

const VALID_DEFAULT_3D: ReadonlySet<string> = new Set([
  'off',
  'cinema',
  'orbit',
  'intro',
  'swing',
  'left',
  'right',
  'isometric',
  'float',
  'follow',
])

/** 默认隐藏：全屏录制时主窗口总会挡在画面里。 */
export function storedHideMain(): boolean {
  return localStorage.getItem(HIDE_MAIN_KEY) !== '0'
}

export function storedAfterRecording(): AfterRecording {
  const stored = localStorage.getItem(AFTER_RECORDING_KEY)
  return stored === 'editor' || stored === 'folder' ? stored : 'stay'
}

export function storedDefault3DPreset(): Default3DPreset {
  const stored = localStorage.getItem(DEFAULT_3D_PRESET_KEY)
  if (stored && VALID_DEFAULT_3D.has(stored)) {
    return stored as Default3DPreset
  }
  return 'off'
}
