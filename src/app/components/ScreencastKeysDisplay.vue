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

// 从鼠标事件中提取操作
let clearTimeoutId: number | null = null

const processMouseEvent = (event: any) => {
  const eventType = (event.event_type || '').toLowerCase()
  
  // 清除之前的定时器
  if (clearTimeoutId !== null) {
    clearTimeout(clearTimeoutId)
    clearTimeoutId = null
  }
  
  if (eventType === 'click' || eventType === 'double_click' || eventType === 'doubleclick') {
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
}, { deep: true })

onMounted(() => {
  window.addEventListener('mousemove', handleMouseMove)
  window.addEventListener('mouseup', handleMouseUp)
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
  z-index: 10;
  pointer-events: auto;
  user-select: none;
  cursor: move;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
}

.screencast-keys-display.dragging {
  cursor: grabbing;
}

.keys-container {
  background: rgba(26, 26, 26, 0.85);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  padding: 8px 12px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  min-width: 120px;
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
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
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
  stroke: #ffffff;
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
</style>

