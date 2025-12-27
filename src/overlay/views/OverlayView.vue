<template>
  <div 
    class="overlay-view"
    :class="{ 'adjustment-active': isAdjustmentMode }"
  >
    <!-- 调整模式下的拖拽层：用于手动拖拽移动窗口（留出边缘用于调整大小） -->
    <div
      v-if="isAdjustmentMode"
      class="drag-layer"
      @pointerdown.stop.prevent="handleDragStart"
      @pointermove.stop.prevent="handleDragMove"
      @pointerup.stop.prevent="handleDragEnd"
      @pointercancel.stop.prevent="handleDragEnd"
    ></div>

    <!-- 调整模式下的背景指示 -->
    <div v-if="isAdjustmentMode" class="adjustment-overlay">
      <div class="adjustment-label">
        <SparklesIcon class="icon-sm" />
        <span>布局调整模式：拖拽移动，边缘可拉伸缩放</span>
        <span class="pos-text">pos=({{ currentPos.x }}, {{ currentPos.y }})</span>
        <span class="pos-text" v-if="debug.dragging">dragging</span>
        <span class="pos-text" v-if="debug.req">req=({{ debug.req.x }}, {{ debug.req.y }})</span>
        <span class="pos-text error-text" v-if="debug.err">err={{ debug.err }}</span>
      </div>
    </div>

    <div 
      class="key-center"
      :class="{ 'draggable': canDrag || isAdjustmentMode, 'locked': !canDrag && !isAdjustmentMode }"
    >
      <KeyDisplay />
    </div>
    <CameraFrame v-if="cameraEnabled" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import KeyDisplay from '../components/KeyDisplay.vue'
import CameraFrame from '../components/CameraFrame.vue'
import * as ipc from '@/shared/ipc'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useSettingsStore } from '@/shared/stores/settings'
import { SparklesIcon } from '@heroicons/vue/24/outline'
import type { KeyDisplayStyle } from '@/shared/types'

const settingsStore = useSettingsStore()
const cameraEnabled = ref(false)
const isAdjustmentMode = ref(false)

const canDrag = computed(() => !settingsStore.overlayLocked)

const isManualDragging = ref(false)
let dragStartScreenX = 0
let dragStartScreenY = 0
let dragStartWinX = 0
let dragStartWinY = 0
let rafPending = false
let latestScreenX = 0
let latestScreenY = 0
const currentPos = ref({ x: 0, y: 0 })
let posPollTimer: number | null = null
const debug = ref<{ dragging: boolean; req: null | { x: number; y: number }; err: string }>({
  dragging: false,
  req: null,
  err: '',
})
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
  debug.value.req = { x: Math.round(targetX), y: Math.round(targetY) }
  debug.value.err = ''
  ipc.overlaySetPosition(targetX, targetY).catch((e) => {
    const msg = typeof e === 'string' ? e : (e?.message || JSON.stringify(e))
    debug.value.err = msg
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
  debug.value.dragging = false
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
    currentPos.value = { x: pos.x, y: pos.y }
    dragStartScreenX = e.screenX
    dragStartScreenY = e.screenY
    latestScreenX = e.screenX
    latestScreenY = e.screenY
    isManualDragging.value = true
    debug.value.dragging = true
    debug.value.err = ''
  } catch (err) {
    console.error('Manual drag start failed:', err)
    debug.value.err = (err as any)?.message || String(err)
  }
}

onMounted(() => {
  ;(async () => {
    // 监听键盘事件
    unlistenKey = await ipc.onKeyEvent((_event) => {
      // 事件由 KeyDisplay 组件处理
    })

    // 监听风格变化事件
    unlistenStyle = await listen<{ style: KeyDisplayStyle }>('style-changed', (event) => {
      settingsStore.setKeyDisplayStyle(event.payload.style)
    })

    // 监听调整模式变化
    unlistenAdjustment = await listen<{ active: boolean }>('adjustment-mode-changed', async (event) => {
      const active = event.payload.active
      isAdjustmentMode.value = active
      // 关键：由“调整模式”事件直接驱动窗口锁定/穿透，避免 overlay 自身 store 与主窗口不同步导致一直 locked
      const locked = !active
      settingsStore.setOverlayLocked(locked)
      try {
        await ipc.overlaySetLocked(locked)
      } catch (e) {
        console.error('Failed to set overlay locked from adjustment-mode-changed:', e)
      }
    })

    // 调整模式下轮询窗口位置，便于确认是否真的在移动
    const w = getCurrentWindow()
    posPollTimer = window.setInterval(async () => {
      if (!isAdjustmentMode.value) return
      try {
        const pos = await w.outerPosition()
        currentPos.value = { x: pos.x, y: pos.y }
      } catch (_) {}
    }, 120)
  })().catch((e) => console.error('OverlayView init failed:', e))
})

onUnmounted(() => {
  try { unlistenKey?.() } catch (_) {}
  try { unlistenStyle?.() } catch (_) {}
  try { unlistenAdjustment?.() } catch (_) {}
  handleDragEnd()
  if (posPollTimer) window.clearInterval(posPollTimer)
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
  background: rgba(94, 106, 210, 0.05);
  border: 2px dashed var(--accent);
}

.drag-layer {
  position: absolute;
  /* 留出边缘给系统 resize hit-test（无边框窗口缩放依赖边缘区域） */
  inset: 14px;
  z-index: 9998;
  pointer-events: auto;
  cursor: move;
  background: rgba(0, 0, 0, 0.01); /* 极低不透明度确保能捕捉点击，解决透明窗口点击穿透问题 */
}

.adjustment-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none; /* 让位给上面的 drag-layer */
  z-index: 9999;
}

.adjustment-label {
  background: var(--accent);
  color: white;
  padding: 0.4rem 0.8rem;
  border-radius: 20px;
  font-size: 0.75rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  pointer-events: none;
}

.pos-text {
  opacity: 0.85;
  font-variant-numeric: tabular-nums;
}

.error-text {
  opacity: 1;
  background: rgba(0, 0, 0, 0.25);
  border: 1px solid rgba(255, 255, 255, 0.25);
  padding: 0.1rem 0.35rem;
  border-radius: 6px;
  max-width: 48vw;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.key-center {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none; /* 按键显示不应该拦截点击，除非是调整模式 */
}

.key-center.draggable {
  pointer-events: auto; /* 只有在可拖拽时才接收点击 */
  cursor: move;
}

/* 调整模式下的轮廓线 */
.overlay-view.adjustment-active::before {
  content: "";
  position: absolute;
  inset: 0;
  border: 3px dashed var(--accent);
  pointer-events: none;
  z-index: 9999;
  box-sizing: border-box;
}

.overlay-view.adjustment-active::after {
  content: "";
  position: absolute;
  inset: 0;
  background: rgba(94, 106, 210, 0.1);
  pointer-events: none;
}

.key-center.draggable {
  cursor: move;
}

/* 动画 */
.icon-sm { width: 14px; height: 14px; }
</style>

