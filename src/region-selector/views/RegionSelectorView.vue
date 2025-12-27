<template>
  <div class="region-selector-view">
    <!-- 遮罩层：放在底层，负责新建选区 -->
    <div class="sc-mask" :style="maskStyle" @mousedown="handleMaskMouseDown">
      <div v-if="selectionRect" class="sc-mask-hole" :style="holeStyle"></div>
    </div>

    <!-- 放大镜：放在最顶层 -->
    <div v-if="showMagnifier && hasMoved && isMouseDown" class="magnifier" :style="magnifierStyle">
      <canvas ref="magnifierCanvas" class="magnifier-canvas"></canvas>
      <canvas ref="magnifierOverlayCanvas" class="magnifier-canvas overlay"></canvas>
    </div>
    
    <!-- 选区矩形：放在遮罩层之上 -->
    <div v-if="selectionRect" class="selection-rect" :style="rectStyle">
      <!-- 全边框感应热区 -->
      <div 
        class="selection-resize-border"
        @mousedown.stop="handleBorderMouseDown"
        @mousemove="handleBorderMouseMove"
      ></div>

      <!-- 中间移动图标 -->
      <div 
        class="move-icon"
        @mousedown.stop.prevent="startMove"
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
      <div class="selection-toolbar" :class="{ outside: !isFullscreenRect }" @mousedown.stop>
        <button class="toolbar-btn record-btn" type="button" @click.stop.prevent="handleRecordOrPause">
          <svg v-if="!isRecording" width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="7" fill="#ff3b30" /></svg>
          <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="7" y="6" width="4" height="12" rx="1" fill="#ffffff" /><rect x="13" y="6" width="4" height="12" rx="1" fill="#ffffff" /></svg>
        </button>
        <button class="toolbar-btn stop-btn" type="button" @click.stop.prevent="handleStopRecording"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="7" y="7" width="10" height="10" rx="2" fill="#ffffff" /></svg></button>
        
        <!-- 透明度滑块 -->
        <div class="opacity-slider-wrapper" @mousedown.stop>
          <input type="range" v-model.number="maskOpacity" min="0" max="0.9" step="0.01" class="opacity-slider" title="调整遮罩透明度" />
        </div>

        <!-- 自定义应用选择器 -->
        <div class="custom-app-selector" @mousedown.stop @click.stop="toggleAppDropdown">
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
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { invoke } from '@tauri-apps/api/core'
import * as ipc from '../../shared/ipc'

const selectionRect = ref<ipc.RecordingRect | null>({ x: 100, y: 100, width: 800, height: 600 })
const isMoving = ref(false), isResizing = ref(false), resizeHandle = ref<string | null>(null), isMouseDown = ref(false)
const startPos = ref({ x: 0, y: 0 }), startRect = ref<ipc.RecordingRect | null>(null)
const windowScaleFactor = ref(1), allScreens = ref<ipc.ScreenInfo[]>([])
const showMagnifier = ref(true), magnifierSize = 150, magnifierZoom = ref(12), hasMoved = ref(false)
const magnifierCanvas = ref<HTMLCanvasElement | null>(null), magnifierOverlayCanvas = ref<HTMLCanvasElement | null>(null)
const isRecording = ref(false), isPaused = ref(false), apps = ref<ipc.AppInfo[]>([]), selectedApp = ref(''), isPickingWindow = ref(false)
const maskOpacity = ref(0.35), showAppDropdown = ref(false)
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
const maskStyle = computed(() => ({ backgroundColor: `rgba(0, 0, 0, ${maskOpacity.value})` }))
const holeStyle = computed(() => {
  if (!selectionRect.value) return {}
  return {
    ...rectStyle.value,
    boxShadow: `0 0 0 9999px rgba(0, 0, 0, ${maskOpacity.value})`
  }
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

const handleMaskMouseDown = (e: MouseEvent) => {
  if (isPickingWindow.value) return
  isMouseDown.value = true
  startPos.value = { x: e.clientX, y: e.clientY }
  selectionRect.value = { x: e.clientX, y: e.clientY, width: 0, height: 0 }
  isResizing.value = true; resizeHandle.value = 'se'
  window.addEventListener('mousemove', handleGlobalMouseMove)
  window.addEventListener('mouseup', endSelection)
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

const syncRegion = () => {
  if (selectionRect.value) invoke('region_selected', { rect: { x: Math.round(selectionRect.value.x), y: Math.round(selectionRect.value.y), width: Math.round(selectionRect.value.width), height: Math.round(selectionRect.value.height) } }).catch(() => {})
}

const updateMagnifierContent = async () => {
  if (!magnifierCanvas.value || isCapturing) return
  const ctx = magnifierCanvas.value.getContext('2d'); if (!ctx) return
  if (!baseCanvasInitialized) { 
    magnifierCanvas.value.width = magnifierCanvas.value.height = magnifierSize
    if (magnifierOverlayCanvas.value) {
      magnifierOverlayCanvas.value.width = magnifierOverlayCanvas.value.height = magnifierSize
    }
    baseCanvasInitialized = true 
  }
  
  const gPos = await ipc.getGlobalMousePosition()
  const sf = windowScaleFactor.value, zoom = magnifierZoom.value, cs = Math.max(1, Math.round((magnifierSize / zoom) * sf))
  let tx = gPos.x, ty = gPos.y
  
  if (selectionRect.value && (isResizing.value || isMoving.value)) {
    const screens = allScreens.value, minX = Math.min(...screens.map(s => s.x)), minY = Math.min(...screens.map(s => s.y))
    const r = selectionRect.value, h = resizeHandle.value || ''
    if (h.includes('w')) tx = minX + r.x * sf; else if (h.includes('e')) tx = minX + (r.x + r.width) * sf
    if (h.includes('n')) ty = minY + r.y * sf; else if (h.includes('s')) ty = minY + (r.y + r.height) * sf
  }

  const cx = tx - Math.floor(cs / 2), cy = ty - Math.floor(cs / 2)
  const dx = Math.round(magnifierSize / 2 - (tx - cx) * (zoom / sf)), dy = Math.round(magnifierSize / 2 - (ty - cy) * (zoom / sf))

  try {
    isCapturing = true
    const frame = await ipc.captureScreenRegionRaw(Math.round(cx), Math.round(cy), Math.round(cs), Math.round(cs))
    if (frame) {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, magnifierSize, magnifierSize)
      const img = new ImageData(new Uint8ClampedArray(atob(frame.rgba_base64).split('').map(c => c.charCodeAt(0))), frame.width, frame.height)
      const temp = document.createElement('canvas'); temp.width = frame.width; temp.height = frame.height; temp.getContext('2d')!.putImageData(img, 0, 0)
      ctx.imageSmoothingEnabled = false; ctx.drawImage(temp, dx, dy, cs * zoom, cs * zoom)
      drawMagnifierUI(tx, ty)
    }
  } catch {} finally { isCapturing = false }
}

const drawMagnifierUI = (mx: number, my: number) => {
  const ctx = magnifierOverlayCanvas.value?.getContext('2d'); if (!ctx) return
  if (magnifierOverlayCanvas.value!.width !== magnifierSize) magnifierOverlayCanvas.value!.width = magnifierOverlayCanvas.value!.height = magnifierSize
  ctx.clearRect(0, 0, magnifierSize, magnifierSize)
  ctx.save(); ctx.strokeStyle = 'rgba(0, 174, 255, 0.7)'; ctx.setLineDash([4, 4]); const c = magnifierSize / 2
  ctx.beginPath(); ctx.moveTo(0, c); ctx.lineTo(magnifierSize, c); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(c, 0); ctx.lineTo(c, magnifierSize); ctx.stroke()
  ctx.restore()
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(0, 0, 80, 20); ctx.fillStyle = '#4caf50'; ctx.font = '10px monospace'
  ctx.fillText(`${Math.round(mx)},${Math.round(my)}`, 5, 14)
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
const handleRecordOrPause = () => {}
const handleStopRecording = () => ipc.stopRecording()
const handleAppSelect = () => syncRegion()
const selectApp = (app: ipc.AppInfo) => {
  selectedApp.value = app.name
  showAppDropdown.value = false
  
  // 自动调整选区大小和位置以匹配目标应用
  if (app.windows && app.windows.length > 0) {
    const win = app.windows[0] // 默认取该应用的主窗口
    const sf = windowScaleFactor.value
    
    // 计算虚拟桌面的物理原点（处理多屏情况）
    const minX = Math.min(...allScreens.value.map(s => s.x))
    const minY = Math.min(...allScreens.value.map(s => s.y))
    
    // 将后端的全局物理像素转换为前端的逻辑像素
    selectionRect.value = {
      x: (win.rect.x - minX) / sf,
      y: (win.rect.y - minY) / sf,
      width: win.rect.width / sf,
      height: win.rect.height / sf
    }
    
    // 立即同步更新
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

onMounted(async () => {
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('mousedown', closeAppDropdown)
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
})
</script>

<style scoped>
.region-selector-view { position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; z-index: 9999; overflow: hidden; pointer-events: none; }
.sc-mask { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: auto; z-index: 1; }
.sc-mask-hole { position: absolute; background: transparent; }
.selection-rect { position: absolute; border: 2px dashed #4caf50; z-index: 10; pointer-events: none; }
.selection-resize-border { position: absolute; top: -15px; left: -15px; right: -15px; bottom: -15px; z-index: 11; pointer-events: auto; }
.move-icon { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); cursor: move; pointer-events: auto; z-index: 12; background: rgba(0,0,0,0.4); border-radius: 50%; padding: 6px; border: 1px solid rgba(76, 175, 80, 0.5); }
.magnifier { position: fixed; border-radius: 50%; border: 2px solid #4caf50; overflow: hidden; box-shadow: 0 0 20px rgba(0,0,0,0.5); pointer-events: none; z-index: 10000; background: #000; }
.magnifier-canvas { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
.magnifier-canvas.overlay { z-index: 2; }
.selection-toolbar { position: absolute; left: 0; bottom: -50px; display: flex; align-items: center; gap: 8px; background: #111; padding: 6px 10px; border-radius: 6px; pointer-events: auto; border: 1px solid rgba(255,255,255,0.2); box-shadow: 0 4px 12px rgba(0,0,0,0.8); }
.toolbar-btn { background: #333; border: none; color: white; cursor: pointer; padding: 6px; border-radius: 4px; display: flex; align-items: center; justify-content: center; transition: background 0.2s; }
.toolbar-btn:hover { background: #444; }
.toolbar-btn.active { background: #4caf50; }

.opacity-slider-wrapper { display: flex; align-items: center; padding: 0 4px; border-left: 1px solid rgba(255,255,255,0.1); margin-left: 4px; }
.opacity-slider { width: 80px; height: 4px; cursor: pointer; accent-color: #4caf50; }

.custom-app-selector { position: relative; min-width: 120px; max-width: 200px; height: 28px; background: #222; border-radius: 4px; cursor: pointer; user-select: none; font-size: 12px; color: white; display: flex; align-items: center; padding: 0 8px; border: 1px solid rgba(255,255,255,0.1); }
.selected-app-display { display: flex; align-items: center; gap: 6px; width: 100%; }
.selected-app-display span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; }
.app-icon { width: 16px; height: 16px; object-fit: contain; }
.app-icon-placeholder { width: 16px; height: 16px; background: rgba(255,255,255,0.1); border-radius: 2px; }
.dropdown-arrow { margin-left: 4px; opacity: 0.7; }
.app-dropdown-list { position: absolute; bottom: 34px; left: 0; width: 100%; min-width: 180px; max-height: 300px; background: #222; border: 1px solid #444; border-radius: 6px; overflow-y: auto; z-index: 1000; box-shadow: 0 -4px 12px rgba(0,0,0,0.8); }
.app-option { display: flex; align-items: center; gap: 8px; padding: 8px 10px; cursor: pointer; transition: background 0.2s; }
.app-option:hover { background: #333; }
.app-option.active { background: #1a4a1c; }
.app-option span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
