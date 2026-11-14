<template>
  <div class="main-view">
    <header class="header">
      <div class="header-content">
        <div class="logo">
          <CubeTransparentIcon class="logo-icon" />
          <h1>ShibaCast</h1>
        </div>
      </div>
    </header>
    <SetupGuide />
    <div v-if="recordingActive || recordingStopping" class="recording-status" role="status"><span class="recording-dot"></span>{{ recordingStopping ? '正在结束录制并保存，请稍候…' : '正在录制 · 切换页面或关闭主窗口不会停止录制' }}<button :disabled="recordingStopping" @click="stopCurrentRecording">{{ recordingStopping ? '保存中…' : '停止并保存' }}</button></div>
    <div v-if="editorStatus" class="editor-status" role="status">{{ editorStatus }}<button v-if="lastRecordingPath" @click="ipc.openVideoPlayer(lastRecordingPath, null)">打开编辑器</button></div>

    <div class="tabs-container">
      <div class="tabs-header">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          class="tab-button"
          :class="{ active: activeTab === tab.id }"
          @click="activeTab = tab.id"
        >
          <component :is="tab.icon" class="tab-icon" />
          <span class="tab-label">{{ tab.label }}</span>
        </button>
      </div>

      <div class="tabs-content">
        <Transition name="fade" mode="out-in">
          <div :key="activeTab" class="tab-panel">
            <RecordingPanel v-if="activeTab === 'recording'" />
            <VideoList v-else-if="activeTab === 'playback'" />
            <RecordingEditor v-else-if="activeTab === 'editor'" />
            <ShortcutSettings v-else-if="activeTab === 'shortcuts'" />
            <PresetManager v-else-if="activeTab === 'presets'" />
          </div>
        </Transition>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch, h } from 'vue'
import { useSessionStore } from '@/shared/stores/session'
import { useSettingsStore } from '@/shared/stores/settings'
import { usePresetStore } from '@/shared/stores/preset'
import * as ipc from '@/shared/ipc'
import type { ActiveAppInfo } from '@/shared/types'
import { emit } from '@tauri-apps/api/event'
import ShortcutSettings from '../components/ShortcutSettings.vue'
import PresetManager from '../components/PresetManager.vue'
import RecordingPanel from '../components/RecordingPanel.vue'
import VideoList from '../components/VideoList.vue'
import RecordingEditor from '../components/RecordingEditor.vue'
import SetupGuide from '../components/SetupGuide.vue'
import { createProject, type RawMouseEvent, type RawKeyEvent } from '@/shared/editor/engine'
import { loadSource, saveProjectFile } from '@/shared/editor/ipc'
import { Video as VideoCameraIcon, Terminal as CommandLineIcon, Settings as Cog6ToothIcon, Box as CubeTransparentIcon, Play as PlayIcon } from '@lucide/vue'

const sessionStore = useSessionStore()
const presetStore = usePresetStore()
const settingsStore = useSettingsStore()
const currentApp = ref<ActiveAppInfo | null>(null)
const editorStatus = ref(''), lastRecordingPath = ref('')
const recordingActive = ref(false), recordingStopping = ref(false)
let recordingPoll: ReturnType<typeof setInterval> | undefined
let unlistenRecordingStatus: (() => void) | null = null
async function stopCurrentRecording() {
  if (recordingStopping.value) return
  recordingStopping.value = true
  try { await ipc.stopRecording() } catch (error) { editorStatus.value = `录屏结束时遇到问题：${String(error)}` }
  finally {
    recordingStopping.value = false
    const status = await ipc.getRecordingStatus().catch(() => null)
    if (status) recordingActive.value = status.recording
  }
}

const activeTab = ref<'recording' | 'shortcuts' | 'presets' | 'playback' | 'editor'>('recording')

const tabs = [
  { id: 'recording' as const, label: '录屏', icon: VideoCameraIcon },
  { id: 'playback' as const, label: '视频库', icon: PlayIcon },
  { id: 'editor' as const, label: '编辑', icon: CubeTransparentIcon },
  { id: 'shortcuts' as const, label: '快捷键', icon: CommandLineIcon },
  { id: 'presets' as const, label: '预设', icon: Cog6ToothIcon },
]

let unlistenKey: (() => void) | null = null
let unlistenState: (() => void) | null = null
let unlistenDomKeydown: (() => void) | null = null
let unlistenActiveApp: (() => void) | null = null
let unlistenRecording: (() => void) | null = null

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

onMounted(async () => {
  unlistenRecordingStatus = await ipc.onRecordingStateChanged(status => { recordingActive.value = status.recording })
  const refreshRecording = async () => { const status = await ipc.getRecordingStatus().catch(() => null); if (status) recordingActive.value = status.recording }
  await refreshRecording()
  recordingPoll = setInterval(refreshRecording, 1500)
  unlistenRecording = await ipc.onRecordingStopped(async ({ output_path }) => {
    editorStatus.value = '正在分析点击事件并生成编辑工程…'
    lastRecordingPath.value = output_path
    try {
      const info = await loadSource(output_path)
      const project = createProject({ path: info.videoPath, width: info.width, height: info.height, duration: info.duration, fps: info.fps, cursorBaked: info.cursorBaked }, info.mouseEvents as RawMouseEvent[], info.keyboardEvents as RawKeyEvent[])
      await saveProjectFile(`${output_path}.shibacast.json`, project)
      editorStatus.value = `编辑工程已生成 · ${project.clicks.length} 次鼠标点击 · 可继续调整镜头与轨迹`
    } catch (error) { editorStatus.value = `录屏已保存，自动美化未完成：${String(error)}` }
  })
  await presetStore.loadPresets()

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
  })

  // 主窗口 DOM 键盘兜底（只影响本窗口焦点时）
  unlistenDomKeydown = setupDomKeyFallback()
  
  // 初始选项卡是录屏，如果模式需要，显示区域选择器
  // RecordingPanel 会在 onMounted 中处理
})

onUnmounted(() => {
  if (unlistenKey) unlistenKey()
  if (unlistenState) unlistenState()
  if (unlistenDomKeydown) unlistenDomKeydown()
  if (unlistenActiveApp) unlistenActiveApp()
  if (unlistenRecording) unlistenRecording()
  if (unlistenRecordingStatus) unlistenRecordingStatus()
  clearInterval(recordingPoll)
  
  // 组件卸载时隐藏区域选择器
  ipc.closeRegionSelector().catch(err => console.error('Failed to close region selector on unmount:', err))
})
</script>

<style scoped>
.recording-status { padding: 9px 16px; display: flex; align-items: center; gap: 9px; color: #ffc5c8; background: #3d2029; font-size: 12px; }
.recording-dot { width: 7px; height: 7px; background: #ff6776; border-radius: 50%; }
.recording-status button { margin-left: auto; background: #b73e52; color: white; border: 0; border-radius: 5px; padding: 6px 10px; cursor: pointer; white-space: nowrap; }
.recording-status button:disabled { opacity: .5; cursor: wait; }
.editor-status { padding: 8px 16px; color: #bfb4f3; background: #211d32; font-size: 12px; }
.editor-status button { margin-left: 12px; color: #e0d6ff; background: #3c315d; border: 1px solid #64508d; border-radius: 5px; padding: 4px 8px; cursor: pointer; }
.main-view {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: var(--bg-primary);
  overflow: hidden;
}

.header {
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
  padding: 1rem 1.5rem;
}

.header-content {
  display: flex;
  align-items: center;
  justify-content: center;
}

.logo {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  color: var(--text-primary);
}

.logo-icon {
  width: 24px;
  height: 24px;
  color: var(--accent);
}

.header h1 {
  font-size: 1.25rem;
  font-weight: 600;
  margin: 0;
  color: var(--text-primary);
  letter-spacing: -0.3px;
}

.tabs-container {
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow: hidden;
}

.tabs-header {
  display: flex;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border);
  padding: 0.5rem 1rem;
  gap: 1rem;
}

.tab-button {
  flex: 1;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 0.75rem 1.25rem;
  background: transparent;
  border: none;
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  color: var(--text-secondary);
  position: relative;
}

.tab-button:hover {
  color: var(--text-primary);
  background: var(--bg-tertiary);
}

.tab-button.active {
  background: var(--accent-light);
  color: var(--accent);
}

.tab-icon {
  width: 24px;
  height: 24px;
  color: currentColor;
  transition: transform 0.2s ease;
}

.tab-button:hover .tab-icon {
  transform: translateY(-1px);
}

.tab-label {
  font-size: 0.9375rem;
  font-weight: 600;
  letter-spacing: 0.2px;
}

.tabs-content {
  flex: 1;
  overflow: auto;
  background: var(--bg-primary);
}

.tab-panel {
  height: 100%;
  animation: fadeIn 0.3s ease-out;
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.fade-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.fade-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}

</style>
