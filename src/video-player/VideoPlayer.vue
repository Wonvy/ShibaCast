<template>
  <VideoPlayer
    :video-path="videoPath"
    :mouse-data-path="mouseDataPath"
  />
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { listen, UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import VideoPlayer from '../app/components/VideoPlayer.vue'

const videoPath = ref('')
const mouseDataPath = ref<string | null>(null)

let unlistenVideoPath: UnlistenFn | null = null
let unlistenMouseData: UnlistenFn | null = null

// 从 URL 参数读取视频路径（优先级最高，确保窗口重新创建时也能加载）
const loadFromUrl = () => {
  const urlParams = new URLSearchParams(window.location.search)
  const urlVideoPath = urlParams.get('video')
  const urlMousePath = urlParams.get('mouse')
  
  if (urlVideoPath) {
    const decoded = decodeURIComponent(urlVideoPath)
    console.log('从 URL 参数读取视频路径:', decoded)
    videoPath.value = decoded
  }
  
  if (urlMousePath) {
    const decoded = decodeURIComponent(urlMousePath)
    console.log('从 URL 参数读取鼠标数据路径:', decoded)
    mouseDataPath.value = decoded
  }
}

const setupListeners = async () => {
  // 先清理旧的监听器（如果存在）
  if (unlistenVideoPath) {
    unlistenVideoPath()
  }
  if (unlistenMouseData) {
    unlistenMouseData()
  }

  // 监听来自主窗口的视频路径
  // 注意：事件总是更新路径（因为窗口已存在时 URL 不会改变，必须通过事件更新）
  unlistenVideoPath = await listen<string>('video-path', (event) => {
    console.log('收到视频路径事件:', event.payload)
    // 总是更新路径（窗口已存在时，URL 不会改变，必须通过事件更新）
    if (videoPath.value !== event.payload) {
      console.log('更新视频路径:', videoPath.value, '->', event.payload)
      videoPath.value = event.payload
    }
  })
  
  unlistenMouseData = await listen<string>('mouse-data-path', (event) => {
    console.log('收到鼠标数据路径事件:', event.payload)
    // 总是更新路径
    if (mouseDataPath.value !== event.payload) {
      console.log('更新鼠标数据路径:', mouseDataPath.value, '->', event.payload)
      mouseDataPath.value = event.payload
    }
  })
}

onMounted(async () => {
  // 首先从 URL 参数读取（窗口重新创建时也能工作）
  loadFromUrl()
  
  // 然后设置事件监听器（作为备用）
  await setupListeners()
  
  // 监听窗口显示事件，窗口显示时重新设置监听器（确保能收到事件）
  const win = getCurrentWindow()
  const unlistenVisible = await win.onVisibilityChanged((visible) => {
    if (visible) {
      console.log('视频播放器窗口显示，重新读取 URL 参数和设置监听器')
      loadFromUrl()
      setupListeners()
    }
  })
  
  onUnmounted(() => {
    unlistenVisible()
    if (unlistenVideoPath) {
      unlistenVideoPath()
    }
    if (unlistenMouseData) {
      unlistenMouseData()
    }
  })
})
</script>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
  overflow: hidden;
}

#app {
  width: 100vw;
  height: 100vh;
}
</style>

