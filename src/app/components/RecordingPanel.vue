<template>
  <div class="recording-panel">
    <div class="recording-controls">
      <div class="mode-selector">
        <label>录屏模式：</label>
        <select v-model="recordingMode" class="mode-select">
          <option value="fullscreen">全屏</option>
          <option value="region">区域选择</option>
          <option value="window">窗口选择</option>
        </select>
      </div>

      <div v-if="recordingMode === 'window'" class="window-selector">
        <label>选择窗口：</label>
        <select v-model="selectedWindowId" class="window-select">
          <option value="">请选择窗口</option>
          <option v-for="window in windows" :key="window.id" :value="window.id">
            {{ window.title }}
          </option>
        </select>
        <button @click="refreshWindows" class="btn btn-secondary btn-sm">刷新</button>
      </div>

      <div class="recording-actions">
        <button 
          v-if="!isRecording" 
          @click="handleStartRecording" 
          class="btn btn-primary"
        >
          {{ recordingMode === 'region' ? '选择区域' : '开始录屏' }}
        </button>
        <button 
          v-else
          @click="handleStopRecording" 
          class="btn btn-danger"
        >
          停止录屏
        </button>
      </div>
    </div>

    <RecordingSelector 
      v-if="isSelectingRegion"
      :isSelecting="isSelectingRegion"
      @select="handleRegionSelected"
      @cancel="isSelectingRegion = false"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, watch } from 'vue'
import * as ipc from '@/shared/ipc'
import RecordingSelector from './RecordingSelector.vue'

interface WindowInfo {
  id: string
  title: string
  rect: {
    x: number
    y: number
    width: number
    height: number
  }
  is_minimized: boolean
}

const recordingMode = ref<'fullscreen' | 'region' | 'window'>('fullscreen')
const selectedWindowId = ref('')
const windows = ref<WindowInfo[]>([])
const isRecording = ref(false)
const isSelectingRegion = ref(false)
const selectedRegion = ref<{ x: number; y: number; width: number; height: number } | null>(null)

const refreshWindows = async () => {
  try {
    windows.value = await ipc.getWindows()
  } catch (error) {
    console.error('Failed to get windows:', error)
  }
}

const handleStartRecording = async () => {
  if (recordingMode.value === 'region') {
    // 显示全屏区域选择窗口
    try {
      await ipc.showRegionSelector()
      // 监听区域选择结果
      const unlistenSelected = await ipc.onRegionSelected((rect) => {
        selectedRegion.value = rect
        isSelectingRegion.value = false
        setTimeout(() => {
          startRecording()
        }, 100)
        unlistenSelected()
      })
      const unlistenCancelled = await ipc.onRegionSelectionCancelled(() => {
        isSelectingRegion.value = false
        unlistenCancelled()
      })
    } catch (error) {
      console.error('Failed to show region selector:', error)
      alert('无法显示区域选择器：' + error)
    }
    return
  }

  await startRecording()
}

const handleRegionSelected = (rect: { x: number; y: number; width: number; height: number }) => {
  selectedRegion.value = rect
  isSelectingRegion.value = false
  // 延迟一下再开始录制，让选择器完全关闭
  setTimeout(() => {
    startRecording()
  }, 100)
}

const startRecording = async () => {
  try {
    // 确保录屏目录存在
    const outputPath = `recordings/${Date.now()}.mp4`
    
    await ipc.startRecording({
      mode: recordingMode.value,
      rect: selectedRegion.value ? {
        x: Math.round(selectedRegion.value.x),
        y: Math.round(selectedRegion.value.y),
        width: Math.round(selectedRegion.value.width),
        height: Math.round(selectedRegion.value.height),
      } : null,
      window_id: recordingMode.value === 'window' ? selectedWindowId.value : null,
      output_path: outputPath,
    })
    
    isRecording.value = true
    alert('录屏已开始')
  } catch (error: any) {
    console.error('Failed to start recording:', error)
    alert('录屏启动失败：' + (error?.toString() || '未知错误'))
    isSelectingRegion.value = false
  }
}

const handleStopRecording = async () => {
  try {
    await ipc.stopRecording()
    isRecording.value = false
    selectedRegion.value = null
    alert('录屏已停止')
  } catch (error: any) {
    console.error('Failed to stop recording:', error)
    alert('停止录屏失败：' + (error?.toString() || '未知错误'))
  }
}

onMounted(() => {
  refreshWindows()
})

// 监听模式变化
watch(recordingMode, (newMode) => {
  if (newMode === 'window') {
    refreshWindows()
  }
})
</script>

<style scoped>
.recording-panel {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.recording-controls {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.mode-selector,
.window-selector {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.mode-selector label,
.window-selector label {
  font-size: 0.9rem;
  color: var(--text-secondary);
  min-width: 80px;
}

.mode-select,
.window-select {
  flex: 1;
  padding: 0.5rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-primary);
}

.window-selector {
  display: flex;
  gap: 0.5rem;
}

.window-select {
  flex: 1;
}

.btn-sm {
  padding: 0.4rem 0.8rem;
  font-size: 0.85rem;
}

.recording-actions {
  display: flex;
  gap: 0.5rem;
}

.btn {
  padding: 0.5rem 1rem;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 0.9rem;
  transition: background 0.2s;
}

.btn-primary {
  background: var(--accent);
  color: white;
}

.btn-primary:hover {
  background: var(--accent-hover);
}

.btn-danger {
  background: var(--error);
  color: white;
}

.btn-danger:hover {
  background: #d32f2f;
}

.btn-secondary {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.btn-secondary:hover {
  background: #4a4a4a;
}
</style>
