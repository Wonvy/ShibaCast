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
import { t } from '@/shared/i18n'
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
  if (!sessionActive.value) return t('keys.statusIdle')
  if (sessionPaused.value) return t('keys.statusPaused')
  return t('overlay.waiting')
})

onMounted(async () => {
  // 添加 F12 快捷键监听，用于打开开发者工具
  f12KeydownHandler = async (e: KeyboardEvent) => {
    if (e.key === 'F12') {
      e.preventDefault()
      e.stopPropagation()
      try {
        await ipc.screencastKeysToggleDevtools()
      } catch (err) {
        console.error('[ScreencastKeysWindow] Failed to toggle devtools:', err)
      }
    }
  }
  window.addEventListener('keydown', f12KeydownHandler)
  
  unlistenKey = await ipc.onKeyEvent((event) => {
    skRef.value?.processKeyEvent(event)
  })
  
  unlistenMouse = await ipc.onMouseEvent((event) => {
    if (!skRef.value) {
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
    
    try {
      skRef.value.processMouseEvent(processedEvent)
    } catch (e) {
      console.error('[ScreencastKeysWindow] Error calling processMouseEvent:', e)
    }
  })
  
  unlistenSession = await ipc.onSessionStateChanged((state) => {
    sessionActive.value = state.active
    sessionPaused.value = state.paused
  })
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


