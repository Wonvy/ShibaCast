<template>
  <div class="overlay-view">
    <KeyDisplay />
    <CameraFrame v-if="cameraEnabled" />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import KeyDisplay from '../components/KeyDisplay.vue'
import CameraFrame from '../components/CameraFrame.vue'
import * as ipc from '@/shared/ipc'

const cameraEnabled = ref(false)

onMounted(async () => {
  // 监听键盘事件
  const unlisten = await ipc.onKeyEvent((event) => {
    // 事件由 KeyDisplay 组件处理
  })
  
  onUnmounted(() => {
    unlisten()
  })
})
</script>

<style scoped>
.overlay-view {
  width: 100%;
  height: 100%;
  position: relative;
  pointer-events: none;
}

.overlay-view > * {
  pointer-events: auto;
}
</style>

