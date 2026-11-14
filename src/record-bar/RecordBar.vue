<template>
  <!-- 录制时的悬浮控制条：计时、暂停/继续、停止。整条都可以拖动。 -->
  <div class="record-bar" :class="{ paused }" data-tauri-drag-region>
    <span class="dot" aria-hidden="true" data-tauri-drag-region></span>
    <output class="time" data-tauri-drag-region>{{ formatElapsed(seconds) }}</output>
    <button type="button" :disabled="busy" :title="t(paused ? 'rec.resume' : 'rec.pause')" :aria-label="t(paused ? 'rec.resume' : 'rec.pause')" @click="togglePause">
      <component :is="paused ? Play : Pause" :size="15" />
    </button>
    <button type="button" class="stop" :disabled="busy" :title="t('rec.stopAndSave')" :aria-label="t('rec.stopAndSave')" @click="stop">
      <Square :size="13" fill="currentColor" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { Pause, Play, Square } from '@lucide/vue'
import { t } from '@/shared/i18n'
import { formatElapsed } from '@/shared/format'
import { logToFile } from '@/shared/diagnostics'
import * as ipc from '@/shared/ipc'

const seconds = ref(0), paused = ref(false), busy = ref(false)
let unlisten: (() => void) | null = null

const run = async (label: string, action: () => Promise<unknown>) => {
  if (busy.value) return
  busy.value = true
  try { await action() } catch (error) { logToFile('error', `悬浮控制条${label}失败: ${String(error)}`) }
  finally { busy.value = false }
}
const togglePause = () => run('切换暂停', () => ipc.setRecordingUiState(true, !paused.value))
const stop = () => run('停止录制', () => ipc.stopRecording())

onMounted(async () => {
  unlisten = await ipc.onRecordingElapsed(state => { seconds.value = state.seconds; paused.value = state.paused })
})
onUnmounted(() => unlisten?.())
</script>

<style>
html, body, #app { margin: 0; height: 100%; overflow: hidden; background: #1b1a1f; }
</style>
<style scoped>
.record-bar { display: flex; align-items: center; gap: 8px; height: 100%; box-sizing: border-box; padding: 0 8px 0 14px; color: #f4f1ec; font-family: -apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif; cursor: default; user-select: none; -webkit-user-select: none; }
.dot { width: 10px; height: 10px; flex-shrink: 0; border-radius: 50%; background: #ff4d4f; animation: pulse 1.4s ease-in-out infinite; }
.paused .dot { background: #f29a38; animation: none; }
.time { flex: 1; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: 0.02em; }
button { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; flex-shrink: 0; padding: 0; border: 0; border-radius: 6px; background: #2e2d33; color: inherit; cursor: pointer; }
button:hover:not(:disabled) { background: #3d3c43; }
button:disabled { opacity: 0.5; cursor: default; }
.stop { background: #e5484d; color: #fff; }
.stop:hover:not(:disabled) { background: #f0595e; }
@keyframes pulse { 50% { opacity: 0.35; } }
</style>
