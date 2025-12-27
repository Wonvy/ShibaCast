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
import { usePresetStore } from '@/shared/stores/preset'
import * as ipc from '@/shared/ipc'
import { emit } from '@tauri-apps/api/event'
import ShortcutSettings from '../components/ShortcutSettings.vue'
import PresetManager from '../components/PresetManager.vue'
import RecordingPanel from '../components/RecordingPanel.vue'
import { 
  VideoCameraIcon, 
  CommandLineIcon, 
  Cog6ToothIcon,
  CubeTransparentIcon
} from '@heroicons/vue/24/outline'

const sessionStore = useSessionStore()
const presetStore = usePresetStore()

const activeTab = ref<'recording' | 'shortcuts' | 'presets'>('recording')

const tabs = [
  { id: 'recording' as const, label: '录屏', icon: VideoCameraIcon },
  { id: 'shortcuts' as const, label: '快捷键', icon: CommandLineIcon },
  { id: 'presets' as const, label: '预设', icon: Cog6ToothIcon },
]

let unlistenKey: (() => void) | null = null
let unlistenState: (() => void) | null = null
let unlistenDomKeydown: (() => void) | null = null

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
    if (!sessionStore.isActive || sessionStore.isPaused) return
    if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) return

    const code = normalizeDomCode(e.code)
    if (!code) return
    
    activeKeys.add(code)
    
    const modifiers = getModifiers(e)
    const allKeys = Array.from(new Set([...modifiers, code]))

    const evt = {
      type: allKeys.length >= 2 ? 'chord' : 'keyDown',
      t: Date.now(),
      keys: allKeys,
      label: '' 
    }
    await emit('key-event', evt)
  }

  const handleKeyup = async (e: KeyboardEvent) => {
    if (!sessionStore.isActive || sessionStore.isPaused) return
    const code = normalizeDomCode(e.code)
    if (!code) return
    
    activeKeys.delete(code)
    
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

// 监听选项卡切换，控制区域选择器窗口的显示/隐藏
watch(activeTab, async (newTab, oldTab) => {
  // 只在从录屏选项卡切换到其他选项卡时隐藏区域选择器
  // 如果切换到录屏选项卡，RecordingPanel 组件会在 onMounted 中根据模式显示区域选择器
  if (oldTab === 'recording' && newTab !== 'recording') {
    // 从录屏选项卡切换到其他选项卡时，隐藏区域选择器窗口
    try {
      await ipc.closeRegionSelector()
    } catch (error) {
      console.error('Failed to close region selector:', error)
    }
  }
})

onMounted(async () => {
  await presetStore.loadPresets()
  
  // 初始化启用的预设
  const enabledIds = presetStore.presets.filter(p => p.enabled).map(p => p.preset_id)
  if (enabledIds.length > 0) {
    await ipc.updateEnabledPresets(enabledIds)
  }
  
  // 监听事件
  unlistenKey = await ipc.onKeyEvent(async (event) => {
    console.log('MainView received key event:', event)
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
  
  // 组件卸载时隐藏区域选择器
  ipc.closeRegionSelector().catch(err => console.error('Failed to close region selector on unmount:', err))
})
</script>

<style scoped>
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
