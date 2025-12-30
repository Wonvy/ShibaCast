<template>
  <div 
    v-if="enabled"
    ref="containerRef"
    class="screencast-keys-display"
    :style="containerStyle"
    :class="{ 'dragging': isDragging }"
    @mousedown="handleMouseDown"
  >
    <div class="keys-container">
      <!-- 键盘按键（垂直排列，类似 Blender） -->
      <div v-if="activeKeys.length > 0" class="keys-column">
        <div 
          v-for="(key, index) in activeKeys" 
          :key="`key-${index}-${key.timestamp}`"
          class="key-item"
        >
          {{ key }}
        </div>
      </div>
      
      <!-- 鼠标操作 -->
      <div v-if="activeMouseAction" class="mouse-row">
        <div class="mouse-icon-wrapper">
          <!-- Blender 风格的鼠标图标 -->
          <svg class="mouse-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <!-- 鼠标主体轮廓 -->
            <rect x="6" y="4" width="12" height="16" rx="2" ry="2" />
            <!-- 滚轮 -->
            <line x1="8" y1="9" x2="16" y2="9" />
            <!-- 分割线 -->
            <line x1="12" y1="4" x2="12" y2="20" />
            <!-- 左键高亮 -->
            <rect x="6" y="4" width="6" height="16" fill="rgba(255,255,255,0.2)" v-if="activeMouseAction === 'left'" />
            <!-- 右键高亮 -->
            <rect x="12" y="4" width="6" height="16" fill="rgba(255,255,255,0.2)" v-else-if="activeMouseAction === 'right'" />
          </svg>
        </div>
        <div class="mouse-action">{{ activeMouseActionLabel }}</div>
      </div>
      
      <!-- 修饰键（如 Shift） -->
      <div v-if="modifierKeys.length > 0" class="modifier-row">
        <div 
          v-for="(mod, index) in modifierKeys" 
          :key="`mod-${index}`"
          class="modifier-item"
        >
          {{ mod }}
        </div>
      </div>
      
      <!-- 操作描述 -->
      <div v-if="actionDescription" class="action-row">
        <div class="action-separator"></div>
        <div class="action-text">{{ actionDescription }}</div>
      </div>
      
      <!-- 占位提示：当没有任何内容时显示 -->
      <div v-if="activeKeys.length === 0 && !activeMouseAction && modifierKeys.length === 0 && !actionDescription" class="placeholder-hint">
        <div class="placeholder-icon">🖱️</div>
        <div class="placeholder-text">等待鼠标操作...</div>
        <!-- 测试按钮 -->
        <button @click.stop="testMouseEvent" class="test-button">测试显示</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'

interface Props {
  enabled: boolean
  position?: { x: number; y: number }
}

const props = withDefaults(defineProps<Props>(), {
  enabled: false,
  position: () => ({ x: 20, y: 20 })
})

const emit = defineEmits<{
  positionChange: [position: { x: number; y: number }]
}>()

const containerRef = ref<HTMLElement | null>(null)
const isDragging = ref(false)
const dragStart = ref<{ x: number; y: number } | null>(null)
const currentPosition = ref({ x: props.position.x, y: props.position.y })

const activeKeys = ref<string[]>([])
const activeMouseAction = ref<string | null>(null)
const activeMouseActionLabel = ref('')
const modifierKeys = ref<string[]>([])
const actionDescription = ref('')
const debugMode = ref(false) // 禁用调试模式
const isVisible = ref(true)

// 从鼠标事件中提取操作
let clearTimeoutId: number | null = null

// 测试鼠标事件显示
const testMouseEvent = () => {
  console.log('[ScreencastKeysDisplay] Test button clicked')
  processMouseEvent({
    event_type: 'click',
    x: 100,
    y: 100,
    timestamp: Date.now(),
    button: 'left'
  })
}

const processMouseEvent = (event: any) => {
  console.log('[ScreencastKeysDisplay] processMouseEvent called:', event)
  console.log('[ScreencastKeysDisplay] enabled:', props.enabled)
  console.log('[ScreencastKeysDisplay] containerRef:', containerRef.value)
  
  if (!props.enabled) {
    console.warn('[ScreencastKeysDisplay] Component is disabled, ignoring event')
    return
  }
  
  if (!containerRef.value) {
    console.warn('[ScreencastKeysDisplay] Container ref is null')
    return
  }
  
  const eventType = (event.event_type || '').toLowerCase()
  console.log('[ScreencastKeysDisplay] Event type:', eventType)
  
  // 清除之前的定时器
  if (clearTimeoutId !== null) {
    clearTimeout(clearTimeoutId)
    clearTimeoutId = null
  }
  
  if (eventType === 'click' || eventType === 'double_click' || eventType === 'doubleclick') {
    console.log('[ScreencastKeysDisplay] Processing click event')
    activeMouseAction.value = 'left'
    activeMouseActionLabel.value = eventType.includes('double') ? '双击' : '左键'
    actionDescription.value = eventType.includes('double') ? '双击' : '点击'
    
    // 2秒后清除
    clearTimeoutId = window.setTimeout(() => {
      activeMouseAction.value = null
      activeMouseActionLabel.value = ''
      actionDescription.value = ''
      clearTimeoutId = null
    }, 2000)
  } else if (eventType === 'right_click' || eventType === 'rightclick') {
    activeMouseAction.value = 'right'
    activeMouseActionLabel.value = '右键'
    actionDescription.value = '右键点击'
    
    clearTimeoutId = window.setTimeout(() => {
      activeMouseAction.value = null
      activeMouseActionLabel.value = ''
      actionDescription.value = ''
      clearTimeoutId = null
    }, 2000)
  } else if (eventType === 'wheel' || eventType === 'wheel_horizontal' || eventType === 'wheelhorizontal') {
    activeMouseAction.value = 'wheel'
    activeMouseActionLabel.value = '滚轮'
    actionDescription.value = event.delta && event.delta > 0 ? '向上滚动' : '向下滚动'
    
    clearTimeoutId = window.setTimeout(() => {
      activeMouseAction.value = null
      activeMouseActionLabel.value = ''
      actionDescription.value = ''
      clearTimeoutId = null
    }, 1500)
  } else if (eventType === 'x_button1_click' || eventType === 'xbutton1click') {
    activeMouseAction.value = 'left'
    activeMouseActionLabel.value = '侧键1'
    actionDescription.value = '侧键1'
    
    clearTimeoutId = window.setTimeout(() => {
      activeMouseAction.value = null
      activeMouseActionLabel.value = ''
      actionDescription.value = ''
      clearTimeoutId = null
    }, 2000)
  } else if (eventType === 'x_button2_click' || eventType === 'xbutton2click') {
    activeMouseAction.value = 'right'
    activeMouseActionLabel.value = '侧键2'
    actionDescription.value = '侧键2'
    
    clearTimeoutId = window.setTimeout(() => {
      activeMouseAction.value = null
      activeMouseActionLabel.value = ''
      actionDescription.value = ''
      clearTimeoutId = null
    }, 2000)
  }
}

const containerStyle = computed(() => ({
  left: `${currentPosition.value.x}px`,
  top: `${currentPosition.value.y}px`
}))

const handleMouseDown = (e: MouseEvent) => {
  if (!containerRef.value) return
  isDragging.value = true
  const rect = containerRef.value.getBoundingClientRect()
  dragStart.value = {
    x: e.clientX - rect.left,
    y: e.clientY - rect.top
  }
  e.preventDefault()
}

const handleMouseMove = (e: MouseEvent) => {
  if (!isDragging.value || !dragStart.value || !containerRef.value) return
  
  // 找到视频容器（video-container）
  let container = containerRef.value.parentElement
  while (container && !container.classList.contains('video-container')) {
    container = container.parentElement
  }
  
  if (!container) {
    // 如果没有找到 video-container，使用最近的定位父元素
    container = containerRef.value.offsetParent as HTMLElement
  }
  
  if (!container) return
  
  const containerRect = container.getBoundingClientRect()
  const newX = e.clientX - containerRect.left - dragStart.value.x
  const newY = e.clientY - containerRect.top - dragStart.value.y
  
  // 限制在容器内
  const maxX = containerRect.width - containerRef.value.offsetWidth
  const maxY = containerRect.height - containerRef.value.offsetHeight
  
  currentPosition.value = {
    x: Math.max(0, Math.min(newX, maxX)),
    y: Math.max(0, Math.min(newY, maxY))
  }
  
  emit('positionChange', currentPosition.value)
}

const handleMouseUp = () => {
  isDragging.value = false
  dragStart.value = null
}

watch(() => props.position, (newPos) => {
  currentPosition.value = { ...newPos }
  console.log('[ScreencastKeysDisplay] Position updated:', newPos)
}, { deep: true })

watch(() => props.enabled, (enabled) => {
  console.log('[ScreencastKeysDisplay] Enabled changed:', enabled)
  isVisible.value = enabled
  if (enabled && containerRef.value) {
    const rect = containerRef.value.getBoundingClientRect()
    console.log('[ScreencastKeysDisplay] Container bounds:', rect)
    console.log('[ScreencastKeysDisplay] Container computed style:', window.getComputedStyle(containerRef.value))
  }
})

onMounted(() => {
  console.log('[ScreencastKeysDisplay] Component mounted')
  console.log('[ScreencastKeysDisplay] Initial enabled:', props.enabled)
  console.log('[ScreencastKeysDisplay] Initial position:', props.position)
  
  window.addEventListener('mousemove', handleMouseMove)
  window.addEventListener('mouseup', handleMouseUp)
  
  // 延迟检查可见性
  setTimeout(() => {
    if (containerRef.value) {
      const rect = containerRef.value.getBoundingClientRect()
      const style = window.getComputedStyle(containerRef.value)
      console.log('[ScreencastKeysDisplay] Mount check - bounds:', rect)
      console.log('[ScreencastKeysDisplay] Mount check - display:', style.display)
      console.log('[ScreencastKeysDisplay] Mount check - visibility:', style.visibility)
      console.log('[ScreencastKeysDisplay] Mount check - opacity:', style.opacity)
      console.log('[ScreencastKeysDisplay] Mount check - z-index:', style.zIndex)
      isVisible.value = rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity) > 0
    }
  }, 100)
})

onUnmounted(() => {
  window.removeEventListener('mousemove', handleMouseMove)
  window.removeEventListener('mouseup', handleMouseUp)
})

defineExpose({
  processMouseEvent
})
</script>

<style scoped>
.screencast-keys-display {
  position: absolute;
  z-index: 99999 !important; /* 确保在最上层 */
  pointer-events: auto;
  user-select: none;
  cursor: move;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
  /* 确保可见性 */
  display: block !important;
  visibility: visible !important;
  opacity: 1 !important;
  /* 确保有最小尺寸 */
  min-width: 120px;
  min-height: 40px;
}

/* 调试信息样式 */
.debug-info {
  position: absolute;
  top: -80px;
  left: 0;
  background: rgba(0, 0, 0, 0.9);
  color: #00ff00;
  padding: 8px;
  border-radius: 4px;
  font-size: 10px;
  font-family: monospace;
  z-index: 100000;
  border: 1px solid #00ff00;
  white-space: pre-line;
  pointer-events: none;
}

.screencast-keys-display.dragging {
  cursor: grabbing;
}

.keys-container {
  background: rgba(26, 26, 26, 0.95) !important;
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.1) !important; /* 改为白色半透明边框 */
  border-radius: 6px;
  padding: 8px 12px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.6) !important; /* 移除绿色发光效果 */
  min-width: 120px;
  /* 确保可见性 */
  display: block !important;
  visibility: visible !important;
  opacity: 1 !important;
}

.keys-column {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 6px;
}

.key-item {
  display: inline-block;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 4px;
  padding: 4px 8px;
  font-size: 13px;
  font-weight: 500;
  color: #ffffff;
  text-align: center;
  min-width: 24px;
  font-family: 'Courier New', monospace;
}

.mouse-row {
  display: flex !important;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  visibility: visible !important;
  opacity: 1 !important;
}

.mouse-icon-wrapper {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
}

.mouse-icon {
  width: 24px;
  height: 24px;
  stroke: #ffffff !important; /* 改为白色 */
  fill: none;
}

.modifier-row {
  display: flex;
  gap: 4px;
  margin-bottom: 6px;
}

.modifier-item {
  display: inline-block;
  background: rgba(255, 255, 255, 0.15);
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 4px;
  padding: 4px 10px;
  font-size: 11px;
  font-weight: 500;
  color: #ffffff;
  text-align: center;
  min-width: 40px;
}

.mouse-action {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.9);
  font-weight: 500;
}

.action-row {
  margin-top: 6px;
  padding-top: 6px;
}

.action-separator {
  height: 1px;
  background: rgba(255, 255, 255, 0.2);
  margin-bottom: 6px;
}

.action-text {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.7);
  font-style: italic;
}

.placeholder-hint {
  display: flex !important;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 12px;
  min-height: 60px;
  visibility: visible !important;
  opacity: 1 !important;
}

.placeholder-icon {
  font-size: 24px;
  opacity: 0.5;
}

.placeholder-text {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.5);
  text-align: center;
}

.test-button {
  margin-top: 8px;
  padding: 4px 12px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 4px;
  color: rgba(255, 255, 255, 0.8);
  font-size: 10px;
  cursor: pointer;
  transition: all 0.2s;
  pointer-events: auto;
}

.test-button:hover {
  background: rgba(255, 255, 255, 0.2);
  border-color: rgba(255, 255, 255, 0.3);
}
</style>

