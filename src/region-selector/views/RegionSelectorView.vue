<template>
  <div
    class="region-selector-view"
    style="pointer-events: none;"
  >
    <!-- 区域模式：添加透明覆盖层用于捕获鼠标事件创建新区域 -->
    <div
      v-if="!isFullscreenMode"
      class="region-selection-overlay"
      @mousedown="startSelection"
      @mousemove="updateSelection"
      @mouseup="endSelection"
      @mouseleave="endSelection"
      style="pointer-events: auto;"
    ></div>
    <!-- 全屏模式：只在锚点区域响应鼠标事件 -->
    <div
      v-if="isFullscreenMode"
      class="region-selection-overlay"
      @mousemove="updateSelection"
      style="pointer-events: none;"
    ></div>
    <!-- 放大镜效果 -->
    <div 
      v-if="showMagnifier" 
      class="magnifier"
      :style="magnifierStyle"
    >
      <canvas ref="magnifierCanvas" class="magnifier-canvas"></canvas>
      <div class="magnifier-crosshair"></div>
    </div>
    
    <div v-if="selectionRect" class="selection-rect" :style="rectStyle">
      <!-- 移除信息栏，避免拖拽时显示浅灰色横条 -->
      <!-- <div class="selection-info" v-if="!isResizing && !isMoving">
        <div class="selection-size">{{ selectionSize }}</div>
        <div class="selection-hint">拖动可移动，拖拽角可缩放；点击录制按钮开始录制，ESC 取消</div>
      </div> -->
      <!-- 中间的移动图标 -->
      <div 
        class="move-icon"
        @mousedown.stop.prevent="startMove"
        @mouseenter="handleMouseEnterInteractive"
        @mouseleave="handleMouseLeaveInteractive"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 2V6M12 18V22M2 12H6M18 12H22" stroke="#4caf50" stroke-width="2" stroke-linecap="round"/>
          <path d="M12 2L10 4L12 6L14 4L12 2Z" fill="#4caf50"/>
          <path d="M12 18L10 20L12 22L14 20L12 18Z" fill="#4caf50"/>
          <path d="M2 12L4 10L6 12L4 14L2 12Z" fill="#4caf50"/>
          <path d="M18 12L20 10L22 12L20 14L18 12Z" fill="#4caf50"/>
        </svg>
      </div>
      <div class="selection-handles">
        <!-- 全屏模式：显示8个锚点（四个角 + 上下左右），锚点在边框内 -->
        <template v-if="isFullscreenMode">
          <div 
            class="handle handle-nw" 
            @mousedown.stop="startResize('nw', $event)"
            @mouseenter="handleMouseEnterInteractive"
            @mouseleave="handleMouseLeaveInteractive"
          ></div>
          <div 
            class="handle handle-ne" 
            @mousedown.stop="startResize('ne', $event)"
            @mouseenter="handleMouseEnterInteractive"
            @mouseleave="handleMouseLeaveInteractive"
          ></div>
          <div 
            class="handle handle-sw" 
            @mousedown.stop="startResize('sw', $event)"
            @mouseenter="handleMouseEnterInteractive"
            @mouseleave="handleMouseLeaveInteractive"
          ></div>
          <div 
            class="handle handle-se" 
            @mousedown.stop="startResize('se', $event)"
            @mouseenter="handleMouseEnterInteractive"
            @mouseleave="handleMouseLeaveInteractive"
          ></div>
          <div 
            class="handle handle-n" 
            @mousedown.stop="startResize('n', $event)"
            @mouseenter="handleMouseEnterInteractive"
            @mouseleave="handleMouseLeaveInteractive"
          ></div>
          <div 
            class="handle handle-s" 
            @mousedown.stop="startResize('s', $event)"
            @mouseenter="handleMouseEnterInteractive"
            @mouseleave="handleMouseLeaveInteractive"
          ></div>
          <div 
            class="handle handle-w" 
            @mousedown.stop="startResize('w', $event)"
            @mouseenter="handleMouseEnterInteractive"
            @mouseleave="handleMouseLeaveInteractive"
          ></div>
          <div 
            class="handle handle-e" 
            @mousedown.stop="startResize('e', $event)"
            @mouseenter="handleMouseEnterInteractive"
            @mouseleave="handleMouseLeaveInteractive"
          ></div>
        </template>
        <!-- 区域模式：不显示锚点，只能通过拖拽边框调整大小 -->
      </div>
    </div>
    <!-- 区域模式：可以通过拖拽边框调整大小 -->
    <template v-if="!isFullscreenMode && selectionRect">
      <div
        class="selection-resize-border selection-resize-n"
        :style="{ left: `${selectionRect.x}px`, top: `${selectionRect.y - 3}px`, width: `${selectionRect.width}px`, height: '6px' }"
        @mousedown.stop="startResize('n', $event)"
        @mouseenter="handleMouseEnterInteractive"
        @mouseleave="handleMouseLeaveInteractive"
      ></div>
      <div
        class="selection-resize-border selection-resize-s"
        :style="{ left: `${selectionRect.x}px`, top: `${selectionRect.y + selectionRect.height - 3}px`, width: `${selectionRect.width}px`, height: '6px' }"
        @mousedown.stop="startResize('s', $event)"
        @mouseenter="handleMouseEnterInteractive"
        @mouseleave="handleMouseLeaveInteractive"
      ></div>
      <div
        class="selection-resize-border selection-resize-w"
        :style="{ left: `${selectionRect.x - 3}px`, top: `${selectionRect.y}px`, width: '6px', height: `${selectionRect.height}px` }"
        @mousedown.stop="startResize('w', $event)"
        @mouseenter="handleMouseEnterInteractive"
        @mouseleave="handleMouseLeaveInteractive"
      ></div>
      <div
        class="selection-resize-border selection-resize-e"
        :style="{ left: `${selectionRect.x + selectionRect.width - 3}px`, top: `${selectionRect.y}px`, width: '6px', height: `${selectionRect.height}px` }"
        @mousedown.stop="startResize('e', $event)"
        @mouseenter="handleMouseEnterInteractive"
        @mouseleave="handleMouseLeaveInteractive"
      ></div>
    </template>
    <!-- 拖动区域已移除，改用中间的移动图标 -->
    <!-- 移除窗口高亮显示（蓝色虚线） -->
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import * as ipc from '@/shared/ipc'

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
// 检测是否为全屏模式（通过检查是否有初始区域，如果没有则是全屏模式）
const isFullscreenMode = ref(false)

// 放大镜相关状态
const showMagnifier = ref(false)
const magnifierPosition = ref({ x: 0, y: 0 })
const magnifierCanvas = ref<HTMLCanvasElement | null>(null)
const magnifierSize = 120 // 放大镜大小
const magnifierZoom = 3 // 放大倍数
let magnifierUpdateInterval: ReturnType<typeof setInterval> | null = null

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

const magnifierStyle = computed(() => {
  return {
    left: `${magnifierPosition.value.x}px`,
    top: `${magnifierPosition.value.y}px`,
  }
})

const startSelection = (e: MouseEvent) => {
  // 如果点击的不是空白区域（比如点击了锚点、边框等），不处理
  if (e.target !== e.currentTarget) {
    return
  }
  
  if (isResizing.value || isMoving.value) return
  // 全屏模式不允许通过拖拽创建新区域，只能通过锚点调整
  if (isFullscreenMode.value && !selectionRect.value) {
    return
  }
  
  // 区域模式：点击空白处重新开始选择
  startPos.value = { x: e.clientX, y: e.clientY }
  isDrawing.value = true
  selectionRect.value = {
    x: e.clientX,
    y: e.clientY,
    width: 0,
    height: 0,
  }
  // 区域模式
  isFullscreenMode.value = false
}

const updateSelection = (e: MouseEvent) => {
  if (isResizing.value && resizeHandle.value && resizeStart.value && selectionRect.value) {
    const dx = e.clientX - resizeStart.value.x
    const dy = e.clientY - resizeStart.value.y
    let newRect = { ...resizeStart.value.rect }
    
    // 处理8个方向的调整
    if (resizeHandle.value === 'n') {
      // 上边
      newRect.y += dy
      newRect.height -= dy
    } else if (resizeHandle.value === 's') {
      // 下边
      newRect.height += dy
    } else if (resizeHandle.value === 'w') {
      // 左边
      newRect.x += dx
      newRect.width -= dx
    } else if (resizeHandle.value === 'e') {
      // 右边
      newRect.width += dx
    } else {
      // 四个角的处理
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
    }
    
    // clamp
    newRect.x = Math.max(0, newRect.x)
    newRect.y = Math.max(0, newRect.y)
    newRect.width = Math.max(10, newRect.width)
    newRect.height = Math.max(10, newRect.height)
    selectionRect.value = newRect
    // 实时发送更新事件
    invoke('region_selected', {
      rect: {
        x: Math.round(selectionRect.value.x),
        y: Math.round(selectionRect.value.y),
        width: Math.round(selectionRect.value.width),
        height: Math.round(selectionRect.value.height),
      },
    }).catch(err => console.error('Failed to update region:', err))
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
    // 实时发送更新事件
    invoke('region_selected', {
      rect: {
        x: Math.round(selectionRect.value.x),
        y: Math.round(selectionRect.value.y),
        width: Math.round(selectionRect.value.width),
        height: Math.round(selectionRect.value.height),
      },
    }).catch(err => console.error('Failed to update region:', err))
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
  
  // 实时发送更新事件
  const rect = selectionRect.value
  if (rect && rect.width > 10 && rect.height > 10) {
    invoke('region_selected', {
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
    }).catch(err => console.error('Failed to update region:', err))
  }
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
    const rect = selectionRect.value
    if (rect && rect.width < 10 && rect.height < 10) {
      selectionRect.value = null
    }
  }

  startPos.value = null
}

const startMove = async (e: MouseEvent) => {
  if (!selectionRect.value) return
  e.stopPropagation()
  e.preventDefault()
  // 禁用默认的拖拽行为，避免显示 ghost image
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'none'
    e.dataTransfer.dropEffect = 'none'
  }
  
  // 取消窗口点击穿透，让拖动可以正常工作
  try {
    await ipc.setRegionSelectorClickThrough(false)
  } catch (err) {
    console.error('Failed to set click through:', err)
  }
  
  // 点击移动图标拖动移动
  isMoving.value = true
  moveStart.value = {
    x: e.clientX,
    y: e.clientY,
    rect: { ...selectionRect.value },
  }
  
  // 显示放大镜
  showMagnifier.value = true
  updateMagnifierPosition(e.clientX, e.clientY)
  startMagnifierUpdate()
  
  // 添加全局鼠标事件监听
  const handleMouseMove = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    updateSelection(e)
    // 更新放大镜位置
    updateMagnifierPosition(e.clientX, e.clientY)
  }
  const handleMouseUp = async () => {
    isMoving.value = false
    moveStart.value = null
    // 隐藏放大镜
    showMagnifier.value = false
    stopMagnifierUpdate()
    // 恢复窗口点击穿透
    try {
      await ipc.setRegionSelectorClickThrough(true)
    } catch (err) {
      console.error('Failed to restore click through:', err)
    }
    document.removeEventListener('mousemove', handleMouseMove)
    document.removeEventListener('mouseup', handleMouseUp)
  }
  document.addEventListener('mousemove', handleMouseMove, { passive: false })
  document.addEventListener('mouseup', handleMouseUp)
}

const startResize = async (handle: string, e: MouseEvent) => {
  console.log('startResize called', handle, e)
  e.stopPropagation()
  e.preventDefault()
  // 禁用默认的拖拽行为，避免显示 ghost image
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'none'
    e.dataTransfer.dropEffect = 'none'
  }
  if (!selectionRect.value) {
    console.log('No selection rect, returning')
    return
  }
  
  // 取消窗口点击穿透，让调整大小可以正常工作
  try {
    await ipc.setRegionSelectorClickThrough(false)
    console.log('Click through disabled for resize')
  } catch (err) {
    console.error('Failed to set click through:', err)
  }
  
  isResizing.value = true
  resizeHandle.value = handle
  resizeStart.value = {
    x: e.clientX,
    y: e.clientY,
    rect: { ...selectionRect.value },
  }
  
  // 显示放大镜
  showMagnifier.value = true
  updateMagnifierPosition(e.clientX, e.clientY)
  startMagnifierUpdate()
  
  // 添加全局鼠标事件监听
  const handleMouseMove = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    updateSelection(e)
    // 更新放大镜位置
    updateMagnifierPosition(e.clientX, e.clientY)
  }
  const handleMouseUp = async () => {
    console.log('Mouse up, ending resize')
    isResizing.value = false
    resizeHandle.value = null
    resizeStart.value = null
    // 隐藏放大镜
    showMagnifier.value = false
    stopMagnifierUpdate()
    // 恢复窗口点击穿透
    try {
      await ipc.setRegionSelectorClickThrough(true)
      console.log('Click through restored')
    } catch (err) {
      console.error('Failed to restore click through:', err)
    }
    document.removeEventListener('mousemove', handleMouseMove)
    document.removeEventListener('mouseup', handleMouseUp)
  }
  document.addEventListener('mousemove', handleMouseMove, { passive: false })
  document.addEventListener('mouseup', handleMouseUp)
  console.log('Event listeners added')
}

const detectWindow = async (e: MouseEvent) => {
  // 移除窗口检测功能，不再显示蓝色虚线高亮
  // 这个功能已被禁用，因为用户不需要看到窗口高亮
  hoveredWindow.value = null
}

const confirmSelection = async () => {
  const rect = selectionRect.value
  if (!rect) return
  try {
    // 发送区域选择事件，但不关闭窗口（等待点击录制按钮）
    await invoke('region_selected', {
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
    })
    // 不关闭窗口，保持显示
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

const handleMouseEnterInteractive = async (e?: MouseEvent) => {
  // 鼠标进入可交互区域（锚点、边框、移动图标）时，立即取消窗口点击穿透
  console.log('Mouse entered interactive element')
  try {
    await ipc.setRegionSelectorClickThrough(false)
    console.log('Click through disabled')
  } catch (err) {
    console.error('Failed to disable click through on interactive element:', err)
  }
}

const handleMouseLeaveInteractive = async () => {
  // 鼠标离开可交互区域时，恢复窗口点击穿透
  // 但只有在没有正在拖拽或调整大小时才恢复
  if (!isResizing.value && !isMoving.value) {
    console.log('Mouse left interactive element, restoring click through')
    try {
      await ipc.setRegionSelectorClickThrough(true)
    } catch (err) {
      console.error('Failed to enable click through:', err)
    }
  }
}

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    cancelSelection()
    return
  }
  
  // 键盘微调：方向键调整区域
  if (!selectionRect.value) return
  
  const step = e.shiftKey ? 10 : 1 // Shift + 方向键 = 10像素，否则1像素
  let changed = false
  
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault()
    e.stopPropagation()
    
    if (isMoving.value || isResizing.value) {
      // 如果正在拖拽，不响应键盘
      return
    }
    
    if (e.key === 'ArrowLeft') {
      selectionRect.value.x -= step
      changed = true
    } else if (e.key === 'ArrowRight') {
      selectionRect.value.x += step
      changed = true
    } else if (e.key === 'ArrowUp') {
      selectionRect.value.y -= step
      changed = true
    } else if (e.key === 'ArrowDown') {
      selectionRect.value.y += step
      changed = true
    }
    
    // 限制在屏幕范围内
    if (selectionRect.value) {
      const maxX = window.innerWidth - selectionRect.value.width
      const maxY = window.innerHeight - selectionRect.value.height
      selectionRect.value.x = Math.max(0, Math.min(selectionRect.value.x, maxX))
      selectionRect.value.y = Math.max(0, Math.min(selectionRect.value.y, maxY))
    }
    
    if (changed) {
      confirmSelection() // 发送更新
    }
  }
}

// 放大镜相关函数
const updateMagnifierPosition = (mouseX: number, mouseY: number) => {
  // 放大镜显示在鼠标右下方，如果超出屏幕则显示在左上方
  const offset = 20
  let x = mouseX + offset
  let y = mouseY + offset
  
  // 如果超出右边界，显示在左侧
  if (x + magnifierSize > window.innerWidth) {
    x = mouseX - magnifierSize - offset
  }
  // 如果超出下边界，显示在上方
  if (y + magnifierSize > window.innerHeight) {
    y = mouseY - magnifierSize - offset
  }
  
  magnifierPosition.value = { x, y }
}

const updateMagnifierContent = async () => {
  if (!magnifierCanvas.value || !showMagnifier.value) return
  if (isCapturing) return // 如果正在捕获，跳过本次更新
  
  const canvas = magnifierCanvas.value
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  
  // 设置 canvas 大小
  canvas.width = magnifierSize
  canvas.height = magnifierSize
  
  // 获取鼠标位置（从全局鼠标位置）
  const mouseX = lastMousePosition.x
  const mouseY = lastMousePosition.y
  
  // 计算要捕获的区域（放大镜中心对应的屏幕区域）
  const captureSize = magnifierSize / magnifierZoom
  const captureX = Math.max(0, mouseX - captureSize / 2)
  const captureY = Math.max(0, mouseY - captureSize / 2)
  const captureWidth = Math.min(captureSize, window.innerWidth - captureX)
  const captureHeight = Math.min(captureSize, window.innerHeight - captureY)
  
  // 先绘制占位符，避免空白
  drawPlaceholder(ctx, mouseX, mouseY)
  
  try {
    // 尝试捕获屏幕内容
    isCapturing = true
    try {
      const imageData = await ipc.captureScreenRegion(
        Math.round(captureX),
        Math.round(captureY),
        Math.round(captureWidth),
        Math.round(captureHeight)
      )
      
      if (imageData) {
        // 如果有图像数据，创建 Image 对象并绘制
        const img = new Image()
        img.onload = () => {
          if (!ctx || !showMagnifier.value) return
          // 清除画布
          ctx.clearRect(0, 0, magnifierSize, magnifierSize)
          // 绘制放大的图像
          ctx.drawImage(img, 0, 0, magnifierSize, magnifierSize)
          // 绘制网格线
          drawGrid(ctx)
          // 绘制中心十字线
          drawCrosshair(ctx)
          isCapturing = false
        }
        img.onerror = () => {
          // 如果加载失败，保持占位符
          isCapturing = false
        }
        img.src = imageData
        return
      }
    } catch (err) {
      console.error('Failed to capture screen:', err)
      isCapturing = false
    }
    
    // 如果捕获失败，保持占位符
    isCapturing = false
  } catch (err) {
    console.error('Failed to update magnifier:', err)
    isCapturing = false
  }
}

const drawGrid = (ctx: CanvasRenderingContext2D) => {
  ctx.strokeStyle = '#4caf50'
  ctx.lineWidth = 1
  const gridSize = magnifierSize / magnifierZoom
  for (let i = 0; i <= magnifierZoom; i++) {
    const pos = i * gridSize
    ctx.beginPath()
    ctx.moveTo(pos, 0)
    ctx.lineTo(pos, magnifierSize)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, pos)
    ctx.lineTo(magnifierSize, pos)
    ctx.stroke()
  }
}

const drawCrosshair = (ctx: CanvasRenderingContext2D) => {
  ctx.strokeStyle = '#ff0000'
  ctx.lineWidth = 2
  const center = magnifierSize / 2
  ctx.beginPath()
  ctx.moveTo(center - 10, center)
  ctx.lineTo(center + 10, center)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(center, center - 10)
  ctx.lineTo(center, center + 10)
  ctx.stroke()
}

const drawPlaceholder = (ctx: CanvasRenderingContext2D, mouseX: number, mouseY: number) => {
  // 绘制黑色背景
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, magnifierSize, magnifierSize)
  
  // 绘制网格线
  drawGrid(ctx)
  
  // 绘制中心十字线
  drawCrosshair(ctx)
  
  // 显示坐标信息
  ctx.fillStyle = '#4caf50'
  ctx.font = '10px monospace'
  ctx.fillText(`${Math.round(mouseX)}, ${Math.round(mouseY)}`, 5, 15)
}

let isCapturing = false // 防止并发捕获

const startMagnifierUpdate = () => {
  if (magnifierUpdateInterval) {
    clearInterval(magnifierUpdateInterval)
  }
  updateMagnifierContent()
  // 降低更新频率到150ms，减少阻塞
  magnifierUpdateInterval = setInterval(() => {
    // 如果上一次捕获还在进行，跳过本次更新
    if (!isCapturing) {
      updateMagnifierContent()
    }
  }, 150) // 每150ms更新一次，减少阻塞
}

const stopMagnifierUpdate = () => {
  if (magnifierUpdateInterval) {
    clearInterval(magnifierUpdateInterval)
    magnifierUpdateInterval = null
  }
}

// 检测鼠标是否在可交互区域（控制点或中间图标）
const isMouseOverInteractiveArea = (x: number, y: number): boolean => {
  if (!selectionRect.value) return false
  
  const rect = selectionRect.value
  const handleSize = 10
  const iconSize = 24
  
  // 检查是否在中间图标区域
  const centerX = rect.x + rect.width / 2
  const centerY = rect.y + rect.height / 2
  if (Math.abs(x - centerX) < iconSize / 2 && Math.abs(y - centerY) < iconSize / 2) {
    return true
  }
  
  // 检查是否在8个控制点区域
  const handles = [
    { x: rect.x + 4, y: rect.y + 4 }, // nw
    { x: rect.x + rect.width / 2, y: rect.y + 4 }, // n
    { x: rect.x + rect.width - 4, y: rect.y + 4 }, // ne
    { x: rect.x + 4, y: rect.y + rect.height / 2 }, // w
    { x: rect.x + rect.width - 4, y: rect.y + rect.height / 2 }, // e
    { x: rect.x + 4, y: rect.y + rect.height - 4 }, // sw
    { x: rect.x + rect.width / 2, y: rect.y + rect.height - 4 }, // s
    { x: rect.x + rect.width - 4, y: rect.y + rect.height - 4 }, // se
  ]
  
  for (const handle of handles) {
    if (Math.abs(x - handle.x) < handleSize / 2 && Math.abs(y - handle.y) < handleSize / 2) {
      return true
    }
  }
  
  return false
}

// 定时检测鼠标位置并动态控制窗口点击穿透
let mouseCheckInterval: ReturnType<typeof setInterval> | null = null
let lastMousePosition = { x: 0, y: 0 }
let isCurrentlyInteractive = false

const checkMousePosition = async () => {
  // 如果正在拖拽或调整大小，不进行自动检测，避免冲突
  if (isResizing.value || isMoving.value) {
    return
  }
  
  // 使用 document.elementFromPoint 检测鼠标下的元素
  try {
    const element = document.elementFromPoint(lastMousePosition.x, lastMousePosition.y)
    if (!element) {
      // 鼠标不在任何元素上，检查是否在可交互区域
      const isInteractive = isMouseOverInteractiveArea(lastMousePosition.x, lastMousePosition.y)
      if (isInteractive !== isCurrentlyInteractive) {
        isCurrentlyInteractive = isInteractive
        await ipc.setRegionSelectorClickThrough(!isInteractive)
      }
      return
    }
    
    // 检查元素是否是控制点、中间图标或边框调整区域
    const isHandle = element.classList.contains('handle') || 
                     element.classList.contains('move-icon') ||
                     element.classList.contains('selection-resize-border')
    
    if (isHandle !== isCurrentlyInteractive) {
      isCurrentlyInteractive = isHandle
      await ipc.setRegionSelectorClickThrough(!isHandle)
    }
  } catch (err) {
    console.error('Failed to check mouse position:', err)
  }
}

// 鼠标移动事件处理函数
let mouseMoveHandler: ((e: MouseEvent) => void) | null = null

onMounted(async () => {
  window.addEventListener('keydown', handleKeyDown)
  // 确保 body 和 html 背景完全透明，移除所有可能的背景色
  document.body.style.background = 'transparent'
  document.body.style.backgroundColor = 'transparent'
  document.documentElement.style.background = 'transparent'
  document.documentElement.style.backgroundColor = 'transparent'
  // 确保 app 容器也是透明的
  const appElement = document.getElementById('app')
  if (appElement) {
    appElement.style.background = 'transparent'
    appElement.style.backgroundColor = 'transparent'
  }
  
  // 监听鼠标移动，更新鼠标位置
  mouseMoveHandler = (e: MouseEvent) => {
    lastMousePosition.x = e.clientX
    lastMousePosition.y = e.clientY
  }
  document.addEventListener('mousemove', mouseMoveHandler)
  
  // 初始时设置点击穿透为 true（空白区域可穿透）
  try {
    await ipc.setRegionSelectorClickThrough(true)
  } catch (err) {
    console.error('Failed to set initial click through:', err)
  }
  
  // 定时检测鼠标位置并控制窗口点击穿透
  mouseCheckInterval = setInterval(checkMousePosition, 50) // 每50ms检测一次
  
  // 检查是否有初始区域，如果没有则认为是全屏模式
  // 全屏模式会初始化一个覆盖整个屏幕的区域
  if (!selectionRect.value) {
    // 全屏模式：初始化一个覆盖整个屏幕的区域
    isFullscreenMode.value = true
    selectionRect.value = {
      x: 0,
      y: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    }
    // 发送初始区域
    invoke('region_selected', {
      rect: {
        x: 0,
        y: 0,
        width: window.innerWidth,
        height: window.innerHeight,
      },
    }).catch(err => console.error('Failed to set initial region:', err))
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
  document.body.style.cursor = ''
  document.body.style.background = ''
  document.body.style.pointerEvents = ''
  document.documentElement.style.background = ''
  document.documentElement.style.pointerEvents = ''
  
  // 清理鼠标移动监听器
  if (mouseMoveHandler) {
    document.removeEventListener('mousemove', mouseMoveHandler)
    mouseMoveHandler = null
  }
  
  // 清理鼠标检测定时器
  if (mouseCheckInterval) {
    clearInterval(mouseCheckInterval)
    mouseCheckInterval = null
  }
  
  // 清理放大镜更新定时器
  stopMagnifierUpdate()
  
  // 恢复窗口点击穿透
  ipc.setRegionSelectorClickThrough(true).catch(err => console.error('Failed to restore click through:', err))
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
  background: transparent !important; /* 完全透明，不显示半透明背景 */
  background-color: transparent !important; /* 强制透明 */
  z-index: 9999;
  cursor: crosshair;
  overflow: hidden;
  margin: 0;
  padding: 0;
  border: none;
  outline: none; /* 移除可能的轮廓 */
  pointer-events: none; /* 默认点击穿透，不影响下层窗口 */
  user-select: none; /* 禁用文本选择 */
  -webkit-user-select: none;
  -moz-user-select: none;
  -ms-user-select: none;
  -webkit-user-drag: none; /* 禁用拖拽 ghost image */
  -khtml-user-drag: none;
  -moz-user-drag: none;
  -o-user-drag: none;
  user-drag: none;
}

/* 拖动区域已移除，改用中间的移动图标 */

.selection-rect {
  position: absolute;
  border: 3px solid #4caf50; /* 绿色边框，类似 OCam */
  background: transparent; /* 完全透明，不显示背景 */
  box-shadow: 0 0 0 2px rgba(76, 175, 80, 0.3);
  pointer-events: none; /* 边框本身不响应点击 */
  z-index: 3;
  animation: pulse-border-green 1.5s ease-in-out infinite;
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
  pointer-events: auto; /* 信息栏可以响应点击 */
}

.selection-size {
  font-weight: 600;
  color: #4caf50; /* 绿色文字 */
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
  pointer-events: none; /* 容器不响应，但子元素会响应 */
}

/* 确保控制点可以接收鼠标事件，即使父容器设置了 pointer-events: none */
.selection-handles .handle {
  pointer-events: auto !important;
}

/* 中间的移动图标 */
.move-icon {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 24px;
  height: 24px;
  cursor: move;
  pointer-events: auto;
  z-index: 4;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.2s;
  user-select: none; /* 禁用文本选择 */
  -webkit-user-select: none;
  -webkit-user-drag: none; /* 禁用拖拽 ghost image */
  -moz-user-drag: none;
  user-drag: none;
  -webkit-touch-callout: none; /* 禁用长按菜单 */
}

.move-icon:hover {
  transform: translate(-50%, -50%) scale(1.2);
}

.move-icon svg {
  filter: drop-shadow(0 0 2px rgba(76, 175, 80, 0.8));
}

.handle {
  position: absolute;
  width: 10px;
  height: 10px;
  background: #4caf50;
  border: 1px solid rgba(255, 255, 255, 0.9);
  border-radius: 2px;
  /* 不设置默认 cursor，让每个具体的 handle 类设置自己的 cursor */
  pointer-events: all;
  transition: background-color 0.2s, box-shadow 0.2s;
  z-index: 3;
  box-shadow: 0 0 3px rgba(76, 175, 80, 0.6);
  user-select: none; /* 禁用文本选择 */
  -webkit-user-select: none;
  -webkit-user-drag: none; /* 禁用拖拽 ghost image */
  -moz-user-drag: none;
  user-drag: none;
  -webkit-touch-callout: none; /* 禁用长按菜单 */
}

.handle:hover {
  /* 移除 scale 变换，避免控制点移动 */
  /* 只改变背景色和阴影，保持位置固定 */
  background: #66bb6a;
  box-shadow: 0 0 6px rgba(76, 175, 80, 0.9);
}

/* 四个角的锚点，在边框内 */
.handle-nw {
  top: 4px;
  left: 4px;
  cursor: nw-resize !important;
}

.handle-ne {
  top: 4px;
  right: 4px;
  cursor: ne-resize !important;
}

.handle-sw {
  bottom: 4px;
  left: 4px;
  cursor: sw-resize !important;
}

.handle-se {
  bottom: 4px;
  right: 4px;
  cursor: se-resize !important;
}

/* 全屏模式的上下左右锚点，在边框内 */
.handle-n {
  top: 4px;
  left: 50%;
  transform: translateX(-50%);
  cursor: n-resize !important;
}

.handle-n:hover {
  /* hover 时保持 transform，只改变其他属性 */
  transform: translateX(-50%);
}

.handle-s {
  bottom: 4px;
  left: 50%;
  transform: translateX(-50%);
  cursor: s-resize !important;
}

.handle-s:hover {
  /* hover 时保持 transform，只改变其他属性 */
  transform: translateX(-50%);
}

.handle-w {
  top: 50%;
  left: 4px;
  transform: translateY(-50%);
  cursor: w-resize !important;
}

.handle-w:hover {
  /* hover 时保持 transform，只改变其他属性 */
  transform: translateY(-50%);
}

.handle-e {
  top: 50%;
  right: 4px;
  transform: translateY(-50%);
  cursor: e-resize !important;
}

.handle-e:hover {
  /* hover 时保持 transform，只改变其他属性 */
  transform: translateY(-50%);
}

/* 区域模式的边框调整区域 */
.selection-resize-border {
  position: absolute;
  background: transparent;
  z-index: 4;
  pointer-events: auto; /* 边框调整区域可以响应点击 */
}

.selection-resize-n {
  cursor: n-resize !important;
}

.selection-resize-s {
  cursor: s-resize !important;
}

.selection-resize-w {
  cursor: w-resize !important;
}

.selection-resize-e {
  cursor: e-resize !important;
}

.region-selection-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  width: 100vw;
  height: 100vh;
  background: transparent;
  z-index: 1;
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

/* 放大镜样式 */
.magnifier {
  position: fixed;
  width: 120px;
  height: 120px;
  border: 2px solid #4caf50;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.9);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(76, 175, 80, 0.3);
  z-index: 10000;
  pointer-events: none;
  overflow: hidden;
}

.magnifier-canvas {
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
  image-rendering: crisp-edges;
}

.magnifier-crosshair {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 20px;
  height: 20px;
  border: 1px solid #ff0000;
  pointer-events: none;
}

.magnifier-crosshair::before,
.magnifier-crosshair::after {
  content: '';
  position: absolute;
  background: #ff0000;
}

.magnifier-crosshair::before {
  top: 50%;
  left: 0;
  width: 100%;
  height: 1px;
  transform: translateY(-50%);
}

.magnifier-crosshair::after {
  left: 50%;
  top: 0;
  width: 1px;
  height: 100%;
  transform: translateX(-50%);
}
</style>
