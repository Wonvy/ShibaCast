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
      </div>

      <!-- 控制栏 -->
      <div class="controls-bar">
      <button @click="togglePlay" class="control-btn">
        <PlayIcon v-if="!isPlaying" class="control-icon" />
        <PauseIcon v-else class="control-icon" />
      </button>
      
      <div class="progress-container">
        <input
          type="range"
          v-model="currentTime"
          :max="duration"
          min="0"
          step="0.1"
          class="progress-slider"
          @input="onSeek"
        />
        <div class="time-display">
          <span>{{ formatTime(currentTime) }}</span>
          <span>/</span>
          <span>{{ formatTime(duration) }}</span>
        </div>
      </div>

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

      <button @click="toggleFullscreen" class="control-btn">
        <ArrowsPointingOutIcon class="control-icon" />
      </button>
      </div>
    </div>

    <!-- 右侧：设置面板 -->
    <div class="settings-section">
      <div class="settings-panel">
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
          <input 
            type="range" 
            v-model.number="mouseSize"
            min="0.5"
            max="2"
            step="0.1"
            class="setting-slider"
          />
          <span class="setting-value">{{ (mouseSize * 100).toFixed(0) }}%</span>
        </div>

        <div class="setting-item" v-if="showMouse">
          <label class="setting-label">鼠标颜色</label>
          <div class="color-options">
            <button 
              v-for="color in mouseColors"
              :key="color.name"
              class="color-btn"
              :class="{ active: mouseColor === color.value }"
              :style="{ backgroundColor: color.value }"
              @click="mouseColor = color.value"
              :title="color.name"
            ></button>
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

interface MouseEvent {
  event_type: string
  x: number
  y: number
  timestamp: number
  button?: string
  delta?: number
}

const props = defineProps<{
  videoPath: string
  mouseDataPath: string | null
}>()

const videoElement = ref<HTMLVideoElement | null>(null)
const overlayCanvas = ref<HTMLCanvasElement | null>(null)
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
const mouseColor = ref('#ffffff')
const showClickEffects = ref(true)

const mouseColors = [
  { name: '白色', value: '#ffffff' },
  { name: '绿色', value: '#4caf50' },
  { name: '蓝色', value: '#2196f3' },
  { name: '红色', value: '#f44336' },
  { name: '黄色', value: '#ffeb3b' }
]

let baseMouseEvents: MouseEvent[] = []
let extraMouseEvents: MouseEvent[] = []
let mouseEvents: MouseEvent[] = []
let animationFrameId: number | null = null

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
      delta: o.delta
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
      // 跳过鼠标数据文件（已经自动加载了）
      if (jsonPath.endsWith('.mouse.json')) continue
      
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

const onVideoLoaded = () => {
  if (videoElement.value) {
    duration.value = videoElement.value.duration
    canvasWidth.value = videoElement.value.videoWidth
    canvasHeight.value = videoElement.value.videoHeight
    
    console.log('视频尺寸:', canvasWidth.value, 'x', canvasHeight.value)
    console.log('鼠标事件数量:', mouseEvents.length)
    
    if (overlayCanvas.value) {
      overlayCanvas.value.width = canvasWidth.value
      overlayCanvas.value.height = canvasHeight.value
      console.log('Canvas 尺寸已设置:', overlayCanvas.value.width, 'x', overlayCanvas.value.height)
      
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
  
  const currentVideoTime = videoElement.value.currentTime * 1000 // 转换为毫秒
  
  // 清空画布
  ctx.clearRect(0, 0, canvasWidth.value, canvasHeight.value)
  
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

const drawMouseEvents = (ctx: CanvasRenderingContext2D, currentTime: number) => {
  // 找到当前时间附近的鼠标事件
  const currentEvent = mouseEvents.find(e => 
    Math.abs(e.timestamp - currentTime) < 100 && 
    e.event_type === 'move'
  )
  
  if (currentEvent) {
    // 绘制鼠标指针
    drawMouseCursor(ctx, currentEvent.x, currentEvent.y)
  }
  
  // 绘制点击效果（在点击时间附近显示）
  const clickEvents = mouseEvents.filter(e => {
    const timeDiff = Math.abs(e.timestamp - currentTime)
    return (
      (e.event_type === 'click' || 
       e.event_type === 'double_click' || 
       e.event_type === 'right_click') &&
      timeDiff < 300 // 显示300ms
    )
  })
  
  clickEvents.forEach(event => {
    drawClickEffect(ctx, event)
  })
}

const drawMouseCursor = (ctx: CanvasRenderingContext2D, x: number, y: number) => {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(mouseSize.value, mouseSize.value)
  
  // 绘制鼠标指针轮廓（黑色边框）
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)'
  ctx.lineWidth = 2 / mouseSize.value
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(0, 15)
  ctx.lineTo(8, 12)
  ctx.lineTo(3, 3)
  ctx.closePath()
  ctx.stroke()
  
  // 填充（使用设置的颜色）
  ctx.fillStyle = mouseColor.value
  ctx.fill()
  
  ctx.restore()
}

const drawClickEffect = (ctx: CanvasRenderingContext2D, event: MouseEvent) => {
  if (!showClickEffects.value) return
  
  const timeDiff = Math.abs(event.timestamp - (videoElement.value?.currentTime || 0) * 1000)
  const progress = Math.min(1, timeDiff / 300)
  const radius = 20 + progress * 30
  const alpha = 1 - progress
  
  ctx.save()
  ctx.globalAlpha = alpha
  
  // 根据事件类型选择颜色
  let color = '#4caf50' // 默认绿色（左键）
  if (event.event_type === 'right_click') {
    color = '#f44336' // 红色（右键）
  } else if (event.event_type === 'double_click') {
    color = '#2196f3' // 蓝色（双击）
  }
  
  // 绘制点击波纹效果
  ctx.strokeStyle = color
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(event.x, event.y, radius, 0, Math.PI * 2)
  ctx.stroke()
  
  // 绘制中心点
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(event.x, event.y, 5, 0, Math.PI * 2)
  ctx.fill()
  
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
    const ctx = overlayCanvas.value.getContext('2d')
    if (ctx) {
      drawMouseEvents(ctx, currentTime.value * 1000)
    }
  }
})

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

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeWindow()
  }
  window.addEventListener('keydown', onKeyDown)
  onUnmounted(() => window.removeEventListener('keydown', onKeyDown))
})

onUnmounted(() => {
  if (animationFrameId !== null) {
    cancelAnimationFrame(animationFrameId)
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
  width: 280px;
  min-width: 280px;
  background: rgba(20, 20, 20, 0.95);
  border-left: 1px solid rgba(255, 255, 255, 0.1);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

.settings-panel {
  padding: 1.5rem;
}

.settings-title {
  font-size: 1.1rem;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.9);
  margin: 0 0 1.5rem 0;
  padding-bottom: 0.75rem;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

.setting-item {
  margin-bottom: 1.5rem;
}

.setting-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: rgba(255, 255, 255, 0.8);
  font-size: 0.9rem;
  margin-bottom: 0.5rem;
  cursor: pointer;
}

.setting-label input[type="checkbox"] {
  width: 16px;
  height: 16px;
  cursor: pointer;
}

.setting-slider {
  width: 100%;
  height: 6px;
  background: rgba(255, 255, 255, 0.2);
  border-radius: 3px;
  outline: none;
  cursor: pointer;
  margin: 0.5rem 0;
}

.setting-slider::-webkit-slider-thumb {
  appearance: none;
  width: 14px;
  height: 14px;
  background: #4caf50;
  border-radius: 50%;
  cursor: pointer;
}

.setting-value {
  display: block;
  color: rgba(255, 255, 255, 0.6);
  font-size: 0.85rem;
  text-align: right;
  margin-top: 0.25rem;
}

.color-options {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.color-btn {
  width: 32px;
  height: 32px;
  border-radius: 4px;
  border: 2px solid transparent;
  cursor: pointer;
  transition: all 0.2s;
}

.color-btn:hover {
  transform: scale(1.1);
  border-color: rgba(255, 255, 255, 0.5);
}

.color-btn.active {
  border-color: #4caf50;
  box-shadow: 0 0 8px rgba(76, 175, 80, 0.5);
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
  gap: 1rem;
  padding: 1rem;
  background: rgba(0, 0, 0, 0.8);
  border-top: 1px solid rgba(255, 255, 255, 0.1);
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

.progress-slider {
  width: 100%;
  height: 6px;
  background: rgba(255, 255, 255, 0.2);
  border-radius: 3px;
  outline: none;
  cursor: pointer;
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
  gap: 0.5rem;
  font-size: 0.875rem;
  color: rgba(255, 255, 255, 0.8);
  font-family: monospace;
}
</style>

