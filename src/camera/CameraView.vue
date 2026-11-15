<template>
  <!-- 摄像头画中画：整个窗口就是画面，可以拖动。它在屏幕上，所以会被一起录进视频。
       右键打开菜单（形状、大小、镜像、摄像头、关闭）；按住 Ctrl 滚动滚轮调整大小。 -->
  <div class="camera" :class="[shape, { mirrored }]" data-tauri-drag-region @contextmenu.prevent="openMenu" @wheel="onWheel">
    <video v-show="state === 'live'" ref="video" autoplay playsinline muted data-tauri-drag-region></video>
    <p v-if="state !== 'live'" class="status" data-tauri-drag-region>{{ statusText }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { emit } from '@tauri-apps/api/event'
import { t } from '@/shared/i18n'
import { logToFile } from '@/shared/diagnostics'
import { CAMERA_MAX_SIZE, CAMERA_MIN_SIZE, cameraWindowMenu, onCameraMenu, type CameraShape } from '@/shared/ipc'

const query = new URLSearchParams(location.search)
const requested = query.get('shape')
const shape: CameraShape = requested === 'square' || requested === 'rounded' ? requested : 'circle'
// 像照镜子一样左右翻转，看自己时更自然
const mirrored = ref(localStorage.getItem('camera_mirror') !== 'false')
const video = ref<HTMLVideoElement | null>(null)
const state = ref<'starting' | 'live' | 'missing' | 'denied' | 'failed'>('starting')
let stream: MediaStream | null = null
let unlistenMenu: (() => void) | null = null
/** 最近一次右键时列出的摄像头，菜单里用序号指代。 */
let listedDevices: Array<{ id: string; label: string }> = []

const statusText = computed(() => t({ starting: 'camera.starting', live: 'camera.starting', missing: 'camera.missing', denied: 'camera.denied', failed: 'camera.failed' }[state.value]))

function stopStream() { stream?.getTracks().forEach(track => track.stop()); stream = null }

async function startStream() {
  stopStream()
  state.value = 'starting'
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
}

/** 当前在用的摄像头的设备 id。 */
function activeDeviceId(): string {
  return stream?.getVideoTracks()[0]?.getSettings().deviceId || localStorage.getItem('camera_device_id') || ''
}

async function openMenu() {
  try {
    const devices = await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) ?? []
    listedDevices = devices.filter(device => device.kind === 'videoinput').map(device => ({ id: device.deviceId, label: device.label }))
    await cameraWindowMenu({
      shape, size: Math.round(window.innerWidth), mirrored: mirrored.value, deviceId: activeDeviceId(), devices: listedDevices,
      labels: {
        shape: t('camera.menuShape'), circle: t('rec.cameraCircle'), rounded: t('rec.cameraRounded'), square: t('rec.cameraSquare'),
        size: t('camera.menuSize'), small: t('rec.cameraSmall'), medium: t('rec.cameraMedium'), large: t('rec.cameraLarge'), huge: t('camera.menuHuge'),
        mirror: t('camera.menuMirror'), device: t('camera.menuDevice'), close: t('camera.menuClose'), resizeHint: t('camera.menuResizeHint'),
      },
    })
  } catch (error) { logToFile('error', `摄像头右键菜单无法打开: ${String(error)}`) }
}

// Ctrl（或 ⌘）+ 滚轮：连续调整大小。新的大小发给主窗口保存，由它让后端就地缩放窗口。
let wantedSize = 0
function onWheel(event: WheelEvent) {
  if (!event.ctrlKey && !event.metaKey) return
  event.preventDefault()
  const current = wantedSize || Math.round(window.innerWidth)
  const next = Math.min(CAMERA_MAX_SIZE, Math.max(CAMERA_MIN_SIZE, current + (event.deltaY < 0 ? 16 : -16)))
  if (next === current) return
  wantedSize = next
  void emit('camera-menu', { action: 'size', value: String(next) })
}

onMounted(async () => {
  // 窗口大小真的变了之后，以实际大小为准
  window.addEventListener('resize', () => { wantedSize = 0 })
  unlistenMenu = await onCameraMenu(({ action, value }) => {
    if (action === 'mirror') { mirrored.value = value === 'on'; localStorage.setItem('camera_mirror', String(mirrored.value)) }
    else if (action === 'device') {
      const device = listedDevices[Number(value)]
      if (device && device.id !== activeDeviceId()) { localStorage.setItem('camera_device_id', device.id); void startStream() }
    }
  })
  await startStream()
})
onUnmounted(() => { unlistenMenu?.(); stopStream() })
</script>

<style>
html, body, #app { margin: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }
</style>
<style scoped>
.camera { position: relative; width: 100%; height: 100%; box-sizing: border-box; overflow: hidden; background: #1b1a1f; border: 3px solid #f29a38; cursor: move; user-select: none; -webkit-user-select: none; }
.camera.circle { border-radius: 50%; }
.camera.rounded { border-radius: 14%; }
.camera.square { border-radius: 0; }
video { width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
.mirrored video { transform: scaleX(-1); }
.status { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; margin: 0; padding: 0 18%; text-align: center; font: 12px/1.5 -apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif; color: #c9c5bd; }
</style>
