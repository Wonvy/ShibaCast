<template>
  <div class="shortcut-settings">
    <div class="settings-section">
      <h3>监听控制</h3>
      <div class="control-buttons">
        <button 
          v-if="!sessionStore.isActive" 
          @click="handleStart" 
          class="btn btn-primary"
        >
          <PlayIcon class="btn-icon" />
          <span>开始监听</span>
        </button>
        <template v-else>
          <button
            v-if="!sessionStore.isPaused"
            @click="handlePause"
            class="btn btn-warning"
          >
            <PauseIcon class="btn-icon" />
            <span>暂停</span>
          </button>
          <button
            v-else
            @click="handleResume"
            class="btn btn-primary"
          >
            <PlayIcon class="btn-icon" />
            <span>继续</span>
          </button>
          <button @click="handleStop" class="btn btn-danger">
            <StopIcon class="btn-icon" />
            <span>停止</span>
          </button>
        </template>
      </div>
    </div>

    <div class="settings-section">
      <h3>悬浮层控制</h3>
      <div class="control-buttons">
        <button
          @click="showOverlayForTest"
          class="btn btn-secondary"
        >
          <EyeIcon class="btn-icon" />
          <span>显示悬浮层</span>
        </button>
        <button
          v-if="overlayVisible"
          @click="toggleOverlay"
          class="btn btn-secondary"
        >
          <EyeSlashIcon class="btn-icon" />
          <span>隐藏悬浮层</span>
        </button>
        <button
          @click="testShortcut"
          class="btn btn-secondary"
        >
          <CommandLineIcon class="btn-icon" />
          <span>测试快捷键</span>
        </button>
      </div>
      <div class="setting-item">
        <label class="setting-label">
          <component :is="settingsStore.overlayLocked ? LockClosedIcon : LockOpenIcon" class="setting-icon" />
          <span>允许移动悬浮层</span>
        </label>
        <label class="toggle-switch">
          <input 
            type="checkbox" 
            :checked="!settingsStore.overlayLocked"
            @change="handleToggleLocked"
          />
          <span class="toggle-slider"></span>
        </label>
      </div>
    </div>

    <div class="settings-section">
      <h3>快捷键样式</h3>
      <div class="style-selector-wrapper">
        <select 
          v-model="selectedStyle" 
          @change="handleStyleChange"
          class="style-select"
        >
          <option 
            v-for="style in keyDisplayStyles" 
            :key="style.value"
            :value="style.value"
          >
            {{ style.label }}
          </option>
        </select>
        <div class="style-preview-container">
          <Transition name="fade" mode="out-in">
            <div 
              :key="selectedStyle"
              class="style-preview"
              :class="`preview-${selectedStyle}`"
            >
              <div class="preview-label">{{ getCurrentStyleLabel() }}</div>
              <div class="preview-key" :class="`preview-key-${selectedStyle}`">
                <span class="preview-key-text">Ctrl</span>
                <span class="preview-key-separator">+</span>
                <span class="preview-key-text">S</span>
              </div>
            </div>
          </Transition>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <h3>当前状态</h3>
      <div class="status-info">
        <div class="status-item">
          <span class="status-label">监听状态：</span>
          <span class="status-value" :class="getStatusClass()">
            {{ getStatusText() }}
          </span>
        </div>
        <div v-if="sessionStore.currentSessionId" class="status-item">
          <span class="status-label">会话 ID：</span>
          <span class="status-value">{{ sessionStore.currentSessionId }}</span>
        </div>
        <div v-if="currentApp" class="status-item">
          <span class="status-label">当前应用：</span>
          <span class="status-value">{{ currentApp.app_name }}</span>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <h3>快捷键信息</h3>
      <div class="shortcut-table-container">
        <table class="shortcut-table">
          <thead>
            <tr>
              <th>快捷键</th>
              <th>说明</th>
              <th>预设</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(mapping, index) in currentShortcuts" :key="index">
              <td class="shortcut-keys">{{ mapping.keys }}</td>
              <td class="shortcut-label">{{ mapping.label }}</td>
              <td class="shortcut-preset">{{ mapping.presetName }}</td>
            </tr>
            <tr v-if="currentShortcuts.length === 0">
              <td colspan="3" class="empty-table">
                {{ sessionStore.isActive ? '暂无匹配的快捷键' : '请先开始监听' }}
              </td>
            </tr>
          </tbody>
        </table>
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
  EyeSlashIcon,
  LockClosedIcon,
  LockOpenIcon,
  CommandLineIcon
} from '@heroicons/vue/24/outline'

const sessionStore = useSessionStore()
const presetStore = usePresetStore()
const settingsStore = useSettingsStore()
const overlayVisible = ref(false)
const currentApp = ref<ActiveAppInfo | null>(null)
const recentEvents = ref<TimelineEvent[]>([])

const keyDisplayStyles = [
  { value: 'default' as KeyDisplayStyle, label: '默认样式' },
  { value: '3d' as KeyDisplayStyle, label: '3D 真实' },
  { value: 'apple' as KeyDisplayStyle, label: '苹果键盘' },
]

const selectedStyle = ref<KeyDisplayStyle>(settingsStore.keyDisplayStyle)

interface ShortcutInfo {
  keys: string
  label: string
  presetName: string
}

const currentShortcuts = computed<ShortcutInfo[]>(() => {
  try {
    if (!currentApp.value) {
      return []
    }

    // 获取启用的预设中匹配当前应用的预设
    const enabledPresets = presetStore.enabledPresets.filter(preset => {
      try {
        if (!preset.app_id) return false
        return preset.app_id === currentApp.value?.app_id
      } catch (err) {
        console.error('Error filtering presets:', err)
        return false
      }
    })

    if (enabledPresets.length === 0) {
      return []
    }

    // 从最近的键盘事件中提取快捷键信息（如果正在监听）
    const shortcutMap = new Map<string, ShortcutInfo>()
    
    if (sessionStore.isActive) {
      try {
        recentEvents.value.forEach(event => {
          try {
            if (event && (event.type === 'chord' || event.type === 'keyDown')) {
              const keys = event.keys ? event.keys.join('+') : ''
              if (event.label && keys) {
                // 查找是哪个预设的映射
                for (const preset of enabledPresets) {
                  try {
                    const mapping = preset.mappings?.find(m => {
                      if (!m || !m.keys) return false
                      const mappingKeys = m.keys.split('+').map(k => k.trim()).join('+')
                      return mappingKeys.toLowerCase() === keys.toLowerCase()
                    })
                    if (mapping && mapping.label === event.label) {
                      shortcutMap.set(keys, {
                        keys: keys,
                        label: event.label,
                        presetName: preset.name
                      })
                      break
                    }
                  } catch (err) {
                    console.error('Error processing preset mapping:', err)
                  }
                }
              }
            }
          } catch (err) {
            console.error('Error processing event:', err)
          }
        })
      } catch (err) {
        console.error('Error processing recent events:', err)
      }
    }

    // 显示预设中的所有快捷键（如果事件中没有或未监听）
    if (shortcutMap.size === 0 || !sessionStore.isActive) {
      try {
        enabledPresets.forEach(preset => {
          try {
            preset.mappings?.forEach(mapping => {
              try {
                const keys = mapping.keys
                if (keys && !shortcutMap.has(keys)) {
                  shortcutMap.set(keys, {
                    keys: keys,
                    label: mapping.label || '',
                    presetName: preset.name
                  })
                }
              } catch (err) {
                console.error('Error processing mapping:', err)
              }
            })
          } catch (err) {
            console.error('Error processing preset:', err)
          }
        })
      } catch (err) {
        console.error('Error processing enabled presets:', err)
      }
    }

    return Array.from(shortcutMap.values()).slice(0, 50) // 最多显示50条
  } catch (error) {
    console.error('Error in currentShortcuts computed:', error)
    return []
  }
})

const toggleOverlay = async () => {
  if (overlayVisible.value) {
    await ipc.overlayHide()
    overlayVisible.value = false
  } else {
    await ipc.overlayShow()
    await ipc.overlaySetLocked(settingsStore.overlayLocked)
    overlayVisible.value = true
  }
}

const showOverlayForTest = async () => {
  try {
    // 确保悬浮层未锁定，可以移动
    await ipc.overlaySetLocked(false)
    settingsStore.setOverlayLocked(false)
    
    // 显示悬浮层
    await ipc.overlayShow()
    overlayVisible.value = true
    
    // 等待窗口显示后发送测试快捷键事件
    setTimeout(() => {
      testShortcut()
    }, 300)
  } catch (error) {
    console.error('Failed to show overlay:', error)
  }
}

const testShortcut = async () => {
  // 如果悬浮层不可见，先显示它
  if (!overlayVisible.value) {
    await showOverlayForTest()
    // 等待悬浮层显示后再发送测试事件
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  
  // 发送多个测试快捷键事件，展示不同效果
  try {
    // 发送第一个测试事件
    await ipc.testKeyEvent(['Control', 'S'], '保存文件')
    
    // 延迟发送第二个测试事件
    setTimeout(async () => {
      await ipc.testKeyEvent(['Control', 'Shift', 'P'], '命令面板')
    }, 800)
    
    // 延迟发送第三个测试事件
    setTimeout(async () => {
      await ipc.testKeyEvent(['Control', 'C'], '复制')
    }, 1600)
  } catch (error) {
    console.error('Failed to send test key event:', error)
  }
}

const handleStart = async () => {
  try {
    await sessionStore.start()
    // 自动打开屏幕悬浮层
    await ipc.overlayShow()
    await ipc.overlaySetLocked(settingsStore.overlayLocked)
    overlayVisible.value = true
  } catch (e: any) {
    console.error('startListening failed:', e)
    window.alert(`开始监听失败：${e?.message ?? e}`)
  }
}

const handleStop = async () => {
  await sessionStore.stop()
  try {
    await ipc.overlayHide()
  } finally {
    overlayVisible.value = false
  }
}

const handlePause = async () => {
  await sessionStore.pause()
}

const handleResume = async () => {
  await sessionStore.resume()
}

const handleToggleLocked = async () => {
  const newLocked = !settingsStore.overlayLocked
  settingsStore.setOverlayLocked(newLocked)
  await ipc.overlaySetLocked(newLocked)
}

const handleStyleChange = () => {
  settingsStore.setKeyDisplayStyle(selectedStyle.value)
}

const getCurrentStyleLabel = () => {
  const style = keyDisplayStyles.find(s => s.value === selectedStyle.value)
  return style?.label || '默认样式'
}

const getStatusText = () => {
  if (!sessionStore.isActive) {
    return '未开始'
  }
  return sessionStore.isPaused ? '已暂停' : '监听中'
}

const getStatusClass = () => {
  if (!sessionStore.isActive) {
    return 'status-inactive'
  }
  return sessionStore.isPaused ? 'status-paused' : 'status-active'
}

let unlistenAppFn: (() => void) | null = null
let unlistenKeyFn: (() => void) | null = null

onMounted(async () => {
  // 使用 setTimeout 确保组件完全挂载后再执行异步操作
  await new Promise(resolve => setTimeout(resolve, 0))
  
  try {
    // 监听当前应用变化
    unlistenAppFn = await ipc.onActiveAppChanged((info) => {
      try {
        if (info && info.app_id && info.app_name) {
          currentApp.value = { app_id: info.app_id, app_name: info.app_name }
        }
      } catch (err) {
        console.error('Error in active app changed callback:', err)
      }
    })
  } catch (error) {
    console.error('Failed to listen to active app changes:', error)
    // 不抛出错误，继续执行
  }

  try {
    // 监听键盘事件
    unlistenKeyFn = await ipc.onKeyEvent((event) => {
      try {
        if (event) {
          console.log('ShortcutSettings received key event:', event)
          recentEvents.value.unshift(event)
          if (recentEvents.value.length > 100) {
            recentEvents.value.pop()
          }
        }
      } catch (err) {
        console.error('Error in key event callback:', err)
      }
    })
  } catch (error) {
    console.error('Failed to listen to key events:', error)
    // 不抛出错误，继续执行
  }

  // 获取当前应用
  try {
    const appInfo = await ipc.getActiveApp()
    if (appInfo && appInfo.app_id && appInfo.app_name) {
      currentApp.value = appInfo
    } else {
      currentApp.value = { app_id: 'unknown', app_name: '未知应用' }
    }
  } catch (error) {
    console.error('Failed to get active app:', error)
    // 设置默认值，避免组件出错
    currentApp.value = { app_id: 'unknown', app_name: '未知应用' }
  }
})

onUnmounted(() => {
  try {
    if (unlistenAppFn && typeof unlistenAppFn === 'function') {
      unlistenAppFn()
    }
  } catch (error) {
    console.error('Failed to unlisten app changes:', error)
  }
  
  try {
    if (unlistenKeyFn && typeof unlistenKeyFn === 'function') {
      unlistenKeyFn()
    }
  } catch (error) {
    console.error('Failed to unlisten key events:', error)
  }
  
  // 清理引用
  unlistenAppFn = null
  unlistenKeyFn = null
})
</script>

<style scoped>
.shortcut-settings {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  height: 100%;
  overflow-y: auto;
}

.settings-section {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1rem;
  background: var(--bg-secondary);
  border-radius: 6px;
  border: 1px solid var(--border);
  transition: all 0.2s ease;
}

.settings-section:hover {
  border-color: var(--border-hover);
  background: var(--bg-tertiary);
}

.settings-section h3 {
  margin: 0 0 0.25rem 0;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--text-primary);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  opacity: 0.8;
}

.control-buttons {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.btn {
  padding: 0.5rem 1rem;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 0.875rem;
  font-weight: 500;
  transition: all 0.15s ease;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.btn-primary {
  background: var(--accent);
  color: white;
}

.btn-primary:hover {
  background: var(--accent-hover);
}

.btn-secondary {
  background: var(--bg-tertiary);
  color: var(--text-primary);
  border: 1px solid var(--border);
}

.btn-secondary:hover {
  background: var(--bg-elevated);
  border-color: var(--border-hover);
}

.btn-warning {
  background: var(--warning);
  color: white;
}

.btn-warning:hover {
  background: #ffa726;
}

.btn-danger {
  background: var(--error);
  color: white;
}

.btn-danger:hover {
  background: #e53935;
}

.hint-text {
  color: var(--text-secondary);
  font-size: 0.85rem;
  padding: 0.5rem 0;
}

.status-info {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.status-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.status-label {
  color: var(--text-secondary);
  font-size: 0.9rem;
}

.status-value {
  font-weight: 500;
  font-size: 0.9rem;
}

.status-value.status-active {
  color: #4caf50;
}

.status-value.status-paused {
  color: #ff9800;
}

.status-value.status-inactive {
  color: var(--text-secondary);
}

.shortcut-table-container {
  max-height: 400px;
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-secondary);
}

.shortcut-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.85rem;
}

.shortcut-table thead {
  background: var(--bg-tertiary);
  position: sticky;
  top: 0;
  z-index: 1;
}

.shortcut-table th {
  padding: 0.5rem;
  text-align: left;
  font-weight: 600;
  color: var(--text-primary);
  border-bottom: 1px solid var(--border);
}

.shortcut-table td {
  padding: 0.5rem;
  border-bottom: 1px solid var(--border);
  color: var(--text-secondary);
}

.shortcut-table tbody tr:hover {
  background: var(--bg-tertiary);
}

.shortcut-keys {
  font-family: 'Courier New', monospace;
  color: var(--accent);
  font-weight: 500;
}

.shortcut-label {
  color: var(--text-primary);
}

.shortcut-preset {
  font-size: 0.8rem;
  color: var(--text-secondary);
}

.empty-table {
  text-align: center;
  padding: 2rem;
  color: var(--text-secondary);
}

.setting-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.5rem 0;
}

.setting-label {
  color: var(--text-primary);
  font-size: 0.9rem;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.setting-icon {
  width: 16px;
  height: 16px;
  opacity: 0.7;
}

.btn-icon {
  width: 16px;
  height: 16px;
  margin-right: 0.5rem;
}

.btn {
  display: inline-flex;
  align-items: center;
}

.style-selector-wrapper {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.style-select {
  width: 100%;
  padding: 0.5rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-primary);
  font-size: 0.875rem;
  cursor: pointer;
  transition: all 0.15s ease;
  appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%238b8b8b' d='M6 9L1 4h10z'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 0.75rem center;
  background-size: 10px;
  padding-right: 2rem;
}

.style-select:hover {
  border-color: var(--border-hover);
  background-color: var(--bg-elevated);
}

.style-select:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-light);
}

.style-preview-container {
  margin-top: 1rem;
  min-height: 120px;
}

.style-preview {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  padding: 2rem 1.5rem;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 6px;
  transition: all 0.2s ease;
}

.preview-label {
  font-size: 0.875rem;
  color: var(--text-secondary);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.preview-key {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 1.25rem;
  border-radius: 6px;
  font-size: 1rem;
  font-weight: 600;
  white-space: nowrap;
}

/* 默认样式预览 */
.preview-default {
  border-color: var(--accent);
  background: var(--accent-light);
}

.preview-key-default {
  background: rgba(26, 26, 26, 0.95);
  border: 2px solid var(--accent);
  border-radius: 8px;
  color: var(--accent);
}

.preview-key-default .preview-key-text {
  padding: 0.3rem 0.5rem;
  background: rgba(94, 106, 210, 0.15);
  border-radius: 4px;
}

.preview-key-default .preview-key-separator {
  color: rgba(94, 106, 210, 0.6);
}

/* 3D样式预览 */
.preview-3d {
  border-color: var(--border-hover);
}

.preview-key-3d {
  background: linear-gradient(145deg, #3a3a3a, #2a2a2a);
  border: 1px solid rgba(0, 0, 0, 0.3);
  border-top-color: rgba(255, 255, 255, 0.1);
  border-left-color: rgba(255, 255, 255, 0.1);
  color: #e0e0e0;
  box-shadow: 
    0 2px 4px rgba(0, 0, 0, 0.3),
    inset 0 1px 0 rgba(255, 255, 255, 0.15);
}

.preview-key-3d .preview-key-text {
  padding: 0.4rem 0.6rem;
  background: linear-gradient(145deg, #4a4a4a, #3a3a3a);
  border: 1px solid rgba(0, 0, 0, 0.3);
  border-radius: 4px;
  box-shadow: 
    0 1px 2px rgba(0, 0, 0, 0.2),
    inset 0 1px 0 rgba(255, 255, 255, 0.1);
}

.preview-key-3d .preview-key-separator {
  color: rgba(255, 255, 255, 0.5);
}

/* 苹果样式预览 */
.preview-apple {
  border-color: var(--border-hover);
  background: rgba(255, 255, 255, 0.05);
}

.preview-key-apple {
  background: rgba(255, 255, 255, 0.95);
  border: 0.5px solid rgba(0, 0, 0, 0.08);
  color: #1d1d1f;
  box-shadow: 
    0 1px 2px rgba(0, 0, 0, 0.05),
    inset 0 0.5px 0 rgba(255, 255, 255, 0.8);
}

.preview-key-apple .preview-key-text {
  padding: 0.35rem 0.55rem;
  background: rgba(0, 0, 0, 0.05);
  border: 0.5px solid rgba(0, 0, 0, 0.08);
  border-radius: 4px;
  color: #1d1d1f;
  font-weight: 500;
}

.preview-key-apple .preview-key-separator {
  color: rgba(0, 0, 0, 0.25);
}

.preview-key-text {
  display: inline-block;
  font-family: 'Courier New', monospace;
}

.preview-key-separator {
  margin: 0 0.15rem;
  font-weight: 600;
}

.toggle-switch {
  position: relative;
  display: inline-block;
  width: 36px;
  height: 20px;
}

.toggle-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: var(--bg-tertiary);
  border: 1px solid var(--border);
  transition: all 0.15s ease;
  border-radius: 10px;
}

.toggle-slider:before {
  position: absolute;
  content: "";
  height: 14px;
  width: 14px;
  left: 2px;
  bottom: 2px;
  background-color: var(--text-primary);
  transition: all 0.15s ease;
  border-radius: 50%;
}

.toggle-switch input:checked + .toggle-slider {
  background-color: var(--accent);
  border-color: var(--accent);
}

.toggle-switch input:checked + .toggle-slider:before {
  transform: translateX(16px);
}

/* 预览切换动画 */
.fade-enter-active,
.fade-leave-active {
  transition: all 0.3s ease;
}

.fade-enter-from {
  opacity: 0;
  transform: translateY(10px) scale(0.95);
}

.fade-leave-to {
  opacity: 0;
  transform: translateY(-10px) scale(0.95);
}
</style>

