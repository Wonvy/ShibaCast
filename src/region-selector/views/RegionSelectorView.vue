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
      <canvas ref="magnifierCanvas" class="magnifier-canvas magnifier-base"></canvas>
      <canvas ref="magnifierOverlayCanvas" class="magnifier-canvas magnifier-overlay"></canvas>
    </div>
    
    <div
      v-if="selectionRect"
      class="selection-rect"
      :style="rectStyle"
    >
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

      <!-- 左下角小工具栏（纯图标：录制/停止/窗口拾取） -->
      <div
        class="selection-toolbar"
        :class="{ outside: !isFullscreenRect }"
        @mouseenter="handleMouseEnterInteractive"
        @mouseleave="handleMouseLeaveInteractive"
      >
        <!-- 录制 / 暂停 / 继续（暂停时显示“播放”图标） -->
        <button
          class="toolbar-btn"
          type="button"
          @click.stop.prevent="handleRecordOrPause"
          :disabled="isStartingRecording"
        >
          <!-- 未录制：红点 -->
          <svg v-if="!isRecording" width="18" height="18" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="7" fill="#ff3b30" />
          </svg>
          <!-- 暂停中：播放 -->
          <svg v-else-if="isPaused" width="18" height="18" viewBox="0 0 24 24" fill="none">
            <path d="M9 7.5V16.5L17 12L9 7.5Z" fill="#ffffff" />
          </svg>
          <!-- 录制中：暂停 -->
          <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none">
            <rect x="7" y="6" width="4" height="12" rx="1" fill="#ffffff" />
            <rect x="13" y="6" width="4" height="12" rx="1" fill="#ffffff" />
          </svg>
        </button>

        <!-- 停止 -->
        <button
          class="toolbar-btn"
          type="button"
          @click.stop.prevent="handleStopRecording"
          :disabled="!isRecording || isStoppingRecording"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <rect x="7" y="7" width="10" height="10" rx="2" fill="#ffffff" />
          </svg>
        </button>

        <!-- 窗口拾取（spy++ 类似） -->
        <button
          class="toolbar-btn"
          type="button"
          @click.stop.prevent="toggleWindowPick"
          :class="{ active: isPickingWindow }"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <path d="M12 3V6" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
            <path d="M12 18V21" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
            <path d="M3 12H6" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
            <path d="M18 12H21" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
            <circle cx="12" cy="12" r="3" stroke="#ffffff" stroke-width="2"/>
          </svg>
        </button>

        <!-- 应用选择下拉列表 -->
        <div class="app-selector-wrapper">
          <select
            class="app-selector"
            v-model="selectedApp"
            @change="handleAppSelect"
            @click.stop
            @mousedown.stop
          >
            <option value="">选择应用</option>
            <option v-if="apps.length === 0" value="__no_apps__" disabled>（未检测到窗口，稍后重试…）</option>
            <option
              v-for="app in apps"
              :key="app.name"
              :value="app.name"
              :style="app.icon ? {
                backgroundImage: `url(data:image/png;base64,${app.icon})`,
                backgroundRepeat: 'no-repeat',
                backgroundPosition: '6px center',
                backgroundSize: '14px 14px',
                paddingLeft: '26px'
              } : { paddingLeft: '12px' }"
            >
              {{ app.name }} ({{ app.window_count }})
            </option>
          </select>
        </div>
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
        :style="{ left: `${selectionRect.x}px`, top: `${selectionRect.y - 7}px`, width: `${selectionRect.width}px`, height: '14px' }"
        @mousedown.stop="startResize('n', $event)"
        @mouseenter="handleMouseEnterInteractive"
        @mouseleave="handleMouseLeaveInteractive"
      ></div>
      <div
        class="selection-resize-border selection-resize-s"
        :style="{ left: `${selectionRect.x}px`, top: `${selectionRect.y + selectionRect.height - 7}px`, width: `${selectionRect.width}px`, height: '14px' }"
        @mousedown.stop="startResize('s', $event)"
        @mouseenter="handleMouseEnterInteractive"
        @mouseleave="handleMouseLeaveInteractive"
      ></div>
      <div
        class="selection-resize-border selection-resize-w"
        :style="{ left: `${selectionRect.x - 7}px`, top: `${selectionRect.y}px`, width: '14px', height: `${selectionRect.height}px` }"
        @mousedown.stop="startResize('w', $event)"
        @mouseenter="handleMouseEnterInteractive"
        @mouseleave="handleMouseLeaveInteractive"
      ></div>
      <div
        class="selection-resize-border selection-resize-e"
        :style="{ left: `${selectionRect.x + selectionRect.width - 7}px`, top: `${selectionRect.y}px`, width: '14px', height: `${selectionRect.height}px` }"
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
import { getCurrentWindow } from '@tauri-apps/api/window'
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
const magnifierOverlayCanvas = ref<HTMLCanvasElement | null>(null)
const magnifierSize = 220 // 放大镜大小
const magnifierZoom = ref(20) // 放大倍数（支持调节，默认更接近 Snipaste/PixPin 的“像素级放大”）
let magnifierUpdateInterval: ReturnType<typeof setInterval> | null = null

let magnifierSrcCanvas: HTMLCanvasElement | null = null
let magnifierSrcCtx: CanvasRenderingContext2D | null = null
let hasMagnifierFrame = false
let overlayRafId: number | null = null
let baseCanvasInitialized = false
let overlayCanvasInitialized = false

// 工具栏：录制/停止/窗口拾取
const isRecording = ref(false)
const isPaused = ref(false)
const isStartingRecording = ref(false)
const isStoppingRecording = ref(false)
const isPickingWindow = ref(false)
// 应用列表相关
const apps = ref<ipc.AppInfo[]>([])
const selectedApp = ref('')
let refreshAppsRetryTimer: ReturnType<typeof setTimeout> | null = null
let refreshAppsRetryCount = 0

let unlistenRecordingState: (() => void) | null = null

// region-selector 窗口屏幕位置与缩放（用于把 client 坐标转成屏幕坐标做窗口拾取）
const windowOrigin = ref({ x: 0, y: 0 })
const windowScaleFactor = ref(1)
// 所有屏幕信息（用于多屏幕坐标转换）
const allScreens = ref<ipc.ScreenInfo[]>([])

// 统一坐标系：
// - UI 的 selectionRect / 鼠标 client 坐标：都是“窗口内 CSS px（逻辑像素）”，原点为 region-selector 左上角
// - 后端（DXGI/GDI/FFmpeg）需要的：虚拟桌面“全局物理像素坐标”，原点为 Windows 虚拟桌面坐标系（可为负）
const getVirtualDesktopBoundsPx = () => {
  const screens = allScreens.value
  if (screens.length > 0) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const s of screens) {
      minX = Math.min(minX, s.x)
      minY = Math.min(minY, s.y)
      maxX = Math.max(maxX, s.x + s.width)
      maxY = Math.max(maxY, s.y + s.height)
    }
    // 调试日志：确认前端计算出的虚拟桌面边界是否正确
    console.log('Virtual Desktop Bounds (px):', { minX, minY, maxX, maxY })
    return { minX, minY, maxX, maxY }
  }
  // 回退：用窗口原点 + 当前窗口 scaleFactor 估算（不如 getScreens 准确，但至少不为 0）
  const sf = windowScaleFactor.value || 1
  const w = Math.max(1, Math.round(window.innerWidth * sf))
  const h = Math.max(1, Math.round(window.innerHeight * sf))
  return {
    minX: windowOrigin.value.x,
    minY: windowOrigin.value.y,
    maxX: windowOrigin.value.x + w,
    maxY: windowOrigin.value.y + h,
  }
}

const cssRectToGlobalPxRect = (r: Rect) => {
  const sf = windowScaleFactor.value || 1
  // 使用“窗口实际位置”作为原点更稳：即使窗口因为 fullscreen/系统限制没有移动到 minX/minY，
  // 也不会导致后端命中测试/坐标转换整体错位。
  const originX = windowOrigin.value.x
  const originY = windowOrigin.value.y

  return {
    x: Math.round(originX + r.x * sf),
    y: Math.round(originY + r.y * sf),
    width: Math.max(1, Math.round(r.width * sf)),
    height: Math.max(1, Math.round(r.height * sf)),
  }
}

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

// 用于判断是否为“全屏框”（影响工具栏是否放到框外）
const isFullscreenRect = computed(() => {
  const r = selectionRect.value
  if (!r) return false
  return (
    Math.round(r.x) === 0 &&
    Math.round(r.y) === 0 &&
    Math.round(r.width) === Math.round(window.innerWidth) &&
    Math.round(r.height) === Math.round(window.innerHeight)
  )
})

const REGION_SELECTOR_MODE_KEY = 'region_selector_mode'
const REGION_SELECTOR_RECT_KEY = 'region_selector_rect'

function clampRectToViewport(r: Rect): Rect {
  const minSize = 20
  
  // 计算虚拟桌面尺寸（多显示器支持）
  let maxW = Math.max(minSize, Math.floor(window.innerWidth))
  let maxH = Math.max(minSize, Math.floor(window.innerHeight))
  
  if (allScreens.value.length > 0) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const screen of allScreens.value) {
      minX = Math.min(minX, screen.x)
      minY = Math.min(minY, screen.y)
      maxX = Math.max(maxX, screen.x + screen.width)
      maxY = Math.max(maxY, screen.y + screen.height)
    }
    maxW = Math.max(minSize, maxX - minX)
    maxH = Math.max(minSize, maxY - minY)
  } else {
    maxW = Math.max(minSize, Math.floor(Math.max(
      window.innerWidth,
      document.documentElement.clientWidth || window.innerWidth,
      document.documentElement.scrollWidth || window.innerWidth
    )))
    maxH = Math.max(minSize, Math.floor(Math.max(
      window.innerHeight,
      document.documentElement.clientHeight || window.innerHeight,
      document.documentElement.scrollHeight || window.innerHeight
    )))
  }

  const width = Math.min(Math.max(Math.floor(r.width), minSize), maxW)
  const height = Math.min(Math.max(Math.floor(r.height), minSize), maxH)
  const x = Math.min(Math.max(Math.floor(r.x), 0), maxW - width)
  const y = Math.min(Math.max(Math.floor(r.y), 0), maxH - height)
  return { x, y, width, height }
}

function getDefaultRect(): Rect {
  // 默认给一个居中、明显可见的矩形，确保“绿色边框窗口”必定能看到
  const margin = Math.max(80, Math.floor(Math.min(window.innerWidth, window.innerHeight) * 0.12))
  return clampRectToViewport({
    x: margin,
    y: margin,
    width: window.innerWidth - margin * 2,
    height: window.innerHeight - margin * 2,
  })
}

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
    })
      .catch(err => console.error('Failed to update region:', err))
    return
  }
  
  if (isMoving.value && moveStart.value && selectionRect.value) {
    const dx = e.clientX - moveStart.value.x
    const dy = e.clientY - moveStart.value.y
    const r = moveStart.value.rect
    
    // 计算虚拟桌面尺寸（多显示器支持）
    // 优先使用 allScreens 计算，这是最准确的方式
    let virtualDesktopWidth = 0
    let virtualDesktopHeight = 0
    
    if (allScreens.value.length > 0) {
      // 计算虚拟桌面的总宽度和高度（所有屏幕的合并区域）
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      for (const screen of allScreens.value) {
        minX = Math.min(minX, screen.x)
        minY = Math.min(minY, screen.y)
        maxX = Math.max(maxX, screen.x + screen.width)
        maxY = Math.max(maxY, screen.y + screen.height)
      }
      virtualDesktopWidth = maxX - minX
      virtualDesktopHeight = maxY - minY
      
      console.log('虚拟桌面尺寸（从 allScreens）:', { 
        width: virtualDesktopWidth, 
        height: virtualDesktopHeight,
        screens: allScreens.value.map(s => ({ x: s.x, y: s.y, width: s.width, height: s.height }))
      })
    } else {
      // 如果没有屏幕信息，尝试多种方式获取虚拟桌面尺寸
      // screen.width 和 screen.height 返回主屏幕尺寸
      // 但我们需要虚拟桌面的总尺寸
      virtualDesktopWidth = Math.max(
        window.screen.width || 0,
        window.innerWidth, 
        document.documentElement.clientWidth || 0,
        document.documentElement.scrollWidth || 0,
        document.body.scrollWidth || 0
      )
      virtualDesktopHeight = Math.max(
        window.screen.height || 0,
        window.innerHeight, 
        document.documentElement.clientHeight || 0,
        document.documentElement.scrollHeight || 0,
        document.body.scrollHeight || 0
      )
      
      console.warn('使用回退方式计算虚拟桌面尺寸:', { width: virtualDesktopWidth, height: virtualDesktopHeight })
    }
    
    // 如果计算出的虚拟桌面尺寸小于窗口尺寸，使用窗口尺寸
    // 这确保至少可以使用整个窗口范围
    virtualDesktopWidth = Math.max(virtualDesktopWidth, window.innerWidth, document.documentElement.scrollWidth || 0)
    virtualDesktopHeight = Math.max(virtualDesktopHeight, window.innerHeight, document.documentElement.scrollHeight || 0)
    
    // 允许移动到虚拟桌面边界，但确保矩形不完全移出
    // 至少保留一小部分可见（10px），以便用户可以看到和操作
    const minVisible = 10
    // 最大可移动位置：虚拟桌面宽度 - 矩形宽度 - 最小可见部分
    // 例如：虚拟桌面4480，矩形640，则maxX = 4480 - 640 - 10 = 3830
    const maxX = Math.max(0, virtualDesktopWidth - r.width - minVisible)
    const maxY = Math.max(0, virtualDesktopHeight - r.height - minVisible)
    
    // 计算新位置
    let newX = r.x + dx
    let newY = r.y + dy
    
    // 限制在虚拟桌面范围内
    // 最小位置：确保至少保留 minVisible 像素可见
    newX = Math.max(minVisible - r.width, Math.min(newX, maxX))
    newY = Math.max(minVisible - r.height, Math.min(newY, maxY))
    
    // 调试日志（仅在移动距离较大时输出，避免日志过多）
    if (Math.abs(dx) > 100 || Math.abs(dy) > 100) {
      console.log('移动计算:', {
        dx, dy,
        oldX: r.x, oldY: r.y,
        newX, newY,
        rectWidth: r.width, rectHeight: r.height,
        virtualDesktopWidth, virtualDesktopHeight,
        maxX, maxY,
        screens: allScreens.value.length
      })
    }
    
    selectionRect.value = {
      x: newX,
      y: newY,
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
    })
      .catch(err => console.error('Failed to update region:', err))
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
    // 持久化，保证下次打开立刻可见
    try {
      localStorage.setItem(REGION_SELECTOR_RECT_KEY, JSON.stringify(rect))
    } catch {}
    invoke('region_selected', {
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
    })
      .catch(err => console.error('Failed to update region:', err))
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

  // 结束一次交互后持久化
  try {
    if (selectionRect.value) {
      localStorage.setItem(REGION_SELECTOR_RECT_KEY, JSON.stringify(selectionRect.value))
    }
  } catch {}
}

const startMove = async (e: MouseEvent) => {
  if (!selectionRect.value) return
  e.stopPropagation()
  e.preventDefault()
  // MouseEvent 没有 dataTransfer；preventDefault 足够避免默认拖拽行为
  
  // 点击穿透由 Rust 全局鼠标钩子命中测试控制；这里不要再主动切换，避免与后端冲突导致“点不到”
  
  // 点击移动图标拖动移动
  isMoving.value = true
  moveStart.value = {
    x: e.clientX,
    y: e.clientY,
    rect: { ...selectionRect.value },
  }

  // 进入拖拽时也先持久化一次（避免意外关闭后丢失）
  try {
    localStorage.setItem(REGION_SELECTOR_RECT_KEY, JSON.stringify(selectionRect.value))
  } catch {}
  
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
  // MouseEvent 没有 dataTransfer；preventDefault 足够避免默认拖拽行为
  if (!selectionRect.value) {
    console.log('No selection rect, returning')
    return
  }
  
  // 点击穿透由 Rust 全局鼠标钩子命中测试控制；这里不要再主动切换，避免与后端冲突导致“点不到”
  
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
  // 点击穿透由 Rust 全局鼠标钩子命中测试控制；前端 mouseenter 在穿透开启时不会触发，避免在此切换
  void e
}

const handleMouseLeaveInteractive = async () => {
  // 同上：不在前端切换穿透，避免与后端冲突
}

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    cancelSelection()
    return
  }
  if (e.key === 'Enter') {
    confirmSelection()
    return
  }

  // 方向键微调
  const moveKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']
  if (moveKeys.includes(e.key) && selectionRect.value) {
    e.preventDefault()
    e.stopPropagation()
    
    // 如果正在鼠标操作中（拖拽或缩放），仍然响应键盘微调
    // 但不再 return，而是继续执行位移逻辑
    const sf = windowScaleFactor.value || 1
    const step = e.shiftKey ? 10 : 1 // 按住 Shift 每次 10 像素
    const logicalStep = step / sf 
    
    const rect = { ...selectionRect.value }
    
    // 逻辑调整：
    // 1. 如果正在 Resizing（按住锚点），则键盘微调该锚点。
    // 2. 如果正在 Moving（按住中间或边框移动），则键盘也切换为缩放模式（默认调整右下角，或者根据按住状态决定）。
    //    根据用户需求“按住左键就是调整大小”，我们这里优先判断 resizeHandle。
    if ((isResizing.value || isMoving.value) && resizeHandle.value) {
      const handle = resizeHandle.value
      if (e.key === 'ArrowLeft') {
        if (handle.includes('w')) { rect.x -= logicalStep; rect.width += logicalStep }
        else { rect.width -= logicalStep }
      }
      else if (e.key === 'ArrowRight') {
        if (handle.includes('w')) { rect.x += logicalStep; rect.width -= logicalStep }
        else { rect.width += logicalStep }
      }
      else if (e.key === 'ArrowUp') {
        if (handle.includes('n')) { rect.y -= logicalStep; rect.height += logicalStep }
        else { rect.height -= logicalStep }
      }
      else if (e.key === 'ArrowDown') {
        if (handle.includes('n')) { rect.y += logicalStep; rect.height -= logicalStep }
        else { rect.height += logicalStep }
      }
    } else {
      // 没有任何鼠标按住动作时，才是平移
      if (e.key === 'ArrowLeft') rect.x -= logicalStep
      if (e.key === 'ArrowRight') rect.x += logicalStep
      if (e.key === 'ArrowUp') rect.y -= logicalStep
      if (e.key === 'ArrowDown') rect.y += logicalStep
    }
    
    selectionRect.value = rect
    // 1. 立即同步到后端
    invoke('region_selected', {
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
    })
    // 2. 立即强制刷新放大镜，不等待下一个轮询周期
    updateMagnifierContent()
    return
  }

  // 放大镜倍率调节：+ / -
  if (showMagnifier.value) {
    if (e.key === '+' || e.key === '=') {
      magnifierZoom.value = Math.min(40, magnifierZoom.value + 2)
      e.preventDefault()
      updateMagnifierContent()
      return
    }
    if (e.key === '-' || e.key === '_') {
      magnifierZoom.value = Math.max(4, magnifierZoom.value - 2)
      e.preventDefault()
      updateMagnifierContent()
      return
    }
  }
}


const buildOutputPath = () => {
  const timestamp = Date.now()
  const folder = localStorage.getItem('recording_output_folder') || 'recordings'
  const cleanFolder = folder.replace(/[\\\/]+$/, '')
  return `${cleanFolder}/recording_${timestamp}.mp4`
}

const handleRecordOrPause = async () => {
  // 录制中：点击 = 暂停（仅 UI 同步；真正暂停能力后续接入）
  if (isRecording.value && !isPaused.value) {
    isPaused.value = true
    ipc.setRecordingUiState(true, true).catch(err => console.error('Failed to set recording ui state (pause from toolbar):', err))
    return
  }
  // 暂停中：点击 = 继续（仅 UI 同步）
  if (isRecording.value && isPaused.value) {
    isPaused.value = false
    ipc.setRecordingUiState(true, false).catch(err => console.error('Failed to set recording ui state (resume from toolbar):', err))
    return
  }
  if (!selectionRect.value) return
  if (isStartingRecording.value) return

  isStartingRecording.value = true
  try {
    // 确保区域选择器窗口在录制时关闭
    try {
      await ipc.closeRegionSelector()
    } catch (err) {
      console.error('Failed to close region selector:', err)
    }
    
    // 使用区域模式，只录制绿色边框区域内的画面
    const globalRect = cssRectToGlobalPxRect(selectionRect.value)
    await ipc.startRecording({
      mode: 'region',
      rect: {
        x: globalRect.x,
        y: globalRect.y,
        width: globalRect.width,
        height: globalRect.height,
      },
      window_id: null,
      output_path: buildOutputPath(),
      show_cursor: true,
      quality: 'high',
    })
  } catch (err) {
    console.error('Failed to start recording from region-selector toolbar:', err)
  } finally {
    isStartingRecording.value = false
  }
}

const handleStopRecording = async () => {
  if (!isRecording.value || isStoppingRecording.value) return
  isStoppingRecording.value = true
  try {
    await ipc.stopRecording()
  } catch (err) {
    console.error('Failed to stop recording from region-selector toolbar:', err)
  } finally {
    isStoppingRecording.value = false
  }
}

const toScreenPoint = (clientX: number, clientY: number) => {
  const sf = windowScaleFactor.value || 1
  // 计算相对于窗口的物理坐标
  const relativeX = clientX * sf
  const relativeY = clientY * sf
  
  // 基础转换：窗口位置 + 相对坐标
  let screenX = Math.round(windowOrigin.value.x + relativeX)
  let screenY = Math.round(windowOrigin.value.y + relativeY)
  
  // 多屏幕处理：检查转换后的坐标是否在窗口所在屏幕的范围内
  // 如果不在，说明窗口可能只覆盖了部分屏幕，需要找到鼠标实际所在的屏幕
  const screens = allScreens.value
  if (screens.length > 1) {
    // 找到窗口所在的屏幕
    const windowScreen = screens.find(s => 
      windowOrigin.value.x >= s.x && windowOrigin.value.x < s.x + s.width &&
      windowOrigin.value.y >= s.y && windowOrigin.value.y < s.y + s.height
    )
    
    if (windowScreen) {
      // 检查转换后的坐标是否在窗口所在屏幕范围内
      const inWindowScreen = screenX >= windowScreen.x && 
                            screenX < windowScreen.x + windowScreen.width &&
                            screenY >= windowScreen.y && 
                            screenY < windowScreen.y + windowScreen.height
      
      // 如果不在窗口所在屏幕，说明鼠标可能在另一个屏幕上
      // 这种情况下，我们需要找到包含该 client 坐标的屏幕
      // 但由于窗口可能只覆盖主屏幕，clientX/clientY 可能无法直接映射到副屏幕
      // 我们需要使用全局鼠标位置，或者确保窗口覆盖所有屏幕
      
      if (!inWindowScreen) {
        // 尝试找到包含该坐标的屏幕
        // 注意：如果窗口只覆盖主屏幕，而鼠标在副屏幕上，
        // clientX/clientY 可能是负数或超出窗口范围
        // 这种情况下，我们需要使用全局鼠标位置 API
        
        // 暂时先使用基础转换，如果检测不到窗口，可能是坐标转换的问题
        // 后续可以考虑使用全局鼠标位置 API
        console.warn('坐标不在窗口所在屏幕范围内，可能鼠标在另一个屏幕上', {
          screenX,
          screenY,
          windowScreen: windowScreen,
          clientX,
          clientY,
          windowOrigin: windowOrigin.value
        })
      }
    }
  }
  
  return {
    x: screenX,
    y: screenY,
    sf,
  }
}

const applyWindowRectToSelection = async (win: ipc.WindowInfo) => {
  // 检查窗口是否有效：窗口太小或不在屏幕内，不移动绿色边框
  const MIN_WINDOW_SIZE = 50 // 最小窗口大小（像素）
  
  // 检查窗口大小
  if (win.rect.width < MIN_WINDOW_SIZE || win.rect.height < MIN_WINDOW_SIZE) {
    console.log('窗口太小，跳过:', { width: win.rect.width, height: win.rect.height })
    return
  }
  
  // 检查窗口是否在任何屏幕内
  if (allScreens.value.length > 0) {
    let isOnAnyScreen = false
    for (const screen of allScreens.value) {
      const winRight = win.rect.x + win.rect.width
      const winBottom = win.rect.y + win.rect.height
      const screenRight = screen.x + screen.width
      const screenBottom = screen.y + screen.height
      
      // 检查窗口是否与屏幕有重叠
      if (win.rect.x < screenRight && winRight > screen.x &&
          win.rect.y < screenBottom && winBottom > screen.y) {
        isOnAnyScreen = true
        break
      }
    }
    
    if (!isOnAnyScreen) {
      console.log('窗口不在任何屏幕内，跳过:', { x: win.rect.x, y: win.rect.y, width: win.rect.width, height: win.rect.height })
      return
    }
  }
  
  // 检查窗口是否可见（如果后端提供了这个信息）
  // 注意：WindowInfo 可能没有 is_visible 属性，所以使用可选链
  if ('is_visible' in win && win.is_visible === false && !('is_minimized' in win && win.is_minimized)) {
    console.log('窗口不可见，跳过')
    return
  }
  
  const sf = windowScaleFactor.value || 1
  
  // 计算虚拟桌面边界（如果有多屏幕）
  let virtualDesktopOrigin = { x: 0, y: 0 }
  if (allScreens.value.length > 0) {
    let minScreenX = Infinity, minScreenY = Infinity
    for (const screen of allScreens.value) {
      minScreenX = Math.min(minScreenX, screen.x)
      minScreenY = Math.min(minScreenY, screen.y)
    }
    virtualDesktopOrigin = { x: minScreenX, y: minScreenY }
  }
  
  // 窗口现在应该覆盖整个虚拟桌面，windowOrigin 应该等于 virtualDesktopOrigin
  // 使用虚拟桌面原点作为参考（更可靠）
  const effectiveOrigin = virtualDesktopOrigin.x !== 0 || virtualDesktopOrigin.y !== 0 
    ? virtualDesktopOrigin 
    : windowOrigin.value
  
  const x = (win.rect.x - effectiveOrigin.x) / sf
  const y = (win.rect.y - effectiveOrigin.y) / sf
  const width = win.rect.width / sf
  const height = win.rect.height / sf

  selectionRect.value = {
    x: Math.max(0, Math.round(x)),
    y: Math.max(0, Math.round(y)),
    width: Math.max(10, Math.round(width)),
    height: Math.max(10, Math.round(height)),
  }

  const rect = selectionRect.value
  if (rect) {
    invoke('region_selected', {
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
    })
      .catch(err => console.error('Failed to update region from window pick:', err))
  }
}

const applyAppWindowsToSelection = async (appWindows: ipc.WindowInfo[]) => {
  if (appWindows.length === 0) return
  
  const MIN_WINDOW_SIZE = 50 // 最小窗口大小（像素）
  
  // 过滤掉太小或不在屏幕内的窗口
  const validWindows = appWindows.filter(win => {
    // 检查窗口大小
    if (win.rect.width < MIN_WINDOW_SIZE || win.rect.height < MIN_WINDOW_SIZE) {
      return false
    }
    
    // 检查窗口是否在任何屏幕内
    if (allScreens.value.length > 0) {
      let isOnAnyScreen = false
      for (const screen of allScreens.value) {
        const winRight = win.rect.x + win.rect.width
        const winBottom = win.rect.y + win.rect.height
        const screenRight = screen.x + screen.width
        const screenBottom = screen.y + screen.height
        
        // 检查窗口是否与屏幕有重叠
        if (win.rect.x < screenRight && winRight > screen.x &&
            win.rect.y < screenBottom && winBottom > screen.y) {
          isOnAnyScreen = true
          break
        }
      }
      
      if (!isOnAnyScreen) {
        return false
      }
    }
    
    // 检查窗口是否可见（如果后端提供了这个信息）
    // 注意：WindowInfo 可能没有 is_visible 属性，所以使用可选链
    if ('is_visible' in win && win.is_visible === false && !('is_minimized' in win && win.is_minimized)) {
      return false
    }
    
    return true
  })
  
  if (validWindows.length === 0) {
    console.log('没有有效的窗口，跳过')
    return
  }
  
  const sf = windowScaleFactor.value || 1
  
  // 计算所有有效窗口的合并区域（屏幕坐标）
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  
  for (const win of validWindows) {
    const x1 = win.rect.x
    const y1 = win.rect.y
    const x2 = x1 + win.rect.width
    const y2 = y1 + win.rect.height
    
    minX = Math.min(minX, x1)
    minY = Math.min(minY, y1)
    maxX = Math.max(maxX, x2)
    maxY = Math.max(maxY, y2)
  }
  
  // 计算虚拟桌面边界（如果有多屏幕）
  let virtualDesktopOrigin = { x: 0, y: 0 }
  if (allScreens.value.length > 0) {
    let minScreenX = Infinity, minScreenY = Infinity
    for (const screen of allScreens.value) {
      minScreenX = Math.min(minScreenX, screen.x)
      minScreenY = Math.min(minScreenY, screen.y)
    }
    virtualDesktopOrigin = { x: minScreenX, y: minScreenY }
  }
  
  // 使用虚拟桌面原点作为参考（更可靠）
  const effectiveOrigin = virtualDesktopOrigin.x !== 0 || virtualDesktopOrigin.y !== 0 
    ? virtualDesktopOrigin 
    : windowOrigin.value
  
  const x = (minX - effectiveOrigin.x) / sf
  const y = (minY - effectiveOrigin.y) / sf
  const width = (maxX - minX) / sf
  const height = (maxY - minY) / sf
  
  selectionRect.value = {
    x: Math.max(0, Math.round(x)),
    y: Math.max(0, Math.round(y)),
    width: Math.max(10, Math.round(width)),
    height: Math.max(10, Math.round(height)),
  }
  
  const rect = selectionRect.value
  if (rect) {
    invoke('region_selected', {
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
    })
      .catch(err => console.error('Failed to update region from app select:', err))
  }
}

const handleAppSelect = async () => {
  if (!selectedApp.value) return
  
  // 重新获取窗口列表，确保获取最新的窗口位置
  try {
    await refreshApps()
  } catch (err) {
    console.error('Failed to refresh apps when selecting:', err)
  }
  
  // 从最新列表中查找选中的应用
  const app = apps.value.find(a => a.name === selectedApp.value)
  if (app && app.windows.length > 0) {
    // 尝试激活应用的第一个窗口，避免被遮挡
    const firstWin = app.windows[0]
    if (firstWin?.id) {
      ipc.focusWindow(firstWin.id).catch((err: unknown) => console.warn('focus window failed:', err))
    }

    await applyAppWindowsToSelection(app.windows)
  } else {
    console.warn('应用未找到或没有窗口:', selectedApp.value)
  }
}

const refreshApps = async () => {
  try {
    const appList = await ipc.getApps()
    apps.value = appList
  } catch (err) {
    console.error('Failed to get apps:', err)
  }
}

const scheduleRefreshAppsRetry = () => {
  // 最多重试 6 次（约 6 秒），避免一直占用
  if (refreshAppsRetryCount >= 6) return
  if (refreshAppsRetryTimer) return

  refreshAppsRetryTimer = setTimeout(async () => {
    refreshAppsRetryTimer = null
    refreshAppsRetryCount += 1
    await refreshApps()
    if (apps.value.length === 0) {
      scheduleRefreshAppsRetry()
    }
  }, 1000)
}

// 窗口拾取相关变量
let windowPickMoveHandler: ((e: MouseEvent) => void) | null = null
let windowPickClickHandler: ((e: MouseEvent) => void) | null = null
let lastDetectedWindow: ipc.WindowInfo | null = null
let windowPickRafId: number | null = null
let windowPickPendingDetection: { clientX: number; clientY: number } | null = null
let windowPickIsDetecting = false

const toggleWindowPick = async () => {
  // 如果已经在捕捉状态，结束捕捉
  if (isPickingWindow.value) {
    await stopWindowPick()
    return
  }

  // 开始捕捉
  await startWindowPick()
}

const startWindowPick = async () => {
  if (isPickingWindow.value) return
  isPickingWindow.value = true

  try {
    await ipc.setRegionSelectorClickThrough(false)
  } catch (err) {
    console.error('Failed to disable click through for window pick:', err)
  }

  document.body.style.cursor = 'crosshair'

  // 鼠标移动时实时检测窗口
  const performDetection = async () => {
    if (!isPickingWindow.value || !windowPickPendingDetection) {
      windowPickRafId = null
      return
    }
    
    windowPickPendingDetection = null
    
    windowPickIsDetecting = true
    try {
      // 使用全局鼠标位置，而不是窗口内的 client 坐标
      // 这样可以正确处理多屏幕的情况
      const globalPos = await ipc.getGlobalMousePosition()
      const win = await ipc.getWindowAtPoint(globalPos.x, globalPos.y)
      if (win) {
        // 只有当窗口信息发生变化时才更新，避免频繁更新
        if (!lastDetectedWindow || 
            lastDetectedWindow.id !== win.id ||
            lastDetectedWindow.rect.x !== win.rect.x ||
            lastDetectedWindow.rect.y !== win.rect.y ||
            lastDetectedWindow.rect.width !== win.rect.width ||
            lastDetectedWindow.rect.height !== win.rect.height) {
          lastDetectedWindow = win
          await applyWindowRectToSelection(win)
        }
      }
    } catch (err) {
      console.error('Failed to detect window at point:', err)
    } finally {
      windowPickIsDetecting = false
      // 如果还有待处理的检测，继续处理
      if (windowPickPendingDetection && isPickingWindow.value) {
        windowPickRafId = requestAnimationFrame(performDetection)
      } else {
        windowPickRafId = null
      }
    }
  }
  
  windowPickMoveHandler = (ev: MouseEvent) => {
    if (!isPickingWindow.value) return
    
    lastMousePosition.x = ev.clientX
    lastMousePosition.y = ev.clientY
    
    // 保存最新的鼠标位置
    windowPickPendingDetection = { clientX: ev.clientX, clientY: ev.clientY }
    
    // 如果正在检测，跳过本次（避免并发）
    if (windowPickIsDetecting) {
      return
    }
    
    // 如果还没有安排检测，使用 requestAnimationFrame 获得更流畅的响应
    if (!windowPickRafId) {
      windowPickRafId = requestAnimationFrame(performDetection)
    }
  }

  // 点击时结束捕捉（包括点击按钮）
  windowPickClickHandler = async (ev: MouseEvent) => {
    if (!isPickingWindow.value) return
    
    // 点击任意位置都结束捕捉状态
    await stopWindowPick()
  }

  document.addEventListener('mousemove', windowPickMoveHandler, { passive: true })
  document.addEventListener('click', windowPickClickHandler, { passive: true })
  
  // 立即检测一次当前鼠标位置的窗口
  try {
    // 使用全局鼠标位置
    const globalPos = await ipc.getGlobalMousePosition()
    const win = await ipc.getWindowAtPoint(globalPos.x, globalPos.y)
    if (win) {
      lastDetectedWindow = win
      await applyWindowRectToSelection(win)
    }
  } catch (err) {
    console.error('Failed to detect initial window:', err)
  }
}

const stopWindowPick = async () => {
  if (!isPickingWindow.value) return
  
  isPickingWindow.value = false
  lastDetectedWindow = null

  // 取消待处理的检测
  if (windowPickRafId !== null) {
    cancelAnimationFrame(windowPickRafId)
    windowPickRafId = null
  }
  windowPickPendingDetection = null
  windowPickIsDetecting = false

  // 移除事件监听器
  if (windowPickMoveHandler) {
    document.removeEventListener('mousemove', windowPickMoveHandler)
    windowPickMoveHandler = null
  }
  if (windowPickClickHandler) {
    document.removeEventListener('click', windowPickClickHandler)
    windowPickClickHandler = null
  }

  // 恢复光标
  document.body.style.cursor = ''

  // 恢复点击穿透
  try {
    await ipc.setRegionSelectorClickThrough(true)
  } catch (err) {
    console.error('Failed to restore click through after window pick:', err)
  }
}

// 放大镜相关函数
const updateMagnifierPosition = (mouseX: number, mouseY: number) => {
  // 放大镜显示在鼠标右下方，如果超出屏幕则显示在左上方
  const offset = 24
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

const renderMagnifier = (
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource | null,
  drawX: number,
  drawY: number,
  captureSize: number,
  mouseX: number,
  mouseY: number
) => {
  // 背景
  ctx.clearRect(0, 0, magnifierSize, magnifierSize)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, magnifierSize, magnifierSize)

  if (source) {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(
      source,
      drawX,
      drawY,
      captureSize * magnifierZoom.value,
      captureSize * magnifierZoom.value
    )

    // 高亮鼠标所在像素：改为浅蓝色
    const center = magnifierSize / 2
    const half = magnifierZoom.value / 2
    ctx.strokeStyle = 'rgba(0, 174, 255, 0.8)'
    ctx.lineWidth = 1
    ctx.strokeRect(
      Math.round(center - half),
      Math.round(center - half),
      magnifierZoom.value,
      magnifierZoom.value
    )
  }

  // 十字线 + 坐标（即使没有图，也能看见）
  drawCrosshair(ctx)
  ctx.fillStyle = '#4caf50'
  ctx.font = '10px monospace'
  ctx.fillText(`${Math.round(mouseX)}, ${Math.round(mouseY)}  x${magnifierZoom.value}`, 5, 15)
}

const drawOverlay = (
  ctx: CanvasRenderingContext2D,
  mouseX: number,
  mouseY: number
) => {
  ctx.clearRect(0, 0, magnifierSize, magnifierSize)

  // Snipaste/PixPin 风格：中心十字 + 像素网格（更利于对齐）
  const center = magnifierSize / 2
  const z = magnifierZoom.value

  // 网格（以当前倍率为像素单元）
  ctx.strokeStyle = 'rgba(255,255,255,0.12)'
  ctx.lineWidth = 1
  if (z >= 6) {
    for (let i = 0; i <= magnifierSize; i += z) {
      ctx.beginPath()
      ctx.moveTo(i + 0.5, 0)
      ctx.lineTo(i + 0.5, magnifierSize)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(0, i + 0.5)
      ctx.lineTo(magnifierSize, i + 0.5)
      ctx.stroke()
    }
  }

  // 中心像素框：改为浅蓝色半透明
  ctx.strokeStyle = 'rgba(0, 174, 255, 0.6)'
  ctx.lineWidth = 1.5
  ctx.strokeRect(Math.round(center - z / 2), Math.round(center - z / 2), z, z)

  // 十字线：改为浅蓝色虚线
  ctx.strokeStyle = 'rgba(0, 174, 255, 0.7)'
  ctx.lineWidth = 1
  ctx.setLineDash([4, 4])
  ctx.beginPath()
  ctx.moveTo(0, center + 0.5)
  ctx.lineTo(magnifierSize, center + 0.5)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(center + 0.5, 0)
  ctx.lineTo(center + 0.5, magnifierSize)
  ctx.stroke()
  ctx.setLineDash([]) // 重置虚线

  // 顶部尺寸（截图里类似 “72 x 22”）
  ctx.fillStyle = 'rgba(0,0,0,0.7)'
  ctx.fillRect(0, 0, 70, 18)
  ctx.fillStyle = '#fff'
  ctx.font = '12px monospace'
  ctx.fillText(`${magnifierZoom.value}x`, 6, 13)

  // 底部坐标
  ctx.fillStyle = 'rgba(0,0,0,0.7)'
  ctx.fillRect(0, magnifierSize - 18, magnifierSize, 18)
  ctx.fillStyle = '#fff'
  ctx.font = '12px monospace'
  ctx.fillText(`${mouseX}, ${mouseY}`, 6, magnifierSize - 5)
}

const startOverlayLoop = () => {
  if (overlayRafId) cancelAnimationFrame(overlayRafId)
  const tick = () => {
    if (!showMagnifier.value) {
      overlayRafId = null
      return
    }
    const canvas = magnifierOverlayCanvas.value
    const ctx = canvas?.getContext('2d')
    if (canvas && ctx) {
      // 避免每帧 resize（会清空造成“闪”的主观感受）
      if (!overlayCanvasInitialized || canvas.width !== magnifierSize || canvas.height !== magnifierSize) {
        canvas.width = magnifierSize
        canvas.height = magnifierSize
        overlayCanvasInitialized = true
      }
      const mouseX = Math.round(lastMousePosition.x)
      const mouseY = Math.round(lastMousePosition.y)
      drawOverlay(ctx, mouseX, mouseY)
    }
    overlayRafId = requestAnimationFrame(tick)
  }
  overlayRafId = requestAnimationFrame(tick)
}

const stopOverlayLoop = () => {
  if (overlayRafId) cancelAnimationFrame(overlayRafId)
  overlayRafId = null
}

const decodeBase64ToBytes = (b64: string): Uint8Array => {
  const bin = atob(b64)
  const len = bin.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

const updateMagnifierContent = async () => {
  if (!magnifierCanvas.value || !showMagnifier.value) return
  if (isCapturing) return // 如果正在捕获，跳过本次更新
  
  const canvas = magnifierCanvas.value
  const ctx = canvas.getContext('2d')
  if (!ctx) return
 
  // 关键：不要每次 tick 都重设 canvas.width/height（会清空底图导致频闪）
  if (!baseCanvasInitialized || canvas.width !== magnifierSize || canvas.height !== magnifierSize) {
    canvas.width = magnifierSize
    canvas.height = magnifierSize
    baseCanvasInitialized = true
  }
  
  // 适配 DPI：让同样的 UI 大小在高 DPI 下捕获更多物理像素
  const sf = windowScaleFactor.value || 1
  const zoom = magnifierZoom.value || 2
  // captureSize 表示我们要从屏幕上截取的“物理像素区域”的大小
  const captureSize = Math.max(1, Math.round((magnifierSize / zoom) * sf))

  // 使用系统全局鼠标坐标（物理像素），这是最可靠的数据源，不受 CSS 缩放干扰
  // 注意：后端返回的是元组 (i32, i32)，在前端体现为数组 [x, y]
  const globalPos = await ipc.getGlobalMousePosition() as unknown as [number, number]
  const mousePxX = Math.round(globalPos[0])
  const mousePxY = Math.round(globalPos[1])

  // 获取虚拟桌面边界（物理像素）
  const bounds = getVirtualDesktopBoundsPx()
  
  // 计算捕获中心点（物理像素）
  // 需求：如果是拖拽点，中心应为顶点/边框位置，而不是鼠标位置
  let targetPxX = mousePxX
  let targetPxY = mousePxY

  if (selectionRect.value) {
    const rect = selectionRect.value
    const sf = windowScaleFactor.value || 1
    const bounds = getVirtualDesktopBoundsPx()
    // 换算选区的全局物理坐标
    const rectPx = {
      x: bounds.minX + rect.x * sf,
      y: bounds.minY + rect.y * sf,
      w: rect.width * sf,
      h: rect.height * sf
    }

    if (isResizing.value && resizeHandle.value) {
      const handle = resizeHandle.value
      // 根据不同的 handle 锁定中心到选区边缘
      if (handle.includes('w')) targetPxX = rectPx.x
      else if (handle.includes('e')) targetPxX = rectPx.x + rectPx.w
      else targetPxX = rectPx.x + rectPx.w / 2

      if (handle.includes('n')) targetPxY = rectPx.y
      else if (handle.includes('s')) targetPxY = rectPx.y + rectPx.h
      else targetPxY = rectPx.y + rectPx.h / 2
    } else if (isMoving.value) {
      // 移动时，让十字线锁定在鼠标最接近的一条边或中心
      // 简单起见，先锁定在鼠标位置（因为鼠标通常就在边框上），后续可优化为锁定到最近边
    }
  }

  // 以目标点为中心计算截取框（物理像素）
  const captureX = targetPxX - Math.floor(captureSize / 2)
  const captureY = targetPxY - Math.floor(captureSize / 2)

  // 渲染位置计算
  const drawX = Math.round(magnifierSize / 2 - (targetPxX - captureX) * (zoom / sf))
  const drawY = Math.round(magnifierSize / 2 - (targetPxY - captureY) * (zoom / sf))

  // 重要：避免频闪
  if (!hasMagnifierFrame) {
    renderMagnifier(ctx, null, drawX, drawY, captureSize, targetPxX, targetPxY)
  }
  
  try {
    isCapturing = true
    // 优先走 DXGI raw RGBA
    try {
      const frame = await ipc.captureScreenRegionRaw(
        Math.round(captureX),
        Math.round(captureY),
        Math.round(captureSize),
        Math.round(captureSize)
      )

      if (!frame) {
        if (hasMagnifierFrame) return
        throw new Error('DXGI no frame yet')
      }

      if (showMagnifier.value && frame.width > 0 && frame.height > 0) {
        const bytes = decodeBase64ToBytes(frame.rgba_base64)
        const clamped = new Uint8ClampedArray(bytes)
        const imgData = new ImageData(clamped, frame.width, frame.height)

        if (!magnifierSrcCanvas) magnifierSrcCanvas = document.createElement('canvas')
        if (!magnifierSrcCtx) magnifierSrcCtx = magnifierSrcCanvas.getContext('2d')

        if (magnifierSrcCanvas && magnifierSrcCtx) {
          magnifierSrcCanvas.width = frame.width
          magnifierSrcCanvas.height = frame.height
          magnifierSrcCtx.putImageData(imgData, 0, 0)

          hasMagnifierFrame = true
          renderMagnifier(ctx, magnifierSrcCanvas, drawX, drawY, captureSize, targetPxX, targetPxY)
          return
        }
      }
    } catch (err) {
      // DXGI 失败回退 PNG
    }

    const imageData = await ipc.captureScreenRegion(
      Math.round(captureX),
      Math.round(captureY),
      Math.round(captureSize),
      Math.round(captureSize)
    )

    if (imageData && showMagnifier.value) {
      const img = new Image()
      img.onload = () => {
        if (!showMagnifier.value) return
        hasMagnifierFrame = true
        renderMagnifier(ctx, img, drawX, drawY, captureSize, targetPxX, targetPxY)
      }
      img.src = imageData
    }
  } catch (err) {
    console.error('Failed to update magnifier:', err)
  } finally {
    isCapturing = false
  }
}

const drawCrosshair = (ctx: CanvasRenderingContext2D) => {
  // 改为浅蓝色半透明
  ctx.strokeStyle = 'rgba(0, 174, 255, 0.6)'
  ctx.lineWidth = 1
  // 设置虚线效果：4px 实线，4px 空白
  ctx.setLineDash([4, 4])
  
  const center = magnifierSize / 2
  
  // 绘制横向虚线（横跨整个放大镜）
  ctx.beginPath()
  ctx.moveTo(0, center)
  ctx.lineTo(magnifierSize, center)
  ctx.stroke()
  
  // 绘制纵向虚线（纵跨整个放大镜）
  ctx.beginPath()
  ctx.moveTo(center, 0)
  ctx.lineTo(center, magnifierSize)
  ctx.stroke()
  
  // 重置虚线设置，避免影响后续其他绘制
  ctx.setLineDash([])
}

// drawPlaceholder 已合并到 renderMagnifier（避免“先占位符后清屏”的闪烁）

let isCapturing = false // 防止并发捕获

const startMagnifierUpdate = () => {
  if (magnifierUpdateInterval) {
    clearInterval(magnifierUpdateInterval)
  }
  baseCanvasInitialized = false
  overlayCanvasInitialized = false
  updateMagnifierContent()
  startOverlayLoop()
  // 稍微提高刷新，但仍然避免阻塞/卡顿
  magnifierUpdateInterval = setInterval(() => {
    // 如果上一次捕获还在进行，跳过本次更新
    if (!isCapturing) {
      updateMagnifierContent()
    }
  }, 50) // DXGI raw 路径更轻，可以更接近 20fps
}

const stopMagnifierUpdate = () => {
  if (magnifierUpdateInterval) {
    clearInterval(magnifierUpdateInterval)
    magnifierUpdateInterval = null
  }
  stopOverlayLoop()
  baseCanvasInitialized = false
  overlayCanvasInitialized = false
}

// 检测鼠标是否在可交互区域（控制点或中间图标）
const isMouseOverInteractiveArea = (x: number, y: number): boolean => {
  if (!selectionRect.value) return false
  
  const rect = selectionRect.value
  // 与 CSS / Rust 命中逻辑保持一致：更大的热区，方便操作
  const handleSize = 16
  const handleInset = 6
  const iconSize = 28
  
  // 检查是否在中间图标区域
  const centerX = rect.x + rect.width / 2
  const centerY = rect.y + rect.height / 2
  if (Math.abs(x - centerX) < iconSize / 2 && Math.abs(y - centerY) < iconSize / 2) {
    return true
  }
  
  // 检查是否在8个控制点区域
  const hs = handleSize / 2
  const leftX = rect.x + handleInset + hs
  const rightX = rect.x + rect.width - handleInset - hs
  const topY = rect.y + handleInset + hs
  const bottomY = rect.y + rect.height - handleInset - hs
  const handles = [
    { x: leftX, y: topY }, // nw
    { x: rect.x + rect.width / 2, y: topY }, // n
    { x: rightX, y: topY }, // ne
    { x: leftX, y: rect.y + rect.height / 2 }, // w
    { x: rightX, y: rect.y + rect.height / 2 }, // e
    { x: leftX, y: bottomY }, // sw
    { x: rect.x + rect.width / 2, y: bottomY }, // s
    { x: rightX, y: bottomY }, // se
  ]
  
  for (const handle of handles) {
    if (Math.abs(x - handle.x) < handleSize / 2 && Math.abs(y - handle.y) < handleSize / 2) {
      return true
    }
  }
  
  return false
}

// 鼠标位置（用于放大镜/overlay）
let lastMousePosition = { x: 0, y: 0 }

// 鼠标移动事件处理函数
let mouseMoveHandler: ((e: MouseEvent) => void) | null = null

onMounted(async () => {
  console.log('RegionSelectorView mounted - 区域选择器视图已加载')
  window.addEventListener('keydown', handleKeyDown)

  // 同步录制状态：让左下角工具栏与主窗口按钮一致
  try {
    unlistenRecordingState = await ipc.onRecordingStateChanged((state) => {
      isRecording.value = !!state.recording
      isPaused.value = !!state.paused
    })
  } catch (err) {
    console.warn('Failed to listen recording state in region-selector:', err)
  }

  // 读取录制模式（由主窗口写入 localStorage），决定交互方式：
  // - region: 通过拖拽边框/覆盖层创建/调整
  // - fullscreen: 使用 8 个锚点 + 中间移动图标
  try {
    const mode = localStorage.getItem(REGION_SELECTOR_MODE_KEY)
    isFullscreenMode.value = mode !== 'region'
  } catch {
    isFullscreenMode.value = true
  }

  // 初始化窗口屏幕位置/缩放（用于 spy++ 拾取）
  try {
    const win = getCurrentWindow()
    const [pos, size, sf] = await Promise.all([
      win.outerPosition(), 
      win.outerSize(),
      win.scaleFactor()
    ])
    windowOrigin.value = { x: pos.x, y: pos.y }
    windowScaleFactor.value = sf
    
    // 获取所有屏幕信息（用于多屏幕坐标转换）
    try {
      const screens = await ipc.getScreens()
      allScreens.value = screens
      console.log('获取到屏幕信息:', screens)
      
      // 计算虚拟桌面边界（所有屏幕的合并区域）
      if (screens.length > 0) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
        for (const screen of screens) {
          minX = Math.min(minX, screen.x)
          minY = Math.min(minY, screen.y)
          maxX = Math.max(maxX, screen.x + screen.width)
          maxY = Math.max(maxY, screen.y + screen.height)
        }
        
        // 如果窗口位置不在虚拟桌面范围内，说明窗口可能只覆盖主屏幕
        // 需要调整 windowOrigin 以匹配虚拟桌面
        const virtualDesktop = { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
        console.log('虚拟桌面边界:', virtualDesktop)
        console.log('窗口位置:', { x: pos.x, y: pos.y, width: size.width, height: size.height })
        
        // 如果窗口是全屏的但只覆盖主屏幕，我们需要调整坐标转换逻辑
        // 检查窗口是否覆盖整个虚拟桌面
        const coversAllScreens = pos.x <= minX && pos.y <= minY && 
                                 pos.x + size.width >= maxX && pos.y + size.height >= maxY
        
        if (!coversAllScreens) {
          console.warn('窗口可能只覆盖主屏幕，坐标转换可能需要调整')
          // 找到主屏幕
          const primaryScreen = screens.find(s => s.is_primary) || screens[0]
          if (primaryScreen) {
            // 如果窗口位置在主屏幕范围内，保持 windowOrigin
            // 否则，需要调整以匹配虚拟桌面
            if (pos.x >= primaryScreen.x && pos.x < primaryScreen.x + primaryScreen.width &&
                pos.y >= primaryScreen.y && pos.y < primaryScreen.y + primaryScreen.height) {
              // 窗口在主屏幕上，windowOrigin 正确
              console.log('窗口在主屏幕上，坐标转换应该正常')
            } else {
              // 窗口不在主屏幕上，可能需要调整
              console.warn('窗口不在主屏幕上，可能需要调整坐标转换')
            }
          }
        }
      }
    } catch (err) {
      console.warn('Failed to get screens:', err)
    }
  } catch (err) {
    console.warn('Failed to get region-selector window origin/scaleFactor:', err)
    windowOrigin.value = { x: 0, y: 0 }
    windowScaleFactor.value = 1
  }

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
  
  // 关键：必须有一个默认矩形，否则窗口完全透明（用户就会觉得“绿色边框窗口不显示”）
  try {
    const saved = localStorage.getItem(REGION_SELECTOR_RECT_KEY)
    if (saved) {
      const parsed = JSON.parse(saved) as Rect
      if (
        parsed &&
        typeof parsed.x === 'number' &&
        typeof parsed.y === 'number' &&
        typeof parsed.width === 'number' &&
        typeof parsed.height === 'number'
      ) {
        selectionRect.value = clampRectToViewport(parsed)
      }
    }
  } catch (err) {
    console.warn('Failed to restore region selector rect from localStorage:', err)
  }

  if (!selectionRect.value) {
    selectionRect.value = getDefaultRect()
  }

  // 加载应用列表
  await refreshApps()
  if (apps.value.length === 0) {
    scheduleRefreshAppsRetry()
  }

  // 同步一次到后端/主窗口（让 RecordingPanel 能拿到初始区域）
  try {
    const r = selectionRect.value
    if (r) {
      await invoke('region_selected', {
        rect: {
          x: Math.round(r.x),
          y: Math.round(r.y),
          width: Math.round(r.width),
          height: Math.round(r.height),
        },
      })
    }
  } catch (err) {
    console.warn('Failed to sync initial region:', err)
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

  if (refreshAppsRetryTimer) {
    clearTimeout(refreshAppsRetryTimer)
    refreshAppsRetryTimer = null
  }
  
  // 清理窗口拾取事件监听器
  stopWindowPick()
  
  // 清理放大镜更新定时器
  stopMagnifierUpdate()

  if (unlistenRecordingState) {
    try { unlistenRecordingState() } catch {}
    unlistenRecordingState = null
  }
  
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
}

/* 拖动区域已移除，改用中间的移动图标 */

.selection-rect {
  position: absolute;
  border: 3px solid #4caf50; /* 绿色边框，类似 OCam */
  background: transparent; /* 完全透明，不显示背景 */
  pointer-events: none; /* 边框本身不响应点击 */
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
  width: 28px;
  height: 28px;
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
  -webkit-touch-callout: none; /* 禁用长按菜单 */
}

.move-icon:hover {
  transform: translate(-50%, -50%) scale(1.2);
}

.move-icon svg {
  filter: drop-shadow(0 0 2px rgba(76, 175, 80, 0.8));
}

/* 左下角工具栏（纯图标） */
.selection-toolbar {
  position: absolute;
  left: 8px;
  bottom: 8px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px;
  background: rgba(0, 0, 0, 0.65);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  z-index: 6;
  pointer-events: auto;
  user-select: none;
}

.selection-toolbar.outside {
  /* 放到绿色框外侧：贴左下角外面，避免遮挡框内内容 */
  left: 0;
  bottom: -48px; /* 28px(按钮) + 12px(padding上下) + 8px(间距) ≈ 48px */
}

.toolbar-btn {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.10);
  cursor: pointer;
  padding: 0;
}

.toolbar-btn:hover {
  background: rgba(255, 255, 255, 0.16);
}

.toolbar-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.toolbar-btn.active {
  background: rgba(76, 175, 80, 0.25);
  outline: 1px solid rgba(76, 175, 80, 0.55);
}

.app-selector-wrapper {
  margin-left: 6px;
  position: relative;
  pointer-events: auto;
  z-index: 10;
}

.app-selector {
  height: 28px;
  padding: 0 8px;
  padding-right: 24px;
  border: 0;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.10);
  color: #ffffff;
  font-size: 12px;
  cursor: pointer;
  appearance: none;
  -webkit-appearance: none;
  -moz-appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg width='12' height='8' viewBox='0 0 12 8' fill='none' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M1 1L6 6L11 1' stroke='%23ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 6px center;
  background-size: 12px;
  min-width: 120px;
  max-width: 200px;
  pointer-events: auto;
  z-index: 10;
  transition: background-color 0.2s ease, outline 0.2s ease, box-shadow 0.2s ease;
  font-weight: 500;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.app-selector:hover {
  background-color: rgba(255, 255, 255, 0.16);
}

.app-selector:focus {
  outline: 1px solid rgba(76, 175, 80, 0.55);
  background-color: rgba(255, 255, 255, 0.16);
  box-shadow: 0 0 0 2px rgba(76, 175, 80, 0.2);
}

/* 美化下拉选项样式 */
.app-selector option {
  background: rgba(20, 20, 20, 0.98) !important;
  color: #e0e0e0 !important;
  padding: 8px 12px;
  font-size: 12px;
  border: none;
  cursor: pointer;
  font-weight: 400;
}

/* 选中项样式 */
.app-selector option:checked {
  background: rgba(76, 175, 80, 0.3) !important;
  color: #66bb6a !important;
  font-weight: 600;
}

/* 悬停项样式（部分浏览器支持） */
.app-selector option:hover {
  background: rgba(255, 255, 255, 0.15) !important;
  color: #ffffff !important;
}

/* 禁用项样式 */
.app-selector option:disabled {
  color: rgba(255, 255, 255, 0.35) !important;
  font-style: italic;
  background: rgba(20, 20, 20, 0.6) !important;
}

/* 第一个选项（占位符）样式 */
.app-selector option[value=""] {
  color: rgba(255, 255, 255, 0.6) !important;
  font-style: italic;
}

/* 确保下拉列表选项可以正常显示 */
.app-selector:focus {
  z-index: 10000;
}

.app-selector-wrapper:focus-within {
  z-index: 10000;
}

/* Windows 系统下拉菜单样式优化（通过伪元素和背景） */
.app-selector::-ms-expand {
  display: none;
}

/* 针对不同浏览器的下拉菜单背景色 */
.app-selector {
  background-color: rgba(255, 255, 255, 0.10);
}

.app-selector:focus {
  background-color: rgba(255, 255, 255, 0.16);
}

/* 改善下拉菜单的整体视觉效果 */
.app-selector-wrapper::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  border-radius: 6px;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.2s ease;
  background: linear-gradient(135deg, rgba(76, 175, 80, 0.1) 0%, rgba(76, 175, 80, 0.05) 100%);
}

.app-selector-wrapper:focus-within::before {
  opacity: 1;
}

.handle {
  position: absolute;
  width: 16px;
  height: 16px;
  background: #4caf50;
  border: 1px solid rgba(255, 255, 255, 0.9);
  border-radius: 3px;
  /* 不设置默认 cursor，让每个具体的 handle 类设置自己的 cursor */
  pointer-events: all;
  transition: background-color 0.2s, box-shadow 0.2s;
  z-index: 3;
  box-shadow: 0 0 3px rgba(76, 175, 80, 0.6);
  user-select: none; /* 禁用文本选择 */
  -webkit-user-select: none;
  -webkit-user-drag: none; /* 禁用拖拽 ghost image */
  -moz-user-drag: none;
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
  top: 6px;
  left: 6px;
  cursor: nw-resize !important;
}

.handle-ne {
  top: 6px;
  right: 6px;
  cursor: ne-resize !important;
}

.handle-sw {
  bottom: 6px;
  left: 6px;
  cursor: sw-resize !important;
}

.handle-se {
  bottom: 6px;
  right: 6px;
  cursor: se-resize !important;
}

/* 全屏模式的上下左右锚点，在边框内 */
.handle-n {
  top: 6px;
  left: 50%;
  transform: translateX(-50%);
  cursor: n-resize !important;
}

.handle-n:hover {
  /* hover 时保持 transform，只改变其他属性 */
  transform: translateX(-50%);
}

.handle-s {
  bottom: 6px;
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
  left: 6px;
  transform: translateY(-50%);
  cursor: w-resize !important;
}

.handle-w:hover {
  /* hover 时保持 transform，只改变其他属性 */
  transform: translateY(-50%);
}

.handle-e {
  top: 50%;
  right: 6px;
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
  width: 220px;
  height: 220px;
  border: 2px solid #4caf50;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.9);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(76, 175, 80, 0.3);
  z-index: 10000;
  pointer-events: none;
  overflow: hidden;
}

.magnifier-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
  image-rendering: crisp-edges;
}

.magnifier-base {
  z-index: 0;
}

.magnifier-overlay {
  z-index: 1;
  pointer-events: none;
}
</style>
