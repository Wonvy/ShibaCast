<template>
  <div class="video-player-view">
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
      
      <!-- 鼠标轨迹和点击效果叠加层 -->
      <canvas
        ref="overlayCanvas"
        class="overlay-canvas"
        :width="canvasWidth"
        :height="canvasHeight"
      ></canvas>
    </div>

    <!-- 控制栏 -->
    <div class="controls-bar">
      <button class="view-btn" @click="loadActionJson" title="叠加动作 JSON">
        叠加JSON
      </button>
      <button v-if="overlayFiles.length" class="view-btn" @click="clearActionOverlay" title="清除叠加的动作 JSON">
        清除叠加（{{ overlayFiles.length }}）
      </button>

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
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch, nextTick, computed } from 'vue'
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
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
const isPlaying = ref(false)
const currentTime = ref(0)
const duration = ref(0)
const canvasWidth = ref(1920)
const canvasHeight = ref(1080)
const viewMode = ref<'contain' | 'cover' | 'original'>('contain')

let baseMouseEvents: MouseEvent[] = []
let extraMouseEvents: MouseEvent[] = []
let mouseEvents: MouseEvent[] = []
let animationFrameId: number | null = null
let mouseTrail: Array<{ x: number; y: number; time: number }> = []
const TRAIL_LENGTH = 20
const TRAIL_FADE_TIME = 500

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

const loadActionJson = async () => {
  try {
    const selected = await open({
      multiple: false,
      title: '选择动作 JSON 文件',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (!selected || typeof selected !== 'string') return

    const text = await invoke<string>('read_file', { path: selected })
    const raw = JSON.parse(text)
    const events = normalizeActionJson(raw)

    extraMouseEvents = [...extraMouseEvents, ...events]
    recomputeMouseEvents()
    overlayFiles.value = [...overlayFiles.value, selected]
    console.log('叠加动作 JSON:', selected, 'events:', events.length)
  } catch (e: any) {
    console.error('加载动作 JSON 失败:', e)
    alert('加载动作 JSON 失败：' + (e?.message ?? String(e)))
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
    
    if (overlayCanvas.value) {
      overlayCanvas.value.width = canvasWidth.value
      overlayCanvas.value.height = canvasHeight.value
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
  if (!overlayCanvas.value || !videoElement.value) return
  
  const ctx = overlayCanvas.value.getContext('2d')
  if (!ctx) return
  
  const currentVideoTime = videoElement.value.currentTime * 1000 // 转换为毫秒
  
  // 清空画布
  ctx.clearRect(0, 0, canvasWidth.value, canvasHeight.value)
  
  // 绘制鼠标轨迹
  drawMouseTrail(ctx, currentVideoTime)
  
  // 绘制当前时间的鼠标位置和点击效果
  drawMouseEvents(ctx, currentVideoTime)
  
  animationFrameId = requestAnimationFrame(drawMouseOverlay)
}

const drawMouseTrail = (ctx: CanvasRenderingContext2D, currentTime: number) => {
  // 更新轨迹：获取当前时间之前的所有移动事件
  const recentEvents = mouseEvents.filter(e => 
    e.timestamp <= currentTime && 
    e.event_type === 'move'
  ).slice(-TRAIL_LENGTH) // 只保留最近的轨迹点
  
  if (recentEvents.length > 0) {
    mouseTrail = recentEvents.map(e => ({
      x: e.x,
      y: e.y,
      time: e.timestamp
    }))
  }
  
  // 绘制轨迹
  if (mouseTrail.length > 1) {
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    
    // 绘制轨迹线
    for (let i = 1; i < mouseTrail.length; i++) {
      const prevPoint = mouseTrail[i - 1]
      const point = mouseTrail[i]
      const age = currentTime - point.time
      const alpha = Math.max(0, Math.min(1, 1 - age / TRAIL_FADE_TIME))
      
      // 创建渐变
      const gradient = ctx.createLinearGradient(
        prevPoint.x, prevPoint.y,
        point.x, point.y
      )
      const prevAlpha = Math.max(0, Math.min(1, 1 - (currentTime - prevPoint.time) / TRAIL_FADE_TIME))
      gradient.addColorStop(0, `rgba(76, 175, 80, ${prevAlpha * 0.6})`)
      gradient.addColorStop(1, `rgba(76, 175, 80, ${alpha * 0.6})`)
      
      ctx.strokeStyle = gradient
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(prevPoint.x, prevPoint.y)
      ctx.lineTo(point.x, point.y)
      ctx.stroke()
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
  
  // 绘制鼠标指针轮廓
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(0, 15)
  ctx.lineTo(8, 12)
  ctx.lineTo(3, 3)
  ctx.closePath()
  ctx.stroke()
  
  // 填充
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
  ctx.fill()
  
  ctx.restore()
}

const drawClickEffect = (ctx: CanvasRenderingContext2D, event: MouseEvent) => {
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
  if (playing) {
    drawMouseOverlay()
  } else {
    if (animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId)
      animationFrameId = null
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
  flex-direction: column;
  height: 100vh;
  background: #000;
}

.video-container {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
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

