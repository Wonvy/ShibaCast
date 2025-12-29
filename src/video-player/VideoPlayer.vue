<template>
  <VideoPlayer
    :video-path="videoPath"
    :mouse-data-path="mouseDataPath"
  />
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { listen } from '@tauri-apps/api/event'
import VideoPlayer from '../app/components/VideoPlayer.vue'

const videoPath = ref('')
const mouseDataPath = ref<string | null>(null)

onMounted(async () => {
  // 监听来自主窗口的视频路径
  await listen<string>('video-path', (event) => {
    console.log('收到视频路径:', event.payload)
    videoPath.value = event.payload
  })
  
  await listen<string>('mouse-data-path', (event) => {
    console.log('收到鼠标数据路径:', event.payload)
    mouseDataPath.value = event.payload
  })
  
  // 如果路径已经设置（窗口重新打开时），立即使用
  if (videoPath.value) {
    console.log('视频路径已设置:', videoPath.value)
  }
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

