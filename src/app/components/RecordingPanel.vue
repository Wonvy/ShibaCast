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

      <div v-if="recordingMode === 'fullscreen'" class="screen-selector">
        <label>选择显示器：</label>
        <select v-model="selectedScreenId" class="screen-select">
          <option :value="null">所有显示器（主显示器）</option>
          <option v-for="screen in screens" :key="screen.id" :value="screen.id">
            {{ screen.name }} {{ screen.is_primary ? '(主显示器)' : '' }} - {{ screen.width }}×{{ screen.height }}
          </option>
        </select>
        <button @click="refreshScreens" class="btn btn-secondary btn-sm">
          <ArrowPathIcon class="btn-icon" />
          <span>刷新</span>
        </button>
      </div>

      <div v-if="recordingMode === 'window'" class="window-selector">
        <label>选择窗口：</label>
        <select v-model="selectedWindowId" class="window-select">
          <option value="">请选择窗口</option>
          <option v-for="window in windows" :key="window.id" :value="window.id">
            {{ window.title }}
          </option>
        </select>
        <button @click="refreshWindows" class="btn btn-secondary btn-sm">
          <ArrowPathIcon class="btn-icon" />
          <span>刷新</span>
        </button>
      </div>

      <div class="recording-actions">
        <button 
          v-if="!isRecording && !isPaused" 
          @click="handleStartRecording" 
          class="btn btn-primary"
        >
          <VideoCameraIcon class="btn-icon" />
          <span>开始录制</span>
        </button>
        <button 
          v-else-if="isRecording && !isPaused"
          @click="handlePauseRecording" 
          class="btn btn-warning"
        >
          <PauseIcon class="btn-icon" />
          <span>暂停</span>
        </button>
        <button 
          v-else-if="isPaused"
          @click="handleResumeRecording" 
          class="btn btn-primary"
        >
          <PlayIcon class="btn-icon" />
          <span>继续</span>
        </button>
        <button 
          v-if="isRecording || isPaused"
          @click="handleStopRecording" 
          class="btn btn-danger"
        >
          <StopIcon class="btn-icon" />
          <span>停止</span>
        </button>
      </div>
      
      <div class="recording-options">
        <h3>录屏选项</h3>
        <div class="options-grid">
          <div class="option-item">
            <label>保存位置</label>
            <div class="path-selector">
              <input 
                type="text" 
                v-model="outputFolder" 
                class="path-input"
                placeholder="选择保存文件夹..."
                readonly
              />
              <button @click="selectOutputFolder" class="btn btn-secondary btn-sm">
                <FolderIcon class="btn-icon" />
                <span>选择</span>
              </button>
            </div>
          </div>
          
          <div class="option-item">
            <label>清晰度（质量）</label>
            <select v-model="recordingOptions.quality" class="option-select">
              <option value="highest">最高 (文件最大)</option>
              <option value="high">高 (推荐)</option>
              <option value="medium">中 (平衡)</option>
              <option value="low">低 (文件较小)</option>
              <option value="lowest">最低 (文件最小)</option>
            </select>
          </div>
          
          <div class="option-item">
            <label>编码器</label>
            <select v-model="recordingOptions.encoder" class="option-select">
              <option value="libx264">H.264 (libx264)</option>
              <option value="libx265">H.265 (libx265)</option>
              <option value="vp9">VP9</option>
            </select>
          </div>
          
          <div class="option-item">
            <label>帧率</label>
            <select v-model="recordingOptions.framerate" class="option-select">
              <option value="60">60 fps</option>
              <option value="30">30 fps</option>
              <option value="24">24 fps</option>
            </select>
          </div>
          
          <div class="option-item">
            <label>音频</label>
            <select v-model="recordingOptions.audio" class="option-select">
              <option value="system">系统声音</option>
              <option value="microphone">麦克风</option>
              <option value="both">系统+麦克风</option>
              <option value="none">无音频</option>
            </select>
          </div>
          
          <div class="option-item">
            <label>比特率</label>
            <select v-model="recordingOptions.bitrate" class="option-select">
              <option value="high">高 (8 Mbps)</option>
              <option value="medium">中 (5 Mbps)</option>
              <option value="low">低 (2 Mbps)</option>
            </select>
          </div>
          
          <div class="option-item">
            <label>格式</label>
            <select v-model="recordingOptions.format" class="option-select">
              <option value="mp4">MP4</option>
              <option value="mkv">MKV</option>
              <option value="webm">WebM</option>
            </select>
          </div>
          
          <div class="option-item option-item-full">
            <label class="checkbox-label">
              <input 
                type="checkbox" 
                v-model="recordingOptions.showCursor"
                class="checkbox-input"
              />
              <span>显示鼠标指针</span>
            </label>
          </div>
          
          <div class="option-item option-item-full">
            <label class="checkbox-label">
              <input 
                type="checkbox" 
                v-model="recordingOptions.recordMouse"
                class="checkbox-input"
              />
              <span>记录鼠标操作（移动、点击、滚轮等，用于后期合成）</span>
            </label>
          </div>
        </div>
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
import { 
  VideoCameraIcon, 
  StopIcon, 
  ArrowPathIcon,
  ViewfinderCircleIcon,
  PauseIcon,
  PlayIcon,
  FolderIcon
} from '@heroicons/vue/24/outline'
import { open } from '@tauri-apps/plugin-dialog'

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
const selectedScreenId = ref<number | null>(null)
const windows = ref<WindowInfo[]>([])
const screens = ref<Array<{ id: number; name: string; width: number; height: number; is_primary: boolean }>>([])
const isRecording = ref(false)
const isPaused = ref(false)
const isSelectingRegion = ref(false)
const selectedRegion = ref<{ x: number; y: number; width: number; height: number } | null>(null)

const outputFolder = ref('recordings')
const recordingOptions = ref({
  quality: 'high',  // 清晰度：highest, high, medium, low, lowest
  encoder: 'libx264',
  framerate: '30',
  audio: 'system',
  bitrate: 'medium',
  format: 'mp4',
  showCursor: true,
  recordMouse: false // 是否记录鼠标事件
})

const selectOutputFolder = async () => {
  try {
    const selected = await open({
      directory: true,
      multiple: false,
      title: '选择保存文件夹'
    })
    
    if (selected && typeof selected === 'string') {
      outputFolder.value = selected
      // 保存到本地存储
      localStorage.setItem('recording_output_folder', selected)
    }
  } catch (error) {
    console.error('Failed to select folder:', error)
  }
}

const checkFFmpeg = async () => {
  try {
    // 尝试启动一个简单的 FFmpeg 命令来检查是否可用
    await ipc.startRecording({
      mode: 'fullscreen',
      rect: null,
      window_id: null,
      output_path: 'test_check.mp4',
      show_cursor: true
    })
    // 如果成功启动，立即停止
    setTimeout(async () => {
      try {
        await ipc.stopRecording()
        alert('FFmpeg 已正确安装并可以使用！')
      } catch (e) {
        // 忽略停止错误
      }
    }, 100)
  } catch (error: any) {
    const errorMessage = error?.toString() || error?.message || '未知错误'
    let errorText = 'FFmpeg 检查失败\n\n'
    
    if (errorMessage.includes('FFmpeg') || errorMessage.includes('ffmpeg')) {
      errorText += 'FFmpeg 未安装或未添加到系统 PATH。\n\n'
      errorText += '安装方法：\n'
      errorText += '1. 访问 https://www.gyan.dev/ffmpeg/builds/\n'
      errorText += '2. 下载 "ffmpeg-release-essentials.zip"\n'
      errorText += '3. 解压后将 bin 文件夹路径添加到系统 PATH\n'
      errorText += '4. 重启应用\n\n'
      errorText += '或使用 Chocolatey：choco install ffmpeg'
    } else {
      errorText += `错误：${errorMessage}`
    }
    
    alert(errorText)
  }
}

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
    // 确保录屏目录存在，使用选择的文件夹或默认文件夹
    const timestamp = Date.now()
    const format = recordingOptions.value.format || 'mp4'
    const folder = outputFolder.value || 'recordings'
    const outputPath = `${folder}/recording_${timestamp}.${format}`
    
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
      show_cursor: recordingOptions.value.showCursor !== false, // 默认为 true
      quality: recordingOptions.value.quality || 'high', // 清晰度设置
      screen_id: recordingMode.value === 'fullscreen' ? (selectedScreenId.value ?? undefined) : undefined,
      record_mouse: recordingOptions.value.recordMouse || false // 是否记录鼠标事件
    })
    
    isRecording.value = true
    isPaused.value = false
    console.log('录屏已开始，输出路径:', outputPath)
  } catch (error: any) {
    console.error('Failed to start recording:', error)
    const errorMessage = error?.toString() || error?.message || '未知错误'
    
    let errorText = `录屏启动失败：${errorMessage}\n\n`
    
    if (errorMessage.includes('FFmpeg') || errorMessage.includes('ffmpeg')) {
      errorText += 'FFmpeg 未安装或未添加到系统 PATH。\n\n'
      errorText += '安装方法：\n'
      errorText += '1. 访问 https://ffmpeg.org/download.html\n'
      errorText += '2. 下载 Windows 版本（推荐使用 gyan.dev 的构建版本）\n'
      errorText += '3. 解压后将 bin 文件夹添加到系统 PATH 环境变量\n'
      errorText += '4. 重启应用后即可使用\n\n'
      errorText += '或者使用 Chocolatey 安装：\n'
      errorText += 'choco install ffmpeg'
    }
    
    alert(errorText)
    isSelectingRegion.value = false
    isRecording.value = false
  }
}

const handlePauseRecording = async () => {
  try {
    // TODO: 实现暂停功能
    isPaused.value = true
    alert('录屏已暂停')
  } catch (error: any) {
    console.error('Failed to pause recording:', error)
    alert('暂停录屏失败：' + (error?.toString() || '未知错误'))
  }
}

const handleResumeRecording = async () => {
  try {
    // TODO: 实现恢复功能
    isPaused.value = false
    alert('录屏已继续')
  } catch (error: any) {
    console.error('Failed to resume recording:', error)
    alert('恢复录屏失败：' + (error?.toString() || '未知错误'))
  }
}

const handleStopRecording = async () => {
  try {
    await ipc.stopRecording()
    isRecording.value = false
    isPaused.value = false
    selectedRegion.value = null
    alert('录屏已停止')
  } catch (error: any) {
    console.error('Failed to stop recording:', error)
    alert('停止录屏失败：' + (error?.toString() || '未知错误'))
  }
}

onMounted(async () => {
  // 从本地存储加载保存文件夹
  const savedFolder = localStorage.getItem('recording_output_folder')
  if (savedFolder) {
    outputFolder.value = savedFolder
  }
  
  // 加载窗口列表和显示器列表
  await refreshWindows()
  await refreshScreens()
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
  gap: 1.25rem;
  height: 100%;
  overflow-y: auto;
}

.recording-controls {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1rem;
  background: var(--bg-secondary);
  border-radius: 6px;
  border: 1px solid var(--border);
  transition: all 0.15s ease;
}

.recording-controls:hover {
  border-color: var(--border-hover);
  background: var(--bg-tertiary);
}

.mode-selector,
.window-selector,
.screen-selector {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.mode-selector label,
.window-selector label,
.screen-selector label {
  font-size: 0.9rem;
  color: var(--text-secondary);
  min-width: 80px;
}

.mode-select,
.window-select,
.screen-select {
  flex: 1;
  padding: 0.5rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-primary);
  transition: all 0.15s ease;
  font-size: 0.875rem;
}

.mode-select:hover,
.window-select:hover {
  border-color: var(--border-hover);
  background: var(--bg-elevated);
}

.mode-select:focus,
.window-select:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-light);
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
  font-size: 0.875rem;
  font-weight: 500;
  transition: all 0.15s ease;
  display: inline-flex;
  align-items: center;
  justify-content: center;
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
  background: #e53935;
}

.btn-secondary {
  background: var(--bg-tertiary);
  color: var(--text-primary);
  border: 1px solid var(--border);
}

.btn-secondary:hover {
  background: var(--bg-elevated);
  border-color: var(--border-hover);
}

.btn-icon {
  width: 16px;
  height: 16px;
  margin-right: 0.5rem;
}

.btn {
  display: inline-flex;
  align-items: center;
}

.btn-warning {
  background: var(--warning);
  color: white;
}

.btn-warning:hover {
  background: #ff8c00;
}

.recording-options {
  padding: 1rem;
  background: var(--bg-secondary);
  border-radius: 6px;
  border: 1px solid var(--border);
}

.options-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 1rem;
}

.recording-options h3 {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-primary);
}

.btn-link {
  background: transparent;
  border: none;
  color: var(--accent);
  cursor: pointer;
  font-size: 0.875rem;
  padding: 0.25rem 0.5rem;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  transition: all 0.15s ease;
}

.btn-link:hover {
  background: var(--bg-elevated);
  color: var(--accent-hover);
}

.btn-icon-small {
  width: 14px;
  height: 14px;
}

.options-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 1rem;
}

.option-item {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.option-item label {
  font-size: 0.875rem;
  color: var(--text-secondary);
  font-weight: 500;
}

.option-select {
  padding: 0.5rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-primary);
  font-size: 0.875rem;
  transition: all 0.15s ease;
  cursor: pointer;
}

.option-select:hover {
  border-color: var(--border-hover);
  background: var(--bg-elevated);
}

.option-select:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-light);
}

.path-selector {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.path-input {
  flex: 1;
  padding: 0.5rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-primary);
  font-size: 0.875rem;
  transition: all 0.15s ease;
}

.path-input:hover {
  border-color: var(--border-hover);
  background: var(--bg-elevated);
}

.path-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-light);
}

.option-item-full {
  grid-column: 1 / -1;
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
  user-select: none;
}

.checkbox-input {
  width: 18px;
  height: 18px;
  cursor: pointer;
  accent-color: var(--accent);
}

.checkbox-label span {
  font-size: 0.875rem;
  color: var(--text-primary);
}
</style>
