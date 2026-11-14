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
    
    <!-- Screencast Keys（鼠标面板）已迁移到独立窗口 `screencast-keys`，避免 overlay click-through 导致无法交互 -->
    
    <!-- 调试信息：显示组件状态 -->
    <div v-if="false" class="debug-overlay-info" style="position: fixed; top: 10px; right: 10px; background: rgba(0,0,0,0.8); color: #00ff00; padding: 10px; font-family: monospace; font-size: 12px; z-index: 100000; border: 1px solid #00ff00;">
      <div>showScreencastKeys: {{ showScreencastKeys }}</div>
    </div>
    
    <CameraFrame v-if="cameraEnabled" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import KeyDisplay from '../components/KeyDisplay.vue'
import CameraFrame from '../components/CameraFrame.vue'
import * as ipc from '@/shared/ipc'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useSettingsStore } from '@/shared/stores/settings'
import type { KeyDisplayStyle } from '@/shared/types'

const settingsStore = useSettingsStore()
const cameraEnabled = ref(false)
const isAdjustmentMode = ref(false)

const canDrag = computed(() => !settingsStore.overlayLocked)

const showScreencastKeys = computed(() => settingsStore.showScreencastKeys ?? true)

// Screencast Keys（鼠标面板）已迁移到独立窗口，不在 overlay 内处理鼠标 DOM 事件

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

onMounted(() => {
  console.log('[OverlayView] Component mounted')
  // Screencast Keys（鼠标面板）已迁移到独立窗口，不在 overlay 内处理鼠标 DOM 事件
  
  ;(async () => {
    // 监听键盘事件
    // overlay 内不处理 key/mouse（鼠标面板已迁移）；KeyDisplay 自行监听 key-event
    unlistenKey = await ipc.onKeyEvent((_event) => {})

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
  
  // showScreencastKeys 由 settings store 控制独立窗口显示/隐藏；overlay 内无需处理
})

onUnmounted(() => {
  try { unlistenKey?.() } catch (_) {}
  try { unlistenStyle?.() } catch (_) {}
  try { unlistenAdjustment?.() } catch (_) {}
  handleDragEnd()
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
  background-color: rgba(var(--accent-rgb), 0.15); /* 调整模式专属背景色 */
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
  background: rgba(var(--accent-rgb), 0.05);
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

