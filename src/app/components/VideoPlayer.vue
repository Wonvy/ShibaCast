<template>
  <div class="video-player-view">
    <!-- 左侧：视频区域 -->
    <div class="video-section">
      <div class="video-container">
        <button class="window-close-btn" title="关闭（Esc）" @click="closeWindow">×</button>

        <video
          v-if="videoUrl"
          ref="videoElement"
          class="video-element"
          :class="viewMode"
          :src="videoUrl"
          @timeupdate="onTimeUpdate"
          @loadedmetadata="onVideoLoaded"
          @play="isPlaying = true"
          @pause="isPlaying = false"
          @error="onVideoError"
        ></video>
        <div v-else class="video-placeholder">
          <div class="placeholder-title">未加载视频</div>
          <div class="placeholder-sub">
            {{ placeholderHint }}
          </div>
        </div>
        
        <!-- 鼠标指针和点击效果叠加层（不显示轨迹） -->
        <canvas
          v-if="showMouse"
          ref="overlayCanvas"
          class="overlay-canvas"
          :width="canvasWidth"
          :height="canvasHeight"
        ></canvas>
        
        <!-- 系统鼠标指针显示（使用 Canvas 绘制，样式接近系统指针） -->
        
        <!-- Screencast Keys 显示 -->
        <ScreencastKeysDisplay
          ref="screencastKeysRef"
          :enabled="showScreencastKeys"
          :position="screencastKeysPosition"
          @position-change="onScreencastKeysPositionChange"
        />
      </div>

      <!-- 控制栏 -->
      <div class="controls-bar">
        <div class="controls-left">
          <button @click="togglePlay" class="control-btn play-btn" :title="isPlaying ? '暂停' : '播放'">
            <PlayIcon v-if="!isPlaying" class="control-icon" />
            <PauseIcon v-else class="control-icon" />
          </button>
          
          <div class="progress-container">
            <div class="progress-wrapper">
              <input
                type="range"
                v-model="currentTime"
                :max="duration"
                min="0"
                step="0.1"
                class="progress-slider"
                @input="onSeek"
              />
              <!-- 键盘事件标记 -->
              <div class="keyboard-markers" v-if="keyboardEventMarkers.length > 0 && duration > 0">
                <div
                  v-for="(event, index) in keyboardEventMarkers"
                  :key="`marker-${index}-${event.time}`"
                  class="keyboard-marker"
                  :style="{ left: duration > 0 ? `${(event.time / duration) * 100}%` : '0%' }"
                  :title="`按键: ${event.key} (${formatTime(event.time)})`"
                  @click.stop="seekToTime(event.time)"
                ></div>
              </div>
            </div>
            <div class="time-display">
              <span>{{ formatTime(currentTime) }}</span>
              <span class="time-separator">/</span>
              <span>{{ formatTime(duration) }}</span>
            </div>
          </div>
        </div>

        <div class="controls-right">
          <div class="view-controls">
            <button 
              @click="setViewMode('contain')" 
              class="view-btn"
              :class="{ active: viewMode === 'contain' }"
              title="适应窗口"
            >
              适应
            </button>
            <button 
              @click="setViewMode('cover')" 
              class="view-btn"
              :class="{ active: viewMode === 'cover' }"
              title="填充窗口"
            >
              填充
            </button>
            <button 
              @click="setViewMode('original')" 
              class="view-btn"
              :class="{ active: viewMode === 'original' }"
              title="原始大小"
            >
              原始
            </button>
          </div>

          <button @click="toggleFullscreen" class="control-btn" title="全屏">
            <ArrowsPointingOutIcon class="control-icon" />
          </button>
        </div>
      </div>
    </div>

    <!-- 右侧：设置面板 -->
    <div class="settings-section">
      <div class="settings-panel">
        <!-- 鼠标设置 -->
        <div class="settings-group">
          <h3 class="settings-title">鼠标设置</h3>
          
          <div class="setting-item">
            <label class="setting-label">
              <input 
                type="checkbox" 
                v-model="showMouse"
                @change="onMouseVisibilityChange"
              />
              <span>显示鼠标指针</span>
            </label>
          </div>

          <div class="setting-item" v-if="showMouse">
            <label class="setting-label">鼠标大小</label>
            <div class="slider-container">
              <input 
                type="range" 
                v-model.number="mouseSize"
                min="0.1"
                max="5"
                step="0.1"
                class="setting-slider"
              />
              <span class="setting-value">{{ (mouseSize * 100).toFixed(0) }}%</span>
            </div>
          </div>

          <div class="setting-item" v-if="showMouse">
            <label class="setting-label">
              <input 
                type="checkbox" 
                v-model="showScreencastKeys"
              />
              <span>显示键盘鼠标操作</span>
            </label>
          </div>
          
          <div class="setting-item" v-if="showMouse && showScreencastKeys">
            <div class="position-controls">
              <button @click="resetScreencastKeysPosition" class="position-btn">重置位置</button>
              <span class="position-hint">可在视频上拖拽移动</span>
            </div>
          </div>

          <div class="setting-item" v-if="showMouse">
            <label class="setting-label">
              <input 
                type="checkbox" 
                v-model="showClickEffects"
              />
              <span>显示点击效果</span>
            </label>
          </div>

          <div class="setting-item" v-if="showMouse && showClickEffects">
            <div class="click-effects-group">
              <label class="setting-label">
                <input 
                  type="checkbox" 
                  v-model="showLeftClickEffect"
                />
                <span>左键</span>
              </label>
              <div class="effect-preview">
                <canvas ref="leftClickPreviewCanvas" class="preview-canvas" width="60" height="60"></canvas>
              </div>
            </div>
            <div class="click-effects-group">
              <label class="setting-label">
                <input 
                  type="checkbox" 
                  v-model="showRightClickEffect"
                />
                <span>右键</span>
              </label>
              <div class="effect-preview">
                <canvas ref="rightClickPreviewCanvas" class="preview-canvas" width="60" height="60"></canvas>
              </div>
            </div>
          </div>
        </div>

        <!-- 叠加设置 -->
        <div class="settings-group">
          <h3 class="settings-title">叠加设置</h3>
          
          <div class="setting-item">
            <label class="setting-label">
              <input 
                type="checkbox" 
                v-model="autoLoadJson"
                @change="onAutoLoadJsonChange"
              />
              <span>自动加载 JSON</span>
            </label>
          </div>

          <div class="setting-item" v-if="overlayFiles.length > 0">
            <div class="setting-label">已加载 JSON</div>
            <div class="json-files-list">
              <div 
                v-for="(file, idx) in overlayFiles" 
                :key="idx"
                class="json-file-item"
              >
                {{ file.split(/[/\\]/).pop() }}
              </div>
            </div>
            <button 
              class="setting-btn"
              @click="clearActionOverlay"
            >
              清除所有
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch, nextTick, computed } from 'vue'
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  PlayIcon,
  PauseIcon,
  ArrowsPointingOutIcon
} from '@heroicons/vue/24/outline'
import ScreencastKeysDisplay from './ScreencastKeysDisplay.vue'
import { useSettingsStore } from '@/shared/stores/settings'
import { listen } from '@tauri-apps/api/event'

interface MouseEvent {
  event_type: string
  x: number
  y: number
  timestamp: number
  button?: string
  delta?: number
  cursor_state?: string // 鼠标指针状态：arrow, ibeam, wait, cross, hand 等
}

interface KeyboardEvent {
  key: string
  is_down: boolean
  timestamp_ms: number
}

const props = defineProps<{
  videoPath: string
  mouseDataPath: string | null
}>()

const videoElement = ref<HTMLVideoElement | null>(null)
const overlayCanvas = ref<HTMLCanvasElement | null>(null)
const leftClickPreviewCanvas = ref<HTMLCanvasElement | null>(null)
const rightClickPreviewCanvas = ref<HTMLCanvasElement | null>(null)
const mouseCursorElement = ref<HTMLDivElement | null>(null)

// 当前鼠标指针位置和样式
const currentMousePosition = ref<{ x: number; y: number } | null>(null)
const currentMouseCursorStyle = ref<string>('default')

// 系统指针图片缓存
const cursorImageCache = ref<Map<string, { image: HTMLImageElement; hotspotX: number; hotspotY: number }>>(new Map())

// 获取系统指针图片
const getSystemCursorImage = async (cursorState: string): Promise<HTMLImageElement | null> => {
  // 检查缓存
  const cached = cursorImageCache.value.get(cursorState)
  if (cached) {
    return cached.image
  }
  
  try {
    console.log('正在获取系统指针图片:', cursorState)
    // 调用 Tauri 命令获取系统指针图片
    const result = await invoke<{ cursor_state: string; image_data: string; hotspot_x: number; hotspot_y: number; width: number; height: number } | null>('get_system_cursor_image', {
      cursorState: cursorState
    })
    
    if (!result || !result.image_data) {
      console.warn('系统指针图片数据为空:', cursorState)
      return null
    }
    
    console.log('收到系统指针图片数据:', cursorState, '大小:', result.image_data.length, 'bytes', '尺寸:', result.width, 'x', result.height)
    
    // 创建图片对象
    const img = new Image()
    img.src = `data:image/png;base64,${result.image_data}`
    
    // 等待图片加载
    await new Promise((resolve, reject) => {
      img.onload = () => {
        console.log('系统指针图片加载成功:', cursorState, '尺寸:', img.width, 'x', img.height)
        resolve(img)
      }
      img.onerror = (err) => {
        console.error('系统指针图片加载失败:', cursorState, err)
        reject(err)
      }
    })
    
    // 缓存图片
    cursorImageCache.value.set(cursorState, {
      image: img,
      hotspotX: result.hotspot_x,
      hotspotY: result.hotspot_y
    })
    
    console.log('系统指针图片已缓存:', cursorState)
    return img
  } catch (error) {
    console.warn('获取系统指针图片失败:', cursorState, error)
    return null
  }
}
const screencastKeysRef = ref<InstanceType<typeof ScreencastKeysDisplay> | null>(null)
const videoUrl = ref('')
const overlayFiles = ref<string[]>([])
const autoLoadJson = ref(true) // 默认开启自动叠加 JSON
const isPlaying = ref(false)
const currentTime = ref(0)
const duration = ref(0)
const canvasWidth = ref(1920)
const canvasHeight = ref(1080)
const viewMode = ref<'contain' | 'cover' | 'original'>('contain')

// 鼠标设置
const showMouse = ref(true)
const mouseSize = ref(1.0)
const mouseColor = ref('#ffffff') // 固定为白色，不再显示颜色选择器
const showClickEffects = ref(true)
const showLeftClickEffect = ref(true)
const showRightClickEffect = ref(true)

// 从 settings store 读取 Screencast Keys 设置
const settingsStore = useSettingsStore()
const showScreencastKeys = computed(() => settingsStore.showScreencastKeys)
const screencastKeysPosition = ref({ x: 20, y: 20 }) // 默认左下角位置

let baseMouseEvents: MouseEvent[] = []
let extraMouseEvents: MouseEvent[] = []
let mouseEvents: MouseEvent[] = []
let moveEvents: MouseEvent[] = []
let animationFrameId: number | null = null

// 键盘事件
const keyboardEvents = ref<KeyboardEvent[]>([])

// 计算键盘事件标记（只显示按下事件，并转换为秒）
const keyboardEventMarkers = computed(() => {
  if (!duration.value || duration.value === 0 || !keyboardEvents.value || keyboardEvents.value.length === 0) {
    return []
  }
  
  // 只显示按下事件，并转换为秒
  const markers = keyboardEvents.value
    .filter(event => event && event.is_down && typeof event.timestamp_ms === 'number')
    .map(event => ({
      key: event.key || 'Unknown',
      time: event.timestamp_ms / 1000 // 转换为秒
    }))
    .filter(event => event.time >= 0 && event.time <= duration.value)
  
  // 调试：显示标记信息
  if (markers.length > 0) {
    console.log(`[键盘标记] 视频时长: ${duration.value}秒, 标记数量: ${markers.length}, 前3个标记:`, markers.slice(0, 3))
  }
  
  return markers
})

const loadKeyboardData = async (path: string) => {
  try {
    if (!path) {
      keyboardEvents.value = []
      return
    }
    
    const keyboardDataText = await invoke<string>('read_file', { path })
    const parsed = JSON.parse(keyboardDataText)
    if (!Array.isArray(parsed)) {
      console.warn('键盘数据 JSON 格式不正确（期望数组）:', parsed)
      keyboardEvents.value = []
      return
    }
    
    const allEvents = parsed as KeyboardEvent[]
    console.log('加载键盘事件:', allEvents.length, '个事件')
    
    // 保留所有按下事件用于标记（包括组合键中的所有按键）
    keyboardEvents.value = allEvents.filter(e => 
      e && e.key && typeof e.is_down === 'boolean' && typeof e.timestamp_ms === 'number' &&
      e.is_down
    )
    console.log('过滤后的按键事件（用于标记）:', keyboardEvents.value.length, '个')
    
    // 调试：显示前几个事件的时间戳
    if (keyboardEvents.value.length > 0) {
      console.log('前5个按键事件:', keyboardEvents.value.slice(0, 5).map(e => ({
        key: e.key,
        timestamp_ms: e.timestamp_ms,
        time_seconds: e.timestamp_ms / 1000
      })))
    }
  } catch (e: any) {
    console.warn('加载键盘数据失败:', e)
    keyboardEvents.value = []
  }
}

const seekToTime = (timeInSeconds: number) => {
  if (videoElement.value) {
    videoElement.value.currentTime = Math.max(0, Math.min(timeInSeconds, duration.value))
  }
}

const placeholderHint = computed(() => {
  if (!props.videoPath) return '等待主窗口传入视频路径…'
  const lower = props.videoPath.toLowerCase()
  const idx = lower.lastIndexOf('.')
  const ext = idx >= 0 ? lower.slice(idx + 1) : ''
  if (ext === 'mkv') return 'MKV 在 WebView 内通常无法直接播放，建议先转封装为 MP4'
  return '视频 URL 为空或加载失败，请检查 assetProtocol / 编码格式'
})

const recomputeMouseEvents = () => {
  mouseEvents = [...baseMouseEvents, ...extraMouseEvents].sort((a, b) => a.timestamp - b.timestamp)
  // 匹配 'move' 或 'Move'（兼容不同的大小写格式）
  moveEvents = mouseEvents.filter(e => {
    const eventType = (e.event_type || '').toLowerCase()
    return eventType === 'move'
  })
  
  // 调试：检查 cursor_state 的分布
  if (moveEvents.length > 0) {
    const withState = moveEvents.filter(e => e.cursor_state).length
    const stateTypes = new Set(moveEvents.filter(e => e.cursor_state).map(e => e.cursor_state))
    console.log(`[鼠标事件] 移动事件总数: ${moveEvents.length}, 有 cursor_state 的: ${withState}, 状态类型:`, Array.from(stateTypes))
  }
}

const closeWindow = async () => {
  try {
    const win = getCurrentWindow()
    await win.hide()
  } catch (e) {
    console.error('关闭窗口失败:', e)
  }
}

const onVideoError = (e: Event) => {
  console.error('视频加载错误:', props.videoPath, e)
}

const loadMouseData = async (path: string) => {
  const mouseDataText = await invoke<string>('read_file', { path })
  const parsed = JSON.parse(mouseDataText)
  if (!Array.isArray(parsed)) throw new Error('鼠标数据 JSON 格式不正确（期望数组）')
  baseMouseEvents = parsed as MouseEvent[]
  recomputeMouseEvents()
  console.log('Loaded mouse events:', baseMouseEvents.length)
  if (baseMouseEvents.length > 0) {
    const firstEvent = baseMouseEvents[0]
    const lastEvent = baseMouseEvents[baseMouseEvents.length - 1]
    console.log('鼠标事件范围 - 第一个:', firstEvent, '最后一个:', lastEvent)
    console.log('坐标范围 - x:', Math.min(...baseMouseEvents.map(e => e.x)), '-', Math.max(...baseMouseEvents.map(e => e.x)))
    console.log('坐标范围 - y:', Math.min(...baseMouseEvents.map(e => e.y)), '-', Math.max(...baseMouseEvents.map(e => e.y)))
    
    // 预加载所有出现的指针状态图片
    const cursorStates = new Set<string>()
    baseMouseEvents.forEach(event => {
      if (event.cursor_state) {
        cursorStates.add(event.cursor_state.toLowerCase())
      }
    })
    
    console.log('预加载指针图片，状态类型:', Array.from(cursorStates))
    
    // 并行预加载所有指针图片
    const loadPromises = Array.from(cursorStates).map(state => 
      getSystemCursorImage(state).catch(err => {
        console.warn(`预加载指针图片失败 [${state}]:`, err)
        return null
      })
    )
    
    await Promise.all(loadPromises)
    console.log('指针图片预加载完成')
  }
}

const normalizeActionJson = (raw: unknown): MouseEvent[] => {
  const arr = Array.isArray(raw) ? raw : (raw && typeof raw === 'object' && Array.isArray((raw as any).events) ? (raw as any).events : null)
  if (!arr) throw new Error('动作 JSON 格式不支持：需要是数组，或 { events: [...] }')

  const out: MouseEvent[] = []
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const o: any = item
    const event_type = (o.event_type ?? o.type ?? o.eventType) as string
    const timestamp = Number(o.timestamp ?? o.time ?? o.t)
    const x = Number(o.x)
    const y = Number(o.y)
    if (!event_type || !Number.isFinite(timestamp) || !Number.isFinite(x) || !Number.isFinite(y)) continue
    out.push({
      event_type,
      timestamp,
      x,
      y,
      button: o.button,
      delta: o.delta,
      cursor_state: o.cursor_state
    })
  }

  if (out.length === 0) throw new Error('动作 JSON 里没有可用事件（需要 event_type/type + timestamp + x + y）')
  return out
}

const loadActionJsonFromPath = async (jsonPath: string) => {
  try {
    const text = await invoke<string>('read_file', { path: jsonPath })
    const raw = JSON.parse(text)
    const events = normalizeActionJson(raw)

    extraMouseEvents = [...extraMouseEvents, ...events]
    recomputeMouseEvents()
    overlayFiles.value = [...overlayFiles.value, jsonPath]
    console.log('自动叠加动作 JSON:', jsonPath, 'events:', events.length)
    return true
  } catch (e: any) {
    console.warn('加载动作 JSON 失败（跳过）:', jsonPath, e)
    return false
  }
}


// 自动查找并加载同目录下的 JSON 文件
const autoLoadActionJson = async (videoPath: string) => {
  try {
    // 获取视频文件所在目录和文件名
    const lastSlash = Math.max(videoPath.lastIndexOf('\\'), videoPath.lastIndexOf('/'))
    const videoDir = lastSlash >= 0 ? videoPath.substring(0, lastSlash) : ''
    const videoName = lastSlash >= 0 ? videoPath.substring(lastSlash + 1) : videoPath
    const lastDot = videoName.lastIndexOf('.')
    const videoBaseName = lastDot >= 0 ? videoName.substring(0, lastDot) : videoName
    
    // 可能的 JSON 文件名模式
    const possibleJsonNames = [
      `${videoBaseName}.json`,           // video.mp4 -> video.json
      `${videoBaseName}_actions.json`,   // video.mp4 -> video_actions.json
      `${videoBaseName}_action.json`,    // video.mp4 -> video_action.json
      `actions_${videoBaseName}.json`,   // video.mp4 -> actions_video.json
    ]
    
    // 构建路径分隔符（Windows 使用 \，Unix 使用 /）
    const separator = videoPath.includes('\\') ? '\\' : '/'
    
    // 尝试加载每个可能的 JSON 文件
    for (const jsonName of possibleJsonNames) {
      const jsonPath = videoDir ? `${videoDir}${separator}${jsonName}` : jsonName
      // 跳过鼠标数据文件和键盘数据文件（已经单独处理）
      if (jsonPath.endsWith('.mouse.json') || jsonPath.endsWith('.keyboard.json')) continue
      
      try {
        // 检查文件是否存在（通过尝试读取）
        await invoke<string>('read_file', { path: jsonPath })
        // 如果读取成功，加载它
        await loadActionJsonFromPath(jsonPath)
      } catch {
        // 文件不存在或读取失败，跳过
        continue
      }
    }
    
    // 尝试加载键盘数据文件
    const keyboardJsonPath = videoDir ? `${videoDir}${separator}${videoBaseName}.keyboard.json` : `${videoBaseName}.keyboard.json`
    try {
      await loadKeyboardData(keyboardJsonPath)
    } catch {
      // 键盘数据文件不存在，忽略
    }
  } catch (e: any) {
    console.warn('自动查找 JSON 文件失败:', e)
  }
}

const clearActionOverlay = () => {
  extraMouseEvents = []
  overlayFiles.value = []
  recomputeMouseEvents()
}

const loadVideo = async () => {
  try {
    console.log('原始路径:', props.videoPath)

    if (!props.videoPath) {
      console.warn('视频路径为空')
      return
    }

    const lower = props.videoPath.toLowerCase()
    const idx = lower.lastIndexOf('.')
    const ext = idx >= 0 ? lower.slice(idx + 1) : ''
    if (ext === 'mkv') {
      console.warn('MKV 在 WebView 内通常无法直接播放，建议先转封装为 MP4:', props.videoPath)
      videoUrl.value = ''
      return
    }

    // Tauri v2：本地路径必须转换为 asset URL（不要自己拼 file:// / media://）
    const url = convertFileSrc(props.videoPath)
    console.log('asset url:', url)
    videoUrl.value = url
  } catch (error) {
    console.error('转换视频路径失败:', error)
    videoUrl.value = ''
  }
}

// 计算视频在容器中的实际显示区域
const getVideoDisplayRect = () => {
  if (!videoElement.value) return null
  
  const video = videoElement.value
  const container = video.parentElement
  if (!container) return null
  
  const containerRect = container.getBoundingClientRect()
  const videoRect = video.getBoundingClientRect()
  
  // 获取视频的原始尺寸
  const videoWidth = video.videoWidth
  const videoHeight = video.videoHeight
  if (videoWidth === 0 || videoHeight === 0) return null
  
  // 计算视频的实际显示尺寸（考虑 object-fit）
  let displayWidth = videoRect.width
  let displayHeight = videoRect.height
  let displayX = videoRect.left - containerRect.left
  let displayY = videoRect.top - containerRect.top
  
  // 根据 object-fit 计算实际显示区域
  const containerAspect = containerRect.width / containerRect.height
  const videoAspect = videoWidth / videoHeight
  
  if (viewMode.value === 'contain') {
    // contain: 保持宽高比，完整显示视频
    if (videoAspect > containerAspect) {
      // 视频更宽，以宽度为准
      displayHeight = containerRect.width / videoAspect
      displayY = (containerRect.height - displayHeight) / 2
    } else {
      // 视频更高，以高度为准
      displayWidth = containerRect.height * videoAspect
      displayX = (containerRect.width - displayWidth) / 2
    }
  } else if (viewMode.value === 'cover') {
    // cover: 保持宽高比，填充容器
    if (videoAspect > containerAspect) {
      displayHeight = containerRect.height
      displayWidth = displayHeight * videoAspect
      displayX = (containerRect.width - displayWidth) / 2
    } else {
      displayWidth = containerRect.width
      displayHeight = displayWidth / videoAspect
      displayY = (containerRect.height - displayHeight) / 2
    }
  }
  // original 模式：使用实际尺寸
  
  return {
    x: displayX,
    y: displayY,
    width: displayWidth,
    height: displayHeight,
    videoWidth,
    videoHeight
  }
}

// 将视频坐标（相对于录制区域）转换为 Canvas 显示坐标
const convertMouseCoordinate = (x: number, y: number) => {
  const rect = getVideoDisplayRect()
  if (!rect || rect.videoWidth === 0 || rect.videoHeight === 0) return { x: 0, y: 0 }
  
  // 鼠标坐标已经是相对于录制区域（视频）的坐标（0 到 videoWidth/videoHeight）
  // 需要转换为 Canvas 显示坐标
  
  // 将视频坐标转换为相对坐标（0-1）
  const relativeX = Math.max(0, Math.min(1, x / rect.videoWidth))
  const relativeY = Math.max(0, Math.min(1, y / rect.videoHeight))
  
  // 转换为 Canvas 显示坐标（考虑视频在容器中的实际显示位置和尺寸）
  const canvasX = rect.x + relativeX * rect.width
  const canvasY = rect.y + relativeY * rect.height
  
  return { x: canvasX, y: canvasY }
}

const onVideoLoaded = () => {
  if (videoElement.value) {
    duration.value = videoElement.value.duration
    canvasWidth.value = videoElement.value.videoWidth
    canvasHeight.value = videoElement.value.videoHeight
    
    console.log('视频尺寸:', canvasWidth.value, 'x', canvasHeight.value)
    console.log('鼠标事件数量:', mouseEvents.length)
    
    if (overlayCanvas.value) {
      // Canvas 应该使用容器的显示尺寸，而不是视频原始尺寸
      const container = videoElement.value.parentElement
      if (container) {
        const rect = container.getBoundingClientRect()
        overlayCanvas.value.width = rect.width
        overlayCanvas.value.height = rect.height
        console.log('Canvas 尺寸已设置（容器尺寸）:', overlayCanvas.value.width, 'x', overlayCanvas.value.height)
      } else {
        overlayCanvas.value.width = canvasWidth.value
        overlayCanvas.value.height = canvasHeight.value
      }
      
      // 确保 canvas 样式匹配 video
      overlayCanvas.value.style.width = '100%'
      overlayCanvas.value.style.height = '100%'
    }
  }
}

const onTimeUpdate = () => {
  if (videoElement.value) {
    currentTime.value = videoElement.value.currentTime
  }
}

const onSeek = (event: Event) => {
  const target = event.target as HTMLInputElement
  if (videoElement.value) {
    videoElement.value.currentTime = parseFloat(target.value)
  }
}

const togglePlay = () => {
  if (videoElement.value) {
    if (isPlaying.value) {
      videoElement.value.pause()
    } else {
      videoElement.value.play()
    }
  }
}

const toggleFullscreen = () => {
  if (videoElement.value) {
    if (videoElement.value.requestFullscreen) {
      videoElement.value.requestFullscreen()
    }
  }
}

const setViewMode = (mode: 'contain' | 'cover' | 'original') => {
  viewMode.value = mode
}

const formatTime = (seconds: number): string => {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  }
  return `${m}:${s.toString().padStart(2, '0')}`
}

const drawMouseOverlay = () => {
  if (!overlayCanvas.value || !videoElement.value || !showMouse.value) return
  
  const ctx = overlayCanvas.value.getContext('2d')
  if (!ctx) return
  
  // 更新 Canvas 尺寸以匹配容器
  const container = videoElement.value.parentElement
  if (container) {
    const rect = container.getBoundingClientRect()
    if (overlayCanvas.value.width !== rect.width || overlayCanvas.value.height !== rect.height) {
      overlayCanvas.value.width = rect.width
      overlayCanvas.value.height = rect.height
    }
  }
  
  const currentVideoTime = videoElement.value.currentTime * 1000 // 转换为毫秒
  
  // 清空画布（使用 Canvas 的实际尺寸）
  ctx.clearRect(0, 0, overlayCanvas.value.width, overlayCanvas.value.height)
  
  // 只绘制鼠标指针和点击效果（不绘制轨迹）
  drawMouseEvents(ctx, currentVideoTime)
  
  animationFrameId = requestAnimationFrame(drawMouseOverlay)
}

const onMouseVisibilityChange = () => {
  if (!showMouse.value && animationFrameId !== null) {
    cancelAnimationFrame(animationFrameId)
    animationFrameId = null
    // 清空画布
    if (overlayCanvas.value) {
      const ctx = overlayCanvas.value.getContext('2d')
      if (ctx) {
        ctx.clearRect(0, 0, canvasWidth.value, canvasHeight.value)
      }
    }
  } else if (showMouse.value && isPlaying.value) {
    drawMouseOverlay()
  }
}

const onAutoLoadJsonChange = () => {
  if (!autoLoadJson.value) {
    clearActionOverlay()
  } else {
    if (props.videoPath) {
      autoLoadActionJson(props.videoPath)
    }
  }
}

const findCurrentMoveEvent = (currentTimeMs: number): MouseEvent | null => {
  if (moveEvents.length === 0) return null
  // 二分：找最后一个 timestamp <= currentTimeMs
  let lo = 0
  let hi = moveEvents.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const t = moveEvents[mid].timestamp
    if (t <= currentTimeMs) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  // 如果当前时间早于第一条 move，则用第一条（保证“第一次打开”也尽快能显示指针）
  return moveEvents[ans >= 0 ? ans : 0]
}

// 在 Canvas 上绘制系统指针（优先使用系统指针图片，否则使用 Canvas 绘制）
const drawSystemCursor = (ctx: CanvasRenderingContext2D, x: number, y: number, cursorState?: string) => {
  const state = cursorState?.toLowerCase() || 'arrow'
  
  // unknown 状态不使用系统指针，直接使用 Canvas 绘制
  if (state === 'unknown') {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(mouseSize.value, mouseSize.value)
    drawArrowCursor(ctx, 16)
    ctx.restore()
    return
  }
  
  // 检查缓存中是否有系统指针图片
  const cached = cursorImageCache.value.get(state)
  if (cached) {
    // 检查图片是否已加载完成
    if (cached.image.complete && cached.image.width > 0 && cached.image.height > 0) {
      // 使用系统指针图片
      ctx.save()
      const scale = mouseSize.value
      
      try {
        ctx.drawImage(
          cached.image,
          x - cached.hotspotX * scale,
          y - cached.hotspotY * scale,
          cached.image.width * scale,
          cached.image.height * scale
        )
        ctx.restore()
        return // 成功绘制系统指针，直接返回
      } catch (error) {
        console.warn('绘制系统指针图片失败:', state, error)
        ctx.restore()
        // 如果绘制失败，继续使用 Canvas 绘制
      }
    } else {
      // 图片还在加载中，等待加载完成
      // 注意：这里不等待，直接使用 Canvas 绘制，下次绘制时会使用系统指针
    }
  }
  
  // 如果缓存中没有或图片未准备好，尝试异步加载（但不等待）
  // 注意：避免重复请求，只在第一次时请求
  if (!cached && !cursorImageCache.value.has(state + '_loading')) {
    cursorImageCache.value.set(state + '_loading', { image: new Image(), hotspotX: 0, hotspotY: 0 })
    getSystemCursorImage(state).finally(() => {
      cursorImageCache.value.delete(state + '_loading')
    }).catch(() => {})
  }
  
  // 使用 Canvas 绘制（降级方案）
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(mouseSize.value, mouseSize.value)
  
  const pointerSize = 16
  
  // 根据状态选择绘制函数
  switch (state) {
    case 'i_beam':
    case 'ibeam':
      drawIBeamCursor(ctx, pointerSize)
      break
    case 'wait':
    case 'app_starting':
    case 'appstarting':
      drawWaitCursor(ctx, pointerSize)
      break
    case 'cross':
      drawCrossCursor(ctx, pointerSize)
      break
    case 'hand':
      drawHandCursor(ctx, pointerSize)
      break
    case 'no':
      drawNoCursor(ctx, pointerSize)
      break
    case 'size_we':
    case 'size_w_e':
    case 'sizewe':
      drawSizeWECursor(ctx, pointerSize)
      break
    case 'size_ns':
    case 'size_n_s':
    case 'sizens':
      drawSizeNSCursor(ctx, pointerSize)
      break
    case 'size_all':
    case 'sizeall':
      drawSizeAllCursor(ctx, pointerSize)
      break
    case 'size_nwse':
    case 'size_n_w_s_e':
    case 'sizenwse':
      drawSizeNWSECursor(ctx, pointerSize)
      break
    case 'size_nesw':
    case 'size_n_e_s_w':
    case 'sizenesw':
      drawSizeNESWCursor(ctx, pointerSize)
      break
    case 'up_arrow':
    case 'uparrow':
    case 'help':
    case 'arrow':
    default:
      drawArrowCursor(ctx, pointerSize)
  }
  
  ctx.restore()
}

// 将 cursor_state 转换为 CSS cursor 样式（用于调试或其他用途）
const getCursorStyle = (cursorState?: string): string => {
  if (!cursorState) return 'default'
  
  const state = cursorState.toLowerCase()
  
  // 映射 cursor_state 到 CSS cursor 值
  switch (state) {
    case 'arrow':
      return 'default'
    case 'i_beam':
    case 'ibeam':
      return 'text'
    case 'wait':
    case 'app_starting':
    case 'appstarting':
      return 'wait'
    case 'cross':
      return 'crosshair'
    case 'hand':
      return 'pointer'
    case 'no':
      return 'not-allowed'
    case 'size_we':
    case 'size_w_e':
    case 'sizewe':
      return 'ew-resize'
    case 'size_ns':
    case 'size_n_s':
    case 'sizens':
      return 'ns-resize'
    case 'size_all':
    case 'sizeall':
      return 'move'
    case 'size_nwse':
    case 'size_n_w_s_e':
    case 'sizenwse':
      return 'nwse-resize'
    case 'size_nesw':
    case 'size_n_e_s_w':
    case 'sizenesw':
      return 'nesw-resize'
    case 'up_arrow':
    case 'uparrow':
      return 'n-resize'
    case 'help':
      return 'help'
    case 'unknown':
    default:
      return 'default'
  }
}

const drawMouseEvents = (ctx: CanvasRenderingContext2D, currentTime: number) => {
  const currentEvent = findCurrentMoveEvent(currentTime)
  
  if (currentEvent) {
    // 转换鼠标坐标从录制坐标到显示坐标
    const coords = convertMouseCoordinate(currentEvent.x, currentEvent.y)
    
    // 如果当前事件没有 cursor_state，尝试查找最近的有 cursor_state 的事件
    let cursorState = currentEvent.cursor_state
    if (!cursorState && moveEvents.length > 0) {
      // 在当前事件之前查找最近的有 cursor_state 的事件
      const currentIndex = moveEvents.indexOf(currentEvent)
      for (let i = currentIndex; i >= 0; i--) {
        if (moveEvents[i].cursor_state) {
          cursorState = moveEvents[i].cursor_state
          break
        }
      }
      // 如果往前没找到，往后找
      if (!cursorState) {
        for (let i = currentIndex + 1; i < moveEvents.length; i++) {
          if (moveEvents[i].cursor_state) {
            cursorState = moveEvents[i].cursor_state
            break
          }
        }
      }
    }
    
    // 更新系统指针位置和样式，并在 Canvas 上绘制
    currentMousePosition.value = { x: coords.x, y: coords.y }
    currentMouseCursorStyle.value = getCursorStyle(cursorState)
    
    // 在 Canvas 上绘制系统指针（优先使用系统指针图片）
    drawSystemCursor(ctx, coords.x, coords.y, cursorState)
  } else {
    // 没有事件时隐藏指针
    currentMousePosition.value = null
  }
  
  // 绘制点击效果（在点击时间附近显示）
  const clickEvents = mouseEvents.filter(e => {
    const timeDiff = Math.abs(e.timestamp - currentTime)
    const eventType = e.event_type.toLowerCase()
    return (
      (eventType === 'click' || 
       eventType === 'double_click' || 
       eventType === 'doubleclick' ||
       eventType === 'right_click' ||
       eventType === 'rightclick' ||
       eventType === 'wheel' ||
       eventType === 'wheel_horizontal' ||
       eventType === 'wheelhorizontal' ||
       eventType === 'x_button1_click' ||
       eventType === 'xbutton1click' ||
       eventType === 'x_button2_click' ||
       eventType === 'xbutton2click') &&
      timeDiff < 300 // 显示300ms
    )
  })
  
  // 处理 Screencast Keys 显示
  if (showScreencastKeys.value && screencastKeysRef.value) {
    // 优先查找点击事件（click, double_click, right_click, wheel等）
    const clickEventsForKeys = mouseEvents.filter(e => {
      const timeDiff = Math.abs(e.timestamp - currentTime)
      const eventType = e.event_type.toLowerCase()
      return (
        (eventType === 'click' || 
         eventType === 'double_click' || 
         eventType === 'doubleclick' ||
         eventType === 'right_click' ||
         eventType === 'rightclick' ||
         eventType === 'wheel' ||
         eventType === 'wheel_horizontal' ||
         eventType === 'wheelhorizontal' ||
         eventType === 'x_button1_click' ||
         eventType === 'xbutton1click' ||
         eventType === 'x_button2_click' ||
         eventType === 'xbutton2click') &&
        timeDiff < 500 // 500ms内的操作
      )
    })
    
    // 如果有点击事件，优先显示点击事件
    if (clickEventsForKeys.length > 0) {
      // 找到最接近当前时间的事件
      const closestEvent = clickEventsForKeys.reduce((prev, curr) => {
        const prevDiff = Math.abs(prev.timestamp - currentTime)
        const currDiff = Math.abs(curr.timestamp - currentTime)
        return currDiff < prevDiff ? curr : prev
      })
      screencastKeysRef.value?.processMouseEvent(closestEvent)
    } else {
      // 如果没有点击事件，尝试显示最近的移动事件（仅用于调试）
      // 注意：ScreencastKeysDisplay 组件不会处理 move 事件，所以这里不会显示
    }
  }
  
  clickEvents.forEach(event => {
    // 转换点击坐标
    const coords = convertMouseCoordinate(event.x, event.y)
    const convertedEvent = { ...event, x: coords.x, y: coords.y }
    drawClickEffect(ctx, convertedEvent)
  })
}

const drawMouseCursor = (ctx: CanvasRenderingContext2D, x: number, y: number, cursorState?: string) => {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(mouseSize.value, mouseSize.value)
  
  // 根据 cursor_state 绘制不同的鼠标指针形状
  const state = cursorState?.toLowerCase() || 'arrow'
  const pointerSize = 16
  
  // 根据状态选择绘制函数
  // 注意：Rust 序列化使用 snake_case，如 i_beam, up_arrow, size_nwse 等
  switch (state) {
    case 'i_beam':
    case 'ibeam': // 兼容旧格式
      drawIBeamCursor(ctx, pointerSize)
      break
    case 'wait':
      drawWaitCursor(ctx, pointerSize)
      break
    case 'cross':
      drawCrossCursor(ctx, pointerSize)
      break
    case 'up_arrow':
    case 'uparrow': // 兼容旧格式
      // 向上箭头，暂时使用箭头
      drawArrowCursor(ctx, pointerSize)
      break
    case 'size':
      // 通用调整大小，使用水平调整
      drawSizeWECursor(ctx, pointerSize)
      break
    case 'size_we':
    case 'size_w_e': // 兼容带下划线的格式
    case 'sizewe': // 兼容旧格式
      drawSizeWECursor(ctx, pointerSize)
      break
    case 'size_ns':
    case 'size_n_s': // 兼容带下划线的格式
    case 'sizens': // 兼容旧格式
      drawSizeNSCursor(ctx, pointerSize)
      break
    case 'size_all':
    case 'sizeall': // 兼容旧格式
      drawSizeAllCursor(ctx, pointerSize)
      break
    case 'size_nwse':
    case 'size_n_w_s_e': // 兼容带下划线的格式
    case 'sizenwse': // 兼容旧格式
      drawSizeNWSECursor(ctx, pointerSize)
      break
    case 'size_nesw':
    case 'size_n_e_s_w': // 兼容带下划线的格式
    case 'sizenesw': // 兼容旧格式
      drawSizeNESWCursor(ctx, pointerSize)
      break
    case 'hand':
      drawHandCursor(ctx, pointerSize)
      break
    case 'no':
      drawNoCursor(ctx, pointerSize)
      break
    case 'app_starting':
    case 'appstarting': // 兼容旧格式
      // 应用启动（沙漏），使用等待指针
      drawWaitCursor(ctx, pointerSize)
      break
    case 'help':
      // 帮助指针，使用箭头
      drawArrowCursor(ctx, pointerSize)
      break
    case 'unknown':
      // 未知类型，使用箭头
      drawArrowCursor(ctx, pointerSize)
      break
    case 'arrow':
    default:
      drawArrowCursor(ctx, pointerSize) // 默认箭头
  }
  
  ctx.restore()
}

// 绘制箭头指针（默认）
const drawArrowCursor = (ctx: CanvasRenderingContext2D, pointerSize: number) => {
  // 外阴影
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)'
  ctx.shadowBlur = 2 / mouseSize.value
  ctx.shadowOffsetX = 1 / mouseSize.value
  ctx.shadowOffsetY = 1 / mouseSize.value
  
  // 绘制鼠标指针轮廓（更平滑的曲线）
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)'
  ctx.lineWidth = 2.5 / mouseSize.value
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  
  ctx.beginPath()
  // 箭头尖端
  ctx.moveTo(0, 0)
  // 左侧
  ctx.lineTo(-2, pointerSize * 0.6)
  ctx.lineTo(-3, pointerSize * 0.75)
  ctx.lineTo(-1, pointerSize * 0.9)
  // 底部
  ctx.lineTo(pointerSize * 0.4, pointerSize)
  ctx.lineTo(pointerSize * 0.55, pointerSize * 0.85)
  // 右侧
  ctx.lineTo(pointerSize * 0.7, pointerSize * 0.7)
  ctx.lineTo(pointerSize * 0.5, pointerSize * 0.5)
  ctx.closePath()
  ctx.stroke()
  
  // 重置阴影
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = 0
  
  // 填充（使用设置的颜色，带渐变）
  const gradient = ctx.createLinearGradient(0, 0, pointerSize * 0.5, pointerSize)
  const color = mouseColor.value
  const r = parseInt(color.slice(1, 3), 16)
  const g = parseInt(color.slice(3, 5), 16)
  const b = parseInt(color.slice(5, 7), 16)
  
  gradient.addColorStop(0, color)
  gradient.addColorStop(1, `rgba(${Math.max(0, r - 20)}, ${Math.max(0, g - 20)}, ${Math.max(0, b - 20)}, 0.95)`)
  
  ctx.fillStyle = gradient
  ctx.fill()
  
  // 高光效果
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)'
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(pointerSize * 0.2, pointerSize * 0.3)
  ctx.lineTo(pointerSize * 0.15, pointerSize * 0.25)
  ctx.closePath()
  ctx.fill()
}

// 绘制 I 型文本选择指针
const drawIBeamCursor = (ctx: CanvasRenderingContext2D, pointerSize: number) => {
  ctx.strokeStyle = mouseColor.value
  ctx.lineWidth = 2 / mouseSize.value
  ctx.lineCap = 'round'
  
  // 绘制 I 型光标（垂直线，顶部和底部有横线）
  const height = pointerSize * 0.8
  const width = pointerSize * 0.3
  
  // 垂直线
  ctx.beginPath()
  ctx.moveTo(0, -height / 2)
  ctx.lineTo(0, height / 2)
  ctx.stroke()
  
  // 顶部横线
  ctx.beginPath()
  ctx.moveTo(-width / 2, -height / 2)
  ctx.lineTo(width / 2, -height / 2)
  ctx.stroke()
  
  // 底部横线
  ctx.beginPath()
  ctx.moveTo(-width / 2, height / 2)
  ctx.lineTo(width / 2, height / 2)
  ctx.stroke()
}

// 绘制等待（沙漏）指针
const drawWaitCursor = (ctx: CanvasRenderingContext2D, pointerSize: number) => {
  ctx.strokeStyle = mouseColor.value
  ctx.fillStyle = mouseColor.value
  ctx.lineWidth = 2 / mouseSize.value
  
  const size = pointerSize * 0.7
  
  // 绘制沙漏形状
  ctx.beginPath()
  // 上三角形
  ctx.moveTo(-size / 2, -size / 2)
  ctx.lineTo(size / 2, -size / 2)
  ctx.lineTo(0, 0)
  ctx.closePath()
  ctx.stroke()
  
  // 下三角形
  ctx.beginPath()
  ctx.moveTo(-size / 2, size / 2)
  ctx.lineTo(size / 2, size / 2)
  ctx.lineTo(0, 0)
  ctx.closePath()
  ctx.stroke()
  
  // 中间连接线
  ctx.beginPath()
  ctx.moveTo(-size / 4, 0)
  ctx.lineTo(size / 4, 0)
  ctx.stroke()
}

// 绘制十字指针
const drawCrossCursor = (ctx: CanvasRenderingContext2D, pointerSize: number) => {
  ctx.strokeStyle = mouseColor.value
  ctx.lineWidth = 2 / mouseSize.value
  ctx.lineCap = 'round'
  
  const size = pointerSize * 0.6
  
  // 水平线
  ctx.beginPath()
  ctx.moveTo(-size / 2, 0)
  ctx.lineTo(size / 2, 0)
  ctx.stroke()
  
  // 垂直线
  ctx.beginPath()
  ctx.moveTo(0, -size / 2)
  ctx.lineTo(0, size / 2)
  ctx.stroke()
  
  // 中心点
  ctx.fillStyle = mouseColor.value
  ctx.beginPath()
  ctx.arc(0, 0, 2 / mouseSize.value, 0, Math.PI * 2)
  ctx.fill()
}

// 绘制手型指针
const drawHandCursor = (ctx: CanvasRenderingContext2D, pointerSize: number) => {
  ctx.fillStyle = mouseColor.value
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)'
  ctx.lineWidth = 1.5 / mouseSize.value
  
  const size = pointerSize * 0.8
  
  // 绘制简化的手型（手掌 + 手指）
  ctx.beginPath()
  // 手掌（圆形）
  ctx.arc(0, size * 0.3, size * 0.25, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  
  // 拇指
  ctx.beginPath()
  ctx.arc(-size * 0.15, size * 0.2, size * 0.15, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  
  // 其他手指（简化）
  for (let i = 0; i < 4; i++) {
    ctx.beginPath()
    ctx.arc(size * 0.1 + i * size * 0.08, -size * 0.1, size * 0.1, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
}

// 绘制禁止指针
const drawNoCursor = (ctx: CanvasRenderingContext2D, pointerSize: number) => {
  ctx.strokeStyle = '#ff5252'
  ctx.lineWidth = 3 / mouseSize.value
  ctx.lineCap = 'round'
  
  const size = pointerSize * 0.6
  
  // 绘制圆圈
  ctx.beginPath()
  ctx.arc(0, 0, size / 2, 0, Math.PI * 2)
  ctx.stroke()
  
  // 绘制斜线（禁止符号）
  ctx.beginPath()
  ctx.moveTo(-size / 2 * 0.7, -size / 2 * 0.7)
  ctx.lineTo(size / 2 * 0.7, size / 2 * 0.7)
  ctx.stroke()
}

// 绘制水平调整指针
const drawSizeWECursor = (ctx: CanvasRenderingContext2D, pointerSize: number) => {
  ctx.strokeStyle = mouseColor.value
  ctx.fillStyle = mouseColor.value
  ctx.lineWidth = 2 / mouseSize.value
  
  const size = pointerSize * 0.6
  
  // 水平双箭头
  ctx.beginPath()
  // 左箭头
  ctx.moveTo(-size / 2, 0)
  ctx.lineTo(-size / 2 + size * 0.2, -size * 0.15)
  ctx.lineTo(-size / 2 + size * 0.2, -size * 0.05)
  ctx.lineTo(size / 2 - size * 0.2, -size * 0.05)
  ctx.lineTo(size / 2 - size * 0.2, -size * 0.15)
  ctx.lineTo(size / 2, 0)
  ctx.lineTo(size / 2 - size * 0.2, size * 0.15)
  ctx.lineTo(size / 2 - size * 0.2, size * 0.05)
  ctx.lineTo(-size / 2 + size * 0.2, size * 0.05)
  ctx.lineTo(-size / 2 + size * 0.2, size * 0.15)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
}

// 绘制垂直调整指针
const drawSizeNSCursor = (ctx: CanvasRenderingContext2D, pointerSize: number) => {
  ctx.strokeStyle = mouseColor.value
  ctx.fillStyle = mouseColor.value
  ctx.lineWidth = 2 / mouseSize.value
  
  const size = pointerSize * 0.6
  
  // 垂直双箭头
  ctx.beginPath()
  // 上箭头
  ctx.moveTo(0, -size / 2)
  ctx.lineTo(-size * 0.15, -size / 2 + size * 0.2)
  ctx.lineTo(-size * 0.05, -size / 2 + size * 0.2)
  ctx.lineTo(-size * 0.05, size / 2 - size * 0.2)
  ctx.lineTo(-size * 0.15, size / 2 - size * 0.2)
  ctx.lineTo(0, size / 2)
  ctx.lineTo(size * 0.15, size / 2 - size * 0.2)
  ctx.lineTo(size * 0.05, size / 2 - size * 0.2)
  ctx.lineTo(size * 0.05, -size / 2 + size * 0.2)
  ctx.lineTo(size * 0.15, -size / 2 + size * 0.2)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
}

// 绘制移动指针
const drawSizeAllCursor = (ctx: CanvasRenderingContext2D, pointerSize: number) => {
  ctx.strokeStyle = mouseColor.value
  ctx.fillStyle = mouseColor.value
  ctx.lineWidth = 2 / mouseSize.value
  
  const size = pointerSize * 0.5
  
  // 绘制四向箭头
  // 上
  ctx.beginPath()
  ctx.moveTo(0, -size / 2)
  ctx.lineTo(-size * 0.15, -size / 2 + size * 0.2)
  ctx.lineTo(0, -size / 2 + size * 0.15)
  ctx.lineTo(size * 0.15, -size / 2 + size * 0.2)
  ctx.closePath()
  ctx.fill()
  
  // 下
  ctx.beginPath()
  ctx.moveTo(0, size / 2)
  ctx.lineTo(-size * 0.15, size / 2 - size * 0.2)
  ctx.lineTo(0, size / 2 - size * 0.15)
  ctx.lineTo(size * 0.15, size / 2 - size * 0.2)
  ctx.closePath()
  ctx.fill()
  
  // 左
  ctx.beginPath()
  ctx.moveTo(-size / 2, 0)
  ctx.lineTo(-size / 2 + size * 0.2, -size * 0.15)
  ctx.lineTo(-size / 2 + size * 0.15, 0)
  ctx.lineTo(-size / 2 + size * 0.2, size * 0.15)
  ctx.closePath()
  ctx.fill()
  
  // 右
  ctx.beginPath()
  ctx.moveTo(size / 2, 0)
  ctx.lineTo(size / 2 - size * 0.2, -size * 0.15)
  ctx.lineTo(size / 2 - size * 0.15, 0)
  ctx.lineTo(size / 2 - size * 0.2, size * 0.15)
  ctx.closePath()
  ctx.fill()
  
  // 中心点
  ctx.beginPath()
  ctx.arc(0, 0, 2 / mouseSize.value, 0, Math.PI * 2)
  ctx.fill()
}

// 绘制左上-右下调整指针
const drawSizeNWSECursor = (ctx: CanvasRenderingContext2D, pointerSize: number) => {
  ctx.strokeStyle = mouseColor.value
  ctx.fillStyle = mouseColor.value
  ctx.lineWidth = 2 / mouseSize.value
  
  const size = pointerSize * 0.6
  
  // 绘制对角线双箭头
  ctx.beginPath()
  // 左上箭头
  ctx.moveTo(-size / 2, -size / 2)
  ctx.lineTo(-size / 2 + size * 0.25, -size / 2 + size * 0.1)
  ctx.lineTo(-size / 2 + size * 0.15, -size / 2 + size * 0.1)
  ctx.lineTo(-size / 2 + size * 0.15, -size / 2 + size * 0.25)
  ctx.lineTo(-size / 2 + size * 0.1, -size / 2 + size * 0.25)
  ctx.lineTo(-size / 2 + size * 0.1, -size / 2 + size * 0.15)
  ctx.closePath()
  ctx.fill()
  
  // 右下箭头
  ctx.beginPath()
  ctx.moveTo(size / 2, size / 2)
  ctx.lineTo(size / 2 - size * 0.25, size / 2 - size * 0.1)
  ctx.lineTo(size / 2 - size * 0.15, size / 2 - size * 0.1)
  ctx.lineTo(size / 2 - size * 0.15, size / 2 - size * 0.25)
  ctx.lineTo(size / 2 - size * 0.1, size / 2 - size * 0.25)
  ctx.lineTo(size / 2 - size * 0.1, size / 2 - size * 0.15)
  ctx.closePath()
  ctx.fill()
}

// 绘制右上-左下调整指针
const drawSizeNESWCursor = (ctx: CanvasRenderingContext2D, pointerSize: number) => {
  ctx.strokeStyle = mouseColor.value
  ctx.fillStyle = mouseColor.value
  ctx.lineWidth = 2 / mouseSize.value
  
  const size = pointerSize * 0.6
  
  // 绘制对角线双箭头
  ctx.beginPath()
  // 右上箭头
  ctx.moveTo(size / 2, -size / 2)
  ctx.lineTo(size / 2 - size * 0.25, -size / 2 + size * 0.1)
  ctx.lineTo(size / 2 - size * 0.15, -size / 2 + size * 0.1)
  ctx.lineTo(size / 2 - size * 0.15, -size / 2 + size * 0.25)
  ctx.lineTo(size / 2 - size * 0.1, -size / 2 + size * 0.25)
  ctx.lineTo(size / 2 - size * 0.1, -size / 2 + size * 0.15)
  ctx.closePath()
  ctx.fill()
  
  // 左下箭头
  ctx.beginPath()
  ctx.moveTo(-size / 2, size / 2)
  ctx.lineTo(-size / 2 + size * 0.25, size / 2 - size * 0.1)
  ctx.lineTo(-size / 2 + size * 0.15, size / 2 - size * 0.1)
  ctx.lineTo(-size / 2 + size * 0.15, size / 2 - size * 0.25)
  ctx.lineTo(-size / 2 + size * 0.1, size / 2 - size * 0.25)
  ctx.lineTo(-size / 2 + size * 0.1, size / 2 - size * 0.15)
  ctx.closePath()
  ctx.fill()
}

// Screencast Keys 位置管理
const onScreencastKeysPositionChange = (position: { x: number; y: number }) => {
  screencastKeysPosition.value = position
  // 可以保存到 localStorage
  localStorage.setItem('screencast_keys_position', JSON.stringify(position))
}

const resetScreencastKeysPosition = async () => {
  // 重置到左下角
  await nextTick()
  const container = videoElement.value?.parentElement
  if (container) {
    const rect = container.getBoundingClientRect()
    screencastKeysPosition.value = { x: 20, y: rect.height - 120 }
    localStorage.setItem('screencast_keys_position', JSON.stringify(screencastKeysPosition.value))
  } else {
    // 如果容器还没准备好，使用默认值
    screencastKeysPosition.value = { x: 20, y: 20 }
  }
}

const drawClickEffect = (ctx: CanvasRenderingContext2D, event: MouseEvent) => {
  if (!showClickEffects.value) return
  
  const eventType = event.event_type.toLowerCase()
  
  // 检查是否应该显示该类型的点击效果
  if (eventType === 'click' || eventType === 'double_click' || eventType === 'doubleclick') {
    if (!showLeftClickEffect.value) return
  } else if (eventType === 'right_click' || eventType === 'rightclick') {
    if (!showRightClickEffect.value) return
  }
  
  const timeDiff = Math.abs(event.timestamp - (videoElement.value?.currentTime || 0) * 1000)
  const progress = Math.min(1, timeDiff / 300)
  const radius = 20 + progress * 30
  const alpha = 1 - progress
  
  ctx.save()
  ctx.globalAlpha = alpha
  
  // 根据事件类型选择颜色和动画效果
  let color = '#4caf50' // 默认绿色（左键）
  let effectType = 'ripple' // 默认波纹效果
  
  if (eventType === 'right_click' || eventType === 'rightclick') {
    color = '#ff5252' // 更鲜艳的红色（右键）- 确保与左键有明显区别
  } else if (eventType === 'double_click' || eventType === 'doubleclick') {
    color = '#2196f3' // 蓝色（双击）
  } else if (eventType === 'wheel' || eventType === 'wheel_horizontal' || eventType === 'wheelhorizontal') {
    color = '#ff9800' // 橙色（滚轮）
    effectType = 'circle'
  } else if (eventType === 'x_button1_click' || eventType === 'xbutton1click' || 
             eventType === 'x_button2_click' || eventType === 'xbutton2click') {
    color = '#9c27b0' // 紫色（侧键）
  }
  
  // 绘制点击动画效果
  if (effectType === 'ripple') {
    // 波纹效果：多个同心圆
    for (let i = 0; i < 3; i++) {
      const delay = i * 0.2
      const adjustedProgress = Math.max(0, Math.min(1, progress - delay))
      if (adjustedProgress <= 0) continue
      
      const r = 15 + adjustedProgress * 35
      const a = (1 - adjustedProgress) * 0.6
      
      ctx.globalAlpha = a
      ctx.strokeStyle = color
      ctx.lineWidth = 3 - adjustedProgress * 2
      ctx.beginPath()
      ctx.arc(event.x, event.y, r, 0, Math.PI * 2)
      ctx.stroke()
    }
    
    // 中心点
    ctx.globalAlpha = alpha
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(event.x, event.y, 5, 0, Math.PI * 2)
    ctx.fill()
  } else if (effectType === 'circle') {
    // 圆形效果（用于滚轮）
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(event.x, event.y, 8 + progress * 5, 0, Math.PI * 2)
    ctx.fill()
    
      // 滚轮方向指示
      if (event.delta) {
        ctx.strokeStyle = color
        ctx.lineWidth = 2
        ctx.beginPath()
        const eventType = event.event_type.toLowerCase()
        if (eventType === 'wheel_horizontal' || eventType === 'wheelhorizontal') {
        // 水平滚轮：左右箭头
        ctx.moveTo(event.x - 12, event.y)
        ctx.lineTo(event.x - 6, event.y - 4)
        ctx.moveTo(event.x - 12, event.y)
        ctx.lineTo(event.x - 6, event.y + 4)
        ctx.moveTo(event.x + 12, event.y)
        ctx.lineTo(event.x + 6, event.y - 4)
        ctx.moveTo(event.x + 12, event.y)
        ctx.lineTo(event.x + 6, event.y + 4)
      } else {
        // 垂直滚轮：上下箭头
        ctx.moveTo(event.x, event.y - 12)
        ctx.lineTo(event.x - 4, event.y - 6)
        ctx.moveTo(event.x, event.y - 12)
        ctx.lineTo(event.x + 4, event.y - 6)
        ctx.moveTo(event.x, event.y + 12)
        ctx.lineTo(event.x - 4, event.y + 6)
        ctx.moveTo(event.x, event.y + 12)
        ctx.lineTo(event.x + 4, event.y + 6)
      }
      ctx.stroke()
    }
  }
  
  ctx.restore()
}

watch(() => isPlaying.value, (playing) => {
  if (playing && showMouse.value) {
    drawMouseOverlay()
  } else {
    if (animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId)
      animationFrameId = null
    }
  }
})

watch(() => showMouse.value, (visible) => {
  if (visible && isPlaying.value) {
    drawMouseOverlay()
  } else {
    if (animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId)
      animationFrameId = null
    }
    // 清空画布
    if (overlayCanvas.value) {
      const ctx = overlayCanvas.value.getContext('2d')
      if (ctx) {
        ctx.clearRect(0, 0, canvasWidth.value, canvasHeight.value)
      }
    }
  }
})

watch(() => currentTime.value, () => {
  if (!isPlaying.value && overlayCanvas.value) {
    // 更新 Canvas 尺寸
    const container = videoElement.value?.parentElement
    if (container) {
      const rect = container.getBoundingClientRect()
      if (overlayCanvas.value.width !== rect.width || overlayCanvas.value.height !== rect.height) {
        overlayCanvas.value.width = rect.width
        overlayCanvas.value.height = rect.height
      }
    }
    
    const ctx = overlayCanvas.value.getContext('2d')
    if (ctx) {
      ctx.clearRect(0, 0, overlayCanvas.value.width, overlayCanvas.value.height)
      drawMouseEvents(ctx, currentTime.value * 1000)
    }
  }
})

// 监听窗口大小变化和视图模式变化
watch(() => viewMode.value, () => {
  // 视图模式改变时，重新绘制
  if (overlayCanvas.value && videoElement.value) {
    const container = videoElement.value.parentElement
    if (container) {
      const rect = container.getBoundingClientRect()
      overlayCanvas.value.width = rect.width
      overlayCanvas.value.height = rect.height
    }
    if (isPlaying.value && showMouse.value) {
      // 如果正在播放，drawMouseOverlay 会自动更新
    } else if (!isPlaying.value && showMouse.value) {
      const ctx = overlayCanvas.value.getContext('2d')
      if (ctx) {
        ctx.clearRect(0, 0, overlayCanvas.value.width, overlayCanvas.value.height)
        drawMouseEvents(ctx, currentTime.value * 1000)
      }
    }
  }
})

// 窗口大小变化处理函数
const handleResize = () => {
  if (overlayCanvas.value && videoElement.value) {
    const container = videoElement.value.parentElement
    if (container) {
      const rect = container.getBoundingClientRect()
      overlayCanvas.value.width = rect.width
      overlayCanvas.value.height = rect.height
      // 如果不在播放，立即重绘
      if (!isPlaying.value && showMouse.value) {
        const ctx = overlayCanvas.value.getContext('2d')
        if (ctx) {
          ctx.clearRect(0, 0, overlayCanvas.value.width, overlayCanvas.value.height)
          drawMouseEvents(ctx, currentTime.value * 1000)
        }
      }
    }
  }
}

// 绘制点击效果预览图
const drawClickEffectPreview = (canvas: HTMLCanvasElement | null, isRightClick: boolean) => {
  if (!canvas) return
  
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  
  // 清空画布
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  
  const centerX = canvas.width / 2
  const centerY = canvas.height / 2
  const color = isRightClick ? '#ff5252' : '#4caf50'
  
  // 绘制多个波纹效果（模拟动画）
  for (let i = 0; i < 3; i++) {
    const progress = 0.3 + i * 0.25
    const radius = 8 + progress * 12
    const alpha = (1 - progress) * 0.6
    
    ctx.globalAlpha = alpha
    ctx.strokeStyle = color
    ctx.lineWidth = 2.5 - progress * 1.5
    ctx.beginPath()
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2)
    ctx.stroke()
  }
  
  // 绘制中心点
  ctx.globalAlpha = 1
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(centerX, centerY, 4, 0, Math.PI * 2)
  ctx.fill()
  
  // 添加外圈高光
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.globalAlpha = 0.8
  ctx.beginPath()
  ctx.arc(centerX, centerY, 6, 0, Math.PI * 2)
  ctx.stroke()
}


// 监听设置变化，更新预览图
watch([showLeftClickEffect, showRightClickEffect, showClickEffects], () => {
  if (showClickEffects.value) {
    if (showLeftClickEffect.value && leftClickPreviewCanvas.value) {
      drawClickEffectPreview(leftClickPreviewCanvas.value, false)
    } else if (leftClickPreviewCanvas.value) {
      const ctx = leftClickPreviewCanvas.value.getContext('2d')
      if (ctx) ctx.clearRect(0, 0, leftClickPreviewCanvas.value.width, leftClickPreviewCanvas.value.height)
    }
    
    if (showRightClickEffect.value && rightClickPreviewCanvas.value) {
      drawClickEffectPreview(rightClickPreviewCanvas.value, true)
    } else if (rightClickPreviewCanvas.value) {
      const ctx = rightClickPreviewCanvas.value.getContext('2d')
      if (ctx) ctx.clearRect(0, 0, rightClickPreviewCanvas.value.width, rightClickPreviewCanvas.value.height)
    }
  }
}, { immediate: true })

// 加载保存的 Screencast Keys 位置
const loadScreencastKeysPosition = () => {
  const saved = localStorage.getItem('screencast_keys_position')
  if (saved) {
    try {
      screencastKeysPosition.value = JSON.parse(saved)
    } catch (e) {
      console.warn('Failed to load screencast keys position:', e)
      // 如果加载失败，使用默认位置
      screencastKeysPosition.value = { x: 20, y: 20 }
    }
  } else {
    // 默认位置：左下角（稍后在视频加载后更新）
    screencastKeysPosition.value = { x: 20, y: 20 }
  }
}

// 监听 videoPath 变化，重新加载视频
watch(() => props.videoPath, async (newPath, oldPath) => {
  if (newPath) {
    // 如果路径真的改变了，才重新加载
    if (newPath !== oldPath) {
      console.log('视频路径变化，重新加载:', oldPath, '->', newPath)
      
      // 重置播放状态
      currentTime.value = 0
      duration.value = 0
      isPlaying.value = false
      
      // 清空叠加的动作 JSON（保留原始鼠标数据）
      clearActionOverlay()
      
      // 清空键盘事件
      keyboardEvents.value = []
      
      // 如果开启了自动叠加，查找并加载同目录下的 JSON 文件
      if (autoLoadJson.value) {
        await autoLoadActionJson(newPath)
      }
      
      // 重新加载视频
      await loadVideo()
      await nextTick()
      if (videoElement.value) {
        videoElement.value.load() // 重新加载视频元素
        // 等待视频加载完成后再播放
        videoElement.value.addEventListener('loadeddata', () => {
          videoElement.value?.play().catch(console.error)
        }, { once: true })
      }
    }
  } else {
    // 路径为空时，清空视频 URL
    videoUrl.value = ''
    currentTime.value = 0
    duration.value = 0
    isPlaying.value = false
  }
}, { immediate: true })

watch(() => props.mouseDataPath, async (newPath) => {
  if (!newPath) {
    baseMouseEvents = []
    recomputeMouseEvents()
    return
  }
  try {
    console.log('鼠标数据路径变化，重新加载:', newPath)
    await loadMouseData(newPath)
  } catch (e) {
    console.error('Failed to load mouse data:', e)
  }
}, { immediate: true })

// 键盘事件处理
const onKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') closeWindow()
}

onMounted(async () => {
  if (props.videoPath) {
    await loadVideo()
    await nextTick()
    if (videoElement.value) {
      videoElement.value.addEventListener('loadeddata', () => {
        videoElement.value?.play().catch(console.error)
      }, { once: true })
    }
  }

  // 初始化预览图
  await nextTick()
  if (showClickEffects.value) {
    if (showLeftClickEffect.value && leftClickPreviewCanvas.value) {
      drawClickEffectPreview(leftClickPreviewCanvas.value, false)
    }
    if (showRightClickEffect.value && rightClickPreviewCanvas.value) {
      drawClickEffectPreview(rightClickPreviewCanvas.value, true)
    }
  }
  
  // 加载 Screencast Keys 位置
  loadScreencastKeysPosition()

  // 监听 Screencast Keys 设置变化
  await listen<{ enabled: boolean }>('screencast-keys-changed', (event) => {
    // 设置已通过 computed 自动更新，这里只需要确保组件响应
    console.log('Screencast Keys 设置已更新:', event.payload.enabled)
  })

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('resize', handleResize)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('resize', handleResize)
  if (animationFrameId !== null) {
    cancelAnimationFrame(animationFrameId)
    animationFrameId = null
  }
})
</script>

<style scoped>
.video-player-view {
  display: flex;
  flex-direction: row;
  height: 100vh;
  background: #000;
}

.video-section {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.video-container {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: #000;
}

.settings-section {
  width: 300px;
  min-width: 300px;
  background: rgba(18, 18, 18, 0.98);
  border-left: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  backdrop-filter: blur(10px);
}

.settings-panel {
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.settings-group {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.settings-title {
  font-size: 0.875rem;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.7);
  margin: 0;
  padding-bottom: 0.5rem;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.setting-item {
  margin-bottom: 0;
}

.setting-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: rgba(255, 255, 255, 0.85);
  font-size: 0.875rem;
  margin-bottom: 0.5rem;
  cursor: pointer;
  user-select: none;
}

.setting-label:hover {
  color: rgba(255, 255, 255, 0.95);
}

.setting-label input[type="checkbox"] {
  width: 16px;
  height: 16px;
  cursor: pointer;
  accent-color: #4caf50;
}

.slider-container {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

.setting-slider {
  flex: 1;
  height: 6px;
  background: rgba(255, 255, 255, 0.15);
  border-radius: 3px;
  outline: none;
  cursor: pointer;
  transition: background 0.2s;
}

.setting-slider:hover {
  background: rgba(255, 255, 255, 0.2);
}

.setting-slider::-webkit-slider-thumb {
  appearance: none;
  width: 16px;
  height: 16px;
  background: #4caf50;
  border-radius: 50%;
  cursor: pointer;
  transition: transform 0.2s, box-shadow 0.2s;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
}

.setting-slider::-webkit-slider-thumb:hover {
  transform: scale(1.1);
  box-shadow: 0 2px 8px rgba(76, 175, 80, 0.4);
}

.setting-value {
  color: rgba(255, 255, 255, 0.6);
  font-size: 0.8125rem;
  min-width: 45px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}


.json-files-list {
  max-height: 120px;
  overflow-y: auto;
  margin: 0.5rem 0;
  padding: 0.5rem;
  background: rgba(0, 0, 0, 0.3);
  border-radius: 4px;
}

.json-file-item {
  font-size: 0.8rem;
  color: rgba(255, 255, 255, 0.7);
  padding: 0.25rem 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.setting-btn {
  width: 100%;
  padding: 0.5rem;
  background: rgba(244, 67, 54, 0.2);
  border: 1px solid rgba(244, 67, 54, 0.4);
  border-radius: 4px;
  color: rgba(255, 255, 255, 0.9);
  cursor: pointer;
  font-size: 0.85rem;
  transition: all 0.2s;
  margin-top: 0.5rem;
}

.setting-btn:hover {
  background: rgba(244, 67, 54, 0.3);
  border-color: rgba(244, 67, 54, 0.6);
}

.window-close-btn {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 5;
  width: 36px;
  height: 36px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(0, 0, 0, 0.35);
  color: rgba(255, 255, 255, 0.9);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.window-close-btn:hover {
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.35);
}

.video-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  color: rgba(255, 255, 255, 0.8);
  text-align: center;
  padding: 2rem;
  background: #000;
}

.placeholder-title {
  font-size: 1.1rem;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.9);
}

.placeholder-sub {
  font-size: 0.85rem;
  color: rgba(255, 255, 255, 0.7);
  max-width: 720px;
  line-height: 1.4;
}

.video-element {
  width: 100%;
  height: 100%;
  transition: object-fit 0.3s ease;
}

.video-element.contain {
  object-fit: contain;
}

.video-element.cover {
  object-fit: cover;
}

.video-element.original {
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 100%;
  object-fit: none;
}

.overlay-canvas {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}


.controls-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.875rem 1.25rem;
  background: rgba(0, 0, 0, 0.85);
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(10px);
}

.controls-left {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex: 1;
  min-width: 0;
}

.controls-right {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.play-btn {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.2);
  transition: all 0.2s ease;
}

.play-btn:hover {
  background: rgba(255, 255, 255, 0.15);
  transform: scale(1.05);
}

.view-controls {
  display: flex;
  gap: 0.25rem;
  align-items: center;
}

.view-btn {
  padding: 0.4rem 0.8rem;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 4px;
  color: rgba(255, 255, 255, 0.8);
  cursor: pointer;
  font-size: 0.75rem;
  transition: all 0.2s;
}

.view-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.3);
}

.view-btn.active {
  background: rgba(76, 175, 80, 0.3);
  border-color: #4caf50;
  color: #4caf50;
}

.control-btn {
  padding: 0.5rem;
  background: transparent;
  border: none;
  color: white;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: opacity 0.2s;
}

.control-btn:hover {
  opacity: 0.7;
}

.control-icon {
  width: 24px;
  height: 24px;
}

.progress-container {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.progress-wrapper {
  position: relative;
  width: 100%;
}

.progress-slider {
  width: 100%;
  height: 6px;
  background: rgba(255, 255, 255, 0.2);
  border-radius: 3px;
  outline: none;
  cursor: pointer;
  position: relative;
  z-index: 1;
}

.keyboard-markers {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 100%;
  pointer-events: none;
  z-index: 3;
}

.keyboard-marker {
  position: absolute;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 4px;
  height: 14px;
  background: #4caf50;
  border-radius: 2px;
  cursor: pointer;
  pointer-events: all;
  transition: all 0.2s ease;
  box-shadow: 0 0 4px rgba(76, 175, 80, 0.8);
  z-index: 4;
}

.keyboard-marker:hover {
  width: 6px;
  height: 18px;
  background: #66bb6a;
  box-shadow: 0 0 8px rgba(76, 175, 80, 1);
  z-index: 5;
}

.progress-slider::-webkit-slider-thumb {
  appearance: none;
  width: 14px;
  height: 14px;
  background: #4caf50;
  border-radius: 50%;
  cursor: pointer;
}

.progress-slider::-moz-range-thumb {
  width: 14px;
  height: 14px;
  background: #4caf50;
  border-radius: 50%;
  cursor: pointer;
  border: none;
}

.time-display {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.8125rem;
  color: rgba(255, 255, 255, 0.7);
  font-family: 'SF Mono', 'Monaco', 'Cascadia Code', 'Roboto Mono', monospace;
  font-variant-numeric: tabular-nums;
  margin-top: 0.25rem;
}

.time-separator {
  color: rgba(255, 255, 255, 0.4);
}

.click-effects-group {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem;
  background: rgba(0, 0, 0, 0.2);
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.05);
}

.click-effects-group .setting-label {
  margin-bottom: 0;
  font-size: 0.8125rem;
}

.effect-preview {
  display: flex;
  justify-content: center;
  padding: 0.5rem;
}

.preview-canvas {
  width: 60px;
  height: 60px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.position-controls {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.position-btn {
  padding: 0.4rem 0.8rem;
  background: rgba(76, 175, 80, 0.2);
  border: 1px solid rgba(76, 175, 80, 0.4);
  border-radius: 4px;
  color: rgba(255, 255, 255, 0.9);
  cursor: pointer;
  font-size: 0.85rem;
  transition: all 0.2s;
}

.position-btn:hover {
  background: rgba(76, 175, 80, 0.3);
  border-color: rgba(76, 175, 80, 0.6);
}

.position-hint {
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.5);
  font-style: italic;
  line-height: 1.4;
}
</style>

