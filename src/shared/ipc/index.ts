import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { TimelineEvent, Preset, AppSettings, OverlayLayout, ActiveAppInfo } from '../types'

// Session commands
export const startListening = () => invoke<void>('start_listening')
export const stopListening = () => invoke<void>('stop_listening')
export const pauseListening = () => invoke<void>('pause_listening')
export const resumeListening = () => invoke<void>('resume_listening')

// Settings commands
export const getSettings = (): Promise<AppSettings> => invoke('get_settings')
export const updateSettings = (settings: AppSettings) => invoke<void>('update_settings', { patch: settings })

// Preset commands
export const listPresets = (): Promise<Preset[]> => invoke('list_presets')
export const importPreset = (filePath: string): Promise<Preset> => invoke('import_preset', { filePath })
export const setActivePreset = (presetId: string | null) => invoke<void>('set_active_preset', { presetId })
export const getActivePreset = (): Promise<Preset | null> => invoke('get_active_preset')
export const updateEnabledPresets = (presetIds: string[]) => invoke<void>('update_enabled_presets', { presetIds })
export const savePreset = (preset: Preset) => invoke<void>('save_preset', { preset })
export const incrementMappingClickCount = (presetId: string, keys: string) => invoke<void>('increment_mapping_click_count', { presetId, keys })

// Overlay commands
export const overlayShow = () => invoke<void>('overlay_show')
export const overlayHide = () => invoke<void>('overlay_hide')
export const overlaySetLocked = (locked: boolean) => invoke<void>('overlay_set_locked', { locked })
export const overlayUpdateLayout = (layout: OverlayLayout) => invoke<void>('overlay_update_layout', { layout })
export const overlaySetPosition = (x: number, y: number) => invoke<void>('overlay_set_position', { x, y })

// Screencast Keys window commands (independent interactive window)
export const screencastKeysShow = () => invoke<void>('screencast_keys_show')
export const screencastKeysHide = () => invoke<void>('screencast_keys_hide')
export const screencastKeysSetClickThrough = (ignore: boolean) =>
  invoke<void>('screencast_keys_set_click_through', { ignore })
export const screencastKeysSetPosition = (x: number, y: number) =>
  invoke<void>('screencast_keys_set_position', { x, y })
export const screencastKeysDebugEmitMouseEvent = (kind: 'click' | 'right_click' | 'wheel') =>
  invoke<void>('screencast_keys_debug_emit_mouse_event', { kind })
export const screencastKeysToggleDevtools = () =>
  invoke<void>('screencast_keys_toggle_devtools')

// Debug commands
export const getActiveApp = (): Promise<ActiveAppInfo> => invoke('get_active_app')
export const testKeyEvent = (keys: string[], label?: string): Promise<void> => 
  invoke('test_key_event', { keys, label })

// Recording commands
export interface RecordingRect {
  x: number
  y: number
  width: number
  height: number
}

export interface StartRecordingRequest {
  mode: 'fullscreen' | 'region' | 'window'
  rect: RecordingRect | null
  window_id: string | null
  output_path: string
  show_cursor?: boolean
  quality?: 'highest' | 'high' | 'medium' | 'low' | 'lowest' // 清晰度设置
  screen_id?: number // 多显示器支持：屏幕 ID
  record_mouse?: boolean // 是否记录鼠标事件
  record_keyboard?: boolean // 是否记录键盘事件
  record_all_keys?: boolean // 记录所有按键
  record_modifier_keys_only?: boolean // 仅记录组合键（如 Ctrl+C、Alt+Tab）
  framerate?: string // 帧率：30, 60, 24 等
  encoder?: string // 编码器：libx264, libx265, vp9 等
  bitrate?: string // 比特率：high, medium, low
  audio?: string // 音频：system, microphone, both, none
  resolution?: 'source' | '1080p' | '1440p' | '2160p'
}

export interface WindowInfo {
  id: string
  title: string
  rect: RecordingRect
  is_minimized: boolean
  is_maximized: boolean
  is_visible: boolean
  process_name?: string | null
  process_path?: string | null
  icon?: string | null
}

export const startRecording = (request: StartRecordingRequest): Promise<void> => 
  invoke('start_recording', { request })

export const stopRecording = (): Promise<void> => invoke('stop_recording')
export interface RecordingStatus { recording: boolean; paused: boolean; output_path: string | null; capture_rect: RecordingRect | null; busy: boolean }
/** 把选区窗口裁剪成只剩这些矩形（物理像素 [x, y, 宽, 高]），并同步真实 DOM 交互热区给鼠标穿透控制器。 */
export const setRegionSelectorShape = (
  rects: Array<[number, number, number, number]>,
  toolbarRects?: Array<[number, number, number, number]>,
  hitRects?: Array<[number, number, number, number]>,
  shaped?: boolean,
): Promise<void> => invoke('set_region_selector_shape', { rects, toolbarRects, hitRects, shaped })
/** 把录制悬浮条放到指定位置（物理像素）并显示。 */
export const recordBarPlace = (bounds: { x: number; y: number; width: number; height: number }): Promise<void> => invoke('record_bar_place', bounds)
/** 这台电脑上可用的硬件编码器名称；没有时为空字符串。 */
export const detectHardwareEncoder = (): Promise<string> => invoke('detect_hardware_encoder')
/** 后端主动发来的提示（例如磁盘快满时自动停止了录制）。 */
export const onRecordingNotice = (callback: (message: string) => void) =>
  listen<{ message: string }>('recording-notice', event => callback(event.payload.message))
/** 注册录制用的全局快捷键，传 null 表示不使用。返回每一个没注册上的原因。 */
export const setRecordingHotkeys = (toggle: string | null, pause: string | null) =>
  invoke<{ toggle: 'taken' | 'invalid' | null; pause: 'taken' | 'invalid' | null } | null>('set_recording_hotkeys', { toggle, pause })
/** 全局快捷键要求开始录制，或取消正在进行的倒计时。停止和暂停由后端直接完成。 */
export const onRecordingHotkey = (callback: (action: 'start' | 'cancel') => void) =>
  listen<'start' | 'cancel'>('recording-hotkey', event => callback(event.payload))
export const getRecordingStatus = (): Promise<RecordingStatus> => invoke('get_recording_status')

export const openFolder = (path: string): Promise<void> => invoke('open_folder', { path })
export const openFolderAndSelectFile = (filePath: string): Promise<void> => 
  invoke('open_folder_and_select_file', { filePath })
/** 重命名录屏（附属文件一起改名）；newName 不含扩展名。返回新的路径。 */
export const renameVideo = (videoPath: string, newName: string): Promise<string> => invoke('rename_video', { videoPath, newName })

export const deleteVideo = (videoPath: string, mouseDataPath: string | null): Promise<void> => 
  invoke('delete_video', { videoPath, mouseDataPath: mouseDataPath || null })

export const setRecordingUiState = (recording: boolean, paused: boolean): Promise<void> =>
  invoke('set_recording_ui_state', { recording, paused })

export const setRegionSelectorRect = (rect: RecordingRect): Promise<void> =>
  invoke('set_region_selector_rect', { rect })

export const getWindows = (): Promise<WindowInfo[]> => invoke('get_windows')
export const focusWindow = (windowId: string): Promise<void> => invoke('focus_window', { windowId })

export interface AppInfo {
  name: string
  icon: string | null
  window_count: number
  windows: WindowInfo[]
}

export const getApps = (): Promise<AppInfo[]> => invoke('get_apps')

export interface ScreenInfo {
  id: number
  name: string
  x: number
  y: number
  width: number
  height: number
  is_primary: boolean
  /** 去掉任务栏后的可用区域（物理像素）；部分系统拿不到。 */
  work_area?: { x: number; y: number; width: number; height: number } | null
  /** 这块屏幕的缩放比例（1 = 100%）；部分系统拿不到。 */
  scale?: number | null
}

export const getScreens = (): Promise<ScreenInfo[]> => invoke('get_screens')
export const getWindowAtPoint = (x: number, y: number): Promise<WindowInfo | null> => 
  invoke('get_window_at_point', { x, y })
export const getGlobalMousePosition = async (): Promise<{ x: number; y: number }> => {
  // Rust 侧返回的是 (i32, i32)，在 JS 侧会反序列化为 [x, y]
  const res = await invoke<[number, number]>('get_global_mouse_position')
  return { x: res[0], y: res[1] }
}
export const captureScreenRegion = (x: number, y: number, width: number, height: number): Promise<string> =>
  invoke('capture_screen_region', { x, y, width, height })

export interface RawRgbaFrame {
  width: number
  height: number
  rgba_base64: string
}

export const captureScreenRegionRaw = (x: number, y: number, width: number, height: number): Promise<RawRgbaFrame | null> =>
  invoke('capture_screen_region_raw', { x, y, width, height })

// Region selector commands
export const regionSelected = (rect: RecordingRect): Promise<void> =>
  invoke('region_selected', { rect })

export const showRegionSelector = (): Promise<void> => invoke('show_region_selector')
export const closeRegionSelector = (): Promise<void> => invoke('close_region_selector')
export const cancelRegionSelection = (): Promise<void> => invoke('cancel_region_selection')
export const setRegionSelectorClickThrough = (ignore: boolean): Promise<void> => 
  invoke('set_region_selector_click_through', { ignore })

export const onRegionSelected = (callback: (rect: RecordingRect) => void) => {
  return listen<{ rect: RecordingRect }>('region-selected', (event) => {
    callback(event.payload.rect)
  })
}

export const onRegionSelectionCancelled = (callback: () => void) => {
  return listen('region-selection-cancelled', () => {
    callback()
  })
}

/** 显示摄像头画中画窗口；size 是边长，shape 是圆形、圆角或方形。只改大小时窗口就地缩放。 */
export const cameraWindowShow = (size: number, shape: CameraShape): Promise<void> => invoke('camera_window_show', { size, shape })
export type CameraShape = 'circle' | 'rounded' | 'square'
/** 摄像头小窗边长的范围（逻辑像素），与后端一致。 */
export const CAMERA_MIN_SIZE = 100, CAMERA_MAX_SIZE = 640
export interface CameraMenuRequest {
  shape: CameraShape; size: number; mirrored: boolean; deviceId: string
  devices: Array<{ id: string; label: string }>
  /** 已经翻译好的菜单文字 */
  labels: Record<string, string>
}
/** 在摄像头小窗上弹出系统右键菜单。 */
export const cameraWindowMenu = (request: CameraMenuRequest): Promise<void> => invoke('camera_window_menu', { request })
/** 摄像头小窗的右键菜单或 Ctrl + 滚轮改了设置。action: shape / size / mirror / device / close。 */
export const onCameraMenu = (callback: (event: { action: string; value: string }) => void) =>
  listen<{ action: string; value: string }>('camera-menu', event => callback(event.payload))
/** 在浏览器里打开下载页面。 */
export const openReleasesPage = (): Promise<void> => invoke('open_releases_page')
export const cameraWindowHide = (): Promise<void> => invoke('camera_window_hide')
/** 显示或收起主窗口（录制时收起，结束后恢复）。 */
export const setMainWindowVisible = (visible: boolean): Promise<void> => invoke('set_main_window_visible', { visible })
/** 在屏幕中央显示倒计时的剩余秒数。 */
export const countdownWindowShow = (seconds: number): Promise<void> => invoke('countdown_window_show', { seconds })
export const countdownWindowHide = (): Promise<void> => invoke('countdown_window_hide')

/** 后端每秒报告一次已录制的时长（不含暂停）。 */
export const onRecordingElapsed = (callback: (state: { recording: boolean; paused: boolean; seconds: number }) => void) =>
  listen<{ recording: boolean; paused: boolean; seconds: number }>('recording-elapsed', event => callback(event.payload))

export const onRecordingStateChanged = (callback: (state: { recording: boolean; paused: boolean }) => void) => {
  return listen<{ recording: boolean; paused: boolean }>('recording-state-changed', (event) => {
    callback(event.payload)
  })
}

export const onRecordingStopped = (callback: (event: { output_path: string }) => void) => {
  return listen<{ output_path: string }>('recording-stopped', (event) => {
    callback(event.payload)
  })
}

// Event listeners
export const onKeyEvent = (callback: (event: TimelineEvent) => void) => {
  return listen<TimelineEvent>('key-event', (event) => {
    callback(event.payload)
  })
}

export const onActiveAppChanged = (callback: (info: { app_id: string; app_name: string }) => void) => {
  return listen<{ app_id: string; app_name: string }>('active-app-changed', (event) => {
    callback(event.payload)
  })
}

export const onError = (callback: (message: string) => void) => {
  return listen<{ message: string }>('error', (event) => {
    callback(event.payload.message)
  })
}

export const onPermissionRequired = (callback: (permission: string, message: string) => void) => {
  return listen<{ permission: string; message: string }>('permission-required', (event) => {
    callback(event.payload.permission, event.payload.message)
  })
}

export const onSessionStateChanged = (callback: (state: { active: boolean; paused: boolean }) => void) => {
  return listen<{ active: boolean; paused: boolean }>('session-state-changed', (event) => {
    callback(event.payload)
  })
}

// Mouse event interface
export interface MouseEventPayload {
  event_type: string
  x: number
  y: number
  timestamp: number
  button?: string
  delta?: number
}

export const onMouseEvent = (callback: (event: MouseEventPayload) => void) => {
  return listen<MouseEventPayload>('mouse-event', (event) => {
    callback(event.payload)
  })
}

// Video player commands
export interface VideoInfo {
  path: string
  name: string
  size: number
  modified: number
  hasMouseData: boolean
  mouseDataPath?: string
}

export const getVideoList = (folderPath?: string): Promise<VideoInfo[]> => 
  invoke('get_video_list', { folderPath: folderPath || null })
export const openVideoPlayer = (videoPath: string, mouseDataPath: string | null): Promise<void> => 
  invoke('open_video_player', { videoPath, mouseDataPath })
export const convertMkvToMp4 = (inputPath: string): Promise<string> => 
  invoke('convert_mkv_to_mp4', { inputPath })
export const transcodeToPlayableMp4 = (inputPath: string): Promise<string> =>
  invoke('transcode_to_playable_mp4', { inputPath })


// ---------- 运行环境自检 ----------
export interface ToolStatus { name: string; available: boolean; path: string; version: string | null }
export interface PermissionStatus { id: string; label: string; description: string; granted: boolean }
export interface SetupStatus {
  platform: 'windows' | 'macos' | 'linux' | string
  tools: ToolStatus[]
  permissions: PermissionStatus[]
  audio: { system: boolean; microphone: boolean; microphoneMissing?: boolean }
  ready: boolean
}
export const getSetupStatus = (): Promise<SetupStatus> => invoke('get_setup_status')
export const requestSystemPermission = (id: string): Promise<void> => invoke('request_system_permission', { id })
export const restartApp = (): Promise<void> => invoke('restart_app')
/** 导出诊断信息（环境信息 + 最近的日志）到指定文件。frontend 是界面自己收集的状态。 */
export const exportDiagnostics = (path: string, frontend: string): Promise<string> => invoke('export_diagnostics', { path, frontend })
/** 在文件管理器里打开日志文件夹。 */
export const openLogFolder = (): Promise<void> => invoke('open_log_folder')
/** 告诉后端界面语言：后端返回的报错会用中文或英文。 */
export const setBackendLanguage = (code: string): Promise<void> => invoke('set_backend_language', { code })
/** 更新系统托盘菜单的文字（跟随界面语言）。 */
export const setTrayLabels = (labels: { show: string; pause: string; resume: string; stop: string; diagnostics: string; quit: string; recordingTooltip: string }): Promise<void> => invoke('set_tray_labels', labels)
/** 读取一个文本文件的内容（用于导入语言文件）。 */
export const readTextFile = (path: string): Promise<string> => invoke('read_file', { path })
/** 把文字内容保存到用户在“另存为”对话框里选定的位置（用于导出语言文件）。 */
export const saveTextFile = (path: string, content: string): Promise<void> => invoke('save_text_file', { path, content })
/** 保存位置的完整路径（相对路径如 recordings 会解析到实际文件夹）。 */
export const resolveOutputFolder = (path: string): Promise<string> => invoke('resolve_output_folder', { path })
