<template>
  <div class="region-selector-view">
    <!-- 放大镜：放在最顶层 -->
    <div v-if="showMagnifier && hasMoved && isMouseDown" class="magnifier" :style="magnifierStyle">
      <canvas ref="magnifierCanvas" class="magnifier-canvas"></canvas>
      <canvas ref="magnifierOverlayCanvas" class="magnifier-canvas overlay"></canvas>
    </div>
    
    <!-- 选区矩形 -->
    <div v-if="selectionRect" class="selection-rect" :style="rectStyle">
      <!-- 全边框感应热区 -->
      <div 
        class="selection-resize-border"
        @mousedown.stop="handleBorderMouseDown"
        @mousemove="handleBorderMouseMove"
        @dblclick.stop="handleResetSelection"
        title="双击可重置选区位置"
      ></div>

      <!-- 中间移动图标 -->
      <div 
        class="move-icon"
        @mousedown.stop.prevent="startMove"
        @dblclick.stop="handleResetSelection"
        title="双击可重置选区位置"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 2V6M12 18V22M2 12H6M18 12H22" stroke="#4caf50" stroke-width="2" stroke-linecap="round"/>
          <path d="M12 2L10 4L12 6L14 4L12 2Z" fill="#4caf50"/>
          <path d="M12 18L10 20L12 22L14 20L12 18Z" fill="#4caf50"/>
          <path d="M2 12L4 10L6 12L4 14L2 12Z" fill="#4caf50"/>
          <path d="M18 12L20 10L22 12L20 14L18 12Z" fill="#4caf50"/>
        </svg>
      </div>

      <!-- 工具栏 -->
      <div 
        class="selection-toolbar" 
        :style="toolbarStyle" 
        @mousedown="handleToolbarMouseDown"
        @dblclick.stop="handleResetSelection"
      >
        <!-- 坐标信息 -->
        <div class="toolbar-coords" title="按住可移动选区，双击重置">
          <span class="coords-size">{{ Math.round(selectionRect.width * windowScaleFactor) }} x {{ Math.round(selectionRect.height * windowScaleFactor) }}</span>
          <span class="coords-position">{{ Math.round(selectionRect.x * windowScaleFactor) }}, {{ Math.round(selectionRect.y * windowScaleFactor) }}</span>
        </div>

        <button 
          class="toolbar-btn record-btn" 
          type="button" 
          :title="isRecording ? (isPaused ? '暂停录制' : '暂停录制') : '开始录制'"
          @click.stop.prevent="handleRecordOrPause"
        >
          <template v-if="!isRecording">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="7" fill="#ff3b30" /></svg>
          </template>
          <template v-else>
            <!-- 继续按钮 (三角形) -->
            <svg v-if="isPaused" width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M8 5V19L19 12L8 5Z" fill="#ffffff" /></svg>
            <!-- 暂停按钮 (双竖线) -->
            <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="7" y="6" width="4" height="12" rx="1" fill="#ffffff" /><rect x="13" y="6" width="4" height="12" rx="1" fill="#ffffff" /></svg>
          </template>
        </button>
        <button 
          class="toolbar-btn stop-btn" 
          type="button" 
          title="结束并保存录制"
          @click.stop.prevent="handleStopRecording"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="7" y="7" width="10" height="10" rx="2" fill="#ffffff" /></svg>
        </button>
        <button 
          class="toolbar-btn folder-btn" 
          type="button" 
          title="打开录制文件夹"
          @click.stop.prevent="handleOpenFolder"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M3 7V5C3 3.89543 3.89543 3 5 3H9.58579C9.851 3 10.1054 3.10536 10.2929 3.29289L12.7071 5.70711C12.8946 5.89464 13.149 6 13.4142 6H19C20.1046 6 21 6.89543 21 8V19C21 20.1046 20.1046 21 19 21H5C3.89543 21 3 20.1046 3 19V7Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
            <path d="M3 7H21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </button>
        
        <!-- 自定义应用选择器 -->
        <div class="custom-app-selector" @mousedown.stop @click.stop="toggleAppDropdown" :title="selectedApp || '点击选择目标应用'">
          <div class="selected-app-display">
            <template v-if="selectedApp">
              <img v-if="getSelectedAppIcon" :src="'data:image/png;base64,' + getSelectedAppIcon" class="app-icon" />
              <span>{{ selectedApp }}</span>
            </template>
            <span v-else>选择应用</span>
            <svg class="dropdown-arrow" width="10" height="10" viewBox="0 0 10 10"><path d="M2 4L5 7L8 4" stroke="white" fill="none"/></svg>
          </div>
          <div 
            v-if="showAppDropdown" 
            class="app-dropdown-list" 
            :class="dropdownDirection"
          >
            <div 
              v-for="app in apps" 
              :key="app.name" 
              class="app-option"
              :class="{ active: selectedApp === app.name }"
              @click.stop="selectApp(app)"
            >
              <img v-if="app.icon" :src="'data:image/png;base64,' + app.icon" class="app-icon" />
              <div v-else class="app-icon-placeholder"></div>
              <span>{{ app.name }}</span>
            </div>
          </div>
        </div>

        <!-- 关闭按钮 -->
        <button 
          class="toolbar-btn close-btn" 
          type="button" 
          title="关闭录屏工具"
          @click.stop.prevent="handleCloseSelector"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'
import * as ipc from '../../shared/ipc'

// --- 响应式状态 ---
const selectionRect = ref<ipc.RecordingRect | null>({ x: 100, y: 100, width: 800, height: 600 })
const isMoving = ref(false), isResizing = ref(false), resizeHandle = ref<string | null>(null), isMouseDown = ref(false)
const startPos = ref({ x: 0, y: 0 }), startRect = ref<ipc.RecordingRect | null>(null)
const windowScaleFactor = ref(1), allScreens = ref<ipc.ScreenInfo[]>([])
const showMagnifier = ref(true), magnifierSize = 150, magnifierZoom = ref(12), hasMoved = ref(false)
const magnifierCanvas = ref<HTMLCanvasElement | null>(null), magnifierOverlayCanvas = ref<HTMLCanvasElement | null>(null)
const isRecording = ref(false), isPaused = ref(false), apps = ref<ipc.AppInfo[]>([]), selectedApp = ref(''), isPickingWindow = ref(false)
const showAppDropdown = ref(false)
let isCapturing = false, baseCanvasInitialized = false, isFetchingApps = false
const lastMousePosition = ref({ x: 0, y: 0 })

const hasWindowOrigin = ref(false)
const windowOriginPhysical = ref({ x: 0, y: 0 })

// --- 核心方法 ---
const updateWindowOrigin = async () => {
  try {
    // 优先使用屏幕探测器获取的虚拟桌面左上角作为“逻辑原点”
    // 因为窗口本身为了消除隐形边框可能存在 -8px 的物理偏移
    if (allScreens.value.length > 0) {
      windowOriginPhysical.value = {
        x: Math.min(...allScreens.value.map(s => s.x)),
        y: Math.min(...allScreens.value.map(s => s.y))
      }
      hasWindowOrigin.value = true
      return
    }

    const win = getCurrentWindow()
    const pos = await win.outerPosition()
    if (pos) {
      // 如果没有屏幕信息，退而求其次使用窗口位置并尝试补偿
      let x = pos.x, y = pos.y
      // 检查是否可能处于 Windows 的 8px 偏移状态
      // 这里简单处理：如果不是 0 且接近 8 的倍数偏移，尝试对齐（或者直接信任后端同步）
      windowOriginPhysical.value = { x, y }
      hasWindowOrigin.value = true
    }
  } catch (e) {
    hasWindowOrigin.value = false
  }
}

const getOriginPhysical = () => {
  if (hasWindowOrigin.value) return windowOriginPhysical.value
  const screens = allScreens.value
  if (!screens.length) return { x: 0, y: 0 }
  return {
    x: Math.min(...screens.map(s => s.x)),
    y: Math.min(...screens.map(s => s.y))
  }
}

const syncRegion = () => {
  if (selectionRect.value) {
    ipc.regionSelected(selectionRect.value).catch(() => {})
  }
}

const refreshApps = async () => {
  if (isFetchingApps) return
  isFetchingApps = true
  try {
    apps.value = await ipc.getApps()
  } finally {
    isFetchingApps = false
  }
}

// --- 计算属性 ---
const rectStyle = computed(() => selectionRect.value ? { left: `${selectionRect.value.x}px`, top: `${selectionRect.value.y}px`, width: `${selectionRect.value.width}px`, height: `${selectionRect.value.height}px` } : {})

// 判定下拉菜单方向：如果工具栏距离屏幕顶部太近，则向下弹出
const dropdownDirection = computed(() => {
  if (!selectionRect.value) return 'up'
  const sf = windowScaleFactor.value || 1
  const origin = getOriginPhysical()
  const screens = allScreens.value
  const minY = Math.min(...screens.map(s => s.y))
  
  // 计算工具栏在屏幕上的绝对 Y 物理坐标
  const style = toolbarStyle.value as any
  const ty = parseFloat(style.top || '0')
  const toolbarGlobalY = origin.y + (selectionRect.value.y + ty) * sf
  
  // 如果上方空间不足 320px (菜单高度)，则向下弹出
  return (toolbarGlobalY - minY < 320 * sf) ? 'down' : 'up'
})

const toolbarStyle = computed(() => {
  if (!selectionRect.value) return {}
  const r = selectionRect.value
  const toolbarHeight = 45
  const toolbarWidth = 460
  const margin = 8
  const screens = allScreens.value
  const minX = Math.min(...screens.map(s => s.x))
  const minY = Math.min(...screens.map(s => s.y))
  const maxX = Math.max(...screens.map(s => s.x + s.width))
  const maxY = Math.max(...screens.map(s => s.y + s.height))
  const sf = windowScaleFactor.value || 1
  const virtualWidth = (maxX - minX) / sf
  const virtualHeight = (maxY - minY) / sf
  const style: any = { left: '0px' }
  const aboveTop = r.y - (toolbarHeight + margin)
  if (aboveTop >= margin) {
    style.top = `-${toolbarHeight + margin}px`
  } else if (r.y + r.height + toolbarHeight + margin <= virtualHeight - margin) {
    style.top = `${r.height + margin}px`
  } else {
    style.top = `${margin}px`
  }
  if (r.x + toolbarWidth > virtualWidth - margin) {
    style.left = `${Math.min(0, (virtualWidth - margin) - (r.x + toolbarWidth))}px`
  } else if (r.x < margin) {
    style.left = `${margin - r.x}px`
  }
  return style
})

const magnifierStyle = computed(() => {
  const { x, y } = lastMousePosition.value, s = magnifierSize, o = 25
  let l = x + o, t = y + o
  if (l + s > window.innerWidth) l = x - s - o
  if (t + s > window.innerHeight) t = y - s - o
  return { left: `${l}px`, top: `${t}px`, width: `${s}px`, height: `${s}px` }
})

const getSelectedAppIcon = computed(() => {
  const app = apps.value.find(a => a.name === selectedApp.value)
  return app?.icon || null
})

// --- 交互处理 ---
const handleMouseMoveOnly = (e: MouseEvent) => {
  lastMousePosition.value = { x: e.clientX, y: e.clientY }
  hasMoved.value = true
}

const handleGlobalMouseMove = (e: MouseEvent) => {
  lastMousePosition.value = { x: e.clientX, y: e.clientY }; hasMoved.value = true
  const clientX = e.clientX;
  const clientY = e.clientY;

  if (isMoving.value) {
    const dx = clientX - startPos.value.x, dy = clientY - startPos.value.y
    selectionRect.value!.x = startRect.value!.x + dx; selectionRect.value!.y = startRect.value!.y + dy
  } else if (isResizing.value) {
    const dx = clientX - startPos.value.x, dy = clientY - startPos.value.y, h = resizeHandle.value!, r = { ...startRect.value! }
    if (h.includes('w')) { r.x += dx; r.width -= dx }; if (h.includes('e')) r.width += dx; if (h.includes('n')) { r.y += dy; r.height -= dy }; if (h.includes('s')) r.height += dy
    if (r.width > 5 && r.height > 5) selectionRect.value = r
  }
  syncRegion(); updateMagnifierContent()
}

const handleBorderMouseDown = (e: MouseEvent) => {
  const h = getBorderResizeHandle(e)
  if (h) {
    isMouseDown.value = true
    isResizing.value = true; resizeHandle.value = h; 
    startPos.value = { x: e.clientX, y: e.clientY }; 
    startRect.value = { ...selectionRect.value! }
    window.addEventListener('mousemove', handleGlobalMouseMove)
    window.addEventListener('mouseup', endSelection)
  }
}

const getBorderResizeHandle = (e: MouseEvent) => {
  if (!selectionRect.value) return null
  const r = selectionRect.value, mx = e.clientX, my = e.clientY, t = 8
  const n = Math.abs(my - r.y) <= t, s = Math.abs(my - (r.y + r.height)) <= t, w = Math.abs(mx - r.x) <= t, e_side = Math.abs(mx - (r.x + r.width)) <= t
  let h = ''; if (n) h += 'n'; else if (s) h += 's'; if (w) h += 'w'; else if (e_side) h += 'e'; return h || null
}

const startMove = (e: MouseEvent) => {
  isMouseDown.value = true
  isMoving.value = true; 
  startPos.value = { x: e.clientX, y: e.clientY }; 
  startRect.value = { ...selectionRect.value! }
  window.addEventListener('mousemove', handleGlobalMouseMove); window.addEventListener('mouseup', endSelection)
}

const handleToolbarMouseDown = (e: MouseEvent) => {
  // 阻止冒泡，避免触发底层的交互
  e.stopPropagation();
  // 只有点击非按钮区域才触发整体移动
  const target = e.target as HTMLElement;
  if (!target.closest('.toolbar-btn') && !target.closest('.custom-app-selector')) {
    startMove(e);
  }
}

const handleBorderMouseMove = (e: MouseEvent) => {
  if (isResizing.value || isMoving.value) return
  const h = getBorderResizeHandle(e); (e.currentTarget as HTMLElement).style.cursor = h ? `${h}-resize` : 'crosshair'
}

const endSelection = () => {
  isMoving.value = isResizing.value = isMouseDown.value = false
  window.removeEventListener('mousemove', handleGlobalMouseMove); window.removeEventListener('mouseup', endSelection)
}

const updateMagnifierContent = async () => {
  if (!magnifierCanvas.value || isCapturing || !showMagnifier.value) return
  const ctx = magnifierCanvas.value.getContext('2d'); if (!ctx) return
  
  // 后端现在会保证返回的帧始终为“请求的正方形尺寸”，越界部分自动填黑，
  // 所以前端只需要用最稳定的“正方形铺满”绘制即可，避免各种缩放推导造成的形变。
  const dpr = window.devicePixelRatio || 1
  const canvasPx = Math.max(1, Math.round(magnifierSize * dpr))
  if (!baseCanvasInitialized || magnifierCanvas.value.width !== canvasPx) {
    magnifierCanvas.value.width = magnifierCanvas.value.height = canvasPx
    if (magnifierOverlayCanvas.value) magnifierOverlayCanvas.value.width = magnifierOverlayCanvas.value.height = canvasPx
    baseCanvasInitialized = true
  }
  // 统一使用“设备像素坐标系”绘制（与 overlay 保持一致），避免拖拽过程中出现边界线偏移/重影
  // canvas 本身已用 canvasPx 提升分辨率，CSS 再缩放到 magnifierSize 即可，无需额外 setTransform(dpr)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  
  let gPos: { x: number; y: number } | null = null
  try { gPos = await ipc.getGlobalMousePosition() } catch { return }

  const sf = windowScaleFactor.value || 1, zoom = magnifierZoom.value
  let tx = gPos.x, ty = gPos.y
  
  if (selectionRect.value && (isResizing.value || isMoving.value)) {
    const origin = getOriginPhysical()
    const r = selectionRect.value, h = resizeHandle.value
    
    // 如果是调整大小，Magnifier 锁定在对应的边缘/顶点
    if (isResizing.value && h) {
      if (h.includes('w')) tx = Math.round(origin.x + r.x * sf); 
      else if (h.includes('e')) tx = Math.round(origin.x + (r.x + r.width) * sf)
      if (h.includes('n')) ty = Math.round(origin.y + r.y * sf); 
      else if (h.includes('s')) ty = Math.round(origin.y + (r.y + r.height) * sf)
    }
    // isMoving 时 tx/ty 保持为鼠标位置 gPos，实现跟随
  }

  // 请求一个正方形物理区域（后端会保证返回同尺寸）
  const sw = Math.max(1, Math.round((magnifierSize / zoom) * sf))
  const cx = Math.floor(tx - sw / 2)
  const cy = Math.floor(ty - sw / 2)

  try {
    isCapturing = true
    const frame = await ipc.captureScreenRegionRaw(cx, cy, sw, sw)
    if (frame) {
      ctx.imageSmoothingEnabled = false
      // 使用物理像素尺寸清屏
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvasPx, canvasPx)
      
      const bin = atob(frame.rgba_base64)
      const bytes = new Uint8ClampedArray(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const img = new ImageData(bytes, frame.width, frame.height)
      const temp = document.createElement('canvas'); temp.width = frame.width; temp.height = frame.height
      temp.getContext('2d')!.putImageData(img, 0, 0)
      
      // stepPx: 每个物理像素在全分辨率画布上占多少像素
      const stepPx = canvasPx / frame.width
      
      // 恢复 0,0 绘制。捕获区域 sw 是以 tx, ty 为中心采样的，
      // 所以 tx, ty (像素边界) 会自动落在画布中心。
      ctx.drawImage(temp, 0, 0, frame.width, frame.height, 0, 0, canvasPx, canvasPx)
      drawMagnifierUI(tx, ty, stepPx, dpr, canvasPx)
    }
  } catch {} finally { isCapturing = false }
}

const drawMagnifierUI = (tx: number, ty: number, stepPx: number, dpr: number, canvasPx: number) => {
  const ctx = magnifierOverlayCanvas.value?.getContext('2d'); if (!ctx) return
  // 彻底清除并重置变换，确保坐标系唯一
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvasPx, canvasPx)
  
  const sf = windowScaleFactor.value || 1, r = selectionRect.value
  if (!r) return

  const origin = getOriginPhysical()
  const left = Math.round(origin.x + r.x * sf)
  const top = Math.round(origin.y + r.y * sf)
  const right = Math.round(origin.x + (r.x + r.width) * sf)
  const bottom = Math.round(origin.y + (r.y + r.height) * sf)
  
  const centerX = canvasPx / 2, centerY = canvasPx / 2
  
  // 坐标换算：物理像素差 -> 画布像素
  const toCanvasX = (px: number) => centerX + (px - tx) * stepPx
  const toCanvasY = (py: number) => centerY + (py - ty) * stepPx
  
  // 锐化逻辑：1px 的线必须画在 0.5 坐标上才能对齐物理像素
  const crispPx = (v: number) => Math.floor(v) + 0.5

  ctx.save()
  // 只显示一个“中心准星”（蓝色），不在放大镜里绘制选区绿色边界辅助线，
  // 避免当边界穿过中心时视觉上出现第二个“十字线”。
  // 2. 绘制中心准星（蓝色实线）
  // 准星严格在正中心，且设为实线以消除“重影”感
  const crossX = crispPx(centerX)
  const crossY = crispPx(centerY)
  ctx.strokeStyle = 'rgba(0, 174, 255, 0.9)';
  ctx.setLineDash([]); // 实线
  ctx.lineWidth = 1
  ctx.beginPath(); ctx.moveTo(0, crossY); ctx.lineTo(canvasPx, crossY); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(crossX, 0); ctx.lineTo(crossX, canvasPx); ctx.stroke()
  ctx.restore()
  
  // 3. 坐标文字
  ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(0, 0, 110 * dpr, 20 * dpr)
  ctx.fillStyle = '#4caf50'; ctx.font = `${11 * dpr}px monospace`; ctx.fillText(`${Math.round(tx)},${Math.round(ty)}`, 5 * dpr, 14 * dpr)
}

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') invoke('cancel_region_selection')
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && selectionRect.value) {
    const sf = windowScaleFactor.value, step = (e.shiftKey ? 10 : 1) / sf, r = selectionRect.value
    // 在按键微调时，如果没有正在拖拽，强制进入一种“虚拟调整状态”以便放大镜能锁定边缘
    const wasDragging = isResizing.value || isMoving.value
    
    if (isResizing.value || isMoving.value) {
      const h = resizeHandle.value || 'se'
      if (e.key === 'ArrowLeft') { if (h.includes('w')) { r.x -= step; r.width += step } else r.width -= step }
      if (e.key === 'ArrowRight') { if (h.includes('w')) { r.x += step; r.width -= step } else r.width += step }
      if (e.key === 'ArrowUp') { if (h.includes('n')) { r.y -= step; r.height += step } else r.height -= step }
      if (e.key === 'ArrowDown') { if (h.includes('n')) { r.y += step; r.height -= step } else r.height += step }
    } else {
      // 默认调整右下角
      if (e.key === 'ArrowLeft') r.width -= step; if (e.key === 'ArrowRight') r.width += step; if (e.key === 'ArrowUp') r.height -= step; if (e.key === 'ArrowDown') r.height += step
    }
    syncRegion(); 
    
    // 立即刷新放大镜
    setTimeout(updateMagnifierContent, 0)
  }
}

const handleRecordOrPause = async () => {
  if (!selectionRect.value) return
  if (isRecording.value) {
    await ipc.setRecordingUiState(true, !isPaused.value)
  } else {
    try {
      allScreens.value = await ipc.getScreens()
      const sf = windowScaleFactor.value
      await updateWindowOrigin()
      const origin = getOriginPhysical()
      const savedFolder = localStorage.getItem('recording_output_folder') || 'recordings'
      const savedFormat = localStorage.getItem('recording_format') || 'mp4'
      const timestamp = Date.now()
      const outputPath = `${savedFolder}/recording_${timestamp}.${savedFormat}`
      const savedQuality = localStorage.getItem('recording_quality') || 'high'
      const showCursor = localStorage.getItem('recording_show_cursor') !== 'false'
      const recordMouse = localStorage.getItem('recording_record_mouse') === 'true'
      const globalX = Math.round(selectionRect.value.x * sf + origin.x)
      const globalY = Math.round(selectionRect.value.y * sf + origin.y)
      await ipc.startRecording({
        mode: 'region',
        rect: { x: globalX, y: globalY, width: Math.round(selectionRect.value.width * sf), height: Math.round(selectionRect.value.height * sf) },
        window_id: null,
        output_path: outputPath,
        show_cursor: showCursor,
        quality: savedQuality as any,
        record_mouse: recordMouse,
        framerate: localStorage.getItem('recording_framerate') || '30',
        encoder: localStorage.getItem('recording_encoder') || 'libx264',
        bitrate: localStorage.getItem('recording_bitrate') || 'medium',
        audio: localStorage.getItem('recording_audio') || 'none'
      })
    } catch (err) { console.error('Start record failed:', err) }
  }
}

const handleStopRecording = async () => {
  try {
    await ipc.stopRecording()
    // 停止后打开文件夹
    const savedFolder = localStorage.getItem('recording_output_folder') || 'recordings'
    await ipc.openFolder(savedFolder)
  } catch (err) {
    console.error('Stop recording failed:', err)
  }
}

const handleOpenFolder = async () => {
  try {
    const savedFolder = localStorage.getItem('recording_output_folder') || 'recordings'
    await ipc.openFolder(savedFolder)
  } catch (err) {
    console.error('Open folder failed:', err)
  }
}

const handleCloseSelector = () => ipc.closeRegionSelector().catch(() => {})
const handleResetSelection = () => {
  const screens = allScreens.value
  if (screens.length === 0) return
  const primary = screens.find(s => s.is_primary) || screens[0], 
        sf = windowScaleFactor.value || 1, 
        origin = getOriginPhysical()
  
  // 重置为占满当前显示器
  selectionRect.value = { 
    x: (primary.x - origin.x) / sf, 
    y: (primary.y - origin.y) / sf, 
    width: Math.round(primary.width / sf), 
    height: Math.round(primary.height / sf) 
  }
  syncRegion()
}

const selectApp = async (app: ipc.AppInfo) => {
  selectedApp.value = app.name; showAppDropdown.value = false
  if (app.windows && app.windows.length > 0) {
    const win = app.windows[0], sf = windowScaleFactor.value
    allScreens.value = await ipc.getScreens(); await updateWindowOrigin()
    const origin = getOriginPhysical()
    selectionRect.value = { x: (win.rect.x - origin.x) / sf, y: (win.rect.y - origin.y) / sf, width: win.rect.width / sf, height: win.rect.height / sf }
    syncRegion()
  } else syncRegion()
}

const toggleAppDropdown = async () => { if (!showAppDropdown.value) await refreshApps(); showAppDropdown.value = !showAppDropdown.value }
const closeAppDropdown = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.custom-app-selector')) showAppDropdown.value = false }

// --- 生命周期钩子 ---
let recordingStateUnlisten: any, recordingStoppedUnlisten: any, setRegionSelectorRectUnlisten: any, originSyncUnlisten: any, movedUnlisten: any, scaleChangeUnlisten: any

onMounted(async () => {
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('mousedown', closeAppDropdown)
  window.addEventListener('mousemove', handleMouseMoveOnly)
  
  const win = getCurrentWindow()
  movedUnlisten = await win.listen('tauri://moved', (e: any) => {
    windowOriginPhysical.value = { x: e.payload.x, y: e.payload.y }
    hasWindowOrigin.value = true
  })
  scaleChangeUnlisten = await win.listen('tauri://scale-change', (e: any) => {
    windowScaleFactor.value = e.payload.scaleFactor
  })
  recordingStateUnlisten = await ipc.onRecordingStateChanged((s) => {
    isRecording.value = s.recording; isPaused.value = s.paused
  })
  recordingStoppedUnlisten = await ipc.onRecordingStopped(() => {})
  originSyncUnlisten = await listen<[number, number]>('region-selector-origin-sync', (e) => {
    // 后端在 show() 后会多次同步“最终真实逻辑原点”，这里必须无条件覆盖，
    // 并且我们不再信任窗口自身的物理位置，因为物理位置包含 -8px 偏移。
    windowOriginPhysical.value = { x: e.payload[0], y: e.payload[1] }
    hasWindowOrigin.value = true
    syncRegion()
  })
  setRegionSelectorRectUnlisten = await listen<ipc.RecordingRect>('set-region-selector-rect', async (e) => {
    const sf = windowScaleFactor.value || 1; 
    // 重要：不要在这里调用 updateWindowOrigin，因为它会去读取带有 -8px 偏移的真实窗口位置。
    // 我们应该直接使用 getOriginPhysical()，它现在会优先使用屏幕列表计算出的逻辑原点。
    const origin = getOriginPhysical()
    selectionRect.value = { 
      x: (e.payload.x - origin.x) / sf, 
      y: (e.payload.y - origin.y) / sf, 
      width: e.payload.width / sf, 
      height: e.payload.height / sf 
    }
    syncRegion()
  })

  allScreens.value = await ipc.getScreens()
  windowScaleFactor.value = await win.scaleFactor()
  await updateWindowOrigin()
  syncRegion()
  setInterval(updateMagnifierContent, 60)
  refreshApps()
  setInterval(refreshApps, 10000)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
  window.removeEventListener('mousemove', handleMouseMoveOnly)
  window.removeEventListener('mousedown', closeAppDropdown)
  if (recordingStateUnlisten) recordingStateUnlisten()
  if (recordingStoppedUnlisten) recordingStoppedUnlisten()
  if (setRegionSelectorRectUnlisten) setRegionSelectorRectUnlisten()
  if (originSyncUnlisten) originSyncUnlisten()
  if (movedUnlisten) movedUnlisten()
  if (scaleChangeUnlisten) scaleChangeUnlisten()
})
</script>

<style scoped>
.region-selector-view { position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; z-index: 9999; overflow: hidden; pointer-events: none; }
.selection-rect { position: absolute; border: 2px dashed #4caf50; z-index: 10; pointer-events: none; box-sizing: border-box; }
.debug-info { display: none; }
.selection-resize-border { position: absolute; top: -8px; left: -8px; right: -8px; bottom: -8px; z-index: 11; pointer-events: auto; }
.move-icon { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); cursor: move; pointer-events: auto; z-index: 12; background: rgba(0,0,0,0.4); border-radius: 50%; padding: 6px; border: 1px solid rgba(76, 175, 80, 0.5); }
.magnifier { position: fixed; border-radius: 50%; border: 2px solid #4caf50; overflow: hidden; box-shadow: 0 0 20px rgba(0,0,0,0.5); pointer-events: none; z-index: 10000; background: #000; }
.magnifier-canvas { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
.magnifier-canvas.overlay { z-index: 2; }
.selection-toolbar { position: absolute; left: 0; top: -50px; display: flex; align-items: center; gap: 8px; background: rgba(0, 0, 0, 0.8); padding: 6px 10px; border-radius: 6px; pointer-events: auto; border: 1px solid rgba(255,255,255,0.3); box-shadow: 0 4px 16px rgba(0,0,0,1); z-index: 99999; cursor: move; }
.toolbar-coords { font-family: monospace; font-size: 11px; padding: 0 4px; border-right: 1px solid rgba(255,255,255,0.2); margin-right: 4px; display: flex; flex-direction: column; line-height: 1.2; user-select: none; }
.coords-size { color: #4caf50; font-size: 11px; }
.coords-position { color: #888; font-size: 10px; }
.toolbar-btn { background: rgba(255, 255, 255, 0.1); border: none; color: white; cursor: pointer; padding: 6px; border-radius: 4px; display: flex; align-items: center; justify-content: center; transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1); }
.toolbar-btn:hover { background: rgba(255, 255, 255, 0.25); transform: scale(1.1); }
.toolbar-btn:active { transform: scale(0.9); }
.toolbar-btn.active { background: #4caf50; }
.record-btn:hover svg circle { fill: #ff5c5c; }
.stop-btn:hover svg rect { fill: #f0f0f0; }
.folder-btn:hover { background: rgba(59, 130, 246, 0.8) !important; color: white; }
.folder-btn:hover svg path { stroke: #ffffff; }
.close-btn:hover { background: rgba(255, 59, 48, 0.8) !important; color: white; }
.custom-app-selector { position: relative; min-width: 120px; max-width: 200px; height: 28px; background: rgba(255, 255, 255, 0.1); border-radius: 4px; cursor: pointer; user-select: none; font-size: 12px; color: white; display: flex; align-items: center; padding: 0 8px; border: 1px solid rgba(255,255,255,0.2); transition: all 0.2s; }
.custom-app-selector:hover { background: rgba(255, 255, 255, 0.2); border-color: rgba(255, 255, 255, 0.4); }
.selected-app-display { display: flex; align-items: center; gap: 6px; width: 100%; }
.selected-app-display span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; }
.app-icon { width: 16px; height: 16px; object-fit: contain; }
.app-icon-placeholder { width: 16px; height: 16px; background: rgba(255,255,255,0.1); border-radius: 2px; }
.dropdown-arrow { margin-left: 4px; opacity: 0.7; }
.app-dropdown-list { position: absolute; left: 0; width: 100%; min-width: 180px; max-height: 300px; background: rgba(0, 0, 0, 0.9); border: 1px solid #444; border-radius: 6px; overflow-y: auto; z-index: 1000; box-shadow: 0 4px 16px rgba(0,0,0,1); }
.app-dropdown-list.up { bottom: 34px; box-shadow: 0 -4px 16px rgba(0,0,0,1); }
.app-dropdown-list.down { top: 34px; box-shadow: 0 4px 16px rgba(0,0,0,1); }
.app-option { display: flex; align-items: center; gap: 8px; padding: 8px 10px; cursor: pointer; transition: background 0.2s; }
.app-option:hover { background: #222; }
.app-option.active { background: #1a4a1c; }
.app-option span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
