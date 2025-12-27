<template>
  <div class="overlay-view">
    <div 
      class="key-center"
      :class="{ 'draggable': canDrag, 'locked': !canDrag }"
      @mousedown="startDrag"
    >
      <KeyDisplay />
    </div>
    <CameraFrame v-if="cameraEnabled" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import KeyDisplay from '../components/KeyDisplay.vue'
import CameraFrame from '../components/CameraFrame.vue'
import * as ipc from '@/shared/ipc'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useSettingsStore } from '@/shared/stores/settings'
import type { KeyDisplayStyle } from '@/shared/types'

const settingsStore = useSettingsStore()
const cameraEnabled = ref(false)
const isDragging = ref(false)
const dragStart = ref<{ x: number; y: number } | null>(null)
const windowPosition = ref<{ x: number; y: number }>({ x: 0, y: 0 })

const canDrag = computed(() => !settingsStore.overlayLocked)

// 防抖函数，避免频繁更新位置
let positionUpdateTimer: ReturnType<typeof setTimeout> | null = null

const startDrag = async (e: MouseEvent) => {
  if (e.button !== 0) return // 只处理左键
  if (!canDrag.value) return // 如果锁定则不处理拖拽
  
  isDragging.value = true
  dragStart.value = { x: e.clientX, y: e.clientY }
  
  try {
    const window = getCurrentWindow()
    const position = await window.outerPosition()
    windowPosition.value = { x: position.x, y: position.y }
  } catch (error) {
    console.error('Failed to get window position:', error)
  }
  
  // 添加全局事件监听
  document.addEventListener('mousemove', handleDragMove)
  document.addEventListener('mouseup', handleDragEnd)
  
  e.preventDefault()
  e.stopPropagation()
}

const handleDragMove = async (e: MouseEvent) => {
  if (!isDragging.value || !dragStart.value) return
  
  const deltaX = e.clientX - dragStart.value.x
  const deltaY = e.clientY - dragStart.value.y
  
  const newX = windowPosition.value.x + deltaX
  const newY = windowPosition.value.y + deltaY
  
  // 使用防抖，每 50ms 更新一次位置
  if (positionUpdateTimer) {
    clearTimeout(positionUpdateTimer)
  }
  
  positionUpdateTimer = setTimeout(async () => {
    try {
      await ipc.overlaySetPosition(newX, newY)
      windowPosition.value = { x: newX, y: newY }
      // 更新 dragStart，使下一次移动基于新位置
      if (dragStart.value) {
        dragStart.value.x = e.clientX
        dragStart.value.y = e.clientY
      }
    } catch (error) {
      console.error('Failed to update window position:', error)
    }
  }, 50)
  
  e.preventDefault()
}

const handleDragEnd = () => {
  // 移除全局事件监听
  document.removeEventListener('mousemove', handleDragMove)
  document.removeEventListener('mouseup', handleDragEnd)
  
  if (positionUpdateTimer) {
    clearTimeout(positionUpdateTimer)
    positionUpdateTimer = null
  }
  
  isDragging.value = false
  dragStart.value = null
}

const onDrag = () => {
  // 这个方法现在不需要了，但保留以避免模板错误
}

const endDrag = () => {
  handleDragEnd()
}

import { listen } from '@tauri-apps/api/event'

onMounted(async () => {
  // 监听键盘事件
  const unlisten = await ipc.onKeyEvent((event) => {
    // 事件由 KeyDisplay 组件处理
  })
  
  // 监听风格变化事件
  const unlistenStyle = await listen<{ style: KeyDisplayStyle }>('style-changed', (event) => {
    console.log('Style changed event received:', event.payload.style)
    settingsStore.setKeyDisplayStyle(event.payload.style)
  })
  
  // 获取初始窗口位置
  try {
    const window = getCurrentWindow()
    const position = await window.outerPosition()
    windowPosition.value = { x: position.x, y: position.y }
  } catch (error) {
    console.error('Failed to get initial window position:', error)
  }
  
  // 监听锁定状态变化
  watch(() => settingsStore.overlayLocked, async (locked) => {
    await ipc.overlaySetLocked(locked)
  })
  
  onUnmounted(() => {
    if (positionUpdateTimer) {
      clearTimeout(positionUpdateTimer)
    }
    unlisten()
    unlistenStyle()
  })
})
</script>

<style>
/* 全局样式，不使用 scoped 确保作用于 body */
body {
  background-color: transparent !important;
  margin: 0;
  padding: 0;
  overflow: hidden;
}
</style>

<style scoped>
.overlay-view {
  width: 100vw;
  height: 100vh;
  position: relative;
  pointer-events: none;
  background-color: transparent;
}

.drag-handle {
  position: absolute;
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
  width: 60px;
  height: 30px;
  background: rgba(26, 26, 26, 0.7);
  border: 1px solid rgba(74, 158, 255, 0.3);
  border-radius: 6px;
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  transition: background 0.2s, border-color 0.2s, opacity 0.2s;
  user-select: none;
}

.drag-handle {
  cursor: move;
}

.drag-handle.locked {
  cursor: not-allowed;
  opacity: 0.5;
}

.drag-handle:hover:not(.locked) {
  background: rgba(26, 26, 26, 0.9);
  border-color: rgba(74, 158, 255, 0.6);
}

.drag-handle-icon {
  width: 16px;
  height: 16px;
  color: rgba(94, 106, 210, 0.8);
}

.key-center {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none;
  transition: transform 0.2s ease;
}

.key-center.draggable {
  pointer-events: auto;
  cursor: move;
}

.key-center.locked {
  cursor: default;
}

.key-center.draggable:hover {
  transform: translate(-50%, -50%) scale(1.02);
}

.drag-handle {
  display: none;
}
</style>

