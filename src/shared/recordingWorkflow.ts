// 录制前后的两个本机设置：录制时是否隐藏主窗口、录完之后做什么。
// 设置界面在 RecordingPanel，实际执行在 MainView（它在任何标签页下都存在）。

export const HIDE_MAIN_KEY = 'recording_hide_main'
export const AFTER_RECORDING_KEY = 'recording_after'

export type AfterRecording = 'stay' | 'editor' | 'folder'

/** 默认隐藏：全屏录制时主窗口总会挡在画面里。 */
export function storedHideMain(): boolean {
  return localStorage.getItem(HIDE_MAIN_KEY) !== '0'
}

export function storedAfterRecording(): AfterRecording {
  const stored = localStorage.getItem(AFTER_RECORDING_KEY)
  return stored === 'editor' || stored === 'folder' ? stored : 'stay'
}
