<template>
  <div 
    v-if="enabled"
    ref="containerRef"
    class="screencast-keys-display"
    :style="containerStyle"
    :class="{ 'dragging': isDragging, 'light-theme': mouseStyle === 'light' }"
    @mousedown.stop="handleMouseDown"
    @click.stop
  >
    <div class="keys-container" :class="{ 'light-theme': mouseStyle === 'light' }">
      <!-- 键盘按键（垂直排列，类似 Blender） -->
      <div v-if="activeKeys.length > 0" class="keys-column">
        <div 
          v-for="(key, index) in activeKeys" 
          :key="`key-${index}-${key}`"
          class="key-item"
        >
          {{ key }}
        </div>
      </div>
      
      <!-- 鼠标操作 - 始终显示 -->
      <div class="mouse-row">
        <div class="mouse-icon-wrapper">
          <!-- 简约鼠标图标（俯视图），带颜色反馈 -->
          <!-- 扩展 viewBox 左侧空间，用于绘制“侧键凸出矩形” -->
            <svg
            class="mouse-icon"
            :class="{ 'light-theme': mouseStyle === 'light' }"
            viewBox="-12 0 60 60"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            @contextmenu.stop.prevent="handleContextMenu"
          >
            <!-- 渐变定义 -->
            <defs>
              <!-- 滚轮向上渐变：白色到不透明（暗色主题） -->
              <linearGradient id="wheelGradientUp" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" style="stop-color:#ffffff;stop-opacity:1" />
                <stop offset="100%" style="stop-color:#ffffff;stop-opacity:0" />
              </linearGradient>
              <!-- 滚轮向下渐变：透明到白色（暗色主题） -->
              <linearGradient id="wheelGradientDown" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" style="stop-color:#ffffff;stop-opacity:0" />
                <stop offset="100%" style="stop-color:#ffffff;stop-opacity:1" />
              </linearGradient>
              <!-- 滚轮向上渐变：深色到不透明（亮色主题） -->
              <linearGradient id="wheelGradientUpDark" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" style="stop-color:#1d1d1f;stop-opacity:1" />
                <stop offset="100%" style="stop-color:#1d1d1f;stop-opacity:0" />
              </linearGradient>
              <!-- 滚轮向下渐变：透明到深色（亮色主题） -->
              <linearGradient id="wheelGradientDownDark" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" style="stop-color:#1d1d1f;stop-opacity:0" />
                <stop offset="100%" style="stop-color:#1d1d1f;stop-opacity:1" />
              </linearGradient>
            </defs>

            <!-- 侧键凸出矩形（位于鼠标左侧）：只显示当前触发的那个；按下滑出，松开滑回并淡出 -->
            <g
              class="side-button"
              :class="{
                'is-visible': activeSideButton === 'x1' && sideButtonState === 'press'
              }"
            >
              <!-- 侧键1（下） -->
              <rect
                x="-12"
                y="36"
                width="12"
                height="10"
                rx="2"
                ry="2"
                :fill="sideButtonColors.x1.fill"
                :stroke="mouseStyle === 'light' ? '#1d1d1f' : '#ffffff'"
                stroke-width="2"
              />
            </g>

            <g
              class="side-button"
              :class="{
                'is-visible': activeSideButton === 'x2' && sideButtonState === 'press'
              }"
            >
              <!-- 侧键2（上） -->
              <rect
                x="-12"
                y="22"
                width="12"
                height="10"
                rx="2"
                ry="2"
                :fill="sideButtonColors.x2.fill"
                :stroke="mouseStyle === 'light' ? '#1d1d1f' : '#ffffff'"
                stroke-width="2"
              />
            </g>
            
            <!-- 鼠标主体轮廓：圆角矩形，圆角更大 -->
            <rect 
              x="0" 
              y="0" 
              width="48" 
              height="60" 
              rx="12" 
              ry="12"
              fill="none"
              :stroke="mouseStyle === 'light' ? '#1d1d1f' : '#ffffff'"
            />
            
            <!-- 水平分割线：将鼠标分成上下两部分（上半部分占一半） -->
            <line 
              x1="0" 
              y1="30" 
              x2="48" 
              y2="30" 
              :stroke="mouseStyle === 'light' ? '#1d1d1f' : '#ffffff'" 
            />
            
            <!-- 左键区域（上半部分左侧，占一半高度，只有左上角有圆角） -->
            <path 
              d="M 12 2 Q 0 2 0 14 L 0 30 L 16 30 L 16 2 Z"
              :fill="mouseButtonColors.left.fill"
              stroke="none"
            />
            
            <!-- 中键/滚轮区域（上半部分中间，占一半高度） -->
            <rect 
              x="16" 
              y="0" 
              width="16" 
              height="30" 
              rx="0" 
              ry="0"
              :fill="wheelFill"
              stroke="none"
            />
            <!-- 滚轮方向叠层：用于“中键按住 + 滚轮滚动”同时显示 -->
            <rect
              x="16"
              y="0"
              width="16"
              height="30"
              rx="0"
              ry="0"
              :fill="wheelDirectionOverlayFill"
              :opacity="wheelDirectionOverlayOpacity"
              stroke="none"
            />
            
            <!-- 右键区域（上半部分右侧，占一半高度，只有右上角是圆角） -->
            <path 
              d="M 32 0 L 36 0 Q 48 0 48 12 L 48 30 L 32 30 L 32 0 Z"
              :fill="mouseButtonColors.right.fill"
              stroke="none"
            />
            
            <!-- 按键之间的垂直分割线 -->
            <line 
              x1="16" 
              y1="0" 
              x2="16" 
              y2="30" 
              :stroke="mouseStyle === 'light' ? '#1d1d1f' : '#ffffff'"
  
            />
            <line 
              x1="32" 
              y1="0" 
              x2="32" 
              y2="30" 
              :stroke="mouseStyle === 'light' ? '#1d1d1f' : '#ffffff'" 
         
            />
            
          </svg>
        </div>
        <div class="mouse-right">
          <!-- 修饰键（如 Shift）- 放在鼠标文本上方 -->
          <div v-if="showModifierKeys && modifierKeys.length > 0" class="modifier-row">
            <div 
              v-for="(mod, index) in modifierKeys" 
              :key="`mod-${index}`"
              class="modifier-item"
            >
              {{ mod }}
            </div>
          </div>
          <!-- 鼠标操作文本 -->
          <div v-if="mousePrimaryText" class="mouse-action">{{ mousePrimaryText }}</div>
          <div v-if="mouseSecondaryText" class="mouse-action-secondary">{{ mouseSecondaryText }}</div>
        </div>
      </div>
      
      <!-- 快捷键组合 -->
      <div v-if="showKeyCombinations && currentKeyCombination" class="key-combination-row">
        <div class="key-combination">
          {{ formatKeyCombination(currentKeyCombination.keys) }}
        </div>
        <div v-if="currentKeyCombination.label" class="key-combination-label">
          {{ currentKeyCombination.label }}
        </div>
      </div>
      
      <!-- 操作描述 -->
      <div v-if="actionDescription" class="action-row">
        <div class="action-text">{{ actionDescription }}</div>
      </div>
      
    </div>

    <!-- 右键菜单 -->
    <Teleport to="body">
      <div 
        v-if="showContextMenu" 
        ref="contextMenuRef"
        class="context-menu"
        :style="contextMenuStyle"
        @click.stop
        @contextmenu.stop.prevent
        @blur="handleMenuBlur"
        tabindex="-1"
      >
        <div class="context-menu-item">
          <label class="context-menu-checkbox">
            <input 
              type="checkbox" 
              v-model="showModifierKeys"
              @change="saveSettings"
            />
            <span>显示辅助键</span>
          </label>
        </div>
        <div class="context-menu-item">
          <label class="context-menu-checkbox">
            <input 
              type="checkbox" 
              v-model="showKeyCombinations"
              @change="saveSettings"
            />
            <span>显示快捷键组合</span>
          </label>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch, Teleport, nextTick } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import * as ipc from '@/shared/ipc'
import type { TimelineEvent } from '@/shared/types'

interface Props {
  enabled: boolean
  position?: { x: number; y: number }
  dragMode?: 'inside' | 'window'
  idleHint?: string
}

const props = withDefaults(defineProps<Props>(), {
  enabled: false,
  position: () => ({ x: 20, y: 20 }),
  dragMode: 'inside',
  idleHint: '等待鼠标操作…（点击/右键/滚轮）'
})

const emit = defineEmits<{
  positionChange: [position: { x: number; y: number }]
}>()

const containerRef = ref<HTMLElement | null>(null)
const isDragging = ref(false)
const dragStart = ref<{ x: number; y: number } | null>(null)
const currentPosition = ref({ x: props.position.x, y: props.position.y })

const activeKeys = ref<string[]>([])
const activeMouseAction = ref<string | null>(null)
const activeMouseActionLabel = ref('')
const modifierKeys = ref<string[]>([])
const actionDescription = ref('')
const debugMode = ref(false) // 禁用调试模式
const isVisible = ref(true)

// 鼠标按钮状态
const isLeftButtonPressed = ref(false)
const isRightButtonPressed = ref(false)
const isWheelPressed = ref(false)
const wheelDirection = ref<'up' | 'down' | null>(null)
let mouseButtonPressTimer: number | null = null
let longPressTimer: number | null = null // 长按检测定时器
let wheelDirectionClearTimer: number | null = null
let sideButtonTimer: number | null = null
let sideButtonReleaseTimer: number | null = null

// 鼠标操作状态：'press' | 'release' | 'click' | 'double_click'
const mouseActionState = ref<'press' | 'release' | 'click' | 'double_click' | null>(null)
const lastClickTime = ref(0)
const clickCount = ref(0)
const isLongPress = ref(false) // 是否正在长按

// 右键菜单
const showContextMenu = ref(false)
const contextMenuPosition = ref({ x: 0, y: 0 })
const contextMenuRef = ref<HTMLElement | null>(null)

// 设置项
const showModifierKeys = ref(true) // 显示辅助键
const showKeyCombinations = ref(true) // 显示快捷键组合
const mouseStyle = ref<'dark' | 'light'>('dark') // 鼠标风格：暗色/亮色

// 当前按下的修饰键
const currentModifiers = ref<Set<string>>(new Set())
// 当前快捷键组合
const currentKeyCombination = ref<{ keys: string[], label?: string } | null>(null)
let keyCombinationTimer: number | null = null

// 鼠标按钮颜色配置（轮廓单色白色，按下时显示不同颜色）
const mouseButtonColors = computed(() => {
  const isLight = mouseStyle.value === 'light'
  const strokeColor = isLight ? '#1d1d1f' : '#ffffff'
  
  return {
    left: {
      fill: isLeftButtonPressed.value 
        ? (isLight ? 'rgba(0, 122, 255, 0.3)' : 'rgba(74, 158, 255, 0.8)')
        : 'none',
      stroke: strokeColor
    },
    right: {
      fill: (isRightButtonPressed.value || isLongPress.value)
        ? (isLight ? 'rgba(255, 59, 48, 0.3)' : 'rgba(255, 82, 82, 0.8)')
        : 'none',
      stroke: strokeColor
    },
    wheel: {
      fill: 'none',
      stroke: strokeColor
    },
    middle: {
      fill: 'none',
      stroke: strokeColor
    }
  }
})

// 滚轮填充颜色（根据方向显示渐变）
const wheelFill = computed(() => {
  const isLight = mouseStyle.value === 'light'
  
  /**
   * 目标：只有"中键按下（滚轮按下）"才显示紫色。
   * - 滚轮滚动：仅在有方向(up/down)时用白色渐变提示，否则不填充
   * - 中键按下：isWheelPressed=true 时使用紫色填充
   */
  // 中键/滚轮按下：紫色
  if (isWheelPressed.value) {
    return isLight ? 'rgba(175, 82, 222, 0.3)' : 'rgba(168, 85, 247, 0.8)'
  }

  // 滚轮滚动方向：白色渐变（亮色主题用深色渐变）
  if (wheelDirection.value === 'up') {
    return isLight ? 'url(#wheelGradientUpDark)' : 'url(#wheelGradientUp)'
  }
  if (wheelDirection.value === 'down') {
    return isLight ? 'url(#wheelGradientDownDark)' : 'url(#wheelGradientDown)'
  }

  // 无按下、无方向：不填充（避免滚轮结束后变紫）
  return 'none'
})

// 滚轮方向叠层（中键按住时也允许显示方向提示）
const wheelDirectionOverlayFill = computed(() => {
  if (wheelDirection.value === 'up') return 'url(#wheelGradientUp)'
  if (wheelDirection.value === 'down') return 'url(#wheelGradientDown)'
  return 'none'
})
const wheelDirectionOverlayOpacity = computed(() => {
  if (!wheelDirection.value) return 0
  // 中键按住时，叠层稍弱一点，避免盖掉紫色
  return isWheelPressed.value ? 0.85 : 1
})

const anyMouseButtonPressed = computed(() => {
  return isLeftButtonPressed.value || isRightButtonPressed.value || isWheelPressed.value
})

// 侧键状态（独立于左/右/中键显示）
const activeSideButton = ref<'x1' | 'x2' | null>(null)
const sideButtonState = ref<'press' | 'release' | null>(null)
const sideButtonColors = computed(() => {
  const pressed = sideButtonState.value === 'press'
  return {
    x1: {
      fill: activeSideButton.value === 'x1' && pressed ? 'rgba(255, 255, 255, 0.35)' : 'none'
    },
    x2: {
      fill: activeSideButton.value === 'x2' && pressed ? 'rgba(255, 255, 255, 0.35)' : 'none'
    }
  }
})

type MouseBtnKey = 'left' | 'right' | 'middle' | 'x1' | 'x2'

const pressedMouseButtons = computed((): Array<{ key: MouseBtnKey; label: string }> => {
  const out: Array<{ key: MouseBtnKey; label: string }> = []
  if (isLeftButtonPressed.value) out.push({ key: 'left', label: '左键按下' })
  if (isRightButtonPressed.value) out.push({ key: 'right', label: '右键按下' })
  if (isWheelPressed.value) out.push({ key: 'middle', label: '中键按下' })
  if (activeSideButton.value === 'x1' && sideButtonState.value === 'press') out.push({ key: 'x1', label: '侧键1按下' })
  if (activeSideButton.value === 'x2' && sideButtonState.value === 'press') out.push({ key: 'x2', label: '侧键2按下' })
  return out
})

type MouseEventKind = 'press' | 'release' | 'scroll' | 'other'
const lastMouseEventText = ref('')
const lastMouseEventKey = ref<MouseBtnKey | null>(null)
const lastMouseEventKind = ref<MouseEventKind | null>(null)
let lastMouseEventTimer: number | null = null

const setLastMouseEvent = (text: string, kind: MouseEventKind, key: MouseBtnKey | null, ttlMs: number) => {
  lastMouseEventText.value = text
  lastMouseEventKind.value = kind
  lastMouseEventKey.value = key
  if (lastMouseEventTimer) {
    clearTimeout(lastMouseEventTimer)
    lastMouseEventTimer = null
  }
  lastMouseEventTimer = window.setTimeout(() => {
    lastMouseEventText.value = ''
    lastMouseEventKind.value = null
    lastMouseEventKey.value = null
    lastMouseEventTimer = null
  }, ttlMs)
}

const isPressedKey = (key: MouseBtnKey | null) => {
  if (!key) return false
  return pressedMouseButtons.value.some(p => p.key === key)
}

// 第一行：优先显示“仍按住的按键组合”。
// 若上一个按键未松开，新操作应显示在第二行，所以这里会在必要时排除“刚按下的按键”。
const mousePrimaryText = computed(() => {
  const pressed = pressedMouseButtons.value
  if (pressed.length > 0) {
    const kind = lastMouseEventKind.value
    const key = lastMouseEventKey.value
    if (kind === 'press' && pressed.length > 1 && isPressedKey(key)) {
      return pressed.filter(p => p.key !== key).map(p => p.label).join(' + ')
    }
    return pressed.map(p => p.label).join(' + ')
  }
  return lastMouseEventText.value || ''
})

// 第二行：当存在“仍按住的按键”时，把新发生的操作放在第二行（用 + 连接显示，仅一条也显示）。
// 滚轮方向叠加也显示在这里（不再放到底部 actionDescription）。
const mouseSecondaryText = computed(() => {
  const pressed = pressedMouseButtons.value
  const text = lastMouseEventText.value
  const kind = lastMouseEventKind.value
  const key = lastMouseEventKey.value
  if (!text) return ''
  if (pressed.length === 0) return ''

  // 有按住状态时：
  // - press: 若是“在已有按住键基础上新按下”，则显示在第二行
  // - release: 只要还有其它按住键，松开提示显示在第二行
  // - scroll: 总是显示在第二行
  if (kind === 'press') {
    if (pressed.length > 1 && isPressedKey(key)) return text
    return ''
  }
  if (kind === 'release') {
    return text
  }
  if (kind === 'scroll') {
    return text
  }
  return ''
})

// 计算是否有鼠标操作（用于控制显示/隐藏）
const hasMouseAction = computed(() => {
  const hasMouse = anyMouseButtonPressed.value || wheelDirection.value !== null || !!activeMouseAction.value
  const hasModifiers = showModifierKeys.value && modifierKeys.value.length > 0
  const hasKeyCombo = showKeyCombinations.value && currentKeyCombination.value !== null
  const hasSideButton = !!activeSideButton.value
  return !!(hasMouse || hasSideButton || hasModifiers || hasKeyCombo || actionDescription.value)
})

// Screencast Keys 独立窗口：始终保持可交互（不穿透），允许拖拽/右键菜单
watch(
  () => ({ enabled: props.enabled, mode: props.dragMode }),
  (s) => {
    if (s.mode !== 'window') return
    if (!s.enabled) {
      // 禁用时穿透
      ipc.screencastKeysSetClickThrough(true).catch(() => {})
      return
    }
    // 独立窗口模式：始终不穿透，保持可交互（用于拖拽、右键菜单、F12调试等）
    ipc.screencastKeysSetClickThrough(false).catch(() => {})
  },
  { immediate: true, deep: true }
)

// 右键菜单样式
const contextMenuStyle = computed(() => ({
  left: `${contextMenuPosition.value.x}px`,
  top: `${contextMenuPosition.value.y}px`
}))

// 从鼠标事件中提取操作
let clearTimeoutId: number | null = null

const processMouseEvent = (event: any) => {
  if (!props.enabled) {
    return
  }
  
  // 移除 containerRef 检查，因为组件可能还没渲染（v-if 条件）
  // 我们需要先设置 activeMouseAction 来触发组件显示
  
  const eventType = (event.event_type || '').toLowerCase()
  
  // 清除之前的定时器
  if (clearTimeoutId !== null) {
    clearTimeout(clearTimeoutId)
    clearTimeoutId = null
  }
  if (wheelDirectionClearTimer !== null) {
    clearTimeout(wheelDirectionClearTimer)
    wheelDirectionClearTimer = null
  }
  
  // 如果启用了"显示辅助键"，检查是否有修饰键按下
  if (showModifierKeys.value && currentModifiers.value.size > 0) {
    modifierKeys.value = Array.from(currentModifiers.value).map(formatModifierKey)
  } else {
    modifierKeys.value = []
  }
  
  if (eventType === 'click') {
    // 左键按下：显示"左键按下"
    // 清除之前的定时器，确保不会立即清除显示
    if (mouseButtonPressTimer) {
      clearTimeout(mouseButtonPressTimer)
      mouseButtonPressTimer = null
    }
    if (longPressTimer) {
      clearTimeout(longPressTimer)
      longPressTimer = null
    }
    if (clearTimeoutId) {
      clearTimeout(clearTimeoutId)
      clearTimeoutId = null
    }
    
    // 设置按下状态
    activeMouseAction.value = 'left'
    mouseActionState.value = 'press'
    isLeftButtonPressed.value = true
    isLongPress.value = false
    activeMouseActionLabel.value = '左键按下'
    actionDescription.value = ''
    setLastMouseEvent('左键按下', 'press', 'left', 900)
    
    // 检测是否可能是双击
    const now = Date.now()
    if (now - lastClickTime.value < 300) {
      clickCount.value++
    } else {
      clickCount.value = 1
    }
    lastClickTime.value = now
    
    // 不清除，等待 dragend 事件（弹起）时清除
  } else if (eventType === 'double_click' || eventType === 'doubleclick') {
    // 双击：显示"左键双击"
    activeMouseAction.value = 'left'
    mouseActionState.value = 'double_click'
    isLeftButtonPressed.value = true
    activeMouseActionLabel.value = '左键双击'
    actionDescription.value = ''
    setLastMouseEvent('左键双击', 'other', 'left', 900)
    
    if (mouseButtonPressTimer) clearTimeout(mouseButtonPressTimer)
    mouseButtonPressTimer = null
    
    // 不清除，等待 dragend 事件（弹起）时清除
  } else if (eventType === 'drag_start' || eventType === 'dragstart') {
    // 拖拽开始
    if (event.button === 'left' || !event.button) {
      activeMouseAction.value = 'left'
      mouseActionState.value = 'press'
      isLongPress.value = false
      activeMouseActionLabel.value = '左键按下'
      actionDescription.value = ''
      isLeftButtonPressed.value = true
      setLastMouseEvent('左键按下', 'press', 'left', 900)
      // 清除之前的定时器
      if (longPressTimer) {
        clearTimeout(longPressTimer)
        longPressTimer = null
      }
    } else if (event.button === 'right') {
      activeMouseAction.value = 'right'
      mouseActionState.value = 'press'
      isLongPress.value = false
      activeMouseActionLabel.value = '右键按下'
      actionDescription.value = ''
      isRightButtonPressed.value = true
      setLastMouseEvent('右键按下', 'press', 'right', 900)
      // 清除之前的定时器
      if (longPressTimer) {
        clearTimeout(longPressTimer)
        longPressTimer = null
      }
    }
    // 不清除，直到 dragend
  } else if (eventType === 'drag_end' || eventType === 'dragend') {
    // 鼠标弹起事件
    // 清除所有定时器
    if (longPressTimer) {
      clearTimeout(longPressTimer)
      longPressTimer = null
    }
    if (mouseButtonPressTimer) {
      clearTimeout(mouseButtonPressTimer)
      mouseButtonPressTimer = null
    }
    if (clearTimeoutId) {
      clearTimeout(clearTimeoutId)
      clearTimeoutId = null
    }
    
    // 根据按钮类型或当前状态判断是左键还是右键
    const button = (event.button || '').toLowerCase()
    const isLeftButton = button === 'left' || (!button && (activeMouseAction.value === 'left' || isLeftButtonPressed.value))
    const isRightButton = button === 'right' || (!isLeftButton && (activeMouseAction.value === 'right' || isRightButtonPressed.value))
    const isMiddleButton = button === 'middle' || button === 'wheel' || button === 'mid'
    const isX1Button = button === 'xbutton1' || button === 'x1' || button === 'x_button1'
    const isX2Button = button === 'xbutton2' || button === 'x2' || button === 'x_button2'
    
    if (isLeftButton) {
      // 左键弹起：显示"松开"状态
      isLeftButtonPressed.value = false
      isLongPress.value = false
      
      // 保持 activeMouseAction 为 'left'，确保显示不会消失
      activeMouseAction.value = 'left'
      activeMouseActionLabel.value = '左键松开'
      mouseActionState.value = 'release'
      setLastMouseEvent('左键松开', 'release', 'left', 900)
      
      // 延迟清除“文本提示”（不清其它按键状态；允许左右键同时按住）
      mouseButtonPressTimer = window.setTimeout(() => {
        // 只清理文本/瞬态状态；真正的按下状态由按键事件决定
        if (!anyMouseButtonPressed.value && wheelDirection.value === null) {
          activeMouseAction.value = null
        }
        activeMouseActionLabel.value = ''
        actionDescription.value = ''
        mouseActionState.value = null
        clickCount.value = 0
        isLongPress.value = false
        mouseButtonPressTimer = null
      }, 800) // 800ms 后清除，给用户足够时间看到"松开"状态
    } else if (isRightButton) {
      // 右键弹起：显示"松开"状态
      isRightButtonPressed.value = false
      isLongPress.value = false
      
      // 保持 activeMouseAction 为 'right'，确保显示不会消失
      activeMouseAction.value = 'right'
      activeMouseActionLabel.value = '右键松开'
      mouseActionState.value = 'release'
      setLastMouseEvent('右键松开', 'release', 'right', 900)
      
      // 延迟清除“文本提示”（不清其它按键状态；允许左右键同时按住）
      mouseButtonPressTimer = window.setTimeout(() => {
        if (!anyMouseButtonPressed.value && wheelDirection.value === null) {
          activeMouseAction.value = null
        }
        activeMouseActionLabel.value = ''
        actionDescription.value = ''
        mouseActionState.value = null
        isLongPress.value = false
        mouseButtonPressTimer = null
      }, 800) // 800ms 后清除，给用户足够时间看到"松开"状态
    } else if (isMiddleButton) {
      // 中键弹起：显示"松开"状态（基于真实事件）
      isWheelPressed.value = false
      wheelDirection.value = null

      activeMouseAction.value = 'wheel'
      activeMouseActionLabel.value = '中键松开'
      mouseActionState.value = 'release'
      setLastMouseEvent('中键松开', 'release', 'middle', 900)

      mouseButtonPressTimer = window.setTimeout(() => {
        if (!anyMouseButtonPressed.value && wheelDirection.value === null) {
          activeMouseAction.value = null
        }
        activeMouseActionLabel.value = ''
        actionDescription.value = ''
        mouseActionState.value = null
        mouseButtonPressTimer = null
      }, 800)
    } else if (isX1Button) {
      // 侧键1弹起：基于真实事件
      sideButtonState.value = 'release'
      setLastMouseEvent('侧键1松开', 'release', 'x1', 900)
      
      if (sideButtonTimer) clearTimeout(sideButtonTimer)
      sideButtonTimer = window.setTimeout(() => {
        activeSideButton.value = null
        sideButtonState.value = null
        sideButtonTimer = null
      }, 520)
    } else if (isX2Button) {
      // 侧键2弹起：基于真实事件
      sideButtonState.value = 'release'
      setLastMouseEvent('侧键2松开', 'release', 'x2', 900)
      
      if (sideButtonTimer) clearTimeout(sideButtonTimer)
      sideButtonTimer = window.setTimeout(() => {
        activeSideButton.value = null
        sideButtonState.value = null
        sideButtonTimer = null
      }, 520)
    }
  } else if (eventType === 'right_click' || eventType === 'rightclick') {
    // 右键按下：显示"右键按下"
    // 清除之前的定时器，确保不会立即清除显示
    if (mouseButtonPressTimer) {
      clearTimeout(mouseButtonPressTimer)
      mouseButtonPressTimer = null
    }
    if (longPressTimer) {
      clearTimeout(longPressTimer)
      longPressTimer = null
    }
    if (clearTimeoutId) {
      clearTimeout(clearTimeoutId)
      clearTimeoutId = null
    }
    
    // 设置按下状态
    activeMouseAction.value = 'right'
    mouseActionState.value = 'press'
    isRightButtonPressed.value = true
    isLongPress.value = false
    activeMouseActionLabel.value = '右键按下'
    actionDescription.value = ''
    setLastMouseEvent('右键按下', 'press', 'right', 900)
    
    // 不清除，等待 dragend 事件（弹起）时清除
  } else if (eventType === 'middleclick' || eventType === 'middle_click') {
    // 中键按下：不再用定时器“伪造松开”，而是等待真实的 DragEnd(Middle)
    if (mouseButtonPressTimer) {
      clearTimeout(mouseButtonPressTimer)
      mouseButtonPressTimer = null
    }
    if (clearTimeoutId) {
      clearTimeout(clearTimeoutId)
      clearTimeoutId = null
    }

    activeMouseAction.value = 'wheel'
    mouseActionState.value = 'press'
    isWheelPressed.value = true
    activeMouseActionLabel.value = '中键按下'
    actionDescription.value = ''
    wheelDirection.value = null // 清除方向指示
    setLastMouseEvent('中键按下', 'press', 'middle', 900)
  } else if (eventType === 'wheel' || eventType === 'wheel_horizontal' || eventType === 'wheelhorizontal') {
    // 滚轮滚动：仅短暂显示方向提示，避免“滚动结束后还显示很久/感觉延迟”
    activeMouseAction.value = 'wheel'
    mouseActionState.value = null
    // 注意：如果中键正在按住（isWheelPressed=true），不要在滚轮滚动时把中键状态清掉
    
    // 判断滚轮方向
    if (event.delta) {
      wheelDirection.value = event.delta > 0 ? 'up' : 'down'
      const dirText = event.delta > 0 ? '滚轮向上' : '滚轮向下'
      // 滚轮方向提示：不再放到窗口底部 actionDescription，统一作为“新操作”文本
      if (isWheelPressed.value) {
        activeMouseActionLabel.value = '中键按下'
      } else {
        activeMouseActionLabel.value = dirText
      }
      actionDescription.value = ''
      setLastMouseEvent(dirText, 'scroll', null, 450)
    } else {
      wheelDirection.value = null
      if (!isWheelPressed.value) {
        activeMouseActionLabel.value = '滚轮'
      }
      actionDescription.value = ''
    }
    
    // 如果启用了"显示辅助键"且有修饰键，保持显示
    if (showModifierKeys.value && currentModifiers.value.size > 0) {
      modifierKeys.value = Array.from(currentModifiers.value).map(formatModifierKey)
    }
    
    // 清除方向指示（缩短，避免残留）
    wheelDirectionClearTimer = window.setTimeout(() => {
      wheelDirection.value = null
      wheelDirectionClearTimer = null
    }, 220)

    // 更快清除滚轮“文本提示”（不影响任何按键按住状态）
    clearTimeoutId = window.setTimeout(() => {
      // 清掉方向提示与“滚轮文本”，但如果中键仍按住，保留“中键按下”
      if (!anyMouseButtonPressed.value) {
        activeMouseAction.value = null
        activeMouseActionLabel.value = ''
      } else if (isWheelPressed.value) {
        activeMouseAction.value = 'wheel'
        activeMouseActionLabel.value = '中键按下'
      } else {
        activeMouseActionLabel.value = ''
      }
      actionDescription.value = ''
      wheelDirection.value = null
      if (wheelDirectionClearTimer !== null) {
        clearTimeout(wheelDirectionClearTimer)
        wheelDirectionClearTimer = null
      }
      clearTimeoutId = null
    }, 420)
  } else if (eventType === 'x_button1_click' || eventType === 'xbutton1click') {
    // 侧键1：独立显示在鼠标左侧，不映射到左键区域
    if (sideButtonTimer) {
      clearTimeout(sideButtonTimer)
      sideButtonTimer = null
    }
    if (sideButtonReleaseTimer) {
      clearTimeout(sideButtonReleaseTimer)
      sideButtonReleaseTimer = null
    }
    activeSideButton.value = 'x1'
    sideButtonState.value = 'press'
    // 不在右侧显示鼠标操作文本，也不点亮左/右键区域
    activeMouseAction.value = null
    activeMouseActionLabel.value = ''
    actionDescription.value = ''
    setLastMouseEvent('侧键1按下', 'press', 'x1', 900)
    // 删除了模拟松开的定时器，现在依赖真实的 DragEnd(XButton1)
  } else if (eventType === 'x_button2_click' || eventType === 'xbutton2click') {
    // 侧键2：独立显示在鼠标左侧，不映射到右键区域
    if (sideButtonTimer) {
      clearTimeout(sideButtonTimer)
      sideButtonTimer = null
    }
    if (sideButtonReleaseTimer) {
      clearTimeout(sideButtonReleaseTimer)
      sideButtonReleaseTimer = null
    }
    activeSideButton.value = 'x2'
    sideButtonState.value = 'press'
    activeMouseAction.value = null
    activeMouseActionLabel.value = ''
    actionDescription.value = ''
    setLastMouseEvent('侧键2按下', 'press', 'x2', 900)
    // 删除了模拟松开的定时器，现在依赖真实的 DragEnd(XButton2)
  }
}

// 处理键盘事件
const processKeyEvent = (event: TimelineEvent) => {
  if (!props.enabled) return
  
  if (event.type === 'keyDown' || event.type === 'chord') {
    const keys = event.keys || []
    
    // 更新修饰键状态（用于显示辅助键）
    keys.forEach(key => {
      if (isModifierKey(key)) {
        currentModifiers.value.add(key)
      }
    })
    
    // 如果启用了"显示辅助键"，更新修饰键显示
    if (showModifierKeys.value && currentModifiers.value.size > 0) {
      modifierKeys.value = Array.from(currentModifiers.value).map(formatModifierKey)
    }
    
    // 如果启用了"显示快捷键组合"且是组合键（包含修饰键），显示快捷键组合
    if (showKeyCombinations.value) {
      const hasModifier = keys.some(k => isModifierKey(k))
      if (hasModifier && keys.length > 1) {
        currentKeyCombination.value = {
          keys: keys,
          label: event.label || undefined
        }
        
        // 清除之前的定时器
        if (keyCombinationTimer) {
          clearTimeout(keyCombinationTimer)
        }
        
        // 2秒后清除
        keyCombinationTimer = window.setTimeout(() => {
          currentKeyCombination.value = null
          keyCombinationTimer = null
        }, 2000)
      }
    }
  } else if (event.type === 'keyUp') {
    const keys = event.keys || []
    keys.forEach(key => {
      currentModifiers.value.delete(key)
    })
    
    // 更新修饰键显示
    if (showModifierKeys.value) {
      if (currentModifiers.value.size > 0) {
        modifierKeys.value = Array.from(currentModifiers.value).map(formatModifierKey)
      } else {
        modifierKeys.value = []
      }
    }
    
    // 如果所有修饰键都释放了，清除快捷键组合
    if (currentModifiers.value.size === 0) {
      if (keyCombinationTimer) {
        clearTimeout(keyCombinationTimer)
        keyCombinationTimer = null
      }
      // 延迟清除，让用户看到完整的组合
      setTimeout(() => {
        currentKeyCombination.value = null
      }, 500)
    }
  }
}

// 判断是否为修饰键
const isModifierKey = (key: string): boolean => {
  return ['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight'].includes(key)
}

// 格式化修饰键名称
const formatModifierKey = (key: string): string => {
  const map: Record<string, string> = {
    'ControlLeft': 'Ctrl',
    'ControlRight': 'Ctrl',
    'AltLeft': 'Alt',
    'AltRight': 'Alt',
    'ShiftLeft': 'Shift',
    'ShiftRight': 'Shift',
    'MetaLeft': 'Win',
    'MetaRight': 'Win'
  }
  return map[key] || key
}

// 格式化快捷键组合
const formatKeyCombination = (keys: string[]): string => {
  const sorted = [...keys].sort((a, b) => {
    const aIsMod = isModifierKey(a)
    const bIsMod = isModifierKey(b)
    if (aIsMod && !bIsMod) return -1
    if (!aIsMod && bIsMod) return 1
    return 0
  })
  
  return sorted.map(key => {
    if (isModifierKey(key)) {
      return formatModifierKey(key)
    }
    // 处理普通按键
    if (key.startsWith('Key')) return key.slice(3)
    if (key.startsWith('Digit')) return key.slice(5)
    return key
  }).join(' + ')
}

// 右键菜单处理
const handleContextMenu = (e: MouseEvent) => {
  e.preventDefault()
  e.stopPropagation()
  
  // 获取窗口尺寸
  const winWidth = window.innerWidth
  const winHeight = window.innerHeight
  
  // 菜单尺寸估算（包含 padding 和边框）
  const menuWidth = 160
  const menuHeight = 100 // 两个项目 + padding
  
  let x = e.clientX
  let y = e.clientY
  
  // 边界检查：确保菜单在窗口内
  if (x + menuWidth > winWidth) {
    x = winWidth - menuWidth - 5
  }
  if (y + menuHeight > winHeight) {
    y = winHeight - menuHeight - 5
  }
  
  // 确保不超出左上边界
  x = Math.max(5, x)
  y = Math.max(5, y)
  
  contextMenuPosition.value = { x, y }
  
  showContextMenu.value = true
  
  // 确保菜单获得焦点
  nextTick(() => {
    if (contextMenuRef.value) {
      contextMenuRef.value.focus()
    }
  })
}

// 保存设置
const saveSettings = () => {
  localStorage.setItem('screencast_keys_show_modifiers', String(showModifierKeys.value))
  localStorage.setItem('screencast_keys_show_combinations', String(showKeyCombinations.value))
  // 保存后关闭菜单
  setTimeout(() => {
    showContextMenu.value = false
  }, 100)
}

// 加载设置
const loadSettings = () => {
  const showModifiers = localStorage.getItem('screencast_keys_show_modifiers')
  const showCombinations = localStorage.getItem('screencast_keys_show_combinations')
  
  if (showModifiers !== null) {
    showModifierKeys.value = showModifiers === 'true'
  }
  if (showCombinations !== null) {
    showKeyCombinations.value = showCombinations === 'true'
  }
}

const containerStyle = computed(() => {
  if (props.dragMode === 'window') {
    // 独立窗口模式：组件固定在窗口内 (0,0)，拖拽移动窗口本身
    return { left: `0px`, top: `0px` }
  }
  return {
    left: `${currentPosition.value.x}px`,
    top: `${currentPosition.value.y}px`
  }
})

let dragStartScreenX = 0
let dragStartScreenY = 0
let dragStartWinX = 0
let dragStartWinY = 0

const handleMouseDown = async (e: MouseEvent) => {
  if (!containerRef.value) {
    return
  }
  
  // 检查是否点击在可拖拽区域（排除右键菜单和输入框）
  const target = e.target as HTMLElement
  if (target.closest('.context-menu') || target.tagName === 'INPUT') {
    return
  }
  
  isDragging.value = true

  if (props.dragMode === 'window') {
    // 拖拽移动窗口
    try {
      const w = getCurrentWindow()
      const pos = await w.outerPosition()
      dragStartWinX = pos.x
      dragStartWinY = pos.y
      dragStartScreenX = e.screenX
      dragStartScreenY = e.screenY
    } catch (err) {
      // 忽略错误
    }
  } else {
    // 允许拖拽整个容器（窗口内）
    const rect = containerRef.value.getBoundingClientRect()
    dragStart.value = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    }
  }
  
  e.preventDefault()
  e.stopPropagation()
  
  // 确保事件监听器已添加
  window.addEventListener('mousemove', handleMouseMove, { passive: false })
  window.addEventListener('mouseup', handleMouseUp, { passive: false })
}

const handleMouseMove = (e: MouseEvent) => {
  if (!isDragging.value || !containerRef.value) return
  
  e.preventDefault()
  e.stopPropagation()
  
  if (props.dragMode === 'window') {
    const dx = e.screenX - dragStartScreenX
    const dy = e.screenY - dragStartScreenY
    ipc.screencastKeysSetPosition(dragStartWinX + dx, dragStartWinY + dy).catch(() => {})
    return
  }

  if (!dragStart.value) return
  const newX = e.clientX - dragStart.value.x
  const newY = e.clientY - dragStart.value.y
  currentPosition.value = { x: newX, y: newY }
  emit('positionChange', currentPosition.value)
}

const handleMouseUp = (e: MouseEvent) => {
  if (isDragging.value) {
    isDragging.value = false
    dragStart.value = null
    
    // 移除事件监听器
    window.removeEventListener('mousemove', handleMouseMove)
    window.removeEventListener('mouseup', handleMouseUp)
  }
}

watch(() => props.position, (newPos) => {
  currentPosition.value = { ...newPos }
}, { deep: true })

watch(() => props.enabled, (enabled) => {
  isVisible.value = enabled
})

// 点击外部关闭右键菜单
const handleClickOutside = (e: MouseEvent) => {
  if (showContextMenu.value) {
    const target = e.target as HTMLElement
    // 检查点击是否在菜单外
    const isOutsideMenu = !target.closest('.context-menu')
    
    if (isOutsideMenu) {
      // 点击菜单外部，立即关闭
      showContextMenu.value = false
    } else {
      // 点击菜单内部时，确保菜单保持焦点
      nextTick(() => {
        if (contextMenuRef.value) {
          contextMenuRef.value.focus()
        }
      })
    }
  }
}

// ESC 键关闭右键菜单
const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && showContextMenu.value) {
    showContextMenu.value = false
  }
}

// 菜单失去焦点时关闭
const handleMenuBlur = (e: FocusEvent) => {
  // 延迟检查，避免点击菜单项时立即关闭
  setTimeout(() => {
    if (showContextMenu.value) {
      const activeElement = document.activeElement
      // 如果焦点不在菜单内，且不在菜单的输入框内，则关闭
      if (contextMenuRef.value && !contextMenuRef.value.contains(activeElement)) {
        // 检查是否点击了菜单项（checkbox）
        const relatedTarget = e.relatedTarget as HTMLElement
        if (!relatedTarget || !contextMenuRef.value.contains(relatedTarget)) {
          showContextMenu.value = false
        }
      }
    }
  }, 150)
}

let unlistenKeyEvent: (() => void) | null = null

// 窗口失去焦点时关闭菜单的处理函数（需要在外部定义，以便在 onUnmounted 中移除）
const handleWindowBlur = () => {
  if (showContextMenu.value) {
    showContextMenu.value = false
  }
}

let unlistenMouseStyle: (() => void) | null = null

onMounted(() => {
  loadSettings()
  
  // 注意：mousemove 和 mouseup 事件监听器在 handleMouseDown 中添加
  // 这样可以避免在不需要时监听全局事件
  // 使用捕获阶段，确保能捕获到所有点击事件
  window.addEventListener('click', handleClickOutside, true)
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('blur', handleWindowBlur)
  
  // 监听键盘事件
  ipc.onKeyEvent((event: TimelineEvent) => {
    processKeyEvent(event)
  }).then(unlisten => {
    unlistenKeyEvent = unlisten
  }).catch(() => {
    // 忽略错误
  })
  
  // 监听鼠标风格变化
  listen<{ style: 'dark' | 'light' }>('mouse-style-changed', (event) => {
    mouseStyle.value = event.payload.style
  }).then(unlisten => {
    unlistenMouseStyle = unlisten
  }).catch(() => {
    // 忽略错误
  })
})

onUnmounted(() => {
  window.removeEventListener('mousemove', handleMouseMove)
  window.removeEventListener('mouseup', handleMouseUp)
  window.removeEventListener('click', handleClickOutside, true)
  window.removeEventListener('keydown', handleKeyDown)
  window.removeEventListener('blur', handleWindowBlur)
  
  // 确保菜单关闭
  showContextMenu.value = false
  
  if (unlistenKeyEvent) {
    try {
      unlistenKeyEvent()
    } catch (_) {}
  }
  
  if (unlistenMouseStyle) {
    try {
      unlistenMouseStyle()
    } catch (_) {}
  }
  
  if (clearTimeoutId) {
    clearTimeout(clearTimeoutId)
  }
  if (keyCombinationTimer) {
    clearTimeout(keyCombinationTimer)
  }
  if (mouseButtonPressTimer) {
    clearTimeout(mouseButtonPressTimer)
  }
  if (longPressTimer) {
    clearTimeout(longPressTimer)
  }
  if (wheelDirectionClearTimer) {
    clearTimeout(wheelDirectionClearTimer)
  }
  if (sideButtonTimer) {
    clearTimeout(sideButtonTimer)
  }
  if (sideButtonReleaseTimer) {
    clearTimeout(sideButtonReleaseTimer)
  }
  if (lastMouseEventTimer) {
    clearTimeout(lastMouseEventTimer)
  }
})

defineExpose({
  processMouseEvent,
  processKeyEvent
})
</script>

<style scoped>
.idle-hint {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.55);
  letter-spacing: 0.2px;
  user-select: none;
  pointer-events: none;
  text-align: center;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  min-height: 120px;
}

.light-theme .idle-hint {
  color: rgba(0, 0, 0, 0.5);
}

.screencast-keys-display {
  position: absolute;
  z-index: 100;
  pointer-events: auto !important; /* 强制启用鼠标事件 */
  user-select: none;
  cursor: move;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
  /* 确保可见性 */
  display: flex !important;
  align-items: center;
  justify-content: center;
  visibility: visible !important;
  opacity: 1 !important;
  /* 占据整个窗口 */
  width: 100%;
  height: 100%;
  /* 确保可以接收鼠标事件 */
  touch-action: none;
  -webkit-user-select: none;
}

/* 调试信息样式 */
.debug-info {
  position: absolute;
  top: -80px;
  left: 0;
  background: rgba(0, 0, 0, 0.9);
  color: #00ff00;
  padding: 8px;
  border-radius: 4px;
  font-size: 10px;
  font-family: monospace;
  z-index: 100000;
  border: 1px solid #00ff00;
  white-space: pre-line;
  pointer-events: none;
}

.screencast-keys-display.dragging {
  cursor: grabbing;
}

.keys-container {
  background: rgba(28, 28, 28, 0.9) !important;
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  border: 1px solid rgba(255, 255, 255, 0.12) !important;
  border-radius: 12px;
  padding: 12px 16px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.45) !important;
  width: auto;
  min-width: 180px;
  max-width: 320px;
  display: flex !important;
  flex-direction: column;
  visibility: visible !important;
  opacity: 1 !important;
  pointer-events: auto !important;
  position: relative;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.keys-container.light-theme {
  background: rgba(255, 255, 255, 0.95) !important;
  border: 1px solid rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.15) !important;
}

.keys-column {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 8px;
}

.key-item {
  display: inline-block;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 6px;
  padding: 4px 12px;
  font-size: 14px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.95);
  text-align: center;
  min-width: 32px;
  font-family: 'SF Mono', 'Cascadia Code', 'Fira Code', Menlo, monospace;
}

.light-theme .key-item {
  background: rgba(0, 0, 0, 0.05);
  border: 1px solid rgba(0, 0, 0, 0.1);
  color: rgba(0, 0, 0, 0.9);
}

.mouse-row {
  display: flex !important;
  align-items: center;
  gap: 16px;
  visibility: visible !important;
  opacity: 1 !important;
}

.mouse-right {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.mouse-icon-wrapper {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 54px;
  flex-shrink: 0;
}

.mouse-icon {
  width: 100%;
  height: 100%;
  stroke: rgba(255, 255, 255, 0.9);
  fill: none;
}

.mouse-icon.light-theme {
  stroke: rgba(29, 29, 31, 0.9);
}

.side-button {
  display: none;
}

.side-button.is-visible {
  display: block;
}

/* 鼠标按钮按下动画 */
.mouse-icon .mouse-button-left.pulsing,
.mouse-icon .mouse-button-right.pulsing,
.mouse-icon .mouse-wheel.pulsing {
  animation: mouseButtonPulse 0.3s ease-out;
}

.mouse-icon .mouse-button-left,
.mouse-icon .mouse-button-right,
.mouse-icon .mouse-wheel {
  transition: fill 0.2s ease, stroke 0.2s ease;
}

@keyframes mouseButtonPulse {
  0% {
    opacity: 0.6;
    transform: scale(1);
  }
  50% {
    opacity: 1;
    transform: scale(1.05);
  }
  100% {
    opacity: 0.8;
    transform: scale(1);
  }
}

/* 滚轮方向指示器 */
.wheel-indicator {
  animation: wheelIndicatorFade 0.6s ease-out;
}

.wheel-indicator.wheel-up {
  transform-origin: center;
  animation: wheelUpIndicator 0.6s ease-out;
}

.wheel-indicator.wheel-down {
  transform-origin: center;
  animation: wheelDownIndicator 0.6s ease-out;
}

@keyframes wheelIndicatorFade {
  0% {
    opacity: 0;
    transform: scale(0.8);
  }
  50% {
    opacity: 1;
    transform: scale(1.1);
  }
  100% {
    opacity: 0.7;
    transform: scale(1);
  }
}

@keyframes wheelUpIndicator {
  0% {
    opacity: 0;
    transform: translateY(2px) scale(0.8);
  }
  50% {
    opacity: 1;
    transform: translateY(-1px) scale(1.1);
  }
  100% {
    opacity: 0.7;
    transform: translateY(0) scale(1);
  }
}

@keyframes wheelDownIndicator {
  0% {
    opacity: 0;
    transform: translateY(-2px) scale(0.8);
  }
  50% {
    opacity: 1;
    transform: translateY(1px) scale(1.1);
  }
  100% {
    opacity: 0.7;
    transform: translateY(0) scale(1);
  }
}

.modifier-row {
  display: flex;
  gap: 4px;
  margin-bottom: 2px;
  flex-wrap: wrap;
}

.modifier-item {
  display: inline-block;
  background: rgba(255, 255, 255, 0.12);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 4px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.9);
  text-align: center;
  min-width: 36px;
}

.light-theme .modifier-item {
  background: rgba(0, 0, 0, 0.08);
  border: 1px solid rgba(0, 0, 0, 0.12);
  color: rgba(0, 0, 0, 0.8);
}

.mouse-action {
  font-size: 14px;
  color: #ffffff;
  font-weight: 600;
  letter-spacing: 0.3px;
  line-height: 1.2;
}

.light-theme .mouse-action {
  color: #1d1d1f;
}

.mouse-action-secondary {
  margin-top: 1px;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.6);
  font-weight: 500;
  white-space: nowrap;
  letter-spacing: 0.2px;
}

.light-theme .mouse-action-secondary {
  color: rgba(0, 0, 0, 0.6);
}

.action-row {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}

.light-theme .action-row {
  border-top: 1px solid rgba(0, 0, 0, 0.1);
}

.action-text {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.5);
  font-style: normal;
  font-weight: 400;
}

.light-theme .action-text {
  color: rgba(0, 0, 0, 0.5);
}

.placeholder-hint {
  display: flex !important;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 12px;
  min-height: 60px;
  visibility: visible !important;
  opacity: 1 !important;
}

.placeholder-icon {
  font-size: 24px;
  opacity: 0.5;
}

.placeholder-text {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.5);
  text-align: center;
}

.light-theme .placeholder-text {
  color: rgba(0, 0, 0, 0.5);
}

.test-button {
  margin-top: 8px;
  padding: 4px 12px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 4px;
  color: rgba(255, 255, 255, 0.8);
  font-size: 10px;
  cursor: pointer;
  transition: all 0.2s;
  pointer-events: auto;
}

.test-button:hover {
  background: rgba(255, 255, 255, 0.2);
  border-color: rgba(255, 255, 255, 0.3);
}

/* 右键菜单样式 */
.context-menu {
  position: fixed !important;
  background: rgba(26, 26, 26, 0.65) !important;
  border: none !important;
  outline: none !important;
  border-radius: 6px;
  padding: 4px;
  z-index: 1000000;
  min-width: 160px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(25px) saturate(200%) !important;
  -webkit-backdrop-filter: blur(25px) saturate(200%) !important;
  will-change: backdrop-filter;
  isolation: isolate;
}

.context-menu-item {
  padding: 0;
}

.context-menu-checkbox {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  cursor: pointer;
  user-select: none;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.9);
  transition: background 0.2s;
  border-radius: 4px;
}

.context-menu-checkbox:hover {
  background: rgba(255, 255, 255, 0.1);
}

.context-menu-checkbox input[type="checkbox"] {
  width: 14px !important;
  height: 14px !important;
  cursor: pointer;
  appearance: none !important;
  -webkit-appearance: none !important;
  -moz-appearance: none !important;
  background: transparent !important;
  border: none !important;
  outline: none !important;
  border-radius: 0;
  position: relative;
  margin: 0;
  padding: 0;
}

.context-menu-checkbox input[type="checkbox"]:checked {
  background: transparent !important;
  border: none !important;
}

.context-menu-checkbox input[type="checkbox"]:checked::after {
  content: '✓' !important;
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  color: rgba(255, 255, 255, 0.9) !important;
  font-size: 12px;
  font-weight: normal;
  line-height: 1;
}

.context-menu-checkbox input[type="checkbox"]:hover {
  border: none !important;
  background: transparent !important;
}

.context-menu-checkbox span {
  flex: 1;
}

/* 快捷键组合样式 */
.key-combination-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 8px;
  padding: 8px 12px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
}

.light-theme .key-combination-row {
  background: rgba(0, 0, 0, 0.03);
  border: 1px solid rgba(0, 0, 0, 0.08);
}

.key-combination {
  font-size: 13px;
  font-weight: 700;
  color: #ffffff;
  font-family: 'SF Mono', 'Cascadia Code', 'Fira Code', Menlo, monospace;
  letter-spacing: 0.2px;
}

.light-theme .key-combination {
  color: #1d1d1f;
}

.key-combination-label {
  font-size: 11px;
  color: #4a9eff;
  font-style: normal;
  margin-top: 1px;
  font-weight: 500;
}

.light-theme .key-combination-label {
  color: #007aff;
}
</style>

