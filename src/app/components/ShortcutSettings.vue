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

    <!-- 主体内容：左侧参数与窗口 / 右侧风格 -->
    <div class="shortcut-grid">
      <div class="shortcut-col">
        <!-- 窗口选项卡 -->
        <div class="config-card-full window-card-full">
          <!-- 窗口选项卡导航 -->
          <div class="window-tabs-header">
            <button
              class="window-tab-large"
              :class="{ active: activeWindowTab === 'mouse' }"
              @click="activeWindowTab = 'mouse'"
              type="button"
            >
              <CursorArrowRaysIcon class="icon-sm" />
              <span>鼠标窗口</span>
              <label class="toggle toggle-inline" @click.stop>
                <input type="checkbox" v-model="showScreencastKeys" @click.stop />
                <span class="slider"></span>
              </label>
            </button>
            <button
              class="window-tab-large"
              :class="{ active: activeWindowTab === 'shortcut' }"
              @click="activeWindowTab = 'shortcut'"
              type="button"
            >
              <CommandLineIcon class="icon-sm" />
              <span>快捷键窗口</span>
              <label class="toggle toggle-inline" @click.stop>
                <input
                  type="checkbox"
                  :checked="showOverlayWindow"
                  @change="handleOverlayWindowChange"
                  @click.stop
                />
                <span class="slider"></span>
              </label>
            </button>
          </div>

          <!-- 鼠标窗口选项卡内容 -->
          <div v-show="activeWindowTab === 'mouse'" class="window-tab-content">
            <!-- 鼠标风格设置 -->
            <div class="style-layout-vertical">
              <div class="mouse-style-selector">
                <button
                  class="mouse-style-option"
                  :class="{ active: mouseDisplayStyle === 'dark' }"
                  @click="mouseDisplayStyle = 'dark'; selectMouseStyle('dark')"
                  type="button"
                >
                  <span>暗色</span>
                </button>
                <button
                  class="mouse-style-option"
                  :class="{ active: mouseDisplayStyle === 'light' }"
                  @click="mouseDisplayStyle = 'light'; selectMouseStyle('light')"
                  type="button"
                >
                  <span>亮色</span>
                </button>
              </div>
              
              <div class="style-preview-box">
                <div class="preview-stage" :class="`preview-mouse-${mouseDisplayStyle}`">
                  <div class="mouse-preview-item">
                    <div class="mouse-icon-wrapper-preview">
                      <svg
                        class="mouse-icon-preview"
                        viewBox="0 0 48 60"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        preserveAspectRatio="xMidYMid meet"
                      >
                        <!-- 鼠标主体轮廓：圆角矩形 -->
                        <rect 
                          x="0" 
                          y="0" 
                          width="48" 
                          height="60" 
                          rx="12" 
                          ry="12"
                          fill="none"
                          stroke="currentColor"
                        />
                        
                        <!-- 水平分割线：将鼠标分成上下两部分 -->
                        <line 
                          x1="0" 
                          y1="30" 
                          x2="48" 
                          y2="30" 
                          stroke="currentColor"
                        />
                        
                        <!-- 左键区域（上半部分左侧） -->
                        <path 
                          d="M 12 2 Q 0 2 0 14 L 0 30 L 16 30 L 16 2 Z"
                          :fill="mouseDisplayStyle === 'light' ? 'rgba(0, 0, 0, 0.15)' : 'rgba(94, 106, 210, 0.3)'"
                          stroke="none"
                        />
                        
                        <!-- 中键/滚轮区域（上半部分中间） -->
                        <rect 
                          x="16" 
                          y="0" 
                          width="16" 
                          height="30" 
                          :fill="mouseDisplayStyle === 'light' ? 'rgba(0, 0, 0, 0.1)' : 'rgba(94, 106, 210, 0.2)'"
                          stroke="none"
                        />
                        
                        <!-- 右键区域（上半部分右侧） -->
                        <path 
                          d="M 32 0 L 36 0 Q 48 0 48 12 L 48 30 L 32 30 L 32 0 Z"
                          :fill="mouseDisplayStyle === 'light' ? 'rgba(0, 0, 0, 0.15)' : 'rgba(94, 106, 210, 0.3)'"
                          stroke="none"
                        />
                        
                        <!-- 按键之间的垂直分割线 -->
                        <line 
                          x1="16" 
                          y1="0" 
                          x2="16" 
                          y2="30" 
                          stroke="currentColor"
                        />
                        <line 
                          x1="32" 
                          y1="0" 
                          x2="32" 
                          y2="30" 
                          stroke="currentColor"
                        />
                      </svg>
                    </div>
                    <div class="mouse-preview-label">鼠标操作预览</div>
                  </div>
                </div>
                <div class="preview-hint">鼠标操作风格预览</div>
              </div>
            </div>
          </div>

          <!-- 快捷键窗口选项卡内容 -->
          <div v-show="activeWindowTab === 'shortcut'" class="window-tab-content">
            <!-- 按键风格设置 -->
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

            <!-- 按键视觉参数 -->
            <div class="visual-params-grid" style="margin-top: 1rem;">
              <div class="param-item">
                <label class="param-label">
                  <span>显示时长</span>
                </label>
                <div class="param-input-wrapper">
                  <div class="param-input-group">
                    <input 
                      type="number" 
                      v-model.number="displayDuration" 
                      min="500" 
                      max="5000" 
                      step="100"
                      class="param-input"
                      @wheel.prevent="handleWheel('displayDuration', $event, 100, 500, 5000)"
                    />
                    <div class="param-spinner">
                      <button 
                        type="button" 
                        class="param-spinner-btn param-spinner-up"
                        @click="incrementValue('displayDuration', 100, 500, 5000)"
                        tabindex="-1"
                      >
                        ▲
                      </button>
                      <button 
                        type="button" 
                        class="param-spinner-btn param-spinner-down"
                        @click="decrementValue('displayDuration', 100, 500, 5000)"
                        tabindex="-1"
                      >
                        ▼
                      </button>
                    </div>
                  </div>
                  <span class="param-unit">ms</span>
                </div>
              </div>
              <div class="param-item param-item-toggle">
                <div class="param-label-toggle">
                  <span>调整位置</span>
                </div>
                <label class="toggle">
                  <input type="checkbox" v-model="layoutAdjustmentMode" @change="handleLayoutAdjustmentChange" />
                  <span class="slider"></span>
                </label>
              </div>
              <div class="param-item">
                <label class="param-label">
                  <span>最大显示数量</span>
                </label>
                <div class="param-input-wrapper">
                  <div class="param-input-group">
                    <input 
                      type="number" 
                      v-model.number="maxDisplayCount" 
                      min="1" 
                      max="8" 
                      step="1"
                      class="param-input"
                      @wheel.prevent="handleWheel('maxDisplayCount', $event, 1, 1, 8)"
                    />
                    <div class="param-spinner">
                      <button 
                        type="button" 
                        class="param-spinner-btn param-spinner-up"
                        @click="incrementValue('maxDisplayCount', 1, 1, 8)"
                        tabindex="-1"
                      >
                        ▲
                      </button>
                      <button 
                        type="button" 
                        class="param-spinner-btn param-spinner-down"
                        @click="decrementValue('maxDisplayCount', 1, 1, 8)"
                        tabindex="-1"
                      >
                        ▼
                      </button>
                    </div>
                  </div>
                  <span class="param-unit">个</span>
                </div>
              </div>
              <div class="param-item">
                <label class="param-label">
                  <span>淡出时长</span>
                </label>
                <div class="param-input-wrapper">
                  <div class="param-input-group">
                    <input 
                      type="number" 
                      v-model.number="fadeOutDuration" 
                      min="0" 
                      max="1000" 
                      step="50"
                      class="param-input"
                      @wheel.prevent="handleWheel('fadeOutDuration', $event, 50, 0, 1000)"
                    />
                    <div class="param-spinner">
                      <button 
                        type="button" 
                        class="param-spinner-btn param-spinner-up"
                        @click="incrementValue('fadeOutDuration', 50, 0, 1000)"
                        tabindex="-1"
                      >
                        ▲
                      </button>
                      <button 
                        type="button" 
                        class="param-spinner-btn param-spinner-down"
                        @click="decrementValue('fadeOutDuration', 50, 0, 1000)"
                        tabindex="-1"
                      >
                        ▼
                      </button>
                    </div>
                  </div>
                  <span class="param-unit">ms</span>
                </div>
              </div>
            </div>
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
  CodeBracketIcon,
  ArrowPathIcon,
  BookmarkIcon,
  Cog6ToothIcon,
  ArrowDownTrayIcon,
  PencilIcon,
  TrashIcon,
  CursorArrowRaysIcon,
  ChevronDownIcon,
  ChevronUpIcon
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
  keyDisplayStyle: selectedStyle,
  customHtml,
  customCss,
  currentCustomStyleId: currentCustomStyleIdRef,
  showOverlayWindow
} = storeToRefs(settingsStore)

// 使用 ref 来存储 showScreencastKeys，并同步到 store
const showScreencastKeys = ref(settingsStore.showScreencastKeys ?? true)

// 监听变化并同步到 store
watch(showScreencastKeys, (newValue) => {
  if (settingsStore && typeof settingsStore.setShowScreencastKeys === 'function') {
    settingsStore.setShowScreencastKeys(newValue)
    // 发送事件通知其他组件
    emitEvent('screencast-keys-changed', {
      enabled: newValue
    })
  }
}, { immediate: false })

// 监听 store 的变化（如果从其他地方更新）
watch(() => settingsStore.showScreencastKeys, (newValue) => {
  if (newValue !== undefined && showScreencastKeys.value !== newValue) {
    showScreencastKeys.value = newValue
  }
})

// 处理 overlay 窗口开关变化
const handleOverlayWindowChange = (event: Event) => {
  const target = event.target as HTMLInputElement
  const newValue = target.checked
  const oldValue = showOverlayWindow?.value ?? false
  if (settingsStore && typeof settingsStore.setShowOverlayWindow === 'function') {
    settingsStore.setShowOverlayWindow(newValue)
  }
}

// 监听 store 的变化（如果从其他地方更新）
watch(() => settingsStore.showOverlayWindow, (newValue) => {
  if (newValue !== undefined && showOverlayWindow.value !== newValue) {
    showOverlayWindow.value = newValue
  }
})

const fadeOutDurationMs = computed(() => `${fadeOutDuration.value}ms`)

const layoutAdjustmentMode = ref(false)
const currentApp = ref<ActiveAppInfo | null>(null)
const recentEvents = ref<TimelineEvent[]>([])
const activeStyleTab = ref<'key' | 'mouse'>('key')
const activeWindowTab = ref<'mouse' | 'shortcut'>('mouse')

// 折叠状态
const windowSettingsCollapsed = ref(false)
const visualParamsCollapsed = ref(false)
const styleSettingsCollapsed = ref(false)

// 自定义风格管理
const showSaveDialog = ref(false)
const showManageDialog = ref(false)
const newStyleName = ref('')
const currentCustomStyleId = currentCustomStyleIdRef

// 监听参数变化并通知外部
const visualParams = [displayDuration, maxDisplayCount, fadeOutDuration]
watch(visualParams, () => {
  emitEvent('visual-params-changed', {
    displayDuration: displayDuration.value,
    maxDisplayCount: maxDisplayCount.value,
    fadeOutDuration: fadeOutDuration.value
  })
})

// 递增/递减值的方法
const incrementValue = (key: 'displayDuration' | 'maxDisplayCount' | 'fadeOutDuration', step: number, min: number, max: number) => {
  const refs = {
    displayDuration,
    maxDisplayCount,
    fadeOutDuration
  }
  const currentValue = refs[key].value
  const newValue = Math.min(max, currentValue + step)
  if (newValue !== currentValue) {
    refs[key].value = newValue
  }
}

const decrementValue = (key: 'displayDuration' | 'maxDisplayCount' | 'fadeOutDuration', step: number, min: number, max: number) => {
  const refs = {
    displayDuration,
    maxDisplayCount,
    fadeOutDuration
  }
  const currentValue = refs[key].value
  const newValue = Math.max(min, currentValue - step)
  if (newValue !== currentValue) {
    refs[key].value = newValue
  }
}

// 处理滚轮事件
const handleWheel = (key: 'displayDuration' | 'maxDisplayCount' | 'fadeOutDuration', event: WheelEvent, step: number, min: number, max: number) => {
  // deltaY > 0 表示向下滚动（递减），deltaY < 0 表示向上滚动（递增）
  if (event.deltaY > 0) {
    decrementValue(key, step, min, max)
  } else if (event.deltaY < 0) {
    incrementValue(key, step, min, max)
  }
}


// 注意：showScreencastKeys 的 setter 已经处理了设置和事件发送
// 不需要额外的 watch 或 change 处理器

// 监听自定义样式变化
watch([customHtml, customCss], () => {
  emitEvent('visual-params-changed', {
    customHtml: customHtml.value,
    customCss: customCss.value
  })
})

const handleLayoutAdjustmentChange = async () => {
  if (layoutAdjustmentMode.value) {
    // 调整位置模式需要显示 overlay 才能调整，临时显示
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
    // 调整完成后，根据设置决定是否隐藏 overlay
    if (!settingsStore.showOverlayWindow) {
      await ipc.overlayHide()
    }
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


const mouseDisplayStyle = ref('dark')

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

const selectMouseStyle = (style: string) => {
  console.log('Mouse style selected:', style)
  // 发送事件通知其他组件
  emitEvent('mouse-style-changed', { style })
}

const handleStart = async () => {
  try {
    await sessionStore.start()
    // 窗口的显示/隐藏由 settings store 的 watch 统一管理
    // 不需要在这里手动调用，避免与用户设置冲突
  } catch (e: any) {
    console.error(e)
    const msg = e?.toString?.() || e?.message || '未知错误'
    alert(`开启监听失败：${msg}`)
  }
}


const handleStop = async () => {
  await sessionStore.stop()
  // 根据设置决定是否隐藏 overlay
  if (!settingsStore.showOverlayWindow) {
    await ipc.overlayHide()
  }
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
  overflow-y: auto;
  overflow-x: hidden;
}

/* Main two-column layout (responsive) */
.shortcut-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 0.6rem;
  align-items: start;
}

.shortcut-col {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  min-width: 0;
}

@media (min-width: 1100px) {
  .shortcut-grid {
    grid-template-columns: 420px 1fr;
  }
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

.btn-primary-xs, .btn-danger-xs, .btn-secondary-xs {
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

.btn-secondary-xs { background: rgba(255, 255, 255, 0.06); color: var(--text-primary); border: 1px solid rgba(255, 255, 255, 0.12); }
.btn-secondary-xs:hover { background: rgba(255, 255, 255, 0.10); transform: translateY(-1px); }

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
.icon-sm { width: 18px; height: 18px; }

/* Full Width Cards */
.config-card-full {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  overflow: visible; /* 改为 visible，避免裁剪标签页 */
  flex-shrink: 0;
}

.style-card-full {
  overflow: hidden; /* 视觉风格卡片保持 hidden，但内容区域需要可见 */
}

.card-title {
  padding: 0.5rem 0.65rem;
  border-bottom: 1px solid var(--border);
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--text-tertiary);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.35rem;
  text-transform: uppercase;
  background: rgba(255, 255, 255, 0.02);
  cursor: pointer;
  user-select: none;
  transition: background 0.2s ease;
  min-height: 32px; /* 统一最小高度 */
  box-sizing: border-box;
}

.card-title:hover {
  background: rgba(255, 255, 255, 0.04);
}

.card-title-left {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  flex: 1;
  min-width: 0;
}

.collapse-icon {
  width: 14px;
  height: 14px;
  color: var(--text-tertiary);
  transition: transform 0.2s ease, color 0.2s ease;
  flex-shrink: 0;
}

.card-title:hover .collapse-icon {
  color: var(--text-secondary);
}

/* Window settings */
.window-settings {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.75rem;
}

.window-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.7rem 0.75rem;
  border: 1px solid var(--border);
  background: var(--bg-tertiary);
  border-radius: 10px;
}

.window-toggle-row-compact {
  padding: 0.6rem 0.75rem;
}

.window-card-full {
  overflow: visible;
  display: flex;
  flex-direction: column;
}

.window-tabs-header {
  display: flex;
  gap: 0.5rem;
  padding: 0.75rem;
  border-bottom: 1px solid var(--border);
  background: var(--bg-secondary);
}

.window-tab-large {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.75rem 1.25rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-tertiary);
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
  position: relative;
  white-space: nowrap;
  flex: 1;
  justify-content: space-between;
}

.window-tab-large:hover {
  background: var(--bg-elevated);
  color: var(--text-secondary);
  border-color: rgba(94, 106, 210, 0.4);
  transform: translateY(-1px);
}

.window-tab-large.active {
  background: var(--accent);
  color: white;
  border-color: var(--accent);
  box-shadow: 0 2px 8px rgba(94, 106, 210, 0.3);
}

.window-tab-large.active:hover {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}

.window-tab-large.active .toggle .slider {
  background: rgba(255, 255, 255, 0.3);
  border-color: rgba(255, 255, 255, 0.4);
}

.window-tab-large.active .toggle input:checked + .slider {
  background: white;
  border-color: white;
}

.window-tab-large.active .toggle input:checked + .slider::before {
  background: var(--accent);
}

.window-tab-content {
  padding: 1rem;
  position: relative;
  min-height: 200px;
}

.toggle-inline {
  margin-left: auto;
  flex-shrink: 0;
}

.window-toggle-left {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  min-width: 0;
}

.window-toggle-title {
  font-size: 0.8rem;
  color: var(--text-primary);
  font-weight: 600;
  line-height: 1.2;
}

.window-toggle-desc {
  font-size: 0.7rem;
  color: var(--text-tertiary);
  line-height: 1.2;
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
  grid-template-columns: repeat(2, 1fr);
  gap: 0.75rem;
  padding: 0.75rem;
}

.param-item {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 8px;
  transition: all 0.2s;
}

.param-item:hover {
  border-color: var(--accent);
  background: var(--bg-elevated);
}

.param-item-toggle {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.adjustment-setting {
  padding: 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 8px;
}

.param-label {
  font-size: 0.8rem;
  color: var(--text-primary);
  font-weight: 600;
  display: flex;
  align-items: center;
}

.param-label-toggle {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  flex: 1;
}

.param-label-toggle span:first-child {
  font-size: 0.8rem;
  color: var(--text-primary);
  font-weight: 600;
}

.param-hint {
  font-size: 0.7rem;
  color: var(--text-tertiary);
  font-weight: 400;
  line-height: 1.3;
}

.param-hint.hint-warning {
  color: var(--warning);
}

.toggle {
  position: relative;
  width: 44px;
  height: 24px;
  cursor: pointer;
  flex-shrink: 0;
}

.toggle input {
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle .slider {
  position: absolute;
  inset: 0;
  background: var(--bg-tertiary);
  border-radius: 24px;
  transition: 0.3s;
  border: 1px solid var(--border);
}

.toggle .slider::before {
  content: "";
  position: absolute;
  height: 18px;
  width: 18px;
  left: 2px;
  top: 2px;
  background: var(--text-tertiary);
  border-radius: 50%;
  transition: 0.3s;
}

.toggle input:checked + .slider {
  background: var(--accent);
  border-color: var(--accent);
}

.toggle input:checked + .slider::before {
  transform: translateX(20px);
  background: white;
}

.param-input-wrapper {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.param-input-group {
  flex: 1;
  display: flex;
  align-items: center;
  position: relative;
}

.param-input {
  flex: 1;
  padding: 0.5rem 2.5rem 0.5rem 0.75rem;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.85rem;
  font-weight: 500;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  outline: none;
  transition: all 0.2s;
  width: 100%;
}

.param-input:hover {
  border-color: var(--accent);
  background: var(--bg-elevated);
}

.param-input:focus {
  border-color: var(--accent);
  background: var(--bg-elevated);
  box-shadow: 0 0 0 3px rgba(94, 106, 210, 0.1);
}

.param-input::-webkit-inner-spin-button,
.param-input::-webkit-outer-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.param-input[type="number"] {
  appearance: textfield;
  -moz-appearance: textfield;
}

.param-spinner {
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  gap: 0;
  height: calc(100% - 8px);
  pointer-events: none;
}

.param-spinner-btn {
  flex: 1;
  width: 20px;
  min-height: 0;
  padding: 0;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: 0.6rem;
  line-height: 1;
  cursor: pointer;
  transition: all 0.15s;
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  user-select: none;
  -webkit-user-select: none;
}

.param-spinner-btn:first-child {
  border-top-left-radius: 4px;
  border-top-right-radius: 4px;
  border-bottom: none;
}

.param-spinner-btn:last-child {
  border-bottom-left-radius: 4px;
  border-bottom-right-radius: 4px;
}

.param-spinner-btn:hover {
  background: var(--accent);
  border-color: var(--accent);
  color: white;
}

.param-spinner-btn:active {
  background: var(--accent-hover);
  transform: scale(0.95);
}

.param-spinner-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
  pointer-events: none;
}

.param-unit {
  font-size: 0.8rem;
  color: var(--text-tertiary);
  font-weight: 500;
  min-width: 2rem;
  flex-shrink: 0;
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

/* 快捷键设置滚动条样式 */
.shortcut-settings::-webkit-scrollbar {
  width: 8px;
}

.shortcut-settings::-webkit-scrollbar-track {
  background: var(--bg-secondary);
  border-radius: 4px;
}

.shortcut-settings::-webkit-scrollbar-thumb {
  background: var(--border);
  border-radius: 4px;
}

.shortcut-settings::-webkit-scrollbar-thumb:hover {
  background: var(--border-hover);
}

/* 风格选项卡样式 */
.style-tabs {
  display: flex;
  gap: 0.25rem;
  align-items: center;
  height: 100%;
}

.style-tab {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.3rem 0.65rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-bottom: none;
  border-radius: 6px 6px 0 0;
  color: var(--text-tertiary);
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease, border-color 0.18s ease;
  position: relative;
  white-space: nowrap;
  z-index: 1;
  height: 100%;
  box-sizing: border-box;
  margin-bottom: -1px; /* 与标题栏底部边框重叠，消除缝隙 */
}

.style-tab:hover {
  background: var(--bg-elevated);
  color: var(--text-secondary);
  border-color: rgba(94, 106, 210, 0.35);
  z-index: 2;
}

.style-tab.active {
  background: var(--bg-secondary);
  color: var(--text-primary);
  border-color: var(--border);
  border-bottom-color: var(--bg-secondary); /* 与内容区背景色一致，无缝衔接 */
  z-index: 3;
  margin-bottom: -1px; /* 确保与内容区无缝衔接 */
}

.style-tab-content {
  padding: 0.6rem;
  position: relative;
  z-index: 1;
  min-height: 100px; /* 确保内容区域有最小高度 */
  border-top: 1px solid var(--border); /* 确保顶部边框与激活标签无缝衔接 */
  margin-top: -1px; /* 与激活标签的底部边框重叠 */
}

/* 视觉风格卡片标题栏：左标题 + 右侧标签 */
.style-card-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.5rem 0.65rem;
  min-height: 32px; /* 统一最小高度 */
  box-sizing: border-box;
  border-bottom: 1px solid var(--border);
}

.style-title-left {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  min-width: 0;
}

.style-title-right {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

/* 标签放在右上角（标题栏内），不再占用整行背景 */
.style-tabs-top {
  padding: 0;
  background: transparent;
  border: none;
}

.mouse-preview-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  padding: 1.5rem;
}

.mouse-style-selector {
  display: flex;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
}

.mouse-style-option {
  flex: 1;
  padding: 0.6rem 1rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-secondary);
  font-size: 0.85rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
}

.mouse-style-option:hover {
  background: var(--bg-elevated);
  border-color: rgba(94, 106, 210, 0.4);
  color: var(--text-primary);
}

.mouse-style-option.active {
  background: var(--accent);
  border-color: var(--accent);
  color: white;
}

.mouse-style-option.active:hover {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}

.mouse-icon-wrapper-preview {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 180px;
  padding: 1rem;
  color: var(--text-primary);
  overflow: visible;
}

.mouse-icon-preview {
  width: 100%;
  height: auto;
  max-width: 120px;
  max-height: 150px;
  overflow: visible;
}

.mouse-preview-label {
  font-size: 0.85rem;
  color: var(--text-secondary);
  font-weight: 500;
  text-align: center;
}

.preview-mouse-dark {
  background: var(--bg-tertiary);
  border-radius: 8px;
  border: 1px solid var(--border);
}

.preview-mouse-dark .mouse-icon-wrapper-preview {
  color: #ffffff;
}

.preview-mouse-light {
  background: rgba(255, 255, 255, 0.95);
  border-radius: 8px;
  border: 1px solid rgba(0, 0, 0, 0.1);
}

.preview-mouse-light .mouse-icon-wrapper-preview {
  color: #1d1d1f;
}

.preview-mouse-light .mouse-preview-label {
  color: #6e6e73;
}
</style>
