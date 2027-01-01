<template>
  <div class="region-selector-view">
    <!-- 放大镜：放在最顶层 -->
    <div v-if="showMagnifier && hasMoved && isMouseDown" class="magnifier" :style="magnifierStyle">
      <canvas ref="magnifierCanvas" class="magnifier-canvas"></canvas>
      <canvas ref="magnifierOverlayCanvas" class="magnifier-canvas overlay"></canvas>
    </div>
    
    <!-- 选区矩形：醒目翠绿取景框 + 四角微标 + 胶囊悬浮控制条 -->
    <div v-if="selectionRect" class="selection-rect" :class="{ recording: isRecording }" :style="rectStyle">
      <template v-if="!isRecording && !isFullscreenMode">
        <i class="corner-tick nw" aria-hidden="true" />
        <i class="corner-tick ne" aria-hidden="true" />
        <i class="corner-tick sw" aria-hidden="true" />
        <i class="corner-tick se" aria-hidden="true" />
      </template>

      <!-- 只有这 8 个小手柄接收鼠标；边框其余部分和选区内部全部穿透，不挡住底下的软件 -->
      <template v-if="!isRecording && !isStarting && !isFullscreenMode">
        <div
          v-for="handle in handles"
          :key="handle.dir"
          class="resize-handle"
          :class="handle.dir"
          :style="{ left: `${handle.x - SELECTION_BORDER}px`, top: `${handle.y - SELECTION_BORDER}px`, width: `${handle.width}px`, height: `${handle.height}px`, cursor: `${handle.dir}-resize` }"
          :title="t('region.resizeTip')"
          @mousedown.left.stop.prevent="startResize($event, handle.dir)"
          @dblclick.stop="handleResetSelection"
        />
      </template>

      <!-- 极简胶囊工具栏 -->
      <div
        ref="toolbarEl"
        class="selection-toolbar"
        :class="{ collapsed: toolbarCollapsed }"
        :style="toolbarStyle"
        :title="toolbarCollapsed ? undefined : t('region.toolbarTip')"
        @mousedown.left="handleToolbarMouseDown"
        @mouseenter="expandToolbar"
        @mousemove="toolbarCollapsed && expandToolbar()"
      >
        <!-- 移动选区的圆形手柄：放在工具条里，不再悬浮在选区正中央挡住内容 -->
        <button
          v-if="!isRecording && !isStarting && !isFullscreenMode && !toolbarCollapsed"
          type="button"
          class="move-icon"
          :title="t('region.moveTip')"
          :aria-label="t('region.moveTip')"
          @mousedown.left.stop.prevent="startMove"
          @dblclick.stop="handleResetSelection"
        >
          <Move :size="14" />
        </button>
        <template v-if="isRecording">
          <span class="rec-live-dot" :class="{ paused: isPaused }" aria-hidden="true" />
          <output class="toolbar-time">{{ formatElapsed(elapsedSeconds) }}</output>
        </template>
        <template v-else>
          <span v-if="isStarting || isStopping" class="toolbar-phase" role="status">
            {{ isStarting ? t('rec.startingState') : t('rec.savingState') }}
          </span>
          <span v-else-if="toolbarCollapsed" class="rec-dot-icon" aria-hidden="true" />
          <div v-else class="toolbar-coords">
            <span class="coords-size">{{ Math.round(selectionRect.width * windowScaleFactor) }} × {{ Math.round(selectionRect.height * windowScaleFactor) }}</span>
          </div>
        </template>

        <template v-if="!toolbarCollapsed">
        <span class="toolbar-divider" aria-hidden="true" />

        <button
          class="toolbar-btn record-btn"
          type="button"
          :title="!isRecording ? t('rec.start') : isPaused ? t('region.resumeTip') : t('region.pauseTip')"
          :disabled="isStarting || isStopping"
          @click.stop.prevent="handleRecordOrPause"
        >
          <template v-if="!isRecording">
            <span v-if="countdown > 0" class="toolbar-countdown">{{ countdown }}</span>
            <span v-else class="rec-dot-icon" aria-hidden="true" />
          </template>
          <template v-else>
            <Play v-if="isPaused" :size="14" />
            <Pause v-else :size="14" />
          </template>
        </button>

        <button
          v-if="isRecording || countdown > 0 || isStarting || isStopping"
          class="toolbar-btn stop-btn"
          type="button"
          :title="countdown > 0 ? t('rec.countdownCancel') : isStopping ? t('region.savingTip') : t('region.stopTip')"
          :disabled="isStopping"
          @click.stop.prevent="handleStopRecording"
        >
          <Square :size="13" />
        </button>

        <!-- 美化后的窗口吸附下拉按钮（带程序图标 + 旋转箭头 + 图标列表） -->
        <div
          v-if="!isRecording && !isStarting && !isStopping"
          class="custom-app-selector"
          :title="selectedApp || t('region.chooseAppTip')"
          @mousedown.stop
          @click.stop="toggleAppDropdown"
        >
          <button
            type="button"
            class="app-dropdown-trigger"
            :class="{ active: Boolean(selectedApp), open: showAppDropdown }"
            :aria-expanded="showAppDropdown"
            aria-haspopup="listbox"
          >
            <span class="app-trigger-icon">
              <img v-if="getSelectedAppIcon" :src="iconDataUrl(getSelectedAppIcon)" class="app-icon" alt="">
              <AppWindow v-else :size="13" />
            </span>
            <span class="app-trigger-label">{{ selectedApp || t('region.chooseApp') }}</span>
            <span class="app-trigger-caret" :class="{ open: showAppDropdown }" aria-hidden="true">
              <ChevronDown :size="11" />
            </span>
          </button>
          <div
            v-if="showAppDropdown"
            class="app-dropdown-list"
            :class="dropdownDirection"
            role="listbox"
          >
            <div v-if="!apps.length" class="app-dropdown-empty">{{ t(isFetchingApps ? 'region.loadingApps' : 'rec.noWindowsAvailable') }}</div>
            <div
              v-for="app in apps"
              :key="app.name"
              class="app-option"
              :class="{ active: selectedApp === app.name }"
              role="option"
              :aria-selected="selectedApp === app.name"
              @click.stop="selectApp(app)"
            >
              <span class="app-option-icon-wrap" :class="{ fallback: !app.icon }">
                <img v-if="app.icon" :src="iconDataUrl(app.icon)" class="app-icon" alt="">
                <AppWindow v-else :size="13" />
              </span>
              <span class="app-option-name">{{ app.name }}</span>
              <span v-if="app.window_count > 1" class="app-window-badge">{{ app.window_count }}</span>
              <Check v-if="selectedApp === app.name" :size="12" class="app-option-check" />
            </div>
          </div>
        </div>

        <button
          v-if="!isRecording && countdown === 0"
          class="toolbar-btn close-btn"
          type="button"
          :title="t('region.closeTip')"
          @click.stop.prevent="handleCloseSelector"
        >
          <X :size="14" />
        </button>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { t } from '@/shared/i18n'
import { Move, Play, Pause, Square, AppWindow, ChevronDown, Check, X } from "@lucide/vue"
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'
import * as ipc from '../../shared/ipc'
import { formatElapsed } from '../../shared/format'
import { storedCountdownSeconds, useCountdown } from '../../shared/countdown'
import { startWindowShape } from '../windowShape'
import { clampBar, intersects, placeBar, resizeHandles, screenFor, type Box, type PlacementScreen } from '../../shared/barPlacement'
import { useIdleCollapse } from '../../shared/idleCollapse'
import { isMac } from '../../shared/platform'

// --- 响应式状态 ---
const selectionRect = ref<ipc.RecordingRect | null>({ x: 100, y: 100, width: 800, height: 600 })
const isMoving = ref(false), isResizing = ref(false), resizeHandle = ref<string | null>(null), isMouseDown = ref(false)
const startPos = ref({ x: 0, y: 0 }), startRect = ref<ipc.RecordingRect | null>(null)
const windowScaleFactor = ref(1), allScreens = ref<ipc.ScreenInfo[]>([])
const showMagnifier = ref(true), magnifierSize = 128, magnifierZoom = ref(10), hasMoved = ref(false)
const magnifierCanvas = ref<HTMLCanvasElement | null>(null), magnifierOverlayCanvas = ref<HTMLCanvasElement | null>(null)
const isStarting = ref(false), isStopping = ref(false)
const isRecording = ref(false), isPaused = ref(false), apps = ref<ipc.AppInfo[]>([]), selectedApp = ref(''), isPickingWindow = ref(false)
const showAppDropdown = ref(false)
const selectorMode = ref<'fullscreen' | 'region'>(localStorage.getItem('region_selector_mode') === 'fullscreen' ? 'fullscreen' : 'region')
const isFullscreenMode = computed(() => selectorMode.value === 'fullscreen')
const toolbarEl = ref<HTMLElement | null>(null)
// 摆放位置始终按展开时的宽度算：否则收起后变窄会被当成“放得下”，来回展开收起
const measuredToolbarWidth = ref(0), collapsedToolbarWidth = ref(0)
/** 选区边框宽度：绝对定位的子元素从边框内侧算起，换算位置时要扣掉。与样式里的 border 保持一致。 */
const SELECTION_BORDER = 2.5
const TOOLBAR_HEIGHT = 36
/** 用户把工具条拖到的位置（窗口内 CSS 像素）；为 null 时自动摆放。 */
const manualToolbar = ref<{ x: number; y: number } | null>(null)
const isDraggingToolbar = ref(false)
let toolbarResizeObserver: ResizeObserver | null = null
const refreshSelectorMode = () => {
  selectorMode.value = localStorage.getItem('region_selector_mode') === 'fullscreen' ? 'fullscreen' : 'region'
}
let isCapturing = false, baseCanvasInitialized = false
const isFetchingApps = ref(false)
const lastMousePosition = ref({ x: 0, y: 0 })

const hasWindowOrigin = ref(false)
const windowOriginPhysical = ref({ x: 0, y: 0 })
// 后端同步过窗口的真实物理原点后，以它为准（macOS 上窗口只覆盖主显示器，原点不一定是虚拟桌面左上角）
let backendOriginSynced = false

// --- 核心方法 ---
const updateWindowOrigin = async () => {
  if (backendOriginSynced) return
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
  if (isFetchingApps.value) return
  isFetchingApps.value = true
  try { apps.value = await ipc.getApps() }
  catch (error) { console.error('读取窗口列表失败:', error) }
  finally { isFetchingApps.value = false }
}

// --- 计算属性 ---
const rectStyle = computed(() => selectionRect.value ? { left: `${selectionRect.value.x}px`, top: `${selectionRect.value.y}px`, width: `${selectionRect.value.width}px`, height: `${selectionRect.value.height}px` } : {})

/** 各块屏幕换算到窗口内的 CSS 像素。macOS 拿不到程序坞的位置，底部按常见高度让开。 */
const placementScreens = computed<PlacementScreen[]>(() => {
  const sf = windowScaleFactor.value || 1, origin = getOriginPhysical()
  const toLocal = (box: Box): Box => ({ x: (box.x - origin.x) / sf, y: (box.y - origin.y) / sf, width: box.width / sf, height: box.height / sf })
  if (!allScreens.value.length) {
    const whole = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }
    return [{ bounds: whole, work: whole }]
  }
  return allScreens.value.map(screen => {
    const bounds = toLocal(screen)
    const work = screen.work_area ? toLocal(screen.work_area) : { ...bounds, height: bounds.height - (isMac ? 80 : 0) }
    return { bounds, work }
  })
})
const selectionScreen = computed(() => selectionRect.value ? screenFor(selectionRect.value, placementScreens.value) : null)
const handles = computed(() => selectionRect.value ? resizeHandles(selectionRect.value, selectionScreen.value?.bounds ?? null) : [])

const toolbarSize = computed(() => ({
  width: measuredToolbarWidth.value > 20 ? measuredToolbarWidth.value : isRecording.value ? 152 : 290,
  height: TOOLBAR_HEIGHT,
}))
const toolbarPlacement = computed(() => {
  const selection = selectionRect.value
  if (!selection) return { x: 0, y: 0, overlaps: false }
  if (manualToolbar.value) {
    const box = { ...manualToolbar.value, ...toolbarSize.value }
    const area = screenFor(box, placementScreens.value)?.bounds
    const position = area ? clampBar(manualToolbar.value, toolbarSize.value, area, 4) : manualToolbar.value
    return { ...position, overlaps: intersects({ ...position, ...toolbarSize.value }, selection) }
  }
  // 全屏录制没有“选区外面”可放，直接按压住画面处理
  return placeBar(selection, toolbarSize.value, placementScreens.value)
})
const toolbarStyle = computed(() => {
  if (!selectionRect.value) return {}
  const inset = toolbarCollapsed.value && collapsedToolbarWidth.value ? (toolbarSize.value.width - collapsedToolbarWidth.value) / 2 : 0
  return {
    left: `${Math.round(toolbarPlacement.value.x + inset - selectionRect.value.x - SELECTION_BORDER)}px`,
    top: `${Math.round(toolbarPlacement.value.y - selectionRect.value.y - SELECTION_BORDER)}px`,
  }
})

// 下拉菜单朝空间够的一侧弹出（菜单最高约 280px）
const dropdownDirection = computed(() => {
  const { x, y } = toolbarPlacement.value
  const work = screenFor({ x, y, ...toolbarSize.value }, placementScreens.value)?.work
  return work && y - work.y >= 290 ? 'up' : 'down'
})

const { remaining: countdown, run: runCountdown, cancel: cancelCountdown } = useCountdown()
// 工具条压在录制画面上时，闲置几秒就缩成小标签
const canCollapseToolbar = computed(() =>
  toolbarPlacement.value.overlaps && !showAppDropdown.value && !isDraggingToolbar.value && !isMouseDown.value
  && !isStarting.value && !isStopping.value && countdown.value === 0)
const { collapsed: toolbarCollapsed, expand: expandToolbar, dispose: disposeCollapse } = useIdleCollapse(canCollapseToolbar, async () => {
  const box = toolbarEl.value?.getBoundingClientRect()
  if (!box) return false
  const cursor = await ipc.getGlobalMousePosition(), sf = windowScaleFactor.value || 1, origin = getOriginPhysical()
  const x = (cursor.x - origin.x) / sf, y = (cursor.y - origin.y) / sf
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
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
const iconDataUrl = (icon: string) => (icon.startsWith('data:') ? icon : `data:image/png;base64,${icon}`)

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

const startResize = (e: MouseEvent, dir: string) => {
  isMouseDown.value = true
  isResizing.value = true; resizeHandle.value = dir
  manualToolbar.value = null
  startPos.value = { x: e.clientX, y: e.clientY }
  startRect.value = { ...selectionRect.value! }
  window.addEventListener('mousemove', handleGlobalMouseMove)
  window.addEventListener('mouseup', endSelection)
}

const startMove = (e: MouseEvent) => {
  isMouseDown.value = true
  isMoving.value = true; 
  manualToolbar.value = null
  startPos.value = { x: e.clientX, y: e.clientY }; 
  startRect.value = { ...selectionRect.value! }
  window.addEventListener('mousemove', handleGlobalMouseMove); window.addEventListener('mouseup', endSelection)
}

// 按住工具条空白处拖动：只移开工具条本身，不动选区。
let toolbarDragOffset = { x: 0, y: 0 }
const handleToolbarMouseDown = (e: MouseEvent) => {
  e.stopPropagation()
  const target = e.target as HTMLElement
  if (target.closest('button') || target.closest('.custom-app-selector')) return
  e.preventDefault()
  showAppDropdown.value = false
  toolbarDragOffset = { x: e.clientX - toolbarPlacement.value.x, y: e.clientY - toolbarPlacement.value.y }
  isDraggingToolbar.value = true
  window.addEventListener('mousemove', dragToolbar)
  window.addEventListener('mouseup', endToolbarDrag)
}
const dragToolbar = (e: MouseEvent) => { manualToolbar.value = { x: e.clientX - toolbarDragOffset.x, y: e.clientY - toolbarDragOffset.y } }
const endToolbarDrag = () => {
  isDraggingToolbar.value = false
  window.removeEventListener('mousemove', dragToolbar)
  window.removeEventListener('mouseup', endToolbarDrag)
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
  ctx.strokeStyle = 'rgba(34, 197, 94, 0.95)'
  ctx.setLineDash([])
  ctx.lineWidth = 1
  ctx.beginPath(); ctx.moveTo(0, crossY); ctx.lineTo(canvasPx, crossY); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(crossX, 0); ctx.lineTo(crossX, canvasPx); ctx.stroke()
  ctx.restore()

  // 底部极简坐标条
  const pillH = 22 * dpr
  ctx.fillStyle = 'rgba(18, 22, 20, 0.88)'
  ctx.fillRect(0, canvasPx - pillH, canvasPx, pillH)
  ctx.fillStyle = '#86efac'
  ctx.font = `${12 * dpr}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(`${Math.round(tx)}, ${Math.round(ty)}`, canvasPx / 2, canvasPx - pillH / 2)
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

// 已录制的时长（不含暂停），由后端每秒报告
const elapsedSeconds = ref(0)
let unlistenElapsed: (() => void) | null = null, unlistenHotkey: (() => void) | null = null
// 从选区工具条开始的倒计时，也能用全局快捷键取消
onMounted(async () => { unlistenHotkey = await ipc.onRecordingHotkey(action => { if (action === 'cancel') cancelCountdown() }) })
onMounted(async () => { unlistenElapsed = await ipc.onRecordingElapsed(state => { elapsedSeconds.value = state.recording ? state.seconds : 0 }) })
// Windows：把窗口裁剪成只剩边框和工具栏，透明失效时不会整屏变白（见 windowShape.ts）
let stopWindowShape: (() => void) | null = null
onMounted(() => { stopWindowShape = startWindowShape(() => isMouseDown.value || isMoving.value || isResizing.value || isDraggingToolbar.value) })
onUnmounted(() => { unlistenElapsed?.(); unlistenHotkey?.(); stopWindowShape?.(); disposeCollapse(); endToolbarDrag(); cancelCountdown() })

const handleRecordOrPause = async () => {
  if (isStarting.value || isStopping.value) return
  if (!selectionRect.value) return
  if (isRecording.value) {
    // 暂停 / 继续：后端按分段处理，停止时自动拼成一个视频
    const pausing = !isPaused.value
    isStarting.value = true
    try { await ipc.setRecordingUiState(true, pausing); isPaused.value = pausing }
    catch (err) { alert(t(pausing ? 'rec.pauseFailed' : 'rec.resumeFailed', { error: String(err) })) }
    finally { isStarting.value = false }
  } else {
    isStarting.value = true
    try {
      const status = await ipc.getRecordingStatus()
      isRecording.value = status.recording
      if (status.recording) return
      // 开始前倒计时（和主窗口共用同一个设置）；倒数期间点停止按钮可以取消
      if (!(await runCountdown(storedCountdownSeconds()))) return
      allScreens.value = await ipc.getScreens()
      const sf = windowScaleFactor.value
      await updateWindowOrigin()
      const origin = getOriginPhysical()
      const savedFolder = localStorage.getItem('recording_output_folder') || 'recordings'
      const savedFormat = 'mp4'
      const timestamp = Date.now()
      const outputPath = `${savedFolder}/recording_${timestamp}.${savedFormat}`
      const savedQuality = localStorage.getItem('recording_quality') || 'high'
      const showCursor = localStorage.getItem('recording_show_cursor') === 'true'
      const recordMouse = localStorage.getItem('recording_editable_cursor') !== 'false'
      const globalX = Math.round(selectionRect.value.x * sf + origin.x)
      const globalY = Math.round(selectionRect.value.y * sf + origin.y)
      const mode = localStorage.getItem('region_selector_mode') === 'fullscreen' ? 'fullscreen' : 'region'
      if (mode === 'fullscreen') await ipc.closeRegionSelector()
      await ipc.startRecording({
        mode,
        screen_id: JSON.parse(localStorage.getItem('recording_screen_id') || 'null') ?? undefined,
        rect: { x: globalX, y: globalY, width: Math.round(selectionRect.value.width * sf), height: Math.round(selectionRect.value.height * sf) },
        window_id: null,
        output_path: outputPath,
        show_cursor: showCursor,
        quality: savedQuality as any,
        record_mouse: recordMouse,
        framerate: localStorage.getItem('recording_framerate') || '30',
        encoder: localStorage.getItem('recording_encoder') || 'libx264',
        bitrate: localStorage.getItem('recording_bitrate') || 'medium',
        audio: localStorage.getItem('recording_audio') || 'none',
        resolution: (localStorage.getItem('recording_resolution') || 'source') as any,
        record_keyboard: localStorage.getItem('recording_record_keyboard') !== 'false',
        record_all_keys: localStorage.getItem('recording_record_all_keys') === 'true',
        record_modifier_keys_only: localStorage.getItem('recording_record_modifier_keys_only') !== 'false'
      })
    } catch (err) { console.error('Start record failed:', err); await ipc.showRegionSelector().catch(() => {}); alert(t('rec.launchFailed', { error: String(err) })) }
    finally { isStarting.value = false; await syncRecordingStatus() }
  }
}

const handleStopRecording = async () => {
  if (cancelCountdown()) return
  if (isStopping.value) return
  isStopping.value = true
  try {
    await ipc.stopRecording()
  } catch (err) {
    console.error('Stop recording failed:', err); alert(t('rec.saveFailed', { error: String(err) }))
  } finally { isStopping.value = false; isStarting.value = false; await syncRecordingStatus() }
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
  manualToolbar.value = null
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
  manualToolbar.value = null
  selectedApp.value = app.name; showAppDropdown.value = false
  localStorage.setItem('region_selector_mode', 'region')
  refreshSelectorMode()
  if (app.windows && app.windows.length > 0) {
    const win = app.windows[0], sf = windowScaleFactor.value
    allScreens.value = await ipc.getScreens(); await updateWindowOrigin()
    const origin = getOriginPhysical()
    const rect = { x: (win.rect.x - origin.x) / sf, y: (win.rect.y - origin.y) / sf, width: win.rect.width / sf, height: win.rect.height / sf }
    // 列表读出来之后窗口可能已经最小化（系统把它放到屏幕外很远）：跟过去的话选区和工具条会一起消失
    if (placementScreens.value.some(screen => intersects(rect, screen.bounds))) selectionRect.value = rect
    else { selectedApp.value = ''; void refreshApps() }
    syncRegion()
  } else syncRegion()
}

// 先展开已有的列表，再在后台更新：读取窗口有时要好几秒，等它读完再展开的话，
// 用户多点的那一下会让菜单刚出来就收回去
const toggleAppDropdown = () => {
  showAppDropdown.value = !showAppDropdown.value
  if (showAppDropdown.value) void refreshApps()
}
const closeAppDropdown = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.custom-app-selector')) showAppDropdown.value = false }

// --- 生命周期钩子 ---
let recordingStateUnlisten: any, recordingStoppedUnlisten: any, setRegionSelectorRectUnlisten: any, originSyncUnlisten: any, movedUnlisten: any, scaleChangeUnlisten: any

let recordingStatusPoll: ReturnType<typeof setInterval> | null = null
let recordingQueryPending = false
const syncRecordingStatus = async () => {
  if (recordingQueryPending) return
  recordingQueryPending = true
  try { const status = await ipc.getRecordingStatus(); isRecording.value = status.recording; isPaused.value = status.paused }
  catch (error) { console.error('同步录制状态失败:', error) }
  finally { recordingQueryPending = false }
}
onMounted(async () => {
  refreshSelectorMode()
  await syncRecordingStatus()
  recordingStatusPoll = setInterval(() => { refreshSelectorMode(); void syncRecordingStatus() }, 1000)
  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('mousedown', closeAppDropdown)
  window.addEventListener('mousemove', handleMouseMoveOnly)
  window.addEventListener('storage', refreshSelectorMode)
  if (typeof ResizeObserver !== 'undefined') {
    toolbarResizeObserver = new ResizeObserver(entries => {
      const w = entries[0]?.borderBoxSize?.[0]?.inlineSize ?? entries[0]?.contentRect?.width ?? toolbarEl.value?.offsetWidth ?? 0
      if (w <= 0) return
      if (toolbarCollapsed.value) collapsedToolbarWidth.value = Math.round(w)
      else measuredToolbarWidth.value = Math.round(w)
    })
    if (toolbarEl.value) toolbarResizeObserver.observe(toolbarEl.value)
  }
  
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
    backendOriginSynced = true
    syncRegion()
  })
  setRegionSelectorRectUnlisten = await listen<ipc.RecordingRect>('set-region-selector-rect', async (e) => {
    refreshSelectorMode()
    const sf = windowScaleFactor.value || 1; 
    // 重要：不要在这里调用 updateWindowOrigin，因为它会去读取带有 -8px 偏移的真实窗口位置。
    // 我们应该直接使用 getOriginPhysical()，它现在会优先使用屏幕列表计算出的逻辑原点。
    const origin = getOriginPhysical()
    // 任务栏可能刚移动过或显示器有变化：换录制范围时顺便更新一次
    void ipc.getScreens().then(screens => { if (screens?.length) allScreens.value = screens }).catch(() => {})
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
  if (!isRecording.value && localStorage.getItem('region_selector_mode') !== 'region') {
    const selectedId = JSON.parse(localStorage.getItem('recording_screen_id') || 'null')
    const targets = selectedId === null ? allScreens.value : allScreens.value.filter(s => s.id === selectedId)
    if (targets.length) {
      const origin = getOriginPhysical(), sf = windowScaleFactor.value || 1
      const x = Math.min(...targets.map(s => s.x)), y = Math.min(...targets.map(s => s.y))
      selectionRect.value = { x: (x - origin.x) / sf, y: (y - origin.y) / sf,
        width: (Math.max(...targets.map(s => s.x + s.width)) - x) / sf,
        height: (Math.max(...targets.map(s => s.y + s.height)) - y) / sf }
    }
  }
  syncRegion()
  setInterval(updateMagnifierContent, 60)
  refreshApps()
  setInterval(refreshApps, 10000)
})

onUnmounted(() => {
  if (recordingStatusPoll) clearInterval(recordingStatusPoll)
  toolbarResizeObserver?.disconnect()
  toolbarResizeObserver = null
  window.removeEventListener('keydown', handleKeyDown)
  window.removeEventListener('mousemove', handleMouseMoveOnly)
  window.removeEventListener('mousedown', closeAppDropdown)
  window.removeEventListener('storage', refreshSelectorMode)
  if (recordingStateUnlisten) recordingStateUnlisten()
  if (recordingStoppedUnlisten) recordingStoppedUnlisten()
  if (setRegionSelectorRectUnlisten) setRegionSelectorRectUnlisten()
  if (originSyncUnlisten) originSyncUnlisten()
  if (movedUnlisten) movedUnlisten()
  if (scaleChangeUnlisten) scaleChangeUnlisten()
})
</script>

<style scoped>
.region-selector-view {
  position: fixed;
  inset: 0;
  z-index: 9999;
  overflow: hidden;
  pointer-events: none;
}

.selection-rect {
  position: absolute;
  border: 2.5px solid #22c55e;
  box-shadow:
    0 0 0 1px rgba(0, 0, 0, 0.58),
    0 0 12px rgba(34, 197, 94, 0.48),
    inset 0 0 0 1px rgba(255, 255, 255, 0.16);
  z-index: 10;
  pointer-events: none;
  box-sizing: border-box;
}
.selection-rect.recording {
  border-color: #22c55e;
  box-shadow:
    0 0 0 1px rgba(0, 0, 0, 0.62),
    0 0 14px rgba(34, 197, 94, 0.58);
}

.corner-tick {
  position: absolute;
  width: 14px;
  height: 14px;
  border-color: #4ade80;
  border-style: solid;
  border-width: 0;
  pointer-events: none;
  filter: drop-shadow(0 0 3px rgba(0, 0, 0, 0.68));
}
.corner-tick.nw { top: -3px; left: -3px; border-top-width: 3px; border-left-width: 3px; border-top-left-radius: 2px; }
.corner-tick.ne { top: -3px; right: -3px; border-top-width: 3px; border-right-width: 3px; border-top-right-radius: 2px; }
.corner-tick.sw { bottom: -3px; left: -3px; border-bottom-width: 3px; border-left-width: 3px; border-bottom-left-radius: 2px; }
.corner-tick.se { bottom: -3px; right: -3px; border-bottom-width: 3px; border-right-width: 3px; border-bottom-right-radius: 2px; }

.resize-handle {
  position: absolute;
  z-index: 11;
  pointer-events: auto;
}
/* 边中点手柄画一小段加粗的线，提示这里可以拖 */
.resize-handle.n::after, .resize-handle.s::after, .resize-handle.w::after, .resize-handle.e::after {
  content: '';
  position: absolute;
  border-radius: 2px;
  background: #4ade80;
  box-shadow: 0 0 3px rgba(0, 0, 0, 0.68);
}
.resize-handle.n::after, .resize-handle.s::after { left: 6px; right: 6px; height: 4px; }
.resize-handle.w::after, .resize-handle.e::after { top: 6px; bottom: 6px; width: 4px; }
.resize-handle.n::after { bottom: 0; }
.resize-handle.s::after { top: 0; }
.resize-handle.w::after { right: 0; }
.resize-handle.e::after { left: 0; }

/* 工具条里的移动手柄（正圆） */
.move-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 26px;
  width: 26px;
  height: 26px;
  margin-left: -5px;
  padding: 0;
  border: 1px solid rgba(34, 197, 94, 0.5);
  border-radius: 50%;
  background: rgba(34, 197, 94, 0.14);
  color: #4ade80;
  cursor: move;
  pointer-events: auto;
  box-sizing: border-box;
  line-height: 0;
  transition: border-color 0.14s, background-color 0.14s, color 0.14s;
}
.move-icon:hover {
  color: #dcfce7;
  border-color: #4ade80;
  background: rgba(34, 197, 94, 0.28);
}

.magnifier {
  position: fixed;
  border-radius: 50%;
  border: 2px solid #22c55e;
  overflow: hidden;
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.58), 0 0 10px rgba(34, 197, 94, 0.32);
  pointer-events: none;
  z-index: 10000;
  background: #0b0b0e;
}
.magnifier-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.magnifier-canvas.overlay {
  z-index: 2;
}

/* 极简悬浮胶囊工具栏（保持 #202024 不透明底色以兼容 Windows 窗口裁剪防白屏） */
.selection-toolbar {
  position: absolute;
  left: 0;
  top: -48px;
  height: 36px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0 7px 0 11px;
  border-radius: 999px;
  background: #202024;
  color: #f2f2f6;
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.55);
  pointer-events: auto;
  z-index: 99999;
  cursor: grab;
  white-space: nowrap;
  box-sizing: border-box;
}
.selection-toolbar:active { cursor: grabbing; }
/* 压在录制画面上又没人用时：缩成小标签 */
.selection-toolbar.collapsed {
  gap: 6px;
  height: 24px;
  margin-top: 12px;
  padding: 0 9px;
  opacity: 0.86;
}

.toolbar-coords {
  display: flex;
  align-items: center;
  user-select: none;
}
.coords-size,
.toolbar-phase {
  font-size: 12px;
  font-weight: 500;
  color: #86efac;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;
}

.toolbar-divider {
  width: 1px;
  height: 14px;
  margin: 0 2px;
  background: rgba(255, 255, 255, 0.12);
}

.rec-live-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #ef4444;
  box-shadow: 0 0 8px rgba(239, 68, 68, 0.8);
}
.rec-live-dot.paused {
  background: #f59e0b;
  box-shadow: none;
}

.toolbar-time {
  font-size: 12px;
  font-weight: 600;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}

.toolbar-btn {
  width: 26px;
  height: 26px;
  min-width: 26px;
  min-height: 26px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.07);
  color: #e4e4ec;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 0.14s, color 0.14s, transform 0.12s;
}
.toolbar-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.16);
  color: #ffffff;
}
.toolbar-btn:active:not(:disabled) {
  transform: scale(0.94);
}
.toolbar-btn:disabled {
  opacity: 0.48;
  cursor: default;
}

.rec-dot-icon {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #ef4444;
  box-shadow: 0 0 8px rgba(239, 68, 68, 0.55);
}
.record-btn:hover:not(:disabled) {
  background: rgba(239, 68, 68, 0.2);
}
.stop-btn {
  background: rgba(239, 68, 68, 0.18);
  color: #fca5a5;
}
.stop-btn:hover:not(:disabled) {
  background: #ef4444;
  color: #ffffff;
}
.close-btn:hover:not(:disabled) {
  background: rgba(239, 68, 68, 0.22);
  color: #fca5a5;
}

.toolbar-countdown {
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  color: #ef4444;
  font-variant-numeric: tabular-nums;
}

.custom-app-selector {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.app-dropdown-trigger {
  height: 26px;
  max-width: 132px;
  padding: 0 5px 0 6px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.1) 0%, rgba(255, 255, 255, 0.04) 100%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
  color: #e6e6ee;
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  transition: border-color 0.16s ease, background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
}
.app-dropdown-trigger:hover {
  border-color: rgba(74, 222, 128, 0.52);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.15) 0%, rgba(255, 255, 255, 0.07) 100%);
  color: #ffffff;
}
.app-dropdown-trigger.active {
  border-color: rgba(34, 197, 94, 0.55);
  background: rgba(34, 197, 94, 0.15);
  color: #dcfce7;
}
.app-dropdown-trigger.open {
  border-color: rgba(74, 222, 128, 0.72);
  box-shadow: 0 0 0 2px rgba(34, 197, 94, 0.22);
  color: #ffffff;
}

.app-trigger-icon {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.app-trigger-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 78px;
}
.app-trigger-caret {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #b4b4c4;
  transition: transform 0.18s ease, background-color 0.16s ease, color 0.16s ease;
}
.app-trigger-caret.open {
  transform: rotate(180deg);
  background: rgba(34, 197, 94, 0.24);
  color: #86efac;
}

.app-icon {
  width: 15px;
  height: 15px;
  object-fit: contain;
  border-radius: 3px;
  display: block;
}
.app-option-icon-wrap {
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.06);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.app-option-icon-wrap.fallback {
  color: #9696a6;
}

.app-dropdown-list {
  position: absolute;
  right: 0;
  min-width: 210px;
  max-width: 260px;
  max-height: 270px;
  padding: 5px;
  background: #202024;
  border: 1px solid rgba(255, 255, 255, 0.13);
  border-radius: 10px;
  overflow-y: auto;
  z-index: 1000;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.68);
}
.app-dropdown-list.up {
  bottom: 36px;
}
.app-dropdown-list.down {
  top: 36px;
}
.app-dropdown-empty {
  padding: 10px 8px;
  text-align: center;
  font-size: 12px;
  color: #8c8c9c;
}
.app-option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 7px;
  font-size: 12px;
  color: #d6d6e0;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}
.app-option:hover {
  background: rgba(255, 255, 255, 0.09);
  color: #ffffff;
}
.app-option.active {
  background: rgba(34, 197, 94, 0.18);
  color: #dcfce7;
}
.app-option-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.app-window-badge {
  flex-shrink: 0;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.09);
  color: #a6a6b6;
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-variant-numeric: tabular-nums;
}
.app-option-check {
  flex-shrink: 0;
  color: #4ade80;
}
</style>
