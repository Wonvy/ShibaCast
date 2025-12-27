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
      <div class="selection-toolbar" :style="toolbarStyle" @mousedown.stop>
        <button 
          class="toolbar-btn record-btn" 
          type="button" 
          :title="isRecording ? (isPaused ? '继续录制' : '暂停录制') : '开始录制'"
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
          <div v-if="showAppDropdown" class="app-dropdown-list">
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

const refreshApps = async () => {
  if (isFetchingApps) return
  isFetchingApps = true
  try {
    apps.value = await ipc.getApps()
  } finally {
    isFetchingApps = false
  }
}

const toggleAppDropdown = async () => {
  if (!showAppDropdown.value) {
    // 只有在准备打开时才刷新，避免关闭时也刷新导致的卡顿
    await refreshApps()
  }
  showAppDropdown.value = !showAppDropdown.value
}

const rectStyle = computed(() => selectionRect.value ? { left: `${selectionRect.value.x}px`, top: `${selectionRect.value.y}px`, width: `${selectionRect.value.width}px`, height: `${selectionRect.value.height}px` } : {})
const isFullscreenRect = computed(() => selectionRect.value ? selectionRect.value.width > window.innerWidth - 50 : false)

const toolbarStyle = computed(() => {
  if (!selectionRect.value) return {}
  const r = selectionRect.value
  const toolbarHeight = 45
  const toolbarWidth = 460
  const margin = 8
  
  // 使用全屏幕（整个虚拟桌面）的尺寸，而不是单个窗口的 innerWidth
  // 这样在多屏环境下，位置计算会更准确
  const screens = allScreens.value
  const minX = Math.min(...screens.map(s => s.x))
  const minY = Math.min(...screens.map(s => s.y))
  const maxX = Math.max(...screens.map(s => s.x + s.width))
  const maxY = Math.max(...screens.map(s => s.y + s.height))
  
  const sf = windowScaleFactor.value || 1
  const virtualWidth = (maxX - minX) / sf
  const virtualHeight = (maxY - minY) / sf
  
  const style: any = { left: '0px' }
  
  // 1. 垂直定位：如果下方空间不足，则移到选区内部底部
  if (r.y + r.height + toolbarHeight + margin > virtualHeight) {
    style.bottom = `${margin}px`
  } else {
    style.bottom = `-${toolbarHeight + margin}px`
  }
  
  // 2. 水平定位：修正靠近右边缘时的溢出
  // 注意：toolbarWidth 是逻辑像素
  if (r.x + toolbarWidth > virtualWidth - margin) {
    const offset = (virtualWidth - margin) - (r.x + toolbarWidth)
    style.left = `${Math.min(0, offset)}px`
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

const handleMouseMoveOnly = (e: MouseEvent) => {
  lastMousePosition.value = { x: e.clientX, y: e.clientY }
  hasMoved.value = true
}

const handleBorderMouseDown = (e: MouseEvent) => {
  const h = getBorderResizeHandle(e)
  if (h) {
    isMouseDown.value = true
    isResizing.value = true; resizeHandle.value = h; startPos.value = { x: e.clientX, y: e.clientY }; startRect.value = { ...selectionRect.value! }
    window.addEventListener('mousemove', handleGlobalMouseMove)
    window.addEventListener('mouseup', endSelection)
  }
}

const getBorderResizeHandle = (e: MouseEvent) => {
  if (!selectionRect.value) return null
  const r = selectionRect.value, mx = e.clientX, my = e.clientY, t = 15
  const n = Math.abs(my - r.y) <= t, s = Math.abs(my - (r.y + r.height)) <= t, w = Math.abs(mx - r.x) <= t, e_side = Math.abs(mx - (r.x + r.width)) <= t
  let h = ''; if (n) h += 'n'; else if (s) h += 's'; if (w) h += 'w'; else if (e_side) h += 'e'; return h || null
}

const startMove = (e: MouseEvent) => {
  isMouseDown.value = true
  isMoving.value = true; startPos.value = { x: e.clientX, y: e.clientY }; startRect.value = { ...selectionRect.value! }
  window.addEventListener('mousemove', handleGlobalMouseMove); window.addEventListener('mouseup', endSelection)
}

const handleGlobalMouseMove = (e: MouseEvent) => {
  lastMousePosition.value = { x: e.clientX, y: e.clientY }; hasMoved.value = true
  if (isMoving.value) {
    const dx = e.clientX - startPos.value.x, dy = e.clientY - startPos.value.y
    selectionRect.value!.x = startRect.value!.x + dx; selectionRect.value!.y = startRect.value!.y + dy
  } else if (isResizing.value) {
    const dx = e.clientX - startPos.value.x, dy = e.clientY - startPos.value.y, h = resizeHandle.value!, r = { ...startRect.value! }
    if (h.includes('w')) { r.x += dx; r.width -= dx }; if (h.includes('e')) r.width += dx; if (h.includes('n')) { r.y += dy; r.height -= dy }; if (h.includes('s')) r.height += dy
    if (r.width > 5 && r.height > 5) selectionRect.value = r
  }
  syncRegion(); updateMagnifierContent()
}

const handleBorderMouseMove = (e: MouseEvent) => {
  if (isResizing.value || isMoving.value) return
  const h = getBorderResizeHandle(e); (e.currentTarget as HTMLElement).style.cursor = h ? `${h}-resize` : 'crosshair'
}

const endSelection = () => {
  isMoving.value = isResizing.value = isMouseDown.value = false
  window.removeEventListener('mousemove', handleGlobalMouseMove); window.removeEventListener('mouseup', endSelection)
}

// #region agent log
const dbg = (hypothesisId: string, location: string, message: string, data: any) => {
  fetch('http://127.0.0.1:7242/ingest/efd19cd4-4607-4cce-afe2-88969c7e4906', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: 'debug-session', runId: 'run1', hypothesisId, location, message, data, timestamp: Date.now() })
  }).catch(() => {})
}
// #endregion

const syncRegion = () => {
  if (selectionRect.value) {
    // #region agent log
    dbg('A', 'RegionSelectorView.vue:syncRegion', 'regionSelected invoke', { rect: selectionRect.value })
    // #endregion
    ipc.regionSelected(selectionRect.value)
      .then(() => {
        // #region agent log
        dbg('A', 'RegionSelectorView.vue:syncRegion', 'regionSelected ok', {})
        // #endregion
      })
      .catch((err) => {
        // #region agent log
        dbg('A', 'RegionSelectorView.vue:syncRegion', 'regionSelected failed', { err: String(err) })
        // #endregion
      })
  }
}

// #region agent log
let lastMagnifierLogTs = 0
const magLog = (message: string, data: any) => {
  const now = Date.now()
  if (now - lastMagnifierLogTs < 600) return
  lastMagnifierLogTs = now
  dbg('M1,M2,M3,M4,M5', 'RegionSelectorView.vue:updateMagnifierContent', message, data)
}
// #endregion

const updateMagnifierContent = async () => {
  // 仅在用户正在交互（拖拽/调整）时才打点，避免日志爆炸
  if ((isMouseDown.value || isMoving.value || isResizing.value) && showMagnifier.value) {
    // #region agent log
    magLog('tick', {
      isMouseDown: isMouseDown.value,
      isMoving: isMoving.value,
      isResizing: isResizing.value,
      hasMoved: hasMoved.value,
      hasCanvas: !!magnifierCanvas.value,
      isCapturing,
      sf: windowScaleFactor.value,
      zoom: magnifierZoom.value,
      selectionRect: selectionRect.value
    })
    // #endregion
  }

  if (!magnifierCanvas.value || isCapturing) return
  const ctx = magnifierCanvas.value.getContext('2d'); if (!ctx) return
  if (!baseCanvasInitialized) { 
    magnifierCanvas.value.width = magnifierCanvas.value.height = magnifierSize
    if (magnifierOverlayCanvas.value) {
      magnifierOverlayCanvas.value.width = magnifierOverlayCanvas.value.height = magnifierSize
    }
    baseCanvasInitialized = true 
  }
  
  let gPos: { x: number; y: number } | null = null
  try {
    gPos = await ipc.getGlobalMousePosition()
  } catch (err) {
    // #region agent log
    magLog('getGlobalMousePosition failed', { err: String(err) })
    // #endregion
    return
  }

  // #region agent log
  if (isMouseDown.value || isMoving.value || isResizing.value) {
    magLog('global mouse pos', { gPos })
  }
  // #endregion

  const sf = windowScaleFactor.value, zoom = magnifierZoom.value, cs = Math.max(1, Math.round((magnifierSize / zoom) * sf))
  let tx = gPos.x, ty = gPos.y
  
  if (selectionRect.value && (isResizing.value || isMoving.value)) {
    const screens = allScreens.value, minX = Math.min(...screens.map(s => s.x)), minY = Math.min(...screens.map(s => s.y))
    const r = selectionRect.value, h = resizeHandle.value || ''
    if (h.includes('w')) tx = minX + r.x * sf; else if (h.includes('e')) tx = minX + (r.x + r.width) * sf
    if (h.includes('n')) ty = minY + r.y * sf; else if (h.includes('s')) ty = minY + (r.y + r.height) * sf
  }

  const cx = tx - Math.floor(cs / 2), cy = ty - Math.floor(cs / 2)

  try {
    isCapturing = true
    // 捕获一个很小的物理像素区域
    const frame = await ipc.captureScreenRegionRaw(Math.round(cx), Math.round(cy), Math.round(cs), Math.round(cs))
    // #region agent log
    if (isMouseDown.value || isMoving.value || isResizing.value) {
      magLog('capture result', {
        cx: Math.round(cx),
        cy: Math.round(cy),
        cs: Math.round(cs),
        hasFrame: !!frame,
        frameW: frame?.width,
        frameH: frame?.height,
        rgbaLen: frame?.rgba_base64?.length
      })
    }
    // #endregion
    if (frame) {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, magnifierSize, magnifierSize)
      const img = new ImageData(new Uint8ClampedArray(atob(frame.rgba_base64).split('').map(c => c.charCodeAt(0))), frame.width, frame.height)
      const temp = document.createElement('canvas'); temp.width = frame.width; temp.height = frame.height; temp.getContext('2d')!.putImageData(img, 0, 0)
      
      // 关键修复：强制拉伸绘制，确保放大效果明显
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(temp, 0, 0, frame.width, frame.height, 0, 0, magnifierSize, magnifierSize)
      
      drawMagnifierUI(tx, ty)
    } else {
      // #region agent log
      magLog('frame is null (no image drawn)', {})
      // #endregion
    }
  } catch (err) {
    // #region agent log
    magLog('updateMagnifierContent exception', { err: String(err) })
    // #endregion
  } finally { isCapturing = false }
}

const drawMagnifierUI = (tx: number, ty: number) => {
  const ctx = magnifierOverlayCanvas.value?.getContext('2d'); if (!ctx) return
  if (magnifierOverlayCanvas.value!.width !== magnifierSize) magnifierOverlayCanvas.value!.width = magnifierOverlayCanvas.value!.height = magnifierSize
  ctx.clearRect(0, 0, magnifierSize, magnifierSize)
  
  const sf = windowScaleFactor.value
  const zoom = magnifierZoom.value
  const r = selectionRect.value
  if (!r) return

  const minX = Math.min(...allScreens.value.map(s => s.x))
  const minY = Math.min(...allScreens.value.map(s => s.y))

  // 计算选区在物理像素下的四边位置
  const left = minX + r.x * sf
  const top = minY + r.y * sf
  const right = left + r.width * sf
  const bottom = top + r.height * sf

  const centerX = magnifierSize / 2
  const centerY = magnifierSize / 2

  // 物理像素转放大镜画布坐标
  const toCanvasX = (px: number) => centerX + (px - tx) * (zoom / sf)
  const toCanvasY = (py: number) => centerY + (py - ty) * (zoom / sf)

  ctx.save()
  
  // 1. 绘制选区边缘十字线 (绿色)
  ctx.strokeStyle = '#4caf50'
  ctx.setLineDash([3, 3])
  ctx.lineWidth = 1.5

  const lx = toCanvasX(left), rx = toCanvasX(right)
  const ty_c = toCanvasY(top), by = toCanvasY(bottom)

  // 只有在放大镜视野内的边才画线
  if (lx >= 0 && lx <= magnifierSize) { ctx.beginPath(); ctx.moveTo(lx, 0); ctx.lineTo(lx, magnifierSize); ctx.stroke() }
  if (rx >= 0 && rx <= magnifierSize) { ctx.beginPath(); ctx.moveTo(rx, 0); ctx.lineTo(rx, magnifierSize); ctx.stroke() }
  if (ty_c >= 0 && ty_c <= magnifierSize) { ctx.beginPath(); ctx.moveTo(0, ty_c); ctx.lineTo(magnifierSize, ty_c); ctx.stroke() }
  if (by >= 0 && by <= magnifierSize) { ctx.beginPath(); ctx.moveTo(0, by); ctx.lineTo(magnifierSize, by); ctx.stroke() }

  // 2. 绘制中心准星 (蓝色)
  ctx.strokeStyle = 'rgba(0, 174, 255, 0.7)'
  ctx.setLineDash([5, 5])
  ctx.lineWidth = 1
  ctx.beginPath(); ctx.moveTo(0, centerY); ctx.lineTo(magnifierSize, centerY); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(centerX, 0); ctx.lineTo(centerX, magnifierSize); ctx.stroke()

  ctx.restore()

  // 3. 坐标文字显示
  ctx.fillStyle = 'rgba(0,0,0,0.7)'
  ctx.fillRect(0, 0, 110, 20)
  ctx.fillStyle = '#4caf50'
  ctx.font = '11px monospace'
  ctx.fillText(`${Math.round(tx)},${Math.round(ty)}`, 5, 14)
}

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') invoke('cancel_region_selection')
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && selectionRect.value) {
    const sf = windowScaleFactor.value, step = (e.shiftKey ? 10 : 1) / sf, r = selectionRect.value
    if (isResizing.value || isMoving.value) {
      const h = resizeHandle.value || 'se'
      if (e.key === 'ArrowLeft') { if (h.includes('w')) { r.x -= step; r.width += step } else r.width -= step }
      if (e.key === 'ArrowRight') { if (h.includes('w')) { r.x += step; r.width -= step } else r.width += step }
      if (e.key === 'ArrowUp') { if (h.includes('n')) { r.y -= step; r.height += step } else r.height -= step }
      if (e.key === 'ArrowDown') { if (h.includes('n')) { r.y += step; r.height -= step } else r.height += step }
    } else {
      if (e.key === 'ArrowLeft') r.x -= step; if (e.key === 'ArrowRight') r.x += step; if (e.key === 'ArrowUp') r.y -= step; if (e.key === 'ArrowDown') r.y += step
    }
    syncRegion(); updateMagnifierContent()
  }
}

const handleMouseLeaveInteractive = () => {}
const toggleWindowPick = () => {}
const handleRecordOrPause = async () => {
  if (!selectionRect.value) return
  
  if (isRecording.value) {
    // 切换暂停状态
    const newPaused = !isPaused.value
    await ipc.setRecordingUiState(true, newPaused)
  } else {
    try {
      // 重要：在录制前重新获取屏幕信息，确保坐标计算的准确性
      // 因为屏幕配置可能在应用运行期间发生变化
      allScreens.value = await ipc.getScreens()
      const sf = windowScaleFactor.value
      const minX = Math.min(...allScreens.value.map(s => s.x))
      const minY = Math.min(...allScreens.value.map(s => s.y))
      
      // 从 localStorage 读取输出文件夹设置，与主窗口保持一致
      const savedFolder = localStorage.getItem('recording_output_folder') || 'recordings'
      const savedFormat = localStorage.getItem('recording_format') || 'mp4'
      const timestamp = Date.now()
      const outputPath = `${savedFolder}/recording_${timestamp}.${savedFormat}`
      
      // 从 localStorage 读取主窗口的录制设置，确保参数一致
      const savedQuality = localStorage.getItem('recording_quality') || 'high'
      const savedShowCursor = localStorage.getItem('recording_show_cursor')
      const savedRecordMouse = localStorage.getItem('recording_record_mouse')
      const savedFramerate = localStorage.getItem('recording_framerate') || '30'
      const savedEncoder = localStorage.getItem('recording_encoder') || 'libx264'
      const savedBitrate = localStorage.getItem('recording_bitrate') || 'medium'
      const savedAudio = localStorage.getItem('recording_audio') || 'none'
      
      // 解析布尔值：如果 localStorage 中有值，使用该值；否则使用默认值
      // showCursor 默认为 true，recordMouse 默认为 false
      const showCursor = savedShowCursor !== null ? savedShowCursor === 'true' : true
      const recordMouse = savedRecordMouse !== null ? savedRecordMouse === 'true' : false
      
      // 区域选择器窗口的位置是 (minX, minY)，覆盖整个虚拟桌面
      // selectionRect.value 是相对于窗口的逻辑坐标
      // 需要转换为全局物理坐标（Windows 虚拟桌面坐标，可以是负数）
      // 
      // 重要：区域选择器窗口的 clientX/clientY 坐标系是从窗口左上角 (0,0) 开始的
      // 窗口本身位于虚拟桌面的 (minX, minY) 位置
      // 所以全局物理坐标 = 窗口位置 + 逻辑坐标 * 缩放因子
      const globalX = Math.round(selectionRect.value.x * sf + minX)
      const globalY = Math.round(selectionRect.value.y * sf + minY)
      const globalWidth = Math.round(selectionRect.value.width * sf)
      const globalHeight = Math.round(selectionRect.value.height * sf)
      
      console.log('录制坐标转换:', {
        selectionRect: selectionRect.value,
        sf,
        minX,
        minY,
        allScreens: allScreens.value,
        globalRect: { x: globalX, y: globalY, width: globalWidth, height: globalHeight },
        recordingOptions: { showCursor, quality: savedQuality, recordMouse }
      })
      
      await ipc.startRecording({
        mode: 'region',
        rect: {
          x: globalX,
          y: globalY,
          width: globalWidth,
          height: globalHeight
        },
        window_id: null,
        output_path: outputPath,
        show_cursor: showCursor,
        quality: savedQuality as any,
        record_mouse: recordMouse,
        framerate: savedFramerate,
        encoder: savedEncoder,
        bitrate: savedBitrate,
        audio: savedAudio
      })
      
      console.log('录屏已开始（区域模式），输出路径:', outputPath)
    } catch (err) {
      console.error('开始录制失败:', err)
    }
  }
}

const handleStopRecording = () => {
  ipc.stopRecording().catch(err => console.error('停止录制失败:', err))
}

const handleCloseSelector = () => {
  ipc.closeRegionSelector().catch(err => console.error('关闭录屏工具失败:', err))
}

const handleAppSelect = () => syncRegion()

const handleResetSelection = () => {
  const screens = allScreens.value
  if (screens.length === 0) return
  
  const primary = screens.find(s => s.is_primary) || screens[0]
  const sf = windowScaleFactor.value || 1
  const w = Math.round((primary.width / sf) * 0.6)
  const h = Math.round((primary.height / sf) * 0.6)
  const minX = Math.min(...screens.map(s => s.x))
  const minY = Math.min(...screens.map(s => s.y))
  const x = Math.round((primary.x - minX) / sf + (primary.width / sf - w) / 2)
  const y = Math.round((primary.y - minY) / sf + (primary.height / sf - h) / 2)
  
  selectionRect.value = { x, y, width: w, height: h }
  syncRegion()
}

const selectApp = async (app: ipc.AppInfo) => {
  selectedApp.value = app.name
  showAppDropdown.value = false
  
  if (app.windows && app.windows.length > 0) {
    const win = app.windows[0]
    const sf = windowScaleFactor.value
    
    // 关键：重新同步屏幕信息，确保坐标换算基准无误
    allScreens.value = await ipc.getScreens()
    const minX = Math.min(...allScreens.value.map(s => s.x))
    const minY = Math.min(...allScreens.value.map(s => s.y))
    
    // 修正 Windows 10/11 的 DWM 阴影边框
    // 这些边框在系统 API 中被计入窗口大小，但在视觉上是透明的
    let offsetX = 0;
    let offsetY = 0;
    let widthCorrection = 0;
    let heightCorrection = 0;

    if (win.is_maximized) {
      // 最大化窗口：Windows 会将窗口延伸到屏幕外约 8px 以隐藏边框
      offsetX = 8;
      offsetY = 8;
      widthCorrection = -16;
      heightCorrection = -16;
    } else {
      // 普通窗口：补偿 7px-8px 的隐形阴影区域
      // 经过对截图分析，顶部也存在微小的透明判定区，通常为 0~2px
      offsetX = 8;
      offsetY = 0; 
      widthCorrection = -16;
      heightCorrection = -8;
    }

    selectionRect.value = {
      x: (win.rect.x - minX + offsetX) / sf,
      y: (win.rect.y - minY + offsetY) / sf,
      width: (win.rect.width + widthCorrection) / sf,
      height: (win.rect.height + heightCorrection) / sf
    }
    
    syncRegion()
  } else {
    handleAppSelect()
  }
}
const getSelectedAppIcon = computed(() => {
  const app = apps.value.find(a => a.name === selectedApp.value)
  return app?.icon || null
})

const closeAppDropdown = (e: MouseEvent) => {
  if (!(e.target as HTMLElement).closest('.custom-app-selector')) {
    showAppDropdown.value = false
  }
}

let recordingStateUnlisten: (() => void) | null = null
let recordingStoppedUnlisten: (() => void) | null = null
let setRegionSelectorRectUnlisten: (() => void) | null = null

onMounted(async () => {
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('mousedown', closeAppDropdown)
  
  // 监听录制状态变化，同步 UI 按钮
  recordingStateUnlisten = await ipc.onRecordingStateChanged((state) => {
    isRecording.value = state.recording
    isPaused.value = state.paused
  })
  
  // 监听录制停止事件，记录文件保存位置
  recordingStoppedUnlisten = await ipc.onRecordingStopped((event) => {
    console.log('录制已停止，文件保存位置:', event.output_path)
  })

  // 监听主窗口发送的选区调整请求
  try {
    setRegionSelectorRectUnlisten = await listen<ipc.RecordingRect>('set-region-selector-rect', (event) => {
      const rect = event.payload
      // 这里的 rect 是屏幕物理像素坐标。
      // RegionSelectorView 窗口覆盖了所有屏幕，坐标原点在 (minX, minY)。
      // 需要转换为相对于窗口左上角的逻辑像素坐标。
      
      const sf = windowScaleFactor.value || 1
      const screens = allScreens.value
      if (screens.length === 0) return

      const minX = Math.min(...screens.map(s => s.x))
      const minY = Math.min(...screens.map(s => s.y))
      
      const newSelection = {
        x: (rect.x - minX) / sf,
        y: (rect.y - minY) / sf,
        width: rect.width / sf,
        height: rect.height / sf
      }
      
      console.log('[RegionSelector] Remote rect update:', rect, '->', newSelection)
      selectionRect.value = newSelection
      // 持久化到本地，确保下次打开也是这个位置
      localStorage.setItem('region_selector_rect', JSON.stringify(newSelection))
      // 同步给后端，以便立即更新点击穿透区域
      syncRegion()
    })
  } catch (error) {
    console.error('Failed to listen for set-region-selector-rect:', error)
  }
  
  allScreens.value = await ipc.getScreens()
  windowScaleFactor.value = await (getCurrentWindow() as any).scaleFactor()
  
  // 关键修复：初始化时立即同步一次坐标，解除后端的“初始穿透死锁”
  syncRegion()
  
  window.addEventListener('mousemove', handleMouseMoveOnly)
  // 放大镜刷新频率稍作降低，减轻 IPC 负担
  setInterval(updateMagnifierContent, 60)
  
  // 初始加载一次应用
  refreshApps()
  // 后台自动刷新频率降低到 10 秒一次，主要靠点击手动触发最新状态
  setInterval(refreshApps, 10000)
})
onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
  window.removeEventListener('mousemove', handleMouseMoveOnly)
  window.removeEventListener('mousedown', closeAppDropdown)
  if (recordingStateUnlisten) recordingStateUnlisten()
  if (recordingStoppedUnlisten) recordingStoppedUnlisten()
  if (setRegionSelectorRectUnlisten) setRegionSelectorRectUnlisten()
})
</script>

<style scoped>
.region-selector-view { position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; z-index: 9999; overflow: hidden; pointer-events: none; }
.selection-rect { position: absolute; border: 2px dashed #4caf50; z-index: 10; pointer-events: none; }
.selection-resize-border { position: absolute; top: -15px; left: -15px; right: -15px; bottom: -15px; z-index: 11; pointer-events: auto; }
.move-icon { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); cursor: move; pointer-events: auto; z-index: 12; background: rgba(0,0,0,0.4); border-radius: 50%; padding: 6px; border: 1px solid rgba(76, 175, 80, 0.5); }
.magnifier { position: fixed; border-radius: 50%; border: 2px solid #4caf50; overflow: hidden; box-shadow: 0 0 20px rgba(0,0,0,0.5); pointer-events: none; z-index: 10000; background: #000; }
.magnifier-canvas { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
.magnifier-canvas.overlay { z-index: 2; }
.selection-toolbar { position: absolute; left: 0; bottom: -50px; display: flex; align-items: center; gap: 8px; background: rgba(0, 0, 0, 0.8); padding: 6px 10px; border-radius: 6px; pointer-events: auto; border: 1px solid rgba(255,255,255,0.3); box-shadow: 0 4px 16px rgba(0,0,0,1); z-index: 99999; }
.toolbar-btn { 
  background: rgba(255, 255, 255, 0.1); 
  border: none; 
  color: white; 
  cursor: pointer; 
  padding: 6px; 
  border-radius: 4px; 
  display: flex; 
  align-items: center; 
  justify-content: center; 
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1); 
}
.toolbar-btn:hover { 
  background: rgba(255, 255, 255, 0.25); 
  transform: scale(1.1); 
}
.toolbar-btn:active { 
  transform: scale(0.9); 
}
.toolbar-btn.active { background: #4caf50; }

.record-btn:hover svg circle { fill: #ff5c5c; }
.stop-btn:hover svg rect { fill: #f0f0f0; }
.close-btn:hover { background: rgba(255, 59, 48, 0.8) !important; color: white; }

.custom-app-selector { 
  position: relative; 
  min-width: 120px; 
  max-width: 200px; 
  height: 28px; 
  background: rgba(255, 255, 255, 0.1); 
  border-radius: 4px; 
  cursor: pointer; 
  user-select: none; 
  font-size: 12px; 
  color: white; 
  display: flex; 
  align-items: center; 
  padding: 0 8px; 
  border: 1px solid rgba(255,255,255,0.2); 
  transition: all 0.2s;
}
.custom-app-selector:hover {
  background: rgba(255, 255, 255, 0.2);
  border-color: rgba(255, 255, 255, 0.4);
}
.selected-app-display { display: flex; align-items: center; gap: 6px; width: 100%; }
.selected-app-display span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; }
.app-icon { width: 16px; height: 16px; object-fit: contain; }
.app-icon-placeholder { width: 16px; height: 16px; background: rgba(255,255,255,0.1); border-radius: 2px; }
.dropdown-arrow { margin-left: 4px; opacity: 0.7; }
.app-dropdown-list { position: absolute; bottom: 34px; left: 0; width: 100%; min-width: 180px; max-height: 300px; background: rgba(0, 0, 0, 0.9); border: 1px solid #444; border-radius: 6px; overflow-y: auto; z-index: 1000; box-shadow: 0 -4px 16px rgba(0,0,0,1); }
.app-option { display: flex; align-items: center; gap: 8px; padding: 8px 10px; cursor: pointer; transition: background 0.2s; }
.app-option:hover { background: #222; }
.app-option.active { background: #1a4a1c; }
.app-option span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
