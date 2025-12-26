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

// Export commands
export const exportSrt = (sessionId: string, subtitleDurationMs?: number): Promise<string> => 
  invoke('export_srt', { 
    request: { 
      session_id: sessionId, 
      format: 'SRT',
      subtitle_duration_ms: subtitleDurationMs 
    } 
  })

// Overlay commands
export const overlayShow = () => invoke<void>('overlay_show')
export const overlayHide = () => invoke<void>('overlay_hide')
export const overlaySetLocked = (locked: boolean) => invoke<void>('overlay_set_locked', { locked })
export const overlayUpdateLayout = (layout: OverlayLayout) => invoke<void>('overlay_update_layout', { layout })

// Debug commands
export const getActiveApp = (): Promise<ActiveAppInfo> => invoke('get_active_app')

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
}

export interface WindowInfo {
  id: string
  title: string
  rect: RecordingRect
  is_minimized: boolean
}

export const startRecording = (request: StartRecordingRequest): Promise<void> => 
  invoke('start_recording', { request })

export const stopRecording = (): Promise<void> => invoke('stop_recording')

export const getWindows = (): Promise<WindowInfo[]> => invoke('get_windows')

export const showRegionSelector = (): Promise<void> => invoke('show_region_selector')
export const closeRegionSelector = (): Promise<void> => invoke('close_region_selector')
export const cancelRegionSelection = (): Promise<void> => invoke('cancel_region_selection')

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

