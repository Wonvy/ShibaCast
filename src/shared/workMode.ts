import { computed, ref } from 'vue'
import { emit as emitEvent } from '@tauri-apps/api/event'
import * as ipc from './ipc'

export type WorkMode = 'record' | 'live'

const WORK_MODE_KEY = 'shibacast_work_mode'
const LIVE_SHORTCUTS_KEY = 'shibacast_live_shortcuts'
const LIVE_MOUSE_KEY = 'shibacast_live_mouse'

const storedMode = (): WorkMode => {
  try {
    return localStorage.getItem(WORK_MODE_KEY) === 'live' ? 'live' : 'record'
  } catch {
    return 'record'
  }
}

const storedBool = (key: string, fallback: boolean): boolean => {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : raw === 'true'
  } catch {
    return fallback
  }
}

const workMode = ref<WorkMode>(storedMode())
const liveActive = ref(false)
const livePaused = ref(false)
const liveBusy = ref(false)
const liveShortcutsOn = ref(storedBool(LIVE_SHORTCUTS_KEY, true))
const liveMouseOn = ref(storedBool(LIVE_MOUSE_KEY, true))

async function syncLiveHudWindows(active: boolean) {
  const showShortcuts = active && liveShortcutsOn.value
  const showMouse = active && liveMouseOn.value
  try {
    localStorage.setItem('showOverlayWindow', String(showShortcuts))
    localStorage.setItem('showScreencastKeys', String(showMouse))
  } catch {
    /* ignore storage error */
  }
  await Promise.all([
    (showShortcuts ? ipc.overlayShow() : ipc.overlayHide()).catch(() => {}),
    (showMouse ? ipc.screencastKeysShow() : ipc.screencastKeysHide()).catch(() => {}),
    emitEvent('screencast-keys-changed', { enabled: showMouse }).catch(() => {}),
  ])
}

export async function startLiveModeSession(): Promise<void> {
  if (liveBusy.value) return
  liveBusy.value = true
  try {
    if (!liveShortcutsOn.value && !liveMouseOn.value) {
      liveShortcutsOn.value = true
      try { localStorage.setItem(LIVE_SHORTCUTS_KEY, 'true') } catch { /* ignore */ }
    }
    await ipc.startListening()
    liveActive.value = true
    livePaused.value = false
    await syncLiveHudWindows(true)
  } finally {
    liveBusy.value = false
  }
}

export async function stopLiveModeSession(): Promise<void> {
  if (liveBusy.value) return
  liveBusy.value = true
  try {
    await ipc.stopListening().catch(() => {})
    liveActive.value = false
    livePaused.value = false
    await syncLiveHudWindows(false)
  } finally {
    liveBusy.value = false
  }
}

export async function toggleLiveModePause(): Promise<void> {
  if (!liveActive.value || liveBusy.value) return
  liveBusy.value = true
  try {
    if (livePaused.value) {
      await ipc.resumeListening()
      livePaused.value = false
    } else {
      await ipc.pauseListening()
      livePaused.value = true
    }
  } finally {
    liveBusy.value = false
  }
}

export async function setWorkMode(next: WorkMode): Promise<void> {
  if (workMode.value === next) return
  workMode.value = next
  try { localStorage.setItem(WORK_MODE_KEY, next) } catch { /* ignore */ }
  // 切回纯净录屏模式时，若之前开着直播桌面浮窗则自动收起，防止误把浮窗烧进后期原片
  if (next === 'record' && liveActive.value) {
    await stopLiveModeSession()
  }
}

export async function toggleLiveShortcutsHud(next = !liveShortcutsOn.value): Promise<void> {
  liveShortcutsOn.value = next
  try { localStorage.setItem(LIVE_SHORTCUTS_KEY, String(next)) } catch { /* ignore */ }
  if (liveActive.value) {
    await (next ? ipc.overlayShow() : ipc.overlayHide()).catch(() => {})
  }
}

export async function toggleLiveMouseHud(next = !liveMouseOn.value): Promise<void> {
  liveMouseOn.value = next
  try { localStorage.setItem(LIVE_MOUSE_KEY, String(next)) } catch { /* ignore */ }
  if (liveActive.value) {
    await (next ? ipc.screencastKeysShow() : ipc.screencastKeysHide()).catch(() => {})
    await emitEvent('screencast-keys-changed', { enabled: next }).catch(() => {})
  }
}

export function syncExternalSessionState(active: boolean, paused: boolean): void {
  liveActive.value = active
  livePaused.value = active && paused
}

export function useWorkMode() {
  return {
    workMode,
    isLiveMode: computed(() => workMode.value === 'live'),
    liveActive,
    livePaused,
    liveBusy,
    liveShortcutsOn,
    liveMouseOn,
    setWorkMode,
    startLiveModeSession,
    stopLiveModeSession,
    toggleLiveModePause,
    toggleLiveShortcutsHud,
    toggleLiveMouseHud,
  }
}
