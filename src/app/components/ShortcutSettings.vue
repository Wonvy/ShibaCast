<template>
  <div class="shortcut-settings">
    <!-- 顶部主控栏 -->
    <div class="top-control-bar">
      <div class="session-status" :class="getStatusClass()">
        <span class="status-dot"></span>
        <span class="status-text">{{ getStatusText() }}</span>
      </div>
      
      <div class="current-app-info" v-if="currentApp">
        <CommandLineIcon class="icon-xs" />
        <span class="app-name">{{ currentApp.app_name }}</span>
      </div>

      <div class="control-actions">
        <template v-if="!sessionStore.isActive">
          <button @click="handleStart" class="btn-primary-xs">
            <PlayIcon class="icon-xs" />
            <span>开启监听</span>
          </button>
        </template>
        <template v-else>
          <div class="compact-btn-group">
            <button @click="sessionStore.isPaused ? handleResume() : handlePause()" class="btn-icon-xs">
              <component :is="sessionStore.isPaused ? PlayIcon : PauseIcon" class="icon-xs" />
            </button>
            <button @click="handleStop" class="btn-danger-xs">
              <StopIcon class="icon-xs" />
              <span>停止</span>
            </button>
          </div>
        </template>
      </div>
    </div>

    <!-- 显示选项 - 单独一行 -->
    <div class="config-card-full">
      <div class="card-title">
        <EyeIcon class="icon-xs" />
        <span>显示选项</span>
      </div>
      <div class="card-content-horizontal">
        <div class="setting-item-sm">
          <span>悬浮窗开关</span>
          <label class="toggle-sm">
            <input type="checkbox" v-model="overlayVisible" @change="toggleOverlay" />
            <span class="slider"></span>
          </label>
        </div>
        <div class="setting-item-sm">
          <span>位置锁定</span>
          <label class="toggle-sm">
            <input type="checkbox" :checked="settingsStore.overlayLocked" @change="handleToggleLocked" />
            <span class="slider"></span>
          </label>
        </div>
        <button @click="testShortcut" class="btn-ghost-xs">发送测试按键</button>
      </div>
    </div>

    <!-- 按键视觉风格 - 单独一行 -->
    <div class="config-card-full style-card-full">
      <div class="card-title">
        <SparklesIcon class="icon-xs" />
        <span>按键视觉风格</span>
      </div>
      <div class="style-layout-vertical">
        <div class="style-selector-row">
          <label class="style-label">选择风格：</label>
          <select 
            v-model="selectedStyle" 
            @change="selectStyle(selectedStyle)"
            class="style-dropdown"
          >
            <option 
              v-for="style in keyDisplayStyles" 
              :key="style.value"
              :value="style.value"
            >
              {{ style.label }}
            </option>
          </select>
        </div>
        
        <div class="style-preview-box">
          <div class="preview-stage" :class="`preview-${selectedStyle}`">
            <div class="key-preview-item" :class="`key-${selectedStyle}`">
              <div class="preview-keys">
                <span class="pk">Ctrl</span>
                <span class="ps">+</span>
                <span class="pk">S</span>
              </div>
              <div class="preview-label">保存文件</div>
            </div>
          </div>
          <div class="preview-hint">实时风格预览</div>
        </div>
      </div>
    </div>

    <!-- 底部：快捷键列表 -->
    <div class="shortcut-inventory-section">
      <div class="inventory-header">
        <QueueListIcon class="icon-xs" />
        <span>可用映射 ({{ currentShortcuts.length }})</span>
      </div>
      <div class="inventory-scroll custom-scrollbar">
        <div v-for="(mapping, index) in currentShortcuts" :key="index" class="inventory-row">
          <div class="row-keys">{{ mapping.keys }}</div>
          <div class="row-label">{{ mapping.label }}</div>
          <div class="row-preset">{{ mapping.presetName }}</div>
        </div>
        <div v-if="currentShortcuts.length === 0" class="row-empty">
          {{ sessionStore.isActive ? '当前应用未匹配到快捷键' : '开启监听以查看' }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useSessionStore } from '@/shared/stores/session'
import { usePresetStore } from '@/shared/stores/preset'
import { useSettingsStore } from '@/shared/stores/settings'
import * as ipc from '@/shared/ipc'
import type { ActiveAppInfo, TimelineEvent, KeyDisplayStyle } from '@/shared/types'
import { 
  PlayIcon, 
  PauseIcon, 
  StopIcon, 
  EyeIcon, 
  CommandLineIcon,
  SparklesIcon,
  QueueListIcon
} from '@heroicons/vue/24/outline'

const sessionStore = useSessionStore()
const presetStore = usePresetStore()
const settingsStore = useSettingsStore()
const overlayVisible = ref(false)
const currentApp = ref<ActiveAppInfo | null>(null)
const recentEvents = ref<TimelineEvent[]>([])

const keyDisplayStyles = [
  { value: 'default' as KeyDisplayStyle, label: '默认' },
  { value: '3d' as KeyDisplayStyle, label: '3D' },
  { value: 'apple' as KeyDisplayStyle, label: '苹果' },
]

const selectedStyle = ref<KeyDisplayStyle>(settingsStore.keyDisplayStyle)

const currentShortcuts = computed(() => {
  if (!currentApp.value) return []
  const enabledPresets = presetStore.enabledPresets.filter(p => p.app_id === currentApp.value?.app_id)
  const shortcutMap = new Map()
  enabledPresets.forEach(preset => {
    preset.mappings?.forEach(mapping => {
      if (mapping.keys && !shortcutMap.has(mapping.keys)) {
        shortcutMap.set(mapping.keys, {
          keys: mapping.keys,
          label: mapping.label || '',
          presetName: preset.name
        })
      }
    })
  })
  return Array.from(shortcutMap.values())
})

const toggleOverlay = async () => {
  if (overlayVisible.value) {
    await ipc.overlayShow()
    await ipc.overlaySetLocked(settingsStore.overlayLocked)
  } else {
    await ipc.overlayHide()
  }
}

import { emit } from '@tauri-apps/api/event'

const selectStyle = async (style: KeyDisplayStyle) => {
  selectedStyle.value = style
  settingsStore.setKeyDisplayStyle(style)
  // 发送全局事件，通知悬浮层立即更新
  await emit('style-changed', { style })
}

const testShortcut = async () => {
  if (!overlayVisible.value) {
    overlayVisible.value = true
    await ipc.overlayShow()
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  await ipc.testKeyEvent(['Control', 'S'], '测试显示')
}

const handleStart = async () => {
  try {
    await sessionStore.start()
    await ipc.overlayShow()
    overlayVisible.value = true
  } catch (e) { console.error(e) }
}

const handleStop = async () => {
  await sessionStore.stop()
  await ipc.overlayHide()
  overlayVisible.value = false
}

const handlePause = () => sessionStore.pause()
const handleResume = () => sessionStore.resume()

const handleToggleLocked = async () => {
  const newLocked = !settingsStore.overlayLocked
  settingsStore.setOverlayLocked(newLocked)
  await ipc.overlaySetLocked(newLocked)
}

const getStatusText = () => {
  if (!sessionStore.isActive) return '未监听'
  return sessionStore.isPaused ? '已暂停' : '监听中'
}

const getStatusClass = () => {
  if (!sessionStore.isActive) return 'ready'
  return sessionStore.isPaused ? 'paused' : 'active'
}

let unlistenAppFn: any = null
let unlistenKeyFn: any = null

onMounted(async () => {
  unlistenAppFn = await ipc.onActiveAppChanged(info => { if (info?.app_id) currentApp.value = info })
  unlistenKeyFn = await ipc.onKeyEvent(event => {
    if (event) {
      recentEvents.value.unshift(event)
      if (recentEvents.value.length > 50) recentEvents.value.pop()
    }
  })
  const appInfo = await ipc.getActiveApp()
  currentApp.value = appInfo || { app_id: 'unknown', app_name: '未知应用' }
})

onUnmounted(() => {
  if (unlistenAppFn) unlistenAppFn()
  if (unlistenKeyFn) unlistenKeyFn()
})
</script>

<style scoped>
.shortcut-settings {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  height: 100%;
  padding: 0.75rem;
  background: var(--bg-primary);
  overflow: hidden;
}

/* Top Control Bar */
.top-control-bar {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.5rem 0.8rem;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 10px;
}

.session-status {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.75rem;
  font-weight: 700;
  padding: 0.25rem 0.6rem;
  border-radius: 20px;
  background: var(--bg-tertiary);
  color: var(--text-tertiary);
}

.session-status.active { color: var(--success); background: rgba(0, 200, 83, 0.1); }
.session-status.paused { color: var(--warning); background: rgba(255, 171, 0, 0.1); }

.status-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.active .status-dot { animation: pulse 1.5s infinite; }

@keyframes pulse {
  0% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.5); opacity: 0.5; }
  100% { transform: scale(1); opacity: 1; }
}

.current-app-info {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  font-size: 0.8rem;
  color: var(--text-primary);
  flex: 1;
  min-width: 0;
}

.app-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 500; }

.control-actions { display: flex; align-items: center; }

.btn-primary-xs, .btn-danger-xs {
  border: none;
  padding: 0.35rem 0.75rem;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 0.3rem;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-primary-xs { background: var(--accent); color: white; }
.btn-primary-xs:hover { background: var(--accent-hover); transform: translateY(-1px); }

.btn-danger-xs { background: rgba(255, 82, 82, 0.1); color: #ff5252; border: 1px solid rgba(255, 82, 82, 0.2); }
.btn-danger-xs:hover { background: rgba(255, 82, 82, 0.2); }

.compact-btn-group { display: flex; align-items: center; gap: 0.4rem; }

.btn-icon-xs {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  cursor: pointer;
}

.icon-xs { width: 14px; height: 14px; }

/* Full Width Cards */
.config-card-full {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.card-title {
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--border);
  font-size: 0.7rem;
  font-weight: 700;
  color: var(--text-tertiary);
  display: flex;
  align-items: center;
  gap: 0.4rem;
  text-transform: uppercase;
  background: rgba(255, 255, 255, 0.02);
}

.card-content-horizontal {
  padding: 0.75rem;
  display: flex;
  align-items: center;
  gap: 1.5rem;
}

.setting-item-sm {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  font-size: 0.75rem;
  color: var(--text-secondary);
}

.btn-ghost-xs {
  padding: 0.4rem 0.8rem;
  background: transparent;
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-tertiary);
  font-size: 0.7rem;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}
.btn-ghost-xs:hover { color: var(--text-secondary); border-color: var(--text-secondary); }

/* Style Layout Vertical */
.style-layout-vertical {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 0.75rem;
}

.style-selector-row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.style-label {
  font-size: 0.75rem;
  color: var(--text-secondary);
  font-weight: 500;
  white-space: nowrap;
}

.style-dropdown {
  flex: 1;
  padding: 0.5rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.8rem;
  cursor: pointer;
  transition: all 0.2s;
  appearance: none;
  -webkit-appearance: none;
  -moz-appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%23cccccc' d='M6 9L1 4h10z'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 0.75rem center;
  padding-right: 2.5rem;
}

.style-dropdown:hover {
  border-color: var(--accent);
  background-color: rgba(94, 106, 210, 0.05);
}

.style-dropdown:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px rgba(94, 106, 210, 0.1);
}

/* 下拉选项样式 */
.style-dropdown option {
  background: var(--bg-secondary);
  color: var(--text-primary);
  padding: 0.5rem;
}

/* 修复下拉列表在深色主题下的显示 */
.style-dropdown::-ms-expand {
  display: none;
}

/* Preview Stage */
.style-preview-box {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.preview-stage {
  width: 100%;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  overflow: hidden;
  border: 1px solid var(--border);
  min-height: 120px;
}

.preview-default {
  background: #1a1a1a;
}

.preview-3d {
  background: #1a1a1a;
}

.preview-apple {
  background: #f5f5f7;
}

.preview-hint { text-align: center; font-size: 0.65rem; color: var(--text-tertiary); }

/* Key Preview Styles - 匹配实际KeyDisplay组件 */
.key-preview-item {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0.75rem 1rem;
  min-width: 140px;
}

.preview-keys {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.1rem;
  font-size: 1rem;
  font-weight: 600;
  font-family: 'Courier New', monospace;
}

.preview-label {
  font-size: 0.85rem;
  margin-top: 0.25rem;
  opacity: 0.9;
}

.ps {
  margin: 0 0.2rem;
}

/* Default Style Preview */
.preview-default .key-preview-item {
  background: rgba(26, 26, 26, 0.95);
  border: 2px solid var(--accent);
  border-radius: 12px;
  box-shadow: 0 4px 20px rgba(74, 158, 255, 0.3), 0 0 0 1px rgba(74, 158, 255, 0.1);
}

.key-default .pk {
  display: inline-block;
  padding: 0.2rem 0.4rem;
  background: rgba(74, 158, 255, 0.15);
  border-radius: 4px;
  color: var(--accent);
}

.key-default .ps {
  color: rgba(74, 158, 255, 0.6);
}

.key-default .preview-label {
  color: var(--text-primary);
}

/* 3D Style Preview */
.preview-3d .key-preview-item {
  background: linear-gradient(145deg, #2a2a2a, #1a1a1a);
  border: none;
  border-radius: 8px;
  box-shadow: 
    0 8px 16px rgba(0, 0, 0, 0.4),
    inset 0 1px 0 rgba(255, 255, 255, 0.1),
    0 0 0 1px rgba(0, 0, 0, 0.3);
}

.key-3d .preview-keys {
  gap: 0.1rem;
}

.key-3d .pk {
  display: inline-block;
  background: linear-gradient(145deg, #3a3a3a, #2a2a2a);
  border: 1px solid rgba(0, 0, 0, 0.3);
  border-top-color: rgba(255, 255, 255, 0.1);
  border-left-color: rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  padding: 0.4rem 0.6rem;
  box-shadow: 
    0 2px 4px rgba(0, 0, 0, 0.3),
    inset 0 1px 0 rgba(255, 255, 255, 0.15),
    inset 0 -1px 0 rgba(0, 0, 0, 0.2);
  color: #e0e0e0;
  font-weight: 600;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
}

.key-3d .ps {
  color: rgba(255, 255, 255, 0.5);
}

.key-3d .preview-label {
  color: #e0e0e0;
}

/* Apple Style Preview */
.preview-apple .key-preview-item {
  background: rgba(255, 255, 255, 0.95);
  border: 1px solid rgba(0, 0, 0, 0.1);
  border-radius: 12px;
  box-shadow: 
    0 4px 12px rgba(0, 0, 0, 0.15),
    0 0 0 0.5px rgba(0, 0, 0, 0.05);
}

.key-apple .preview-keys {
  color: #1d1d1f;
  font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif;
}

.key-apple .pk {
  display: inline-block;
  background: rgba(0, 0, 0, 0.05);
  border: 0.5px solid rgba(0, 0, 0, 0.08);
  border-radius: 6px;
  padding: 0.35rem 0.55rem;
  color: #1d1d1f;
  font-weight: 500;
  font-size: 0.9rem;
  box-shadow: 
    0 1px 2px rgba(0, 0, 0, 0.05),
    inset 0 0.5px 0 rgba(255, 255, 255, 0.8);
}

.key-apple .ps {
  color: rgba(0, 0, 0, 0.25);
}

.key-apple .preview-label {
  color: #6e6e73;
  font-size: 0.8rem;
  font-weight: 400;
}

/* Inventory Section */
.shortcut-inventory-section {
  flex: 1;
  display: flex;
  flex-direction: column;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 12px;
  min-height: 0;
}

.inventory-header {
  padding: 0.6rem 1rem;
  border-bottom: 1px solid var(--border);
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: rgba(255, 255, 255, 0.01);
}

.inventory-scroll { flex: 1; overflow-y: auto; padding: 0.5rem; }

.inventory-row {
  display: grid;
  grid-template-columns: 120px 1fr 100px;
  align-items: center;
  padding: 0.5rem 0.75rem;
  border-radius: 8px;
  gap: 1rem;
  transition: background 0.2s;
}

.inventory-row:hover { background: var(--bg-tertiary); }

.row-keys {
  font-family: ui-monospace, monospace;
  color: var(--accent);
  font-weight: 700;
  font-size: 0.75rem;
  background: rgba(94, 106, 210, 0.1);
  padding: 0.2rem 0.5rem;
  border-radius: 6px;
  text-align: center;
}

.row-label { font-size: 0.8rem; color: var(--text-primary); font-weight: 500; }
.row-preset { font-size: 0.7rem; color: var(--text-tertiary); text-align: right; font-style: italic; }

.row-empty { padding: 3rem 1rem; text-align: center; color: var(--text-tertiary); font-size: 0.8rem; }

/* Toggle Slider */
.toggle-sm { position: relative; width: 30px; height: 16px; cursor: pointer; }
.toggle-sm input { opacity: 0; width: 0; height: 0; }
.slider { position: absolute; inset: 0; background: var(--bg-tertiary); border-radius: 20px; transition: 0.3s; border: 1px solid var(--border); }
.slider::before { content: ""; position: absolute; height: 10px; width: 10px; left: 2px; top: 2px; background: var(--text-tertiary); border-radius: 50%; transition: 0.3s; }
input:checked + .slider { background: var(--success); border-color: var(--success); }
input:checked + .slider::before { transform: translateX(14px); background: white; }

.custom-scrollbar::-webkit-scrollbar { width: 5px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: var(--border); border-radius: 10px; }
.custom-scrollbar::-webkit-scrollbar-thumb:hover { background: var(--border-hover); }
</style>
