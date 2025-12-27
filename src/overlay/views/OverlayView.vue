<template>
  <div 
    class="overlay-view"
    :class="{ 'adjustment-active': isAdjustmentMode }"
    @mousedown="handleGlobalMouseDown"
  >
    <!-- 调整模式下的背景指示 -->
    <div v-if="isAdjustmentMode" class="adjustment-overlay">
      <div class="adjustment-label">
        <SparklesIcon class="icon-sm" />
        <span>布局调整模式：可拖拽中心及拉伸边缘</span>
      </div>
    </div>

    <div 
      class="key-center"
      :class="{ 'draggable': canDrag || isAdjustmentMode, 'locked': !canDrag && !isAdjustmentMode }"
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
import { SparklesIcon } from '@heroicons/vue/24/outline'
import type { KeyDisplayStyle } from '@/shared/types'

const settingsStore = useSettingsStore()
const cameraEnabled = ref(false)
const isAdjustmentMode = ref(false)

const canDrag = computed(() => !settingsStore.overlayLocked)

const handleGlobalMouseDown = async (e: MouseEvent) => {
  if (e.button !== 0) return // 只处理左键
  
  // 调整模式下，允许拖拽整个窗口
  if (isAdjustmentMode.value) {
    try {
      const window = getCurrentWindow()
      await window.startDragging()
    } catch (error) {
      console.error('Failed to start dragging:', error)
    }
  }
}

onMounted(async () => {
  // 监听键盘事件
  const unlisten = await ipc.onKeyEvent((_event) => {
    // 事件由 KeyDisplay 组件处理
  })
  
  // 监听风格变化事件
  const unlistenStyle = await listen<{ style: KeyDisplayStyle }>('style-changed', (event) => {
    settingsStore.setKeyDisplayStyle(event.payload.style)
  })

  // 监听调整模式变化
  const unlistenAdjustment = await listen<{ active: boolean }>('adjustment-mode-changed', (event) => {
    isAdjustmentMode.value = event.payload.active
  })
  
  // 监听锁定状态变化
  watch(() => settingsStore.overlayLocked, async (locked) => {
    await ipc.overlaySetLocked(locked)
  })
  
  onUnmounted(() => {
    unlisten()
    unlistenStyle()
    unlistenAdjustment()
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
  pointer-events: none; /* 默认穿透 */
  background-color: transparent;
  transition: border 0.3s ease;
}

/* 调整模式样式 */
.overlay-view.adjustment-active {
  pointer-events: auto; /* 调整模式下接收点击 */
  background: rgba(94, 106, 210, 0.05);
  border: 2px dashed var(--accent);
}

.adjustment-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.adjustment-label {
  background: var(--accent);
  color: white;
  padding: 0.4rem 0.8rem;
  border-radius: 20px;
  font-size: 0.75rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  box-shadow: 0 4px 12px rgba(94, 106, 210, 0.3);
}

.key-center {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none; /* 按键显示不应该拦截点击，除非是调整模式 */
}

.key-center.draggable {
  pointer-events: auto; /* 只有在可拖拽时才接收点击 */
  cursor: move;
}

.key-center.locked {
  cursor: default;
}

/* 动画 */
.icon-sm { width: 14px; height: 14px; }
</style>

