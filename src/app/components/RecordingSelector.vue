<template>
  <div v-if="isSelecting" class="recording-selector-overlay" @mousedown="startSelection" @mousemove="updateSelection" @mouseup="endSelection" @mouseleave="endSelection">
      <div v-if="selectionRect" class="selection-rect" :style="rectStyle">
      <div class="selection-info">
        <div class="selection-size">{{ selectionSize }}</div>
        <div class="selection-hint">按 ESC 取消，拖动边框调整大小，拖动中心移动位置，点击录制按钮开始</div>
      </div>
      <div class="selection-handles">
        <div class="handle handle-nw" @mousedown.stop="startResize('nw', $event)"></div>
        <div class="handle handle-ne" @mousedown.stop="startResize('ne', $event)"></div>
        <div class="handle handle-sw" @mousedown.stop="startResize('sw', $event)"></div>
        <div class="handle handle-se" @mousedown.stop="startResize('se', $event)"></div>
      </div>
      <div class="selection-drag-area" @mousedown.stop="startDrag($event)"></div>
    </div>
    <div v-if="hoveredWindow" class="window-highlight" :style="windowStyle"></div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

const props = defineProps<{
  isSelecting: boolean
}>()

const emit = defineEmits<{
  select: [rect: Rect]
  cancel: []
}>()

const selectionRect = ref<Rect | null>(null)
const startPos = ref<{ x: number; y: number } | null>(null)
const isResizing = ref(false)
const isDragging = ref(false)
const resizeHandle = ref<string | null>(null)
const resizeStart = ref<{ x: number; y: number; rect: Rect } | null>(null)
const dragStart = ref<{ x: number; y: number; rect: Rect } | null>(null)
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
  if (isResizing.value || isDragging.value) return
  // 如果已经有选择区域，不重新创建
  if (selectionRect.value && selectionRect.value.width > 0 && selectionRect.value.height > 0) {
    return
  }
  startPos.value = { x: e.clientX, y: e.clientY }
  selectionRect.value = {
    x: e.clientX,
    y: e.clientY,
    width: 0,
    height: 0,
  }
}

const startDrag = (e: MouseEvent) => {
  if (!selectionRect.value || isResizing.value) return
  e.stopPropagation()
  e.preventDefault()
  isDragging.value = true
  dragStart.value = {
    x: e.clientX,
    y: e.clientY,
    rect: { ...selectionRect.value },
  }
  
  // 添加全局鼠标事件监听
  const handleMouseMove = (e: MouseEvent) => {
    if (!isDragging.value || !dragStart.value || !selectionRect.value) return
    const dx = e.clientX - dragStart.value.x
    const dy = e.clientY - dragStart.value.y
    
    selectionRect.value = {
      ...dragStart.value.rect,
      x: dragStart.value.rect.x + dx,
      y: dragStart.value.rect.y + dy,
    }
    
    // 实时更新选择
    emit('select', selectionRect.value)
  }
  
  const handleMouseUp = () => {
    isDragging.value = false
    dragStart.value = null
    document.removeEventListener('mousemove', handleMouseMove)
    document.removeEventListener('mouseup', handleMouseUp)
  }
  
  document.addEventListener('mousemove', handleMouseMove)
  document.addEventListener('mouseup', handleMouseUp)
}

const updateSelection = (e: MouseEvent) => {
  if (isDragging.value) {
    // 拖动逻辑在 startDrag 中处理
    return
  }
  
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
    
    if (newRect.width > 10 && newRect.height > 10 && newRect.x >= 0 && newRect.y >= 0) {
      selectionRect.value = newRect
      // 实时更新选择
      emit('select', selectionRect.value)
    }
    return
  }
  
  if (!startPos.value) {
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
    if (selectionRect.value) {
      emit('select', selectionRect.value)
    }
    return
  }
  
  if (isDragging.value) {
    isDragging.value = false
    dragStart.value = null
    if (selectionRect.value) {
      emit('select', selectionRect.value)
    }
    return
  }
  
  if (selectionRect.value && selectionRect.value.width > 10 && selectionRect.value.height > 10) {
    // 选择完成后自动确认
    emit('select', selectionRect.value)
  } else if (!isDragging.value && !isResizing.value) {
    // 只有在不是拖动或调整大小时才清除
    selectionRect.value = null
  }
  
  startPos.value = null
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
    if (selectionRect.value) {
      emit('select', selectionRect.value)
    }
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

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && props.isSelecting) {
    emit('cancel')
    selectionRect.value = null
    startPos.value = null
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
  if (props.isSelecting) {
    document.body.style.cursor = 'crosshair'
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
  document.body.style.cursor = ''
})
</script>

<style scoped>
.recording-selector-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.3);
  z-index: 9999;
  cursor: crosshair;
}

.selection-rect {
  position: absolute;
  border: 3px solid #4caf50; /* 绿色边框，类似 OCam */
  background: rgba(76, 175, 80, 0.1); /* 绿色半透明背景 */
  box-shadow: 0 0 0 2px rgba(76, 175, 80, 0.3), inset 0 0 20px rgba(76, 175, 80, 0.1);
  pointer-events: none;
  animation: pulse-border-green 1.5s ease-in-out infinite;
}

.selection-info {
  position: absolute;
  top: -30px;
  left: 0;
  background: rgba(26, 26, 26, 0.95);
  padding: 0.5rem 0.75rem;
  border-radius: 4px;
  font-size: 0.85rem;
  color: var(--text-primary);
  white-space: nowrap;
  backdrop-filter: blur(10px);
}

.selection-size {
  font-weight: 600;
  color: #4caf50; /* 绿色文字 */
}

.selection-hint {
  font-size: 0.75rem;
  color: var(--text-secondary);
  margin-top: 0.25rem;
}

.selection-handles {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
}

.selection-drag-area {
  position: absolute;
  top: 30px; /* 避开信息栏 */
  left: 0;
  right: 0;
  bottom: 0;
  cursor: move;
  pointer-events: all;
}

.handle {
  position: absolute;
  width: 12px;
  height: 12px;
  background: #4caf50; /* 绿色调整手柄 */
  border: 2px solid rgba(26, 26, 26, 0.9);
  border-radius: 50%;
  cursor: pointer;
  pointer-events: all;
  transition: transform 0.2s;
  box-shadow: 0 0 4px rgba(76, 175, 80, 0.5);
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
  border: 3px solid #4caf50; /* 绿色边框 */
  background: rgba(76, 175, 80, 0.1); /* 绿色半透明背景 */
  pointer-events: none;
  animation: pulse-border-green 1.5s ease-in-out infinite;
  box-shadow: 0 0 0 2px rgba(76, 175, 80, 0.3);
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
