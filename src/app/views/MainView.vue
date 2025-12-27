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
  unlistenKey = await ipc.onKeyEvent((event) => {
    console.log('MainView received key event:', event)
    sessionStore.addEvent(event)
  })
  
  unlistenState = await ipc.onSessionStateChanged((state) => {
    sessionStore.isActive = state.active
    sessionStore.isPaused = state.paused
  })
  
  // 初始选项卡是录屏，如果模式需要，显示区域选择器
  // RecordingPanel 会在 onMounted 中处理
})

onUnmounted(() => {
  if (unlistenKey) unlistenKey()
  if (unlistenState) unlistenState()
  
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
  padding: 0.25rem;
  gap: 0.25rem;
}

.tab-button {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.25rem;
  padding: 0.625rem 0.5rem;
  background: transparent;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.2s ease;
  color: var(--text-secondary);
  font-size: 0.8125rem;
  font-weight: 500;
  position: relative;
}

.tab-button:hover {
  color: var(--text-primary);
  background: var(--bg-tertiary);
}

.tab-button.active {
  background: var(--bg-elevated);
  color: var(--text-primary);
}

.tab-button.active::after {
  content: '';
  position: absolute;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  width: 24px;
  height: 2px;
  background: var(--accent);
  border-radius: 1px;
}

.tab-icon {
  width: 20px;
  height: 20px;
  color: currentColor;
}

.tab-button.active .tab-icon {
  opacity: 1;
}

.tab-label {
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.5px;
}

.tabs-content {
  flex: 1;
  overflow: auto;
  padding: 1rem;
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
