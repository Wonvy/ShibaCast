<template>
  <div class="main-view">
    <header
      class="header"
      data-tauri-drag-region
      @mousedown="startWindowDrag"
      @dblclick="handleTitlebarDblClick($event, canMaximizeMain)"
    >
      <div class="logo">
        <ShibaLogo :size="20" />
        <h1>ShibaCast</h1>
        <button
          v-if="appVersion"
          type="button"
          :class="['version-button', { 'has-update': updateState.available }]"
          :title="versionTip"
          :aria-label="versionTip"
          :aria-busy="updateState.checking"
          @click="onVersionClick"
        >
          <RefreshCw v-if="updateState.checking" class="version-spinner" :size="12" />v{{ appVersion }}<span v-if="updateState.available" class="version-dot"></span>
        </button>
      </div>
      <WindowControls :show-maximize="canMaximizeMain" />
    </header>
    <SetupGuide />
    <ToastHost />

    <div class="tabs-container">
      <!-- “设置”里的子页面 -->
      <div v-if="activeTab === 'general' || activeTab === 'shortcuts' || activeTab === 'presets'" class="sub-tabs" role="tablist">
        <button role="tab" :aria-selected="activeTab === 'general'" :class="{ active: activeTab === 'general' }" @click="activeTab = 'general'">{{ t('nav.general') }}</button>
        <button role="tab" :aria-selected="activeTab === 'shortcuts'" :class="{ active: activeTab === 'shortcuts' }" @click="activeTab = 'shortcuts'">{{ t('nav.keyDisplay') }}</button>
        <button role="tab" :aria-selected="activeTab === 'presets'" :class="{ active: activeTab === 'presets' }" @click="activeTab = 'presets'">{{ t('nav.presets') }}</button>
      </div>

      <div class="tabs-content">
        <Transition name="fade" mode="out-in">
          <div :key="activeTab" class="tab-panel">
            <RecordingPanel
              v-if="activeTab === 'recording'"
              :active-app-name="currentApp?.app_name || ''"
              @drawer-change="advancedOpen = $event"
              @card-height="launcherCardHeight = $event"
              @open-live-settings="activeTab = 'shortcuts'"
            />
            <VideoList
              v-else-if="activeTab === 'playback'"
              :focus-video-path="pendingFocusVideoPath"
              :focus-video-seq="pendingFocusVideoSeq"
              @focus-handled="onLibraryFocusHandled"
            />
            <ShortcutSettings v-else-if="activeTab === 'shortcuts'" />
            <PresetManager v-else-if="activeTab === 'presets'" />
            <GeneralSettings v-else-if="activeTab === 'general'" />
          </div>
        </Transition>
      </div>
    </div>

    <StatusBar>
      <template #live>
        <div v-if="recordingActive || recordingStopping" class="recording-status" role="status"><span class="recording-dot"></span>{{ recordingStopping ? t('main.stoppingRecording') : recordingPaused ? t('main.recordingPaused') : t('main.recordingActive') }}<button :disabled="recordingStopping" @click="stopCurrentRecording">{{ recordingStopping ? t('main.saving') : t('main.stopAndSave') }}</button></div>
      </template>
    </StatusBar>

    <!-- 窗口最底部的三大主导航：录制 / 视频库 / 设置 -->
    <nav class="tabs-footer" :aria-label="t('nav.main')">
      <div class="tabs-footer-inner">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          class="tab-button"
          :class="{ active: tab.matches.includes(activeTab) }"
          :aria-current="tab.matches.includes(activeTab) ? 'page' : undefined"
          @click="activeTab = tab.id"
        >
          <component :is="tab.icon" class="tab-icon" />
          <span class="tab-label">{{ t(tab.label) }}</span>
        </button>
      </div>
    </nav>
  </div>
</template>

<script setup lang="ts">
import { t, locale } from '@/shared/i18n'
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useSessionStore } from '@/shared/stores/session'
import { useSettingsStore } from '@/shared/stores/settings'
import { usePresetStore } from '@/shared/stores/preset'
import * as ipc from '@/shared/ipc'
import type { ActiveAppInfo } from '@/shared/types'
import { emit } from '@tauri-apps/api/event'
import { getVersion } from '@tauri-apps/api/app'
import ShortcutSettings from '../components/ShortcutSettings.vue'
import PresetManager from '../components/PresetManager.vue'
import RecordingPanel from '../components/RecordingPanel.vue'
import VideoList from '../components/VideoList.vue'
import SetupGuide from '../components/SetupGuide.vue'
import GeneralSettings from '../components/GeneralSettings.vue'
import ShibaLogo from '@/shared/components/ShibaLogo.vue'
import WindowControls from '@/shared/components/WindowControls.vue'
import ToastHost from '@/shared/components/ToastHost.vue'
import StatusBar from '../components/StatusBar.vue'
import { setStatus } from '@/shared/statusBar'
import { handleTitlebarDblClick, resizeMainWindowLogical, startWindowDrag } from '@/shared/windowFrame'
import { syncExternalSessionState, useWorkMode } from '@/shared/workMode'
import { autoCheckForUpdate, checkForUpdate, initUpdater, updateState } from '@/shared/updater'
import { createProject, applyScene3DPreset, type RawMouseEvent, type RawKeyEvent } from '@/shared/editor/engine'
import { loadSource, saveProjectFile } from '@/shared/editor/ipc'
import { showToast } from '@/shared/toast'
import { applyHotkeys, hotkeyErrors, hotkeyStartPending } from '@/shared/recordingHotkeys'
import { storedAfterRecording, storedDefault3DPreset, storedHideMain } from '@/shared/recordingWorkflow'
import { RefreshCw, Video as VideoCameraIcon, Settings as Cog6ToothIcon, Play as PlayIcon } from '@lucide/vue'

const sessionStore = useSessionStore()
const presetStore = usePresetStore()
const settingsStore = useSettingsStore()
const currentApp = ref<ActiveAppInfo | null>(null)
const recordingActive = ref(false), recordingPaused = ref(false), recordingStopping = ref(false)
let recordingPoll: ReturnType<typeof setInterval> | undefined
let unlistenRecordingStatus: (() => void) | null = null
let unlistenHotkey: (() => void) | null = null
async function stopCurrentRecording() {
  if (recordingStopping.value) return
  recordingStopping.value = true
  try { await ipc.stopRecording() } catch (error) { setStatus(t('main.stopFailed', { error: String(error) }), 'error') }
  finally {
    recordingStopping.value = false
    const status = await ipc.getRecordingStatus().catch(() => null)
    if (status) recordingActive.value = status.recording
  }
}

const activeTab = ref<TabId>('recording')
const advancedOpen = ref(false)
const launcherCardHeight = ref(0)
const pendingFocusVideoPath = ref<string | null>(null)
const pendingFocusVideoSeq = ref(0)
const { workMode } = useWorkMode()
const canMaximizeMain = computed(() => true)

// 标题旁边的版本号：点一下检查更新，结果显示在状态栏。查到新版本后再点，就去“设置 > 通用”里安装
const appVersion = ref('')
const versionTip = computed(() => updateState.checking ? t('update.checking')
  : updateState.available ? t('update.versionTipAvailable', { version: updateState.available.version })
    : t('update.versionTip', { version: appVersion.value }))
const openUpdatePage = () => { activeTab.value = 'general' }
function announceUpdate(version: string) {
  setStatus(t('update.statusAvailable', { version }), 'info', { label: t('update.statusAction'), run: openUpdatePage })
}
async function onVersionClick() {
  if (updateState.checking) return
  if (updateState.available || updateState.installing) { openUpdatePage(); return }
  await initUpdater()
  // 这个系统不能在线更新：直接打开下载页面
  if (!updateState.supported) { await ipc.openReleasesPage().catch(error => showToast(String(error))); return }
  setStatus(t('update.checking'), 'progress')
  const found = await checkForUpdate()
  if (found) announceUpdate(found.version)
  else if (updateState.error) setStatus(updateState.error, 'error')
  else setStatus(t('update.upToDate'), 'success')
}

function focusNewRecordingInLibrary(outputPath: string) {
  if (!outputPath) return
  pendingFocusVideoPath.value = outputPath
  pendingFocusVideoSeq.value += 1
  activeTab.value = 'playback'
}

function onLibraryFocusHandled(seq: number) {
  if (seq >= pendingFocusVideoSeq.value) {
    pendingFocusVideoPath.value = null
  }
}

watch(
  [activeTab, advancedOpen, workMode, launcherCardHeight],
  ([tab, drawer, mode, shellH]) => {
    if (tab === 'recording') {
      const fallbackH = drawer ? (mode === 'live' ? 740 : 660) : (mode === 'live' ? 560 : 480)
      const maxH = drawer ? 800 : 600
      // 顶栏 38 + 状态栏 28 + 底部导航 44 + 边框余量 2 = 112
      const measuredH = shellH > 120 ? Math.min(maxH, Math.max(460, Math.ceil(shellH + 112))) : fallbackH
      void resizeMainWindowLogical(456, measuredH)
    } else {
      void resizeMainWindowLogical(580, 640)
    }
  },
  { immediate: true },
)

// 顶部导航：label 是多语言键名。“设置”包含通用、按键显示（shortcuts）和快捷键预设（presets）三个子页面。
// 编辑器在独立窗口里打开（从视频库进入），主窗口不再内嵌一份
type TabId = 'recording' | 'general' | 'shortcuts' | 'presets' | 'playback'
const tabs: Array<{ id: TabId; matches: TabId[]; label: string; icon: unknown }> = [
  { id: 'recording', matches: ['recording'], label: 'nav.recording', icon: VideoCameraIcon },
  { id: 'playback', matches: ['playback'], label: 'nav.library', icon: PlayIcon },
  { id: 'general', matches: ['general', 'shortcuts', 'presets'], label: 'nav.settings', icon: Cog6ToothIcon },
]

let unlistenKey: (() => void) | null = null
let unlistenState: (() => void) | null = null
let unlistenDomKeydown: (() => void) | null = null
let unlistenActiveApp: (() => void) | null = null
let unlistenRecording: (() => void) | null = null
let hiddenForRecording = false, wasRecording = false
/** 录制开始时收起主窗口。收起之前再向后端确认一次真的在录制：宁可晚一点收，也不能在没录制的时候把窗口藏起来。 */
async function hideForRecording() {
  if (hiddenForRecording) return
  hiddenForRecording = true
  try {
    const status = await ipc.getRecordingStatus()
    if (!status.recording || status.busy) { hiddenForRecording = false; return }
    await ipc.setMainWindowVisible(false)
  } catch { hiddenForRecording = false }
}

const normalizeDomCode = (code: string): string => {
  // 将 DOM code 映射为后端统一的按键名
  const map: Record<string, string> = {
    'ControlLeft': 'ControlLeft',
    'ControlRight': 'ControlRight',
    'AltLeft': 'AltLeft',
    'AltRight': 'AltRight',
    'ShiftLeft': 'ShiftLeft',
    'ShiftRight': 'ShiftRight',
    'MetaLeft': 'MetaLeft',
    'MetaRight': 'MetaRight',
    'Space': 'Space',
    'Escape': 'Escape',
    'Backspace': 'Backspace',
    'Enter': 'Enter',
    'Tab': 'Tab',
    'Delete': 'Delete',
    'ArrowUp': 'ArrowUp',
    'ArrowDown': 'ArrowDown',
    'ArrowLeft': 'ArrowLeft',
    'ArrowRight': 'ArrowRight',
  }
  
  if (map[code]) return map[code]
  
  // 处理 KeyS -> S
  if (code.startsWith('Key')) return code.slice(3)
  // 处理 Digit1 -> 1
  if (code.startsWith('Digit')) return code.slice(5)
  
  return code
}

const setupDomKeyFallback = () => {
  const activeKeys = new Set<string>()

  const getModifiers = (e: KeyboardEvent) => {
    const mods: string[] = []
    if (e.ctrlKey) mods.push('ControlLeft')
    if (e.altKey) mods.push('AltLeft')
    if (e.shiftKey) mods.push('ShiftLeft')
    if (e.metaKey) mods.push('MetaLeft')
    return mods
  }

  const handleKeydown = async (e: KeyboardEvent) => {
    // 允许在快捷键选项卡下测试，即使未开启全局监听
    if ((!sessionStore.isActive || sessionStore.isPaused) && activeTab.value !== 'shortcuts') return
    if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) return

    const code = normalizeDomCode(e.code)
    if (!code) return
    
    console.log('[MainView] Keydown captured in Shortcuts tab:', code)
    activeKeys.add(code)
    
    const modifiers = getModifiers(e)
    const allKeys = Array.from(new Set([...modifiers, code]))

    // 尝试从预设中匹配标签
    let label = ''
    if (activeTab.value === 'shortcuts') {
      const pKeys = allKeys.map(k => {
        const lowerK = k.toLowerCase()
        if (lowerK.includes('control')) return 'ctrl'
        if (lowerK.includes('alt')) return 'alt'
        if (lowerK.includes('shift')) return 'shift'
        if (lowerK.includes('meta') || lowerK.includes('win')) return 'win'
        if (k.startsWith('Key')) return k.slice(3).toLowerCase()
        if (k.startsWith('Digit')) return k.slice(5).toLowerCase()
        return k.toLowerCase()
      })

      console.log('[MainView] Attempting to match pKeys:', pKeys)

      // 只匹配：当前激活应用的预设 OR 系统默认预设
      const appPreset = presetStore.enabledPresets.find(p => 
        p.exe_path && p.exe_path.toLowerCase() === currentApp.value?.app_id.toLowerCase()
      )
      const systemPreset = presetStore.enabledPresets.find(p => p.preset_id === 'system-default')
      
      const targetPresets = []
      if (appPreset) targetPresets.push(appPreset)
      if (systemPreset) targetPresets.push(systemPreset)

      for (const preset of targetPresets) {
        if (!preset.mappings) continue
        const mapping = preset.mappings.find(m => {
          if (!m.keys) return false
          const mKeys = m.keys.split('+').map(mk => mk.trim().toLowerCase())
          if (mKeys.length !== pKeys.length) return false
          // 比较两个数组是否包含相同的键（忽略顺序）
          return mKeys.every(mk => pKeys.includes(mk)) && pKeys.every(pk => mKeys.includes(pk))
        })
        if (mapping) {
          label = mapping.label
          console.log('[MainView] Preset match found:', label, 'in preset:', preset.name)
          break
        }
      }
    }

    const evt = {
      type: allKeys.length >= 2 ? 'chord' : 'keyDown',
      t: Date.now(),
      keys: allKeys,
      label
    }
    
    // 使用 testKeyEvent 确保通过后端 EventBus 发送，这样能更可靠地到达所有窗口
    if (activeTab.value === 'shortcuts') {
      await ipc.testKeyEvent(allKeys, label)
    } else {
    await emit('key-event', evt)
    }
  }

  const handleKeyup = async (e: KeyboardEvent) => {
    if ((!sessionStore.isActive || sessionStore.isPaused) && activeTab.value !== 'shortcuts') return
    const code = normalizeDomCode(e.code)
    if (!code) return
    
    activeKeys.delete(code)
    
    // 对于 keyUp，直接通过 emit 发送即可（虚拟键盘模式需要它）
    const evt = {
      type: 'keyUp',
      t: Date.now(),
      keys: [code],
    }
    await emit('key-event', evt)
  }

  window.addEventListener('keydown', handleKeydown, { capture: true })
  window.addEventListener('keyup', handleKeyup, { capture: true })
  
  return () => {
    window.removeEventListener('keydown', handleKeydown, { capture: true })
    window.removeEventListener('keyup', handleKeyup, { capture: true })
  }
}

// 监听选项卡切换，控制区域选择器窗口和悬浮窗的显示/隐藏
watch(activeTab, async (newTab, oldTab) => {
  console.log('[MainView] Tab changed:', oldTab, '->', newTab)
  // 只在从录屏选项卡切换到其他选项卡时隐藏区域选择器
  if (oldTab === 'recording' && newTab !== 'recording') {
    try {
      await ipc.closeRegionSelector()
    } catch (error) {
      console.error('Failed to close region selector:', error)
    }
  }

  // 切换到快捷键选项卡时，根据设置智能显示窗口
  if (newTab === 'shortcuts') {
    // 智能窗口显示逻辑：
    // - 如果 Screencast Keys 开启，优先显示 Screencast Keys
    // - 如果 Overlay 开启且 Screencast Keys 关闭，显示 Overlay
    // - 如果两者都开启，两个都显示
    // 注意：窗口的显示/隐藏由 settings store 的 watch 统一管理，这里只确保状态同步
    // 不需要手动调用 overlayShow/overlayHide，避免与用户设置冲突
  } else if (oldTab === 'shortcuts' && !sessionStore.isActive) {
    // 离开快捷键选项卡时，如果没有开启正式监听，根据设置决定是否隐藏悬浮窗
    // 如果用户设置了显示悬浮窗，应该保持显示
    // 注意：窗口的显示/隐藏由 settings store 的 watch 统一管理
    // 这里不需要手动调用，避免与用户设置冲突
  }
})

// 后端的报错和托盘菜单也要跟随界面语言：启动时同步一次，切换语言时再同步一次。
watch(locale, () => {
  ipc.setBackendLanguage(locale.value).catch(() => {})
  ipc.setTrayLabels({ show: t('tray.show'), pause: t('tray.pause'), resume: t('tray.resume'), stop: t('tray.stop'), diagnostics: t('tray.diagnostics'), quit: t('tray.quit'), recordingTooltip: t('tray.recordingTooltip') }).catch(() => {})
}, { immediate: true })

onMounted(async () => {
  void getVersion().then(version => { appVersion.value = version || '' }).catch(() => {})
  document.documentElement.style.setProperty('--bottom-nav-height', '44px')
  unlistenRecordingStatus = await ipc.onRecordingStateChanged(status => {
    recordingActive.value = status.recording; recordingPaused.value = status.recording && status.paused
    // 录制开始时把主窗口收起来（不把自己录进去），结束后恢复。只恢复自己收起来的那一次。
    if (status.recording && !hiddenForRecording && !wasRecording && storedHideMain()) void hideForRecording()
    if (!status.recording && hiddenForRecording) { hiddenForRecording = false; void ipc.setMainWindowVisible(true).catch(() => {}) }
    wasRecording = status.recording
  })
  // 全局快捷键：录制页负责开始，不在录制页时先切过去
  unlistenHotkey = await ipc.onRecordingHotkey(action => {
    if (action !== 'start') return
    activeTab.value = 'recording'
    hotkeyStartPending.value = true
  })
  void applyHotkeys().then(() => {
    if (hotkeyErrors.toggle || hotkeyErrors.pause) setStatus(t('hotkey.statusTaken'), 'info', { label: t('hotkey.statusAction'), run: () => { activeTab.value = 'general' } })
  }).catch(() => {})
  const refreshRecording = async () => { const status = await ipc.getRecordingStatus().catch(() => null); // “忙”的结果不确定（见后端 get_recording_status 的说明）：这一次不更新，等下一次查询
    if (status && !status.busy) { recordingActive.value = status.recording; recordingPaused.value = status.recording && status.paused } }
  await refreshRecording()
  recordingPoll = setInterval(refreshRecording, 4000)
  unlistenRecording = await ipc.onRecordingStopped(async ({ output_path }) => {
    // 录制结束后收起桌面选区框，并自动切换到视频库选中最新录制的视频
    void ipc.closeRegionSelector().catch(() => {})
    focusNewRecordingInLibrary(output_path)
    setStatus(t('main.analyzing'), 'progress')
    try {
      const info = await loadSource(output_path)
      const project = createProject({ path: info.videoPath, width: info.width, height: info.height, duration: info.duration, fps: info.fps, cursorBaked: info.cursorBaked }, info.mouseEvents as RawMouseEvent[], info.keyboardEvents as RawKeyEvent[])
      const preset3d = storedDefault3DPreset()
      if (preset3d !== 'off') project.scene3d = applyScene3DPreset(project.scene3d, preset3d)
      await saveProjectFile(`${output_path}.shibacast.json`, project)
      setStatus(t('main.projectReady', { count: project.clicks.length }), 'success', { label: t('main.openEditor'), run: () => { void ipc.openVideoPlayer(output_path, null).catch(error => showToast(t('library.openEditorFailed', { error: String(error) }))) } })
    } catch (error) { setStatus(t('main.projectFailed', { error: String(error) }), 'error') }
    // 录完之后的附加动作（工程文件已经建好，编辑器打开就能用）
    const after = storedAfterRecording()
    if (after === 'editor') await ipc.openVideoPlayer(output_path, null).catch(error => showToast(t('library.openEditorFailed', { error: String(error) })))
    else if (after === 'folder') await ipc.openFolderAndSelectFile(output_path).catch(() => {})
  })
  await presetStore.loadPresets()
  // 启动后过一会儿自动检查更新：有新版本就在状态栏提示，点一下去“设置 > 通用”里安装
  setTimeout(() => {
    void autoCheckForUpdate().then(found => {
      if (found) announceUpdate(found.version)
    })
  }, 4000)

  // 当前激活应用（用于在快捷键测试页匹配对应应用的预设）
  currentApp.value = await ipc.getActiveApp().catch(() => null)
  unlistenActiveApp = await ipc.onActiveAppChanged((info) => {
    currentApp.value = info
  })

  // 如果初始选项卡是快捷键，窗口的显示/隐藏由 settings store 的 watch 统一管理
  // 不需要在这里手动调用 overlayShow/overlayHide，避免与用户设置冲突
  
  // 监听事件
  unlistenKey = await ipc.onKeyEvent(async (event) => {
    // console.log('MainView received key event:', event)
    sessionStore.addEvent(event)
  })
  
  unlistenState = await ipc.onSessionStateChanged((state) => {
    sessionStore.isActive = state.active
    sessionStore.isPaused = state.paused
    syncExternalSessionState(state.active, state.paused)
  })

  // 主窗口 DOM 键盘兜底（只影响本窗口焦点时）
  unlistenDomKeydown = setupDomKeyFallback()
  
  // 初始选项卡是录屏，如果模式需要，显示区域选择器
  // RecordingPanel 会在 onMounted 中处理
})

onUnmounted(() => {
  document.documentElement.style.removeProperty('--bottom-nav-height')
  if (unlistenKey) unlistenKey()
  if (unlistenState) unlistenState()
  if (unlistenDomKeydown) unlistenDomKeydown()
  if (unlistenActiveApp) unlistenActiveApp()
  if (unlistenRecording) unlistenRecording()
  if (unlistenRecordingStatus) unlistenRecordingStatus()
  if (unlistenHotkey) unlistenHotkey()
  clearInterval(recordingPoll)
  
  // 组件卸载时隐藏区域选择器
  ipc.closeRegionSelector().catch(err => console.error('Failed to close region selector on unmount:', err))
})
</script>

<style scoped>
.recording-status { flex-shrink: 0; display: flex; align-items: center; gap: 8px; color: var(--record); font-size: 12px; white-space: nowrap; }
.recording-dot { width: 6px; height: 6px; background: var(--record); border-radius: 50%; }
.recording-status button { background: rgba(var(--record-rgb), 0.14); color: var(--record); border: 1px solid rgba(var(--record-rgb), 0.3); border-radius: 5px; padding: 2px 8px; font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap; transition: background 0.15s; }
.recording-status button:hover:not(:disabled) { background: rgba(var(--record-rgb), 0.24); }
.recording-status button:disabled { opacity: .5; cursor: wait; }

.main-view {
  display: flex;
  flex-direction: column;
  height: 100vh;
  box-sizing: border-box;
  background: var(--bg-primary);
  outline: 1px solid var(--border);
  outline-offset: -1px;
  overflow: hidden;
}

.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
  height: 38px;
  padding: 0 8px 0 14px;
  background: var(--bg-primary);
  border-bottom: 1px solid var(--border);
  user-select: none;
  -webkit-user-select: none;
}

.logo {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.header h1 {
  margin: 0;
  font-size: 0.8125rem;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--text-primary);
  white-space: nowrap;
}

.version-button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  background: transparent;
  border: 0;
  border-radius: 4px;
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  cursor: pointer;
  transition: color 0.14s ease, background-color 0.14s ease;
}

.version-button:hover,
.version-button:focus-visible {
  background: var(--bg-elevated);
  color: var(--text-primary);
}

.version-button.has-update { color: var(--accent); }
.version-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
.version-spinner { animation: version-spin 1s linear infinite; }
@keyframes version-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .version-spinner { animation: none; } }

.header :deep(.window-controls) {
  margin-left: auto;
}

/* 窗口最底部主导航栏 */
.tabs-footer {
  flex-shrink: 0;
  display: flex;
  justify-content: center;
  height: 44px;
  background: var(--bg-secondary);
  border-top: 1px solid var(--border);
  user-select: none;
  -webkit-user-select: none;
}

.tabs-footer-inner {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  width: 100%;
  max-width: 452px;
  height: 100%;
}

.tab-button {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 100%;
  padding: 0 12px;
  background: transparent;
  border: none;
  cursor: pointer;
  color: var(--text-tertiary);
  line-height: 1;
  white-space: nowrap;
  transition: color 0.14s ease, background-color 0.14s ease;
}

.tab-button:hover {
  color: var(--text-secondary);
}

.tab-button.active {
  color: var(--text-primary);
}

.tab-button.active::before {
  content: '';
  position: absolute;
  top: -1px;
  left: 24%;
  right: 24%;
  height: 2px;
  border-radius: 1px;
  background: var(--accent);
}

.tab-button.active .tab-icon {
  color: var(--accent);
}

.tab-icon {
  display: block;
  flex-shrink: 0;
  width: 15px;
  height: 15px;
  color: currentColor;
  transition: color 0.14s ease;
}

.tab-label {
  display: inline-flex;
  align-items: center;
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1;
}

.tabs-container {
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow: hidden;
}

.sub-tabs {
  display: flex;
  justify-content: center;
  gap: 1.5rem;
  flex-shrink: 0;
  height: 36px;
  align-items: stretch;
  padding: 0 1rem;
  background: var(--bg-primary);
  border-bottom: 1px solid var(--border);
}

.sub-tabs button {
  display: inline-flex;
  align-items: center;
  padding: 0 0.2rem;
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  color: var(--text-secondary);
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  transition: color 0.15s ease, border-color 0.15s ease;
}

.sub-tabs button:hover {
  color: var(--text-primary);
}

.sub-tabs button.active {
  color: var(--text-primary);
  border-bottom-color: var(--accent);
}

.tabs-content {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  background: var(--bg-primary);
}

.tab-panel {
  height: 100%;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.14s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
