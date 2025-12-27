<template>
  <div class="camera-frame" :style="frameStyle">
    <video ref="videoRef" autoplay playsinline></video>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed } from 'vue'
import type { CSSProperties } from 'vue'

const videoRef = ref<HTMLVideoElement | null>(null)
const stream = ref<MediaStream | null>(null)

const frameStyle = computed((): CSSProperties => {
  // TODO: 从设置中获取布局
  return {
    position: 'fixed',
    bottom: '20px',
    right: '20px',
    width: '320px',
    height: '240px',
    borderRadius: '8px',
    overflow: 'hidden',
    border: '2px solid var(--accent)',
  }
})

onMounted(async () => {
  try {
    const mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { width: 320, height: 240 },
    })
    stream.value = mediaStream
    if (videoRef.value) {
      videoRef.value.srcObject = mediaStream
    }
  } catch (error) {
    console.error('Failed to access camera:', error)
  }
})

onUnmounted(() => {
  if (stream.value) {
    stream.value.getTracks().forEach(track => track.stop())
  }
})
</script>

<style scoped>
.camera-frame {
  background: rgba(0, 0, 0, 0.8);
  backdrop-filter: blur(10px);
}

.camera-frame video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>

