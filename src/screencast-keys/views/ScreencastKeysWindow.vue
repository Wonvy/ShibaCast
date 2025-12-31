<template>
  <div class="sk-window">
    <ScreencastKeysDisplay
      ref="skRef"
      :enabled="enabled"
      :idle-hint="idleHint"
      drag-mode="window"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import ScreencastKeysDisplay from '@/app/components/ScreencastKeysDisplay.vue'
import { useSettingsStore } from '@/shared/stores/settings'
import * as ipc from '@/shared/ipc'

const settingsStore = useSettingsStore()
const enabled = computed(() => settingsStore.showScreencastKeys ?? true)

const skRef = ref<InstanceType<typeof ScreencastKeysDisplay> | null>(null)

let unlistenKey: null | (() => void) = null
let unlistenMouse: null | (() => void) = null
let unlistenSession: null | (() => void) = null
let f12KeydownHandler: ((e: KeyboardEvent) => void) | null = null

const sessionActive = ref(false)
const sessionPaused = ref(false)

const idleHint = computed(() => {
  if (!enabled.value) return ''
  if (!sessionActive.value) return '未监听：去主窗口「快捷键」页点 ▶ 开始监听'
  if (sessionPaused.value) return '已暂停：去主窗口点「继续」'
  return '等待鼠标操作…（点击/右键/滚轮）'
})

onMounted(async () => {
  console.log('[ScreencastKeysWindow] Component mounted, setting up listeners')
  
  // 添加 F12 快捷键监听，用于打开开发者工具
  f12KeydownHandler = async (e: KeyboardEvent) => {
    if (e.key === 'F12') {
      e.preventDefault()
      e.stopPropagation()
      try {
        await ipc.screencastKeysToggleDevtools()
        console.log('[ScreencastKeysWindow] F12 pressed, toggled devtools')
      } catch (err) {
        console.error('[ScreencastKeysWindow] Failed to toggle devtools:', err)
      }
    }
  }
  window.addEventListener('keydown', f12KeydownHandler)
  
  unlistenKey = await ipc.onKeyEvent((event) => {
    console.log('[ScreencastKeysWindow] Key event received:', event)
    skRef.value?.processKeyEvent(event)
  })
  
  unlistenMouse = await ipc.onMouseEvent((event) => {
    console.log('[ScreencastKeysWindow] Mouse event received:', event)
    console.log('[ScreencastKeysWindow] skRef.value:', skRef.value)
    
    if (!skRef.value) {
      console.error('[ScreencastKeysWindow] skRef.value is null! Component may not be mounted yet.')
      return
    }
    
    // 处理 button 字段：可能是字符串或对象
    let buttonStr: string | undefined = undefined
    if (event.button) {
      if (typeof event.button === 'string') {
        buttonStr = event.button.toLowerCase()
      } else if (typeof event.button === 'object' && 'toLowerCase' in event.button) {
        buttonStr = String(event.button).toLowerCase()
      } else {
        buttonStr = String(event.button).toLowerCase()
      }
    }
    
    const processedEvent = {
      event_type: event.event_type,
      x: event.x,
      y: event.y,
      timestamp: event.timestamp,
      button: buttonStr,
      delta: event.delta
    }
    
    console.log('[ScreencastKeysWindow] Processed mouse event:', processedEvent)
    console.log('[ScreencastKeysWindow] Calling processMouseEvent on skRef.value')
    
    try {
      skRef.value.processMouseEvent(processedEvent)
      console.log('[ScreencastKeysWindow] processMouseEvent called successfully')
    } catch (e) {
      console.error('[ScreencastKeysWindow] Error calling processMouseEvent:', e)
    }
  })
  
  unlistenSession = await ipc.onSessionStateChanged((state) => {
    console.log('[ScreencastKeysWindow] Session state changed:', state)
    sessionActive.value = state.active
    sessionPaused.value = state.paused
  })
  
  // 立即检查当前会话状态
  try {
    const currentState = await ipc.onSessionStateChanged((state) => {
      sessionActive.value = state.active
      sessionPaused.value = state.paused
    })
    // 注意：这里不能直接获取状态，需要通过事件监听
    console.log('[ScreencastKeysWindow] Mouse event listener set up, waiting for events...')
  } catch (e) {
    console.error('[ScreencastKeysWindow] Failed to set up session listener:', e)
  }
})

onUnmounted(() => {
  try { unlistenKey?.() } catch (_) {}
  try { unlistenMouse?.() } catch (_) {}
  try { unlistenSession?.() } catch (_) {}
  if (f12KeydownHandler) {
    window.removeEventListener('keydown', f12KeydownHandler)
    f12KeydownHandler = null
  }
})
</script>

<style scoped>
.sk-window {
  width: 100%;
  height: 100%;
  background: transparent;
}
</style>


