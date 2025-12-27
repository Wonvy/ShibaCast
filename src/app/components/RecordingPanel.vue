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
        <label>选择屏幕：</label>
        <select v-model="selectedScreenId" class="screen-select">
          <option :value="null">所有屏幕（主屏幕）</option>
          <option v-for="screen in screens" :key="screen.id" :value="screen.id">
            {{ screen.name }} {{ screen.is_primary ? '(主屏幕)' : '' }} - {{ screen.width }}×{{ screen.height }}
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
        <!-- 左侧：开始 / 暂停 / 继续（类似绿色边框窗口工具栏） -->
        <button
          v-if="!isRecording && !isPaused"
          @click="handleStartRecording"
          class="btn btn-primary"
        >
          <VideoCameraIcon class="btn-icon" />
          <span>录制</span>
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
          v-else
          @click="handleResumeRecording"
          class="btn btn-primary"
        >
          <PlayIcon class="btn-icon" />
          <span>继续</span>
        </button>

        <!-- 右侧：停止（始终显示，未录制时禁用） -->
        <button
          @click="handleStopRecording"
          class="btn"
          :class="(!isRecording && !isPaused) ? 'btn-secondary' : 'btn-danger'"
          :disabled="!isRecording && !isPaused"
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

    <!-- 区域选择器现在在独立的全屏窗口中显示 -->
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from 'vue'
import * as ipc from '@/shared/ipc'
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

// 监听录制选项变化，保存到 localStorage，以便区域选择器可以读取
watch(recordingOptions, (newOptions) => {
  localStorage.setItem('recording_quality', newOptions.quality)
  localStorage.setItem('recording_format', newOptions.format)
  localStorage.setItem('recording_show_cursor', String(newOptions.showCursor))
  localStorage.setItem('recording_record_mouse', String(newOptions.recordMouse))
  localStorage.setItem('recording_framerate', newOptions.framerate)
  localStorage.setItem('recording_encoder', newOptions.encoder)
  localStorage.setItem('recording_bitrate', newOptions.bitrate)
  localStorage.setItem('recording_audio', newOptions.audio)
}, { deep: true })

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

const refreshScreens = async () => {
  try {
    const screenList = await ipc.getScreens()
    screens.value = screenList.map(screen => ({
      id: screen.id,
      name: screen.name,
      width: screen.width,
      height: screen.height,
      is_primary: screen.is_primary
    }))
  } catch (error) {
    console.error('Failed to get screens:', error)
  }
}

const handleStartRecording = async () => {
  // 直接开始录制，区域选择器会在 startRecording 中隐藏
  await startRecording()
}

const handleRegionSelected = (rect: { x: number; y: number; width: number; height: number }) => {
  selectedRegion.value = rect
  // 不立即隐藏，等待点击录制按钮
}

const handleCancelRegionSelection = () => {
  isSelectingRegion.value = false
  selectedRegion.value = null
}

const startRecording = async () => {
  try {
    // 如果区域选择器正在显示，优先使用选择的区域
    // 如果选择了区域，强制使用区域模式录制绿色边框内的画面
    if (isSelectingRegion.value && selectedRegion.value) {
      // 确保录屏目录存在，使用选择的文件夹或默认文件夹
      const timestamp = Date.now()
      const format = recordingOptions.value.format || 'mp4'
      const folder = outputFolder.value || 'recordings'
      const outputPath = `${folder}/recording_${timestamp}.${format}`
      
      // 隐藏区域选择器窗口（点击录制后才隐藏）
      try {
        await ipc.closeRegionSelector()
      } catch (error) {
        console.error('Failed to close region selector:', error)
      }
      isSelectingRegion.value = false
      
      // 使用区域模式，录制绿色边框区域内的画面
      await ipc.startRecording({
        mode: 'region',
        rect: {
          x: Math.round(selectedRegion.value.x),
          y: Math.round(selectedRegion.value.y),
          width: Math.round(selectedRegion.value.width),
          height: Math.round(selectedRegion.value.height),
        },
        window_id: null,
        output_path: outputPath,
        show_cursor: recordingOptions.value.showCursor !== false, // 默认为 true
        quality: (recordingOptions.value.quality as any) || 'high', // 清晰度设置
        record_mouse: recordingOptions.value.recordMouse || false, // 是否记录鼠标事件
        framerate: recordingOptions.value.framerate || '30', // 帧率
        encoder: recordingOptions.value.encoder || 'libx264', // 编码器
        bitrate: recordingOptions.value.bitrate || 'medium', // 比特率
        audio: recordingOptions.value.audio || 'none' // 音频（目前暂不支持）
      })
      
      isRecording.value = true
      isPaused.value = false
      console.log('录屏已开始（区域模式），输出路径:', outputPath)
      return
    }
    
    // 区域模式必须选择区域
    if (recordingMode.value === 'region' && !selectedRegion.value) {
      alert('请先选择录制区域')
      return
    }

    // 确保录屏目录存在，使用选择的文件夹或默认文件夹
    const timestamp = Date.now()
    const format = recordingOptions.value.format || 'mp4'
    const folder = outputFolder.value || 'recordings'
    const outputPath = `${folder}/recording_${timestamp}.${format}`
    
    // 隐藏区域选择器窗口（点击录制后才隐藏）
    if (isSelectingRegion.value) {
      try {
        await ipc.closeRegionSelector()
      } catch (error) {
        console.error('Failed to close region selector:', error)
      }
      isSelectingRegion.value = false
    }
    
    // 确定录制模式
    let finalMode: 'fullscreen' | 'region' | 'window' = recordingMode.value
    if (recordingMode.value === 'fullscreen' && selectedRegion.value) {
      // 如果全屏模式下选择了区域，则使用区域模式
      finalMode = 'region'
    }
    
    await ipc.startRecording({
      mode: finalMode,
      rect: selectedRegion.value ? {
        x: Math.round(selectedRegion.value.x),
        y: Math.round(selectedRegion.value.y),
        width: Math.round(selectedRegion.value.width),
        height: Math.round(selectedRegion.value.height),
      } : null,
      window_id: recordingMode.value === 'window' ? selectedWindowId.value : null,
      output_path: outputPath,
      show_cursor: recordingOptions.value.showCursor !== false, // 默认为 true
      quality: (recordingOptions.value.quality as any) || 'high', // 清晰度设置
      screen_id: finalMode === 'fullscreen' ? (selectedScreenId.value ?? undefined) : undefined,
      record_mouse: recordingOptions.value.recordMouse || false, // 是否记录鼠标事件
      framerate: recordingOptions.value.framerate || '30', // 帧率
      encoder: recordingOptions.value.encoder || 'libx264', // 编码器
      bitrate: recordingOptions.value.bitrate || 'medium', // 比特率
      audio: recordingOptions.value.audio || 'none' // 音频（目前暂不支持）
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
    // 统一切换到暂停状态
    await ipc.setRecordingUiState(true, true)
    
    // 暂停时如果是在全屏/区域模式，显示区域选择器方便微调
    if (recordingMode.value === 'fullscreen' || recordingMode.value === 'region') {
      try {
        await ipc.showRegionSelector()
        isSelectingRegion.value = true
      } catch (err) {
        console.error('暂停时显示区域选择器失败:', err)
      }
    }
  } catch (error: any) {
    console.error('暂停录制失败:', error)
  }
}

const handleResumeRecording = async () => {
  try {
    // 统一切换到继续录制状态
    await ipc.setRecordingUiState(true, false)
    
    // 继续录制时隐藏区域选择器，避免干扰
    try {
      await ipc.closeRegionSelector()
      isSelectingRegion.value = false
    } catch (err) {
      console.error('继续录制时隐藏区域选择器失败:', err)
    }
  } catch (error: any) {
    console.error('恢复录制失败:', error)
  }
}

const handleStopRecording = async () => {
  try {
    await ipc.stopRecording()
    isRecording.value = false
    isPaused.value = false
    selectedRegion.value = null
    // 停止后回到可调整状态：如果仍在全屏/区域模式，显示绿色边框窗口
    if (recordingMode.value === 'fullscreen' || recordingMode.value === 'region') {
      try {
        await ipc.showRegionSelector()
        isSelectingRegion.value = true
      } catch (err) {
        console.error('Failed to show region selector after stop:', err)
      }
    }
  } catch (error: any) {
    console.error('Failed to stop recording:', error)
  }
}

// 先注册 onUnmounted，避免在异步函数中注册导致的问题
let unlistenSelected: (() => void) | null = null
let unlistenCancelled: (() => void) | null = null
let unlistenRecordingState: (() => void) | null = null

onUnmounted(() => {
  if (unlistenSelected) unlistenSelected()
  if (unlistenCancelled) unlistenCancelled()
  if (unlistenRecordingState) unlistenRecordingState()
  
  // 组件卸载时隐藏区域选择器窗口
  // 注意：如果切换到其他选项卡，MainView 也会处理隐藏
  // 但这里作为保险，确保组件销毁时窗口也被隐藏
  if (isSelectingRegion.value) {
    ipc.closeRegionSelector().catch(err => console.error('Failed to close region selector on unmount:', err))
    isSelectingRegion.value = false
  }
})

onMounted(async () => {
  // 从本地存储加载保存文件夹
  const savedFolder = localStorage.getItem('recording_output_folder')
  if (savedFolder) {
    outputFolder.value = savedFolder
  }
  
  // 从本地存储加载录制选项，如果没有则保存默认值
  const savedQuality = localStorage.getItem('recording_quality')
  if (savedQuality) {
    recordingOptions.value.quality = savedQuality as any
  } else {
    localStorage.setItem('recording_quality', recordingOptions.value.quality)
  }
  
  const savedFormat = localStorage.getItem('recording_format')
  if (savedFormat) {
    recordingOptions.value.format = savedFormat
  } else {
    localStorage.setItem('recording_format', recordingOptions.value.format)
  }
  
  const savedShowCursor = localStorage.getItem('recording_show_cursor')
  if (savedShowCursor !== null) {
    recordingOptions.value.showCursor = savedShowCursor === 'true'
  } else {
    localStorage.setItem('recording_show_cursor', String(recordingOptions.value.showCursor))
  }
  
  const savedRecordMouse = localStorage.getItem('recording_record_mouse')
  if (savedRecordMouse !== null) {
    recordingOptions.value.recordMouse = savedRecordMouse === 'true'
  } else {
    localStorage.setItem('recording_record_mouse', String(recordingOptions.value.recordMouse))
  }
  
  const savedFramerate = localStorage.getItem('recording_framerate')
  if (savedFramerate) {
    recordingOptions.value.framerate = savedFramerate
  } else {
    localStorage.setItem('recording_framerate', recordingOptions.value.framerate)
  }
  
  const savedEncoder = localStorage.getItem('recording_encoder')
  if (savedEncoder) {
    recordingOptions.value.encoder = savedEncoder
  } else {
    localStorage.setItem('recording_encoder', recordingOptions.value.encoder)
  }
  
  const savedBitrate = localStorage.getItem('recording_bitrate')
  if (savedBitrate) {
    recordingOptions.value.bitrate = savedBitrate as any
  } else {
    localStorage.setItem('recording_bitrate', recordingOptions.value.bitrate)
  }
  
  const savedAudio = localStorage.getItem('recording_audio')
  if (savedAudio) {
    recordingOptions.value.audio = savedAudio as any
  } else {
    localStorage.setItem('recording_audio', recordingOptions.value.audio)
  }
  
  // 延迟一下，确保后端 setup 完成
  await new Promise(resolve => setTimeout(resolve, 100))
  
  // 加载窗口列表和显示器列表
  try {
    await refreshWindows()
  } catch (error) {
    console.error('Failed to refresh windows:', error)
  }
  try {
    await refreshScreens()
  } catch (error) {
    console.error('Failed to refresh screens:', error)
  }
  
  // 监听区域选择事件
  try {
    unlistenSelected = await ipc.onRegionSelected((rect) => {
      selectedRegion.value = rect
      // 不关闭窗口，保持显示直到点击录制
    })
    
    unlistenCancelled = await ipc.onRegionSelectionCancelled(() => {
      isSelectingRegion.value = false
      selectedRegion.value = null
    })
  } catch (error) {
    console.error('Failed to set up region selection listeners:', error)
  }

  // 监听录制状态变化（region-selector 工具栏 / 主窗口都靠它同步按钮状态）
  try {
    unlistenRecordingState = await ipc.onRecordingStateChanged((state) => {
      isRecording.value = !!state.recording
      isPaused.value = !!state.paused
    })
  } catch (error) {
    console.error('Failed to set up recording state listener:', error)
  }
  
  // 初始模式为全屏，显示区域选择器窗口
  if (recordingMode.value === 'fullscreen' || recordingMode.value === 'region') {
    try {
      // 延迟确保窗口已创建
      await new Promise(resolve => setTimeout(resolve, 800))
      // 传递当前模式给 region-selector（该窗口无法直接拿到主窗口的 recordingMode）
      try {
        localStorage.setItem('region_selector_mode', recordingMode.value)
        // 注意：region-selector 自己会持久化“窗口内坐标”的 rect。
        // 主窗口拿到的是“全局屏幕坐标”（用于录制），直接写入会导致跨屏/主屏非最左时坐标错位。
      } catch {}
      console.log('准备显示区域选择器窗口...')
      await ipc.showRegionSelector()
      console.log('区域选择器窗口已显示')
      isSelectingRegion.value = true
      // 再次延迟后检查窗口是否真的显示了
      await new Promise(resolve => setTimeout(resolve, 200))
    } catch (error) {
      console.error('Failed to show region selector:', error)
      // 不显示 alert，避免干扰用户，但记录错误
      console.warn('区域选择器窗口显示失败，将在模式切换时重试')
    }
  }
})

// 监听模式变化
watch(recordingMode, async (newMode, oldMode) => {
  if (newMode === 'window') {
    refreshWindows()
    // 窗口模式隐藏区域选择器窗口
    try {
      await ipc.closeRegionSelector()
    } catch (error) {
      console.error('Failed to close region selector:', error)
    }
    isSelectingRegion.value = false
    // 窗口模式不清空区域，保留之前的选择
    // selectedRegion.value = null
  } else if (newMode === 'fullscreen' || newMode === 'region') {
    // 全屏或区域模式立即显示区域选择器窗口
    try {
      // 添加短暂延迟，确保窗口状态稳定
      await new Promise(resolve => setTimeout(resolve, 100))
      try {
        localStorage.setItem('region_selector_mode', newMode)
        // 不在这里写 region_selector_rect，避免把“全局坐标”当成“窗口内坐标”导致错位
      } catch {}
      await ipc.showRegionSelector()
      isSelectingRegion.value = true
      
      // 如果从窗口模式切换过来，且之前没有选择区域，初始化一个默认区域
      if (oldMode === 'window' && !selectedRegion.value) {
        // 区域会在 RegionSelectorView 的 onMounted 中自动初始化
      }
    } catch (error) {
      console.error('Failed to show region selector:', error)
      // 重试一次
      try {
        await new Promise(resolve => setTimeout(resolve, 500))
        try {
          localStorage.setItem('region_selector_mode', newMode)
          if (selectedRegion.value) {
            localStorage.setItem('region_selector_rect', JSON.stringify(selectedRegion.value))
          }
        } catch {}
        await ipc.showRegionSelector()
        isSelectingRegion.value = true
      } catch (retryError) {
        console.error('Retry failed to show region selector:', retryError)
      }
    }
  }
}, { immediate: false })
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
  align-items: center;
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
