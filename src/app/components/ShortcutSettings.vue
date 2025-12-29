<template>
  <div class="shortcut-settings">
    <!-- 按键视觉风格 - 移动到顶部 -->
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

        <!-- 自定义样式编辑器 -->
        <div v-if="selectedStyle === 'custom' || isCustomStyle(selectedStyle)" class="custom-style-editors">
          <div class="editor-header-full">
            <div class="header-left">
              <CodeBracketIcon class="icon-xs" />
              <span>自定义渲染引擎 (HTML/CSS)</span>
            </div>
            <div class="header-actions">
              <select 
                v-model="currentCustomStyleId" 
                @change="handleCustomStyleChange"
                class="custom-style-selector"
                v-if="settingsStore.customStyles && settingsStore.customStyles.length > 0"
              >
                <option value="">新建风格...</option>
                <option 
                  v-for="style in settingsStore.customStyles" 
                  :key="style.id"
                  :value="style.id"
                >
                  {{ style.name }}
                </option>
              </select>
              <button @click="showSaveDialog = true" class="btn-ghost-xs">
                <BookmarkIcon class="icon-xs" />
                <span>{{ currentCustomStyleId ? '更新' : '保存' }}</span>
              </button>
              <button @click="showManageDialog = true" class="btn-ghost-xs">
                <Cog6ToothIcon class="icon-xs" />
                <span>管理</span>
              </button>
              <button @click="settingsStore.resetCustomStyle()" class="btn-ghost-xs">
                <ArrowPathIcon class="icon-xs" />
                <span>重置</span>
              </button>
            </div>
          </div>
          <div class="editor-row">
            <div class="editor-column">
              <label v-pre>HTML 模板 (可用 {{keys}}, {{label}})</label>
              <textarea v-model="customHtml" class="custom-textarea" placeholder="例如: <div class='my-key'>{{keys}}</div>"></textarea>
            </div>
            <div class="editor-column">
              <label>CSS 样式</label>
              <textarea v-model="customCss" class="custom-textarea" placeholder="例如: .my-key { color: red; }"></textarea>
            </div>
          </div>
        </div>

        <!-- 保存自定义风格对话框 -->
        <div v-if="showSaveDialog" class="modal-overlay" @click.self="showSaveDialog = false">
          <div class="modal-content">
            <div class="modal-header">
              <h3>{{ currentCustomStyleId ? '更新自定义风格' : '保存自定义风格' }}</h3>
              <button @click="showSaveDialog = false" class="modal-close">×</button>
            </div>
            <div class="modal-body">
              <div class="form-group">
                <label>风格名称</label>
                <input 
                  v-model="newStyleName" 
                  type="text" 
                  class="form-input"
                  placeholder="例如：我的炫酷风格"
                  @keyup.enter="handleSaveStyle"
                />
              </div>
            </div>
            <div class="modal-footer">
              <button @click="showSaveDialog = false" class="btn-secondary">取消</button>
              <button @click="handleSaveStyle" class="btn-primary">保存</button>
            </div>
          </div>
        </div>

        <!-- 管理自定义风格对话框 -->
        <div v-if="showManageDialog" class="modal-overlay" @click.self="showManageDialog = false">
          <div class="modal-content modal-large">
            <div class="modal-header">
              <h3>管理自定义风格</h3>
              <button @click="showManageDialog = false" class="modal-close">×</button>
            </div>
            <div class="modal-body">
              <div v-if="!settingsStore.customStyles || settingsStore.customStyles.length === 0" class="empty-state">
                <p>还没有保存的自定义风格</p>
              </div>
              <div v-else class="style-list">
                <div 
                  v-for="style in settingsStore.customStyles" 
                  :key="style.id"
                  class="style-item"
                  :class="{ 'active': currentCustomStyleId === style.id }"
                >
                  <div class="style-info">
                    <div class="style-name">{{ style.name }}</div>
                    <div class="style-meta">
                      创建于 {{ formatDate(style.createdAt) }}
                      <span v-if="style.updatedAt !== style.createdAt">
                        · 更新于 {{ formatDate(style.updatedAt) }}
                      </span>
                    </div>
                  </div>
                  <div class="style-actions">
                    <button @click="loadStyle(style.id)" class="btn-icon-sm">
                      <ArrowDownTrayIcon class="icon-xs" />
                    </button>
                    <button @click="editStyle(style)" class="btn-icon-sm">
                      <PencilIcon class="icon-xs" />
                    </button>
                    <button @click="deleteStyle(style.id)" class="btn-icon-sm danger">
                      <TrashIcon class="icon-xs" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
            <div class="modal-footer">
              <button @click="showManageDialog = false" class="btn-secondary">关闭</button>
            </div>
          </div>
        </div>
        
        <div class="style-preview-box">
          <div class="preview-stage" :class="selectedStyle ? `preview-${selectedStyle}` : ''">
            <div class="key-preview-item" :class="selectedStyle ? `key-${selectedStyle}` : ''">
              <template v-if="selectedStyle && selectedStyle.startsWith('keyboard')">
                <div class="virtual-keyboard-mini" :class="selectedStyle">
                  <div class="kb-row-mini">
                    <div class="kb-key-mini">Q</div>
                    <div class="kb-key-mini active">W</div>
                    <div class="kb-key-mini">E</div>
                    <div class="kb-key-mini">R</div>
                  </div>
                  <div class="kb-row-mini">
                    <div class="kb-key-mini">A</div>
                    <div class="kb-key-mini">S</div>
                    <div class="kb-key-mini">D</div>
                  </div>
                </div>
              </template>
              <template v-else>
                <div class="preview-keys">
                  <span class="pk">Ctrl</span>
                  <span class="ps">+</span>
                  <span class="pk">S</span>
                </div>
                <div class="preview-label">保存文件</div>
              </template>
            </div>
          </div>
          <div class="preview-hint">实时风格预览</div>
        </div>
      </div>
    </div>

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
        <div class="adjustment-toggle-compact" :class="{ 'adjustment-active': layoutAdjustmentMode }">
          <span class="toggle-label-xs">调整模式</span>
          <label class="toggle-sm">
            <input type="checkbox" v-model="layoutAdjustmentMode" @change="handleLayoutAdjustmentChange" />
            <span class="slider"></span>
          </label>
        </div>
        <div class="vertical-divider"></div>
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

    <!-- 按键视觉参数 - 单独一行 -->
    <div class="config-card-full">
      <div class="card-title">
        <SparklesIcon class="icon-xs" />
        <span>按键视觉参数</span>
      </div>
      <div class="visual-params-grid">
        <div class="param-item">
          <label class="param-label">显示时长</label>
          <div class="param-control">
            <input 
              type="range" 
              v-model.number="displayDuration" 
              min="500" 
              max="5000" 
              step="100"
              class="param-slider"
            />
            <span class="param-value">{{ displayDuration }}ms</span>
          </div>
        </div>
        <div class="param-item">
          <label class="param-label">最大显示数量</label>
          <div class="param-control">
            <input 
              type="range" 
              v-model.number="maxDisplayCount" 
              min="1" 
              max="8" 
              step="1"
              class="param-slider"
            />
            <span class="param-value">{{ maxDisplayCount }} 个</span>
          </div>
        </div>
        <div class="param-item">
          <label class="param-label">淡出时长</label>
          <div class="param-control">
            <input 
              type="range" 
              v-model.number="fadeOutDuration" 
              min="0" 
              max="1000" 
              step="50"
              class="param-slider"
            />
            <span class="param-value">{{ fadeOutDuration }}ms</span>
          </div>
        </div>
        <div class="param-item">
          <label class="param-label">字体大小</label>
          <div class="param-control">
            <input 
              type="range" 
              v-model.number="fontSize" 
              min="12" 
              max="24" 
              step="1"
              class="param-slider"
            />
            <span class="param-value">{{ fontSize }}px</span>
          </div>
        </div>
        <div class="param-item">
          <label class="param-label">透明度</label>
          <div class="param-control">
            <input 
              type="range" 
              v-model.number="opacity" 
              min="0.5" 
              max="1" 
              step="0.05"
              class="param-slider"
            />
            <span class="param-value">{{ Math.round(opacity * 100) }}%</span>
          </div>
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
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useSessionStore } from '@/shared/stores/session'
import { usePresetStore } from '@/shared/stores/preset'
import { useSettingsStore } from '@/shared/stores/settings'
import * as ipc from '@/shared/ipc'
import type { ActiveAppInfo, TimelineEvent, KeyDisplayStyle } from '@/shared/types'
import { 
  PlayIcon, 
  PauseIcon, 
  StopIcon, 
  CommandLineIcon,
  SparklesIcon,
  QueueListIcon,
  CodeBracketIcon,
  ArrowPathIcon,
  BookmarkIcon,
  Cog6ToothIcon,
  ArrowDownTrayIcon,
  PencilIcon,
  TrashIcon
} from '@heroicons/vue/24/outline'
import { emit as emitEvent } from '@tauri-apps/api/event'

const sessionStore = useSessionStore()
const presetStore = usePresetStore()
const settingsStore = useSettingsStore()

// 使用 storeToRefs 确保响应式同步
const { 
  displayDuration, 
  maxDisplayCount, 
  fadeOutDuration, 
  fontSize, 
  opacity,
  keyDisplayStyle: selectedStyle,
  customHtml,
  customCss,
  currentCustomStyleId: currentCustomStyleIdRef
} = storeToRefs(settingsStore)

const fadeOutDurationMs = computed(() => `${fadeOutDuration.value}ms`)
const fontSizePx = computed(() => `${fontSize.value}px`)

const layoutAdjustmentMode = ref(false)
const currentApp = ref<ActiveAppInfo | null>(null)
const recentEvents = ref<TimelineEvent[]>([])

// 自定义风格管理
const showSaveDialog = ref(false)
const showManageDialog = ref(false)
const newStyleName = ref('')
const currentCustomStyleId = currentCustomStyleIdRef

// 监听参数变化并通知外部
const visualParams = [displayDuration, maxDisplayCount, fadeOutDuration, fontSize, opacity]
watch(visualParams, () => {
  emitEvent('visual-params-changed', {
    displayDuration: displayDuration.value,
    maxDisplayCount: maxDisplayCount.value,
    fadeOutDuration: fadeOutDuration.value,
    fontSize: fontSize.value,
    opacity: opacity.value
  })
})

// 监听自定义样式变化
watch([customHtml, customCss], () => {
  emitEvent('visual-params-changed', {
    customHtml: customHtml.value,
    customCss: customCss.value
  })
})

const handleLayoutAdjustmentChange = async () => {
  if (layoutAdjustmentMode.value) {
    await ipc.overlayShow()
    await ipc.overlaySetLocked(false)
    settingsStore.setOverlayLocked(false)
    await emitEvent('adjustment-mode-changed', { active: true })
    await emitEvent('add-test-keys', {})
  } else {
    await ipc.overlaySetLocked(true)
    settingsStore.setOverlayLocked(true)
    await emitEvent('adjustment-mode-changed', { active: false })
    await emitEvent('clear-test-keys', {})
  }
}

const keyDisplayStyles = computed(() => {
  const baseStyles = [
    { value: 'default' as KeyDisplayStyle, label: '默认' },
    { value: '3d' as KeyDisplayStyle, label: '3D' },
    { value: 'apple' as KeyDisplayStyle, label: '苹果' },
    { value: 'glass' as KeyDisplayStyle, label: '毛玻璃' },
    { value: 'keyboard-win' as KeyDisplayStyle, label: '键盘 (Windows)' },
    { value: 'keyboard-mac' as KeyDisplayStyle, label: '键盘 (macOS)' },
    { value: 'custom' as KeyDisplayStyle, label: '自定义 (HTML/CSS)' },
  ]
  // 添加已保存的自定义风格
  const customStylesList = (settingsStore.customStyles || []).map(style => ({
    value: style.id as KeyDisplayStyle,
    label: `📝 ${style.name}`
  }))
  return [...baseStyles, ...customStylesList]
})

const isCustomStyle = (style: KeyDisplayStyle) => {
  return style.startsWith('custom-')
}

const handleCustomStyleChange = () => {
  if (currentCustomStyleId.value) {
    const style = settingsStore.loadCustomStyle(currentCustomStyleId.value)
    if (style) {
      settingsStore.setKeyDisplayStyle(style.id as KeyDisplayStyle)
      selectedStyle.value = style.id as KeyDisplayStyle
      emitEvent('style-changed', { style: style.id })
    }
  } else {
    // 切换到新建模式
    settingsStore.setKeyDisplayStyle('custom')
    selectedStyle.value = 'custom'
    settingsStore.resetCustomStyle()
  }
}

const handleSaveStyle = () => {
  if (!newStyleName.value.trim()) {
    alert('请输入风格名称')
    return
  }
  const style = settingsStore.saveCustomStyle(
    newStyleName.value.trim(),
    customHtml.value,
    customCss.value,
    currentCustomStyleId.value || undefined
  )
  currentCustomStyleId.value = style.id
  settingsStore.setKeyDisplayStyle(style.id as KeyDisplayStyle)
  selectedStyle.value = style.id as KeyDisplayStyle
  showSaveDialog.value = false
  newStyleName.value = ''
  emitEvent('style-changed', { style: style.id })
}

const loadStyle = (id: string) => {
  const style = settingsStore.loadCustomStyle(id)
  if (style) {
    settingsStore.setKeyDisplayStyle(style.id as KeyDisplayStyle)
    selectedStyle.value = style.id as KeyDisplayStyle
    showManageDialog.value = false
    emitEvent('style-changed', { style: style.id })
  }
}

const editStyle = (style: any) => {
  currentCustomStyleId.value = style.id
  newStyleName.value = style.name
  settingsStore.loadCustomStyle(style.id)
  settingsStore.setKeyDisplayStyle(style.id as KeyDisplayStyle)
  selectedStyle.value = style.id as KeyDisplayStyle
  showManageDialog.value = false
  showSaveDialog.value = true
}

const deleteStyle = (id: string) => {
  if (confirm('确定要删除这个自定义风格吗？')) {
    settingsStore.deleteCustomStyle(id)
    if (selectedStyle.value === id) {
      settingsStore.setKeyDisplayStyle('custom')
      selectedStyle.value = 'custom'
      settingsStore.resetCustomStyle()
    }
  }
}

const formatDate = (timestamp: number) => {
  const date = new Date(timestamp)
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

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

const selectStyle = async (style: KeyDisplayStyle) => {
  selectedStyle.value = style
  settingsStore.setKeyDisplayStyle(style)
  
  // 如果是自定义风格 ID，加载对应的风格
  if (isCustomStyle(style)) {
    const customStyle = settingsStore.loadCustomStyle(style)
    if (customStyle) {
      currentCustomStyleId.value = style
    }
  } else if (style === 'custom') {
    // 如果是通用自定义模式，清除当前选择的自定义风格
    currentCustomStyleId.value = null
  }
  
  await emitEvent('style-changed', { style })
}

const handleStart = async () => {
  try {
    await sessionStore.start()
    await ipc.overlayShow()
  } catch (e) { console.error(e) }
}

const handleStop = async () => {
  await sessionStore.stop()
  await ipc.overlayHide()
}

const handlePause = () => sessionStore.pause()
const handleResume = () => sessionStore.resume()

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
  // 如果当前选择的是自定义风格 ID，加载对应的风格
  if (isCustomStyle(selectedStyle.value) && selectedStyle.value !== 'custom') {
    const style = settingsStore.loadCustomStyle(selectedStyle.value)
    if (style) {
      currentCustomStyleId.value = style.id
    }
  }
  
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
  gap: 0.6rem;
  height: 100%;
  padding: 0.6rem;
  background: var(--bg-primary);
  overflow: hidden;
}

/* Top Control Bar */
.top-control-bar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.45rem 0.7rem;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  flex-shrink: 0;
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

.control-actions { display: flex; align-items: center; gap: 0.75rem; }

.adjustment-toggle-compact {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.25rem 0.5rem;
  border-radius: 6px;
  transition: all 0.2s;
}

.adjustment-active {
  background: rgba(94, 106, 210, 0.1);
}

.toggle-label-xs {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--text-tertiary);
  white-space: nowrap;
}

.vertical-divider {
  width: 1px;
  height: 16px;
  background: var(--border);
}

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
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  flex-shrink: 0;
}

.card-title {
  padding: 0.45rem 0.65rem;
  border-bottom: 1px solid var(--border);
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--text-tertiary);
  display: flex;
  align-items: center;
  gap: 0.35rem;
  text-transform: uppercase;
  background: rgba(255, 255, 255, 0.02);
}

.pulse {
  animation: pulse 1.5s infinite;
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
  gap: 0.75rem;
  padding: 0.6rem;
}

.style-selector-row {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.custom-style-editors {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin-top: 1rem;
  padding: 1rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--accent);
  border-radius: 8px;
}

.editor-header-full {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--accent);
  padding-bottom: 0.5rem;
  border-bottom: 1px solid rgba(var(--accent-rgb), 0.2);
}

.header-left {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.custom-style-selector {
  padding: 0.35rem 0.75rem;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.75rem;
  cursor: pointer;
  min-width: 150px;
}

.custom-style-selector:hover {
  border-color: var(--accent);
}

.custom-style-selector:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px rgba(94, 106, 210, 0.1);
}

/* Modal Styles */
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
  backdrop-filter: blur(4px);
}

.modal-content {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 12px;
  min-width: 400px;
  max-width: 90vw;
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  box-shadow: var(--shadow-lg);
}

.modal-large {
  min-width: 600px;
  max-width: 800px;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 1.5rem;
  border-bottom: 1px solid var(--border);
}

.modal-header h3 {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
  color: var(--text-primary);
}

.modal-close {
  background: none;
  border: none;
  color: var(--text-tertiary);
  font-size: 1.5rem;
  cursor: pointer;
  padding: 0;
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  transition: all 0.2s;
}

.modal-close:hover {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.modal-body {
  padding: 1.5rem;
  overflow-y: auto;
  flex: 1;
}

.modal-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.75rem;
  padding: 1rem 1.5rem;
  border-top: 1px solid var(--border);
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.form-group label {
  font-size: 0.8rem;
  color: var(--text-secondary);
  font-weight: 600;
}

.form-input {
  padding: 0.6rem 0.75rem;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.85rem;
  transition: all 0.2s;
}

.form-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px rgba(94, 106, 210, 0.1);
}

.btn-primary, .btn-secondary {
  padding: 0.5rem 1rem;
  border-radius: 6px;
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
  border: none;
  transition: all 0.2s;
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
}

.empty-state {
  text-align: center;
  padding: 3rem 1rem;
  color: var(--text-tertiary);
}

.style-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.style-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 8px;
  transition: all 0.2s;
}

.style-item:hover {
  background: var(--bg-tertiary);
  border-color: var(--accent);
}

.style-item.active {
  border-color: var(--accent);
  background: rgba(94, 106, 210, 0.1);
}

.style-info {
  flex: 1;
  min-width: 0;
}

.style-name {
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 0.25rem;
}

.style-meta {
  font-size: 0.7rem;
  color: var(--text-tertiary);
}

.style-actions {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.btn-icon-sm {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.2s;
}

.btn-icon-sm:hover {
  background: var(--bg-tertiary);
  color: var(--text-primary);
  border-color: var(--accent);
}

.btn-icon-sm.danger:hover {
  background: rgba(255, 82, 82, 0.1);
  border-color: rgba(255, 82, 82, 0.3);
  color: #ff5252;
}

.editor-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
}

.editor-column {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.editor-column label {
  font-size: 0.75rem;
  color: var(--text-tertiary);
  font-weight: 600;
}

.custom-textarea {
  width: 100%;
  height: 150px;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.8rem;
  padding: 0.75rem;
  resize: vertical;
}

.custom-textarea:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px rgba(var(--accent-rgb), 0.1);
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
  background: transparent;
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
  gap: 0.4rem;
}

.preview-stage {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  min-height: 100px;
  background: transparent;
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

/* Keyboard Mode Preview */
.preview-keyboard-win .key-preview-item,
.preview-keyboard-mac .key-preview-item {
  background: rgba(20, 20, 20, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 220px;
  align-items: center;
}

.preview-keyboard-mac .key-preview-item {
  background: rgba(230, 230, 230, 0.9);
  border: 1px solid rgba(0, 0, 0, 0.1);
}

.virtual-keyboard-mini {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.kb-row-mini {
  display: flex;
  gap: 4px;
  justify-content: center;
}

.kb-key-mini {
  width: 20px;
  height: 20px;
  background: rgba(45, 45, 45, 0.9);
  border-radius: 3px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 8px;
  color: #aaa;
  border-bottom: 1.5px solid rgba(0, 0, 0, 0.3);
}

.preview-keyboard-win .kb-key-mini.active {
  background: #a855f7; /* 修改为紫色 */
  color: white;
  border-bottom-color: rgba(0,0,0,0.5);
  transform: translateY(1px);
}

.preview-keyboard-mac .kb-key-mini {
  background: #fff;
  color: #333;
  border-bottom-color: #ccc;
}

.preview-keyboard-mac .kb-key-mini.active {
  background: #333;
  color: #fff;
  border-bottom-color: #000;
  transform: translateY(1px);
}

.preview-keyboard-win .preview-label, .preview-keyboard-mac .preview-label {
  font-size: 0.7rem;
  color: #aaa;
}

.preview-keyboard-mac .preview-label {
  color: #666;
}

/* Inventory Section */
.shortcut-inventory-section {
  flex: 1;
  display: flex;
  flex-direction: column;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  min-height: 0;
  overflow: hidden;
}

.inventory-header {
  padding: 0.5rem 0.8rem;
  border-bottom: 1px solid var(--border);
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  gap: 0.45rem;
  background: rgba(255, 255, 255, 0.01);
  flex-shrink: 0;
}

.inventory-scroll { 
  flex: 1; 
  overflow-y: auto; 
  padding: 0.4rem; 
  min-height: 0;
}

.inventory-row {
  display: grid;
  grid-template-columns: 110px 1fr 90px;
  align-items: center;
  padding: 0.45rem 0.65rem;
  border-radius: 6px;
  gap: 0.75rem;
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

.row-empty { 
  padding: 2rem 1rem; 
  text-align: center; 
  color: var(--text-tertiary); 
  font-size: 0.75rem; 
}

/* Toggle Slider */
.toggle-sm { position: relative; width: 30px; height: 16px; cursor: pointer; }
.toggle-sm input { opacity: 0; width: 0; height: 0; }
.slider { position: absolute; inset: 0; background: var(--bg-tertiary); border-radius: 20px; transition: 0.3s; border: 1px solid var(--border); }
.slider::before { content: ""; position: absolute; height: 10px; width: 10px; left: 2px; top: 2px; background: var(--text-tertiary); border-radius: 50%; transition: 0.3s; }
input:checked + .slider { background: var(--success); border-color: var(--success); }
input:checked + .slider::before { transform: translateX(14px); background: white; }

/* Visual Parameters */
.visual-params-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 0.75rem;
  padding: 0.6rem;
}

.param-item {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.param-label {
  font-size: 0.72rem;
  color: var(--text-secondary);
  font-weight: 500;
  white-space: nowrap;
}

.param-control {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.param-slider {
  flex: 1;
  height: 6px;
  background: var(--bg-tertiary);
  border-radius: 3px;
  outline: none;
  -webkit-appearance: none;
  appearance: none;
  cursor: pointer;
  z-index: 10;
  position: relative;
  pointer-events: auto;
}

.param-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 18px;
  height: 18px;
  background: var(--accent);
  border-radius: 50%;
  cursor: grab;
  transition: all 0.2s;
  box-shadow: 0 0 0 2px rgba(94, 106, 210, 0.2);
}

.param-slider::-webkit-slider-thumb:active {
  cursor: grabbing;
  transform: scale(1.2);
  background: var(--accent-hover);
}

.param-slider::-moz-range-thumb {
  width: 14px;
  height: 14px;
  background: var(--accent);
  border-radius: 50%;
  cursor: pointer;
  border: none;
  transition: all 0.2s;
}

.param-slider::-moz-range-thumb:hover {
  background: var(--accent-hover);
  transform: scale(1.1);
}

.param-value {
  font-size: 0.72rem;
  color: var(--text-primary);
  font-weight: 600;
  min-width: 55px;
  text-align: right;
  font-family: ui-monospace, monospace;
  flex-shrink: 0;
}

.custom-scrollbar::-webkit-scrollbar { width: 5px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: var(--border); border-radius: 10px; }
.custom-scrollbar::-webkit-scrollbar-thumb:hover { background: var(--border-hover); }
</style>
