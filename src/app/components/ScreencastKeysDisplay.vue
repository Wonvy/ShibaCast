<template>
  <div 
    v-if="enabled && (dragMode === 'window' || hasMouseAction)"
    ref="containerRef"
    class="screencast-keys-display"
    :style="containerStyle"
    :class="{ 'dragging': isDragging }"
    @mousedown.stop="handleMouseDown"
    @contextmenu.stop.prevent="handleContextMenu"
    @click.stop
  >
    <div class="keys-container">
      <!-- 独立窗口模式：即使没有鼠标/键盘事件，也保持可见，避免透明窗口“看起来没显示” -->
      <div v-if="dragMode === 'window' && !hasMouseAction" class="idle-hint">
        {{ idleHint }}
      </div>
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
      
      <!-- 鼠标操作 -->
      <div v-if="activeMouseAction" class="mouse-row">
        <div class="mouse-icon-wrapper">
          <!-- Blender 风格的鼠标图标，带颜色反馈 -->
          <svg class="mouse-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <!-- 鼠标主体轮廓 -->
            <rect x="6" y="4" width="12" height="16" rx="2" ry="2" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.3)" />
            
            <!-- 左键区域 -->
            <rect 
              x="6" 
              y="4" 
              width="6" 
              height="16" 
              :fill="mouseButtonColors.left.fill"
              :stroke="mouseButtonColors.left.stroke"
              stroke-width="1.5"
              rx="2"
              class="mouse-button-left"
              :class="{ 'pulsing': isLeftButtonPressed }"
            />
            
            <!-- 右键区域 -->
            <rect 
              x="12" 
              y="4" 
              width="6" 
              height="16" 
              :fill="mouseButtonColors.right.fill"
              :stroke="mouseButtonColors.right.stroke"
              stroke-width="1.5"
              rx="2"
              class="mouse-button-right"
              :class="{ 'pulsing': isRightButtonPressed }"
            />
            
            <!-- 分割线（仅在非激活状态显示） -->
            <line 
              v-if="!activeMouseAction || activeMouseAction === 'wheel'"
              x1="12" 
              y1="4" 
              x2="12" 
              y2="20" 
              stroke="rgba(255,255,255,0.2)" 
              stroke-width="0.5"
            />
            
            <!-- 滚轮区域 -->
            <rect 
              x="8" 
              y="8" 
              width="8" 
              height="3" 
              :fill="mouseButtonColors.wheel.fill"
              :stroke="mouseButtonColors.wheel.stroke"
              stroke-width="1"
              rx="1"
              class="mouse-wheel"
              :class="{ 'pulsing': isWheelPressed }"
            />
            
            <!-- 中键区域（滚轮按下时显示） -->
            <circle 
              v-if="isWheelPressed"
              cx="12" 
              cy="9.5" 
              r="2.5" 
              :fill="mouseButtonColors.middle.fill"
              :stroke="mouseButtonColors.middle.stroke"
              stroke-width="1.5"
              class="mouse-middle-button"
            />
            
            <!-- 滚轮上滑指示 -->
            <g v-if="wheelDirection === 'up' && !isWheelPressed" class="wheel-indicator wheel-up">
              <path d="M12 6.5 L10.5 8.5 L12 10.5 L13.5 8.5 Z" :fill="mouseButtonColors.wheel.stroke" />
            </g>
            
            <!-- 滚轮下滑指示 -->
            <g v-if="wheelDirection === 'down' && !isWheelPressed" class="wheel-indicator wheel-down">
              <path d="M12 12.5 L10.5 10.5 L12 8.5 L13.5 10.5 Z" :fill="mouseButtonColors.wheel.stroke" />
            </g>
          </svg>
        </div>
        <div class="mouse-action">{{ activeMouseActionLabel }}</div>
      </div>
      
      <!-- 修饰键（如 Shift） -->
      <div v-if="showModifierKeys && modifierKeys.length > 0" class="modifier-row">
        <div 
          v-for="(mod, index) in modifierKeys" 
          :key="`mod-${index}`"
          class="modifier-item"
        >
          {{ mod }}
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
        <div class="action-separator"></div>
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

// 右键菜单
const showContextMenu = ref(false)
const contextMenuPosition = ref({ x: 0, y: 0 })
const contextMenuRef = ref<HTMLElement | null>(null)

// 设置项
const showModifierKeys = ref(true) // 显示辅助键
const showKeyCombinations = ref(true) // 显示快捷键组合

// 当前按下的修饰键
const currentModifiers = ref<Set<string>>(new Set())
// 当前快捷键组合
const currentKeyCombination = ref<{ keys: string[], label?: string } | null>(null)
let keyCombinationTimer: number | null = null

// 鼠标按钮颜色配置（参考 Blender 风格）
const mouseButtonColors = computed(() => {
  const baseOpacity = isLeftButtonPressed.value || isRightButtonPressed.value || isWheelPressed.value ? 0.8 : 0.4
  
  return {
    left: {
      fill: activeMouseAction.value === 'left' 
        ? (isLeftButtonPressed.value ? 'rgba(74, 158, 255, 0.9)' : 'rgba(74, 158, 255, 0.6)')
        : 'rgba(255,255,255,0.05)',
      stroke: activeMouseAction.value === 'left' ? 'rgba(74, 158, 255, 1)' : 'rgba(255,255,255,0.2)'
    },
    right: {
      fill: activeMouseAction.value === 'right' 
        ? (isRightButtonPressed.value ? 'rgba(255, 82, 82, 0.9)' : 'rgba(255, 82, 82, 0.6)')
        : 'rgba(255,255,255,0.05)',
      stroke: activeMouseAction.value === 'right' ? 'rgba(255, 82, 82, 1)' : 'rgba(255,255,255,0.2)'
    },
    wheel: {
      fill: activeMouseAction.value === 'wheel' 
        ? (isWheelPressed.value ? 'rgba(168, 85, 247, 0.9)' : 'rgba(168, 85, 247, 0.6)')
        : 'rgba(255,255,255,0.05)',
      stroke: activeMouseAction.value === 'wheel' ? 'rgba(168, 85, 247, 1)' : 'rgba(255,255,255,0.2)'
    },
    middle: {
      fill: 'rgba(168, 85, 247, 0.8)',
      stroke: 'rgba(168, 85, 247, 1)'
    }
  }
})

// 计算是否有鼠标操作（用于控制显示/隐藏）
const hasMouseAction = computed(() => {
  const hasMouse = !!activeMouseAction.value
  const hasModifiers = showModifierKeys.value && modifierKeys.value.length > 0
  const hasKeyCombo = showKeyCombinations.value && currentKeyCombination.value !== null
  return !!(hasMouse || hasModifiers || hasKeyCombo || actionDescription.value)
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

// 测试鼠标事件显示
const testMouseEvent = () => {
  console.log('[ScreencastKeysDisplay] Test button clicked')
  processMouseEvent({
    event_type: 'click',
    x: 100,
    y: 100,
    timestamp: Date.now(),
    button: 'left'
  })
}

const processMouseEvent = (event: any) => {
  console.log('[ScreencastKeysDisplay] processMouseEvent called:', {
    enabled: props.enabled,
    event,
    dragMode: props.dragMode
  })
  
  if (!props.enabled) {
    console.log('[ScreencastKeysDisplay] Component is disabled, ignoring event')
    return
  }
  
  // 移除 containerRef 检查，因为组件可能还没渲染（v-if 条件）
  // 我们需要先设置 activeMouseAction 来触发组件显示
  
  const eventType = (event.event_type || '').toLowerCase()
  console.log('[ScreencastKeysDisplay] Processing mouse event:', eventType, event)
  
  // 清除之前的定时器
  if (clearTimeoutId !== null) {
    clearTimeout(clearTimeoutId)
    clearTimeoutId = null
  }
  
  // 如果启用了"显示辅助键"，检查是否有修饰键按下
  if (showModifierKeys.value && currentModifiers.value.size > 0) {
    modifierKeys.value = Array.from(currentModifiers.value).map(formatModifierKey)
  } else {
    modifierKeys.value = []
  }
  
  if (eventType === 'click' || eventType === 'double_click' || eventType === 'doubleclick') {
    console.log('[ScreencastKeysDisplay] Handling click event, setting activeMouseAction to "left"')
    activeMouseAction.value = 'left'
    activeMouseActionLabel.value = eventType.includes('double') ? '双击' : '左键'
    actionDescription.value = eventType.includes('double') ? '双击' : '点击'
    
    console.log('[ScreencastKeysDisplay] Updated state:', {
      activeMouseAction: activeMouseAction.value,
      activeMouseActionLabel: activeMouseActionLabel.value,
      hasMouseAction: hasMouseAction.value
    })
    
    // 显示按下状态
    isLeftButtonPressed.value = true
    if (mouseButtonPressTimer) clearTimeout(mouseButtonPressTimer)
    mouseButtonPressTimer = window.setTimeout(() => {
      isLeftButtonPressed.value = false
      mouseButtonPressTimer = null
    }, 300) // 300ms 后恢复，模拟点击
    
    clearTimeoutId = window.setTimeout(() => {
      console.log('[ScreencastKeysDisplay] Clearing mouse action after 2s')
      activeMouseAction.value = null
      activeMouseActionLabel.value = ''
      actionDescription.value = ''
      modifierKeys.value = []
      isLeftButtonPressed.value = false
      clearTimeoutId = null
    }, 2000)
  } else if (eventType === 'dragstart') {
    // 拖拽开始（长按）
    if (event.button === 'left' || !event.button) {
      activeMouseAction.value = 'left'
      activeMouseActionLabel.value = '左键长按'
      actionDescription.value = '拖拽'
      isLeftButtonPressed.value = true
    } else if (event.button === 'right') {
      activeMouseAction.value = 'right'
      activeMouseActionLabel.value = '右键长按'
      actionDescription.value = '拖拽'
      isRightButtonPressed.value = true
    }
    // 不清除，直到 dragend
  } else if (eventType === 'dragend') {
    // 拖拽结束
    if (event.button === 'left' || !event.button) {
      isLeftButtonPressed.value = false
    } else if (event.button === 'right') {
      isRightButtonPressed.value = false
    }
    clearTimeoutId = window.setTimeout(() => {
      activeMouseAction.value = null
      activeMouseActionLabel.value = ''
      actionDescription.value = ''
      modifierKeys.value = []
      clearTimeoutId = null
    }, 500)
  } else if (eventType === 'right_click' || eventType === 'rightclick') {
    activeMouseAction.value = 'right'
    activeMouseActionLabel.value = '右键'
    actionDescription.value = '右键点击'
    
    // 显示按下状态
    isRightButtonPressed.value = true
    if (mouseButtonPressTimer) clearTimeout(mouseButtonPressTimer)
    mouseButtonPressTimer = window.setTimeout(() => {
      isRightButtonPressed.value = false
      mouseButtonPressTimer = null
    }, 300)
    
    clearTimeoutId = window.setTimeout(() => {
      activeMouseAction.value = null
      activeMouseActionLabel.value = ''
      actionDescription.value = ''
      modifierKeys.value = []
      isRightButtonPressed.value = false
      clearTimeoutId = null
    }, 2000)
  } else if (eventType === 'middleclick' || eventType === 'middle_click') {
    // 中键点击（滚轮按下）
    activeMouseAction.value = 'wheel'
    activeMouseActionLabel.value = '中键'
    actionDescription.value = '滚轮按下'
    isWheelPressed.value = true
    wheelDirection.value = null // 清除方向指示
    
    if (mouseButtonPressTimer) clearTimeout(mouseButtonPressTimer)
    mouseButtonPressTimer = window.setTimeout(() => {
      isWheelPressed.value = false
      mouseButtonPressTimer = null
    }, 300)
    
    clearTimeoutId = window.setTimeout(() => {
      activeMouseAction.value = null
      activeMouseActionLabel.value = ''
      actionDescription.value = ''
      modifierKeys.value = []
      isWheelPressed.value = false
      wheelDirection.value = null
      clearTimeoutId = null
    }, 1500)
  } else if (eventType === 'wheel' || eventType === 'wheel_horizontal' || eventType === 'wheelhorizontal') {
    activeMouseAction.value = 'wheel'
    activeMouseActionLabel.value = '滚轮'
    
    // 判断滚轮方向
    if (event.delta) {
      wheelDirection.value = event.delta > 0 ? 'up' : 'down'
      actionDescription.value = event.delta > 0 ? '向上滚动' : '向下滚动'
    } else {
      wheelDirection.value = null
      actionDescription.value = '滚轮'
    }
    
    // 如果启用了"显示辅助键"且有修饰键，保持显示
    if (showModifierKeys.value && currentModifiers.value.size > 0) {
      modifierKeys.value = Array.from(currentModifiers.value).map(formatModifierKey)
    }
    
    // 清除方向指示
    setTimeout(() => {
      wheelDirection.value = null
    }, 800)
    
    clearTimeoutId = window.setTimeout(() => {
      activeMouseAction.value = null
      activeMouseActionLabel.value = ''
      actionDescription.value = ''
      modifierKeys.value = []
      wheelDirection.value = null
      clearTimeoutId = null
    }, 1500)
  } else if (eventType === 'x_button1_click' || eventType === 'xbutton1click') {
    activeMouseAction.value = 'left'
    activeMouseActionLabel.value = '侧键1'
    actionDescription.value = '侧键1'
    
    clearTimeoutId = window.setTimeout(() => {
      activeMouseAction.value = null
      activeMouseActionLabel.value = ''
      actionDescription.value = ''
      modifierKeys.value = []
      clearTimeoutId = null
    }, 2000)
  } else if (eventType === 'x_button2_click' || eventType === 'xbutton2click') {
    activeMouseAction.value = 'right'
    activeMouseActionLabel.value = '侧键2'
    actionDescription.value = '侧键2'
    
    clearTimeoutId = window.setTimeout(() => {
      activeMouseAction.value = null
      activeMouseActionLabel.value = ''
      actionDescription.value = ''
      modifierKeys.value = []
      clearTimeoutId = null
    }, 2000)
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
  
  // 使用屏幕坐标，因为菜单使用 Teleport 到 body
  contextMenuPosition.value = {
    x: e.clientX,
    y: e.clientY
  }
  
  showContextMenu.value = true
  console.log('[ScreencastKeysDisplay] Context menu opened at:', contextMenuPosition.value)
  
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
  console.log('[ScreencastKeysDisplay] Mouse down event:', e)
  if (!containerRef.value) {
    console.warn('[ScreencastKeysDisplay] containerRef is null')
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
      console.log('[ScreencastKeysDisplay] Window drag started', { dragStartWinX, dragStartWinY })
    } catch (err) {
      console.warn('[ScreencastKeysDisplay] Failed to read window position:', err)
    }
  } else {
    // 允许拖拽整个容器（窗口内）
    const rect = containerRef.value.getBoundingClientRect()
    dragStart.value = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    }
    console.log('[ScreencastKeysDisplay] Drag started:', dragStart.value)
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
    console.log('[ScreencastKeysDisplay] Drag ended')
    isDragging.value = false
    dragStart.value = null
    
    // 移除事件监听器
    window.removeEventListener('mousemove', handleMouseMove)
    window.removeEventListener('mouseup', handleMouseUp)
  }
}

watch(() => props.position, (newPos) => {
  currentPosition.value = { ...newPos }
  console.log('[ScreencastKeysDisplay] Position updated:', newPos)
}, { deep: true })

watch(() => props.enabled, (enabled) => {
  console.log('[ScreencastKeysDisplay] Enabled changed:', enabled)
  isVisible.value = enabled
  if (enabled && containerRef.value) {
    const rect = containerRef.value.getBoundingClientRect()
    console.log('[ScreencastKeysDisplay] Container bounds:', rect)
    console.log('[ScreencastKeysDisplay] Container computed style:', window.getComputedStyle(containerRef.value))
  }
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
  }).catch(err => {
    console.error('[ScreencastKeysDisplay] Failed to listen to key events:', err)
  })
  
  console.log('[ScreencastKeysDisplay] Component mounted')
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
  
  if (clearTimeoutId) {
    clearTimeout(clearTimeoutId)
  }
  if (keyCombinationTimer) {
    clearTimeout(keyCombinationTimer)
  }
})

defineExpose({
  processMouseEvent,
  processKeyEvent
})
</script>

<style scoped>
.idle-hint {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.55);
  margin-bottom: 6px;
  letter-spacing: 0.2px;
  user-select: none;
  pointer-events: none;
}

.screencast-keys-display {
  position: absolute;
  z-index: 99999 !important;
  pointer-events: auto !important; /* 强制启用鼠标事件 */
  user-select: none;
  cursor: move;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
  /* 确保可见性 */
  display: block !important;
  visibility: visible !important;
  opacity: 1 !important;
  /* 确保有最小尺寸 */
  min-width: 120px;
  min-height: 40px;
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
  background: rgba(26, 26, 26, 0.95) !important;
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.1) !important; /* 改为白色半透明边框 */
  border-radius: 6px;
  padding: 8px 12px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.6) !important; /* 移除绿色发光效果 */
  min-width: 120px;
  /* 确保可见性 */
  display: block !important;
  visibility: visible !important;
  opacity: 1 !important;
  /* 确保可以接收鼠标事件 */
  pointer-events: auto !important;
  position: relative;
  z-index: 1;
}

.keys-column {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 6px;
}

.key-item {
  display: inline-block;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 4px;
  padding: 4px 8px;
  font-size: 13px;
  font-weight: 500;
  color: #ffffff;
  text-align: center;
  min-width: 24px;
  font-family: 'Courier New', monospace;
}

.mouse-row {
  display: flex !important;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  visibility: visible !important;
  opacity: 1 !important;
}

.mouse-icon-wrapper {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
}

.mouse-icon {
  width: 32px;
  height: 32px;
  stroke: rgba(255, 255, 255, 0.8);
  fill: none;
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
  margin-bottom: 6px;
}

.modifier-item {
  display: inline-block;
  background: rgba(255, 255, 255, 0.15);
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 4px;
  padding: 4px 10px;
  font-size: 11px;
  font-weight: 500;
  color: #ffffff;
  text-align: center;
  min-width: 40px;
}

.mouse-action {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.9);
  font-weight: 500;
}

.action-row {
  margin-top: 6px;
  padding-top: 6px;
}

.action-separator {
  height: 1px;
  background: rgba(255, 255, 255, 0.2);
  margin-bottom: 6px;
}

.action-text {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.7);
  font-style: italic;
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
  position: fixed;
  background: rgba(26, 26, 26, 0.98);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 6px;
  padding: 4px;
  z-index: 1000000;
  min-width: 160px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(10px);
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
  width: 14px;
  height: 14px;
  cursor: pointer;
  accent-color: rgba(94, 106, 210, 0.8);
  /* 移除默认的白色背景 */
  appearance: none;
  -webkit-appearance: none;
  background: rgba(255, 255, 255, 0.1);
  border: 1.5px solid rgba(255, 255, 255, 0.3);
  border-radius: 3px;
  position: relative;
  transition: all 0.2s;
}

.context-menu-checkbox input[type="checkbox"]:checked {
  background: rgba(94, 106, 210, 0.9);
  border-color: rgba(94, 106, 210, 1);
}

.context-menu-checkbox input[type="checkbox"]:checked::after {
  content: '✓';
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  color: white;
  font-size: 10px;
  font-weight: bold;
  line-height: 1;
}

.context-menu-checkbox input[type="checkbox"]:hover {
  border-color: rgba(255, 255, 255, 0.5);
  background: rgba(255, 255, 255, 0.15);
}

.context-menu-checkbox span {
  flex: 1;
}

/* 快捷键组合样式 */
.key-combination-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 6px;
  padding: 6px 8px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 4px;
}

.key-combination {
  font-size: 13px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.95);
  font-family: 'Courier New', monospace;
}

.key-combination-label {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.7);
  font-style: italic;
  margin-top: 2px;
}
</style>

