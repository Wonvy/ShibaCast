<template>
  <div
    class="region-selector-view"
    @mousedown="startSelection"
    @mousemove="updateSelection"
    @mouseup="endSelection"
    @mouseleave="endSelection"
  >
    <div v-if="selectionRect" class="selection-rect" :style="rectStyle">
      <div class="selection-info">
        <div class="selection-size">{{ selectionSize }}</div>
        <div class="selection-hint">拖动可移动，拖拽角可缩放；Enter 确认，ESC 取消</div>
        <div class="selection-actions">
          <button class="action-btn action-confirm" type="button" @click.stop="confirmSelection">
            确认
          </button>
          <button class="action-btn action-cancel" type="button" @click.stop="cancelSelection">
            取消
          </button>
        </div>
      </div>
      <div class="selection-handles">
        <div class="handle handle-nw" @mousedown.stop="startResize('nw', $event)"></div>
        <div class="handle handle-ne" @mousedown.stop="startResize('ne', $event)"></div>
        <div class="handle handle-sw" @mousedown.stop="startResize('sw', $event)"></div>
        <div class="handle handle-se" @mousedown.stop="startResize('se', $event)"></div>
      </div>
    </div>
    <div
      v-if="selectionRect"
      class="selection-drag-area"
      :style="rectStyle"
      @mousedown.stop.prevent="startMove"
    ></div>
    <div v-if="hoveredWindow" class="window-highlight" :style="windowStyle"></div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

const selectionRect = ref<Rect | null>(null)
const startPos = ref<{ x: number; y: number } | null>(null)
const isDrawing = ref(false)
const isResizing = ref(false)
const resizeHandle = ref<string | null>(null)
const resizeStart = ref<{ x: number; y: number; rect: Rect } | null>(null)
const isMoving = ref(false)
const moveStart = ref<{ x: number; y: number; rect: Rect } | null>(null)
const hoveredWindow = ref<Rect | null>(null)

const rectStyle = computed(() => {
  if (!selectionRect.value) return {}
  return {
    left: `${selectionRect.value.x}px`,
    top: `${selectionRect.value.y}px`,
    width: `${selectionRect.value.width}px`,
    height: `${selectionRect.value.height}px`,
  }
})

const windowStyle = computed(() => {
  if (!hoveredWindow.value) return {}
  return {
    left: `${hoveredWindow.value.x}px`,
    top: `${hoveredWindow.value.y}px`,
    width: `${hoveredWindow.value.width}px`,
    height: `${hoveredWindow.value.height}px`,
  }
})

const selectionSize = computed(() => {
  if (!selectionRect.value) return ''
  return `${Math.round(selectionRect.value.width)} × ${Math.round(selectionRect.value.height)}`
})

const startSelection = (e: MouseEvent) => {
  if (isResizing.value || isMoving.value) return
  // 点击空白处重新开始选择
  startPos.value = { x: e.clientX, y: e.clientY }
  isDrawing.value = true
  selectionRect.value = {
    x: e.clientX,
    y: e.clientY,
    width: 0,
    height: 0,
  }
}

const updateSelection = (e: MouseEvent) => {
  if (isResizing.value && resizeHandle.value && resizeStart.value && selectionRect.value) {
    const dx = e.clientX - resizeStart.value.x
    const dy = e.clientY - resizeStart.value.y
    let newRect = { ...resizeStart.value.rect }
    
    if (resizeHandle.value.includes('n')) {
      newRect.y += dy
      newRect.height -= dy
    }
    if (resizeHandle.value.includes('s')) {
      newRect.height += dy
    }
    if (resizeHandle.value.includes('w')) {
      newRect.x += dx
      newRect.width -= dx
    }
    if (resizeHandle.value.includes('e')) {
      newRect.width += dx
    }
    
    // clamp
    newRect.x = Math.max(0, newRect.x)
    newRect.y = Math.max(0, newRect.y)
    newRect.width = Math.max(10, newRect.width)
    newRect.height = Math.max(10, newRect.height)
    selectionRect.value = newRect
    return
  }
  
  if (isMoving.value && moveStart.value && selectionRect.value) {
    const dx = e.clientX - moveStart.value.x
    const dy = e.clientY - moveStart.value.y
    const r = moveStart.value.rect
    const maxX = Math.max(0, window.innerWidth - r.width)
    const maxY = Math.max(0, window.innerHeight - r.height)
    selectionRect.value = {
      x: Math.min(maxX, Math.max(0, r.x + dx)),
      y: Math.min(maxY, Math.max(0, r.y + dy)),
      width: r.width,
      height: r.height,
    }
    return
  }

  if (!startPos.value || !isDrawing.value) {
    detectWindow(e)
    return
  }
  
  if (!selectionRect.value) return
  
  const x = Math.min(startPos.value.x, e.clientX)
  const y = Math.min(startPos.value.y, e.clientY)
  const width = Math.abs(e.clientX - startPos.value.x)
  const height = Math.abs(e.clientY - startPos.value.y)
  
  selectionRect.value = { x, y, width, height }
}

const endSelection = (e: MouseEvent) => {
  if (isResizing.value) {
    isResizing.value = false
    resizeHandle.value = null
    resizeStart.value = null
    return
  }

  if (isMoving.value) {
    isMoving.value = false
    moveStart.value = null
    return
  }
  
  // 完成绘制：不自动确认，允许继续调整/移动
  if (isDrawing.value) {
    isDrawing.value = false
    if (selectionRect.value && selectionRect.value.width < 10 || selectionRect.value?.height < 10) {
      selectionRect.value = null
    }
  }

  startPos.value = null
}

const startMove = (e: MouseEvent) => {
  if (!selectionRect.value) return
  // 点击选框内部拖动移动
  isMoving.value = true
  moveStart.value = {
    x: e.clientX,
    y: e.clientY,
    rect: { ...selectionRect.value },
  }
}

const startResize = (handle: string, e: MouseEvent) => {
  e.stopPropagation()
  e.preventDefault()
  if (!selectionRect.value) return
  
  isResizing.value = true
  resizeHandle.value = handle
  resizeStart.value = {
    x: e.clientX,
    y: e.clientY,
    rect: { ...selectionRect.value },
  }
  
  // 添加全局鼠标事件监听
  const handleMouseMove = (e: MouseEvent) => {
    updateSelection(e)
  }
  const handleMouseUp = () => {
    isResizing.value = false
    resizeHandle.value = null
    resizeStart.value = null
    document.removeEventListener('mousemove', handleMouseMove)
    document.removeEventListener('mouseup', handleMouseUp)
  }
  document.addEventListener('mousemove', handleMouseMove)
  document.addEventListener('mouseup', handleMouseUp)
}

const detectWindow = async (e: MouseEvent) => {
  try {
    const { getWindowAtPoint } = await import('@/shared/ipc')
    const window = await getWindowAtPoint(e.clientX, e.clientY)
    if (window) {
      hoveredWindow.value = {
        x: window.rect.x,
        y: window.rect.y,
        width: window.rect.width,
        height: window.rect.height,
      }
    } else {
      hoveredWindow.value = null
    }
  } catch (err) {
    console.error('Failed to detect window:', err)
    hoveredWindow.value = null
  }
}

const confirmSelection = async () => {
  if (!selectionRect.value) return
  try {
    await invoke('region_selected', {
      rect: {
        x: Math.round(selectionRect.value.x),
        y: Math.round(selectionRect.value.y),
        width: Math.round(selectionRect.value.width),
        height: Math.round(selectionRect.value.height),
      },
    })
    await invoke('close_region_selector')
  } catch (err) {
    console.error('Failed to confirm region selection:', err)
  }
}

const cancelSelection = async () => {
  selectionRect.value = null
  isDrawing.value = false
  isResizing.value = false
  isMoving.value = false
  startPos.value = null
  resizeHandle.value = null
  resizeStart.value = null
  moveStart.value = null
  try {
    await invoke('cancel_region_selection')
    await invoke('close_region_selector')
  } catch (err) {
    console.error('Failed to cancel region selection:', err)
  }
}

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    cancelSelection()
  }
  if (e.key === 'Enter') {
    confirmSelection()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
  document.body.style.cursor = 'crosshair'
  // 确保 body 和 html 背景完全透明
  document.body.style.background = 'transparent'
  document.documentElement.style.background = 'transparent'
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
  document.body.style.cursor = ''
  document.body.style.background = ''
  document.documentElement.style.background = ''
})
</script>

<style scoped>
.region-selector-view {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  width: 100vw;
  height: 100vh;
  min-width: 100vw;
  min-height: 100vh;
  background: transparent;
  z-index: 9999;
  cursor: crosshair;
  overflow: hidden;
  margin: 0;
  padding: 0;
  border: none;
}

.selection-drag-area {
  position: absolute;
  cursor: move;
  background: transparent;
  z-index: 2;
}

.selection-rect {
  position: absolute;
  border: 2px solid #4a9eff;
  background: rgba(74, 158, 255, 0.1);
  box-shadow: 0 0 0 1px rgba(74, 158, 255, 0.3), inset 0 0 20px rgba(74, 158, 255, 0.1);
  pointer-events: none; /* 交互由 selection-drag-area 和 handles 负责 */
  z-index: 3;
}

.selection-info {
  position: absolute;
  top: -58px;
  left: 0;
  background: rgba(26, 26, 26, 0.95);
  padding: 0.5rem 0.75rem;
  border-radius: 4px;
  font-size: 0.85rem;
  color: #e0e0e0;
  white-space: nowrap;
  backdrop-filter: blur(10px);
  z-index: 3;
}

.selection-size {
  font-weight: 600;
  color: #4a9eff;
}

.selection-hint {
  font-size: 0.75rem;
  color: #a0a0a0;
  margin-top: 0.25rem;
}

.selection-actions {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.5rem;
  pointer-events: auto;
}

.action-btn {
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.06);
  color: #e0e0e0;
  border-radius: 6px;
  padding: 0.25rem 0.6rem;
  font-size: 0.75rem;
  cursor: pointer;
}

.action-btn:hover {
  background: rgba(255, 255, 255, 0.1);
}

.action-confirm {
  border-color: rgba(74, 158, 255, 0.5);
}

.action-cancel {
  border-color: rgba(244, 67, 54, 0.5);
}

.selection-handles {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  pointer-events: none;
}

.handle {
  position: absolute;
  width: 12px;
  height: 12px;
  background: #4a9eff;
  border: 2px solid rgba(26, 26, 26, 0.9);
  border-radius: 50%;
  cursor: pointer;
  pointer-events: all;
  transition: transform 0.2s;
  z-index: 3;
}

.handle:hover {
  transform: scale(1.3);
}

.handle-nw {
  top: -6px;
  left: -6px;
  cursor: nw-resize;
}

.handle-ne {
  top: -6px;
  right: -6px;
  cursor: ne-resize;
}

.handle-sw {
  bottom: -6px;
  left: -6px;
  cursor: sw-resize;
}

.handle-se {
  bottom: -6px;
  right: -6px;
  cursor: se-resize;
}

.window-highlight {
  position: absolute;
  border: 2px dashed rgba(74, 158, 255, 0.6);
  background: rgba(74, 158, 255, 0.05);
  pointer-events: none;
  animation: pulse-border 1.5s ease-in-out infinite;
  z-index: 2;
}

@keyframes pulse-border {
  0%, 100% {
    border-color: rgba(74, 158, 255, 0.6);
    box-shadow: 0 0 0 0 rgba(74, 158, 255, 0.4);
  }
  50% {
    border-color: rgba(74, 158, 255, 0.9);
    box-shadow: 0 0 0 4px rgba(74, 158, 255, 0.2);
  }
}

@keyframes pulse-border-green {
  0%, 100% {
    border-color: rgba(76, 175, 80, 0.8);
    box-shadow: 0 0 0 2px rgba(76, 175, 80, 0.3);
  }
  50% {
    border-color: rgba(76, 175, 80, 1);
    box-shadow: 0 0 0 6px rgba(76, 175, 80, 0.2);
  }
}
</style>
