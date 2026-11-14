<template>
  <!-- 摄像头画中画：整个窗口就是画面，可以拖动。它在屏幕上，所以会被一起录进视频。 -->
  <div class="camera" :class="[shape, { mirrored }]" data-tauri-drag-region>
    <video v-show="state === 'live'" ref="video" autoplay playsinline muted data-tauri-drag-region></video>
    <p v-if="state !== 'live'" class="status" data-tauri-drag-region>{{ statusText }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { t } from '@/shared/i18n'
import { logToFile } from '@/shared/diagnostics'

const query = new URLSearchParams(location.search)
const shape = query.get('shape') === 'square' ? 'square' : 'circle'
// 像照镜子一样左右翻转，看自己时更自然
const mirrored = localStorage.getItem('camera_mirror') !== 'false'
const video = ref<HTMLVideoElement | null>(null)
const state = ref<'starting' | 'live' | 'missing' | 'denied' | 'failed'>('starting')
let stream: MediaStream | null = null

const statusText = computed(() => t({ starting: 'camera.starting', live: 'camera.starting', missing: 'camera.missing', denied: 'camera.denied', failed: 'camera.failed' }[state.value]))

onMounted(async () => {
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('getUserMedia unavailable', 'NotSupportedError')
    const deviceId = localStorage.getItem('camera_device_id') || ''
    const constraints: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 } }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: deviceId ? { ...constraints, deviceId: { exact: deviceId } } : constraints })
    } catch (error) {
      // 上次选的摄像头已经拔掉：退回系统默认的那个
      if (!deviceId || !['OverconstrainedError', 'NotFoundError'].includes((error as DOMException).name)) throw error
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: constraints })
    }
    if (video.value) video.value.srcObject = stream
    state.value = 'live'
  } catch (error) {
    const name = (error as DOMException)?.name || ''
    state.value = name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'failed'
    logToFile('error', `摄像头无法打开: ${name} ${String((error as Error)?.message || error)}`)
  }
})
onUnmounted(() => stream?.getTracks().forEach(track => track.stop()))
</script>

<style>
html, body, #app { margin: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }
</style>
<style scoped>
.camera { position: relative; width: 100%; height: 100%; box-sizing: border-box; overflow: hidden; background: #1b1a1f; border: 3px solid #f29a38; cursor: move; user-select: none; -webkit-user-select: none; }
.camera.circle { border-radius: 50%; }
.camera.square { border-radius: 0; }
video { width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
.mirrored video { transform: scaleX(-1); }
.status { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; margin: 0; padding: 0 18%; text-align: center; font: 12px/1.5 -apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif; color: #c9c5bd; }
</style>
