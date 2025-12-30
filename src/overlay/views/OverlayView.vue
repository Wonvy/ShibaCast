<template>
  <div 
    class="overlay-view"
    :class="{ 'adjustment-active': isAdjustmentMode }"
  >
    <!-- 调整模式视觉图层：仅在开启时存在，包含边框和底色 -->
    <div v-if="isAdjustmentMode" class="adjustment-ui-container">
      <div class="adjustment-border-outer"></div>
      <div class="adjustment-border-inner"></div>
    </div>

    <!-- 调整模式下的拖拽层：用于手动拖拽移动窗口 -->
    <div
      v-if="isAdjustmentMode"
      class="drag-layer"
      @pointerdown.stop.prevent="handleDragStart"
      @pointermove.stop.prevent="handleDragMove"
      @pointerup.stop.prevent="handleDragEnd"
      @pointercancel.stop.prevent="handleDragEnd"
    ></div>

    <div 
      class="key-center"
      :class="{ 'draggable': canDrag || isAdjustmentMode, 'locked': !canDrag && !isAdjustmentMode }"
    >
      <KeyDisplay />
    </div>
    
    <!-- Screencast Keys 显示（鼠标操作提示） -->
    <ScreencastKeysDisplay
      ref="screencastKeysRef"
      :enabled="showScreencastKeys"
      :position="screencastKeysPosition"
      @position-change="onScreencastKeysPositionChange"
    />
    
    <!-- 调试信息：显示组件状态 -->
    <div v-if="false" class="debug-overlay-info" style="position: fixed; top: 10px; right: 10px; background: rgba(0,0,0,0.8); color: #00ff00; padding: 10px; font-family: monospace; font-size: 12px; z-index: 100000; border: 1px solid #00ff00;">
      <div>showScreencastKeys: {{ showScreencastKeys }}</div>
      <div>screencastKeysPosition: {{ JSON.stringify(screencastKeysPosition) }}</div>
      <div>screencastKeysRef: {{ screencastKeysRef ? 'ready' : 'null' }}</div>
    </div>
    
    <CameraFrame v-if="cameraEnabled" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import KeyDisplay from '../components/KeyDisplay.vue'
import CameraFrame from '../components/CameraFrame.vue'
import ScreencastKeysDisplay from '@/app/components/ScreencastKeysDisplay.vue'
import * as ipc from '@/shared/ipc'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useSettingsStore } from '@/shared/stores/settings'
import type { KeyDisplayStyle } from '@/shared/types'

const settingsStore = useSettingsStore()
const cameraEnabled = ref(false)
const isAdjustmentMode = ref(false)

const canDrag = computed(() => !settingsStore.overlayLocked)

// Screencast Keys 显示
const screencastKeysRef = ref<InstanceType<typeof ScreencastKeysDisplay> | null>(null)
const showScreencastKeys = computed(() => settingsStore.showScreencastKeys ?? true)
const screencastKeysPosition = ref({ x: 20, y: 20 })

// 加载保存的位置
const loadScreencastKeysPosition = () => {
  const saved = localStorage.getItem('screencast_keys_position')
  if (saved) {
    try {
      screencastKeysPosition.value = JSON.parse(saved)
    } catch (e) {
      console.warn('Failed to load screencast keys position:', e)
    }
  }
}

const onScreencastKeysPositionChange = (position: { x: number; y: number }) => {
  screencastKeysPosition.value = position
  localStorage.setItem('screencast_keys_position', JSON.stringify(position))
}

// 处理鼠标事件（转换为 ScreencastKeysDisplay 需要的格式）
const handleGlobalMouseEvent = (event: MouseEvent | WheelEvent) => {
  console.log('[OverlayView] handleGlobalMouseEvent called')
  console.log('[OverlayView] showScreencastKeys:', showScreencastKeys.value)
  console.log('[OverlayView] screencastKeysRef:', screencastKeysRef.value)
  
  if (!showScreencastKeys.value) {
    console.warn('[OverlayView] Screencast Keys is disabled')
    return
  }
  
  if (!screencastKeysRef.value) {
    console.warn('[OverlayView] Screencast Keys ref is not ready')
    return
  }
  
  let eventType = ''
  let delta: number | undefined = undefined
  
  if (event instanceof WheelEvent) {
    eventType = event.deltaX !== 0 ? 'wheel_horizontal' : 'wheel'
    delta = event.deltaY !== 0 ? event.deltaY : event.deltaX
    console.log('Wheel event captured:', eventType, delta)
  } else if (event.type === 'mousedown') {
    if (event.button === 0) {
      eventType = 'click'
    } else if (event.button === 2) {
      eventType = 'right_click'
    } else if (event.button === 1) {
      eventType = 'middle_click'
    } else if (event.button === 3) {
      eventType = 'x_button1_click'
    } else if (event.button === 4) {
      eventType = 'x_button2_click'
    }
    console.log('Mouse down event captured:', eventType, event.button)
  } else if (event.type === 'dblclick') {
    eventType = 'double_click'
    console.log('Double click event captured')
  }
  
  if (eventType) {
    const mouseEvent = {
      event_type: eventType,
      x: (event as MouseEvent).clientX || 0,
      y: (event as MouseEvent).clientY || 0,
      timestamp: Date.now(),
      delta: delta
    }
    console.log('Processing mouse event:', mouseEvent)
    screencastKeysRef.value?.processMouseEvent(mouseEvent)
  }
}

const isManualDragging = ref(false)
let dragStartScreenX = 0
let dragStartScreenY = 0
let dragStartWinX = 0
let dragStartWinY = 0
let rafPending = false
let latestScreenX = 0
let latestScreenY = 0
let unlistenKey: null | (() => void) = null
let unlistenStyle: null | (() => void) = null
let unlistenAdjustment: null | (() => void) = null

const applyMove = () => {
  rafPending = false
  if (!isManualDragging.value) return
  const dx = latestScreenX - dragStartScreenX
  const dy = latestScreenY - dragStartScreenY
  // 通过后端命令移动窗口（对透明/无边框窗口更稳定）
  const targetX = dragStartWinX + dx
  const targetY = dragStartWinY + dy
  ipc.overlaySetPosition(targetX, targetY).catch((e) => {
    console.error('overlaySetPosition failed:', e)
  })
}

const handleDragMove = (e: PointerEvent) => {
  if (!isManualDragging.value) return
  latestScreenX = e.screenX
  latestScreenY = e.screenY
  if (!rafPending) {
    rafPending = true
    requestAnimationFrame(applyMove)
  }
}

const handleDragEnd = (e?: PointerEvent) => {
  if (!isManualDragging.value) return
  try {
    if (e?.currentTarget && 'releasePointerCapture' in (e.currentTarget as any)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(e.currentTarget as any).releasePointerCapture(e.pointerId)
    }
  } catch (_) {}
  isManualDragging.value = false
}

const handleDragStart = async (e: PointerEvent) => {
  if (e.button !== 0) return
  if (!isAdjustmentMode.value) return
  try {
    // 让 pointermove 在鼠标移出窗口后仍然继续派发
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(e.currentTarget as any)?.setPointerCapture?.(e.pointerId)
    const w = getCurrentWindow()
    // 注意：Tauri v2 对 window.set_focus/start_dragging 有权限要求，默认会被拒绝；
    // 拖拽移动这里不依赖 setFocus，只通过后端 overlay_set_position 更新位置。
    const pos = await w.outerPosition()
    dragStartWinX = pos.x
    dragStartWinY = pos.y
    dragStartScreenX = e.screenX
    dragStartScreenY = e.screenY
    latestScreenX = e.screenX
    latestScreenY = e.screenY
    isManualDragging.value = true
  } catch (err) {
    console.error('Manual drag start failed:', err)
  }
}

// 全局鼠标事件处理器（需要在组件外部定义以便在 onUnmounted 中移除）
let globalMouseDownHandler: ((e: MouseEvent) => void) | null = null
let globalDoubleClickHandler: ((e: MouseEvent) => void) | null = null
let globalWheelHandler: ((e: WheelEvent) => void) | null = null
let globalContextMenuHandler: ((e: MouseEvent) => void) | null = null

onMounted(() => {
  console.log('[OverlayView] Component mounted')
  
  // 加载 Screencast Keys 位置
  loadScreencastKeysPosition()
  console.log('[OverlayView] Screencast Keys position loaded:', screencastKeysPosition.value)
  
  // 延迟检查 ref 状态
  setTimeout(() => {
    console.log('[OverlayView] Delayed check - screencastKeysRef:', screencastKeysRef.value)
    console.log('[OverlayView] Delayed check - showScreencastKeys:', showScreencastKeys.value)
    if (screencastKeysRef.value) {
      const rect = screencastKeysRef.value.$el?.getBoundingClientRect()
      console.log('[OverlayView] ScreencastKeysDisplay element bounds:', rect)
    }
  }, 500)
  
  // 监听全局鼠标事件（用于 Screencast Keys 显示）
  // 注意：由于 overlay 窗口是穿透的，我们需要在 document 上监听
  globalMouseDownHandler = (e: MouseEvent) => {
    console.log('[OverlayView] Global mousedown event captured')
    handleGlobalMouseEvent(e)
  }
  globalDoubleClickHandler = (e: MouseEvent) => {
    console.log('[OverlayView] Global dblclick event captured')
    handleGlobalMouseEvent(e)
  }
  globalWheelHandler = (e: WheelEvent) => {
    console.log('[OverlayView] Global wheel event captured')
    handleGlobalMouseEvent(e)
  }
  
  // 使用 capture 模式确保能捕获到事件（即使窗口是穿透的）
  // 注意：由于 overlay 窗口是穿透的，我们尝试在 window 和 document 上都监听
  window.addEventListener('mousedown', globalMouseDownHandler, true)
  window.addEventListener('dblclick', globalDoubleClickHandler, true)
  window.addEventListener('wheel', globalWheelHandler, true)
  document.addEventListener('mousedown', globalMouseDownHandler, true)
  document.addEventListener('dblclick', globalDoubleClickHandler, true)
  document.addEventListener('wheel', globalWheelHandler, true)
  
  console.log('[OverlayView] Mouse event listeners attached')
  
  // 监听右键菜单（需要特殊处理）
  globalContextMenuHandler = (e: MouseEvent) => {
    console.log('[OverlayView] Context menu event captured')
    if (showScreencastKeys.value && screencastKeysRef.value) {
      const mouseEvent = {
        event_type: 'right_click',
        x: e.clientX,
        y: e.clientY,
        timestamp: Date.now()
      }
      console.log('[OverlayView] Processing context menu as right_click:', mouseEvent)
      screencastKeysRef.value?.processMouseEvent(mouseEvent)
    }
  }
  window.addEventListener('contextmenu', globalContextMenuHandler, true)
  document.addEventListener('contextmenu', globalContextMenuHandler, true)
  
  console.log('[OverlayView] Screencast Keys 监听器已设置，showScreencastKeys:', showScreencastKeys.value)
  
  ;(async () => {
    // 监听键盘事件
    unlistenKey = await ipc.onKeyEvent((_event) => {
      // 事件由 KeyDisplay 组件处理
    })

    // 监听鼠标事件（用于 Screencast Keys 显示）
    const unlistenMouse = await ipc.onMouseEvent((event) => {
      console.log('[OverlayView] Mouse event received from backend:', event)
      if (showScreencastKeys.value && screencastKeysRef.value) {
        // 后端已经使用 snake_case 格式（double_click, right_click 等）
        // 直接使用即可，processMouseEvent 会处理这些格式
        const mouseEvent = {
          event_type: event.event_type, // 已经是 snake_case 格式
          x: event.x,
          y: event.y,
          timestamp: event.timestamp,
          button: event.button ? (typeof event.button === 'string' ? event.button : event.button.toLowerCase()) : undefined,
          delta: event.delta
        }
        console.log('[OverlayView] Processed mouse event:', mouseEvent)
        screencastKeysRef.value?.processMouseEvent(mouseEvent)
      }
    })
    
    // 保存取消监听函数
    onUnmounted(() => {
      if (unlistenMouse) {
        try {
          unlistenMouse()
        } catch (_) {}
      }
    })

    // 监听风格变化事件
    unlistenStyle = await listen<{ style: KeyDisplayStyle }>('style-changed', (event) => {
      settingsStore.setKeyDisplayStyle(event.payload.style)
    })
    
    // 监听 Screencast Keys 设置变化
    await listen<{ enabled: boolean }>('screencast-keys-changed', (event) => {
      console.log('Overlay: Screencast Keys 设置已更新:', event.payload.enabled)
    })

    // 监听调整模式变化
    unlistenAdjustment = await listen<{ active: boolean }>('adjustment-mode-changed', async (event) => {
      const active = event.payload.active
      isAdjustmentMode.value = active
      // 关键：由"调整模式"事件直接驱动窗口锁定/穿透，避免 overlay 自身 store 与主窗口不同步导致一直 locked
      const locked = !active
      settingsStore.setOverlayLocked(locked)
      try {
        await ipc.overlaySetLocked(locked)
      } catch (e) {
        console.error('Failed to set overlay locked from adjustment-mode-changed:', e)
      }
    })
  })().catch((e) => console.error('OverlayView init failed:', e))
  
  // 监听 showScreencastKeys 变化
  watch(showScreencastKeys, (enabled) => {
    console.log('[OverlayView] showScreencastKeys changed:', enabled)
    setTimeout(() => {
      if (enabled && screencastKeysRef.value) {
        const el = screencastKeysRef.value.$el
        if (el) {
          const rect = el.getBoundingClientRect()
          const style = window.getComputedStyle(el)
          console.log('[OverlayView] ScreencastKeysDisplay element after enable:')
          console.log('  - bounds:', rect)
          console.log('  - display:', style.display)
          console.log('  - visibility:', style.visibility)
          console.log('  - opacity:', style.opacity)
          console.log('  - z-index:', style.zIndex)
        }
      }
    }, 100)
  }, { immediate: true })
})

onUnmounted(() => {
  try { unlistenKey?.() } catch (_) {}
  try { unlistenStyle?.() } catch (_) {}
  try { unlistenAdjustment?.() } catch (_) {}
  handleDragEnd()
  
  // 移除全局鼠标事件监听器
  if (globalMouseDownHandler) {
    window.removeEventListener('mousedown', globalMouseDownHandler, true)
    document.removeEventListener('mousedown', globalMouseDownHandler, true)
  }
  if (globalDoubleClickHandler) {
    window.removeEventListener('dblclick', globalDoubleClickHandler, true)
    document.removeEventListener('dblclick', globalDoubleClickHandler, true)
  }
  if (globalWheelHandler) {
    window.removeEventListener('wheel', globalWheelHandler, true)
    document.removeEventListener('wheel', globalWheelHandler, true)
  }
  if (globalContextMenuHandler) {
    window.removeEventListener('contextmenu', globalContextMenuHandler, true)
    document.removeEventListener('contextmenu', globalContextMenuHandler, true)
  }
})
</script>

<style>
/* 全局样式，不使用 scoped 确保作用于 body */
body {
  background-color: transparent !important;
  margin: 0;
  padding: 0;
  overflow: hidden;
}
</style>

<style scoped>
.overlay-view {
  width: 100vw;
  height: 100vh;
  position: relative;
  pointer-events: none; /* 默认穿透 */
  background-color: transparent;
  transition: border 0.3s ease;
}

/* 调整模式样式 */
.overlay-view.adjustment-active {
  pointer-events: auto; /* 调整模式下接收点击 */
}

.adjustment-ui-container {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-color: rgba(94, 106, 210, 0.15); /* 调整模式专属背景色 */
  z-index: 0;
}

.adjustment-border-outer {
  position: absolute;
  inset: 0;
  border: 4px solid #5e6ad2;
  z-index: 9999;
  box-sizing: border-box;
}

.adjustment-border-inner {
  position: absolute;
  inset: 4px;
  border: 2px dashed rgba(255, 255, 255, 0.5);
  z-index: 9999;
}

.drag-layer {
  position: absolute;
  /* 留出边缘给系统 resize hit-test */
  inset: 14px;
  z-index: 9998;
  pointer-events: auto;
  cursor: move;
  background: rgba(94, 106, 210, 0.05);
  display: flex;
  align-items: center;
  justify-content: center;
}

.key-center {
  position: absolute;
  left: 50%;
  bottom: 40px; /* 距离底部 40px */
  transform: translateX(-50%); /* 只水平居中，不垂直居中 */
  pointer-events: none;
  z-index: 10;
  display: flex;
  justify-content: center;
  align-items: flex-end;
}

.key-center.draggable {
  pointer-events: auto;
  cursor: move;
}

.key-center.draggable {
  cursor: move;
}

/* Screencast Keys 显示位置 */
.screencast-keys-display {
  position: absolute !important;
  z-index: 99999 !important; /* 确保在最上层 */
  pointer-events: auto !important;
  /* 确保可见性 */
  display: block !important;
  visibility: visible !important;
  opacity: 1 !important;
}
</style>

