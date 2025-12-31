<template>
  <div class="recording-panel">
    <!-- 顶部主要控制区 -->
    <div class="main-controls-section">
      <div class="control-group">
        <h3 class="group-title">录制范围</h3>
        <div class="mode-selector-wrapper">
          <div class="mode-buttons">
            <button 
              @click="recordingMode = 'fullscreen'" 
              :class="['mode-btn', { active: recordingMode === 'fullscreen' }]"
              title="全屏录制"
            >
              <ComputerDesktopIcon class="mode-btn-icon" />
              <span>全屏</span>
            </button>
            <button 
              @click="recordingMode = 'region'" 
              :class="['mode-btn', { active: recordingMode === 'region' }]"
              title="自定义区域录制"
            >
              <ViewfinderCircleIcon class="mode-btn-icon" />
              <span>区域</span>
            </button>
          </div>

          <div class="mode-details">
            <div v-if="recordingMode === 'fullscreen'" class="detail-item">
              <label>选择屏幕</label>
              <div class="select-with-refresh">
                <select v-model="selectedScreenId" class="custom-select">
                  <option :value="null">所有屏幕（主屏幕）</option>
                  <option v-for="screen in screens" :key="screen.id" :value="screen.id">
                    {{ screen.name }} {{ screen.is_primary ? '(主屏幕)' : '' }} - {{ screen.width }}x{{ screen.height }}
                  </option>
                </select>
                <button @click="refreshScreens" class="refresh-btn" title="刷新屏幕列表">
                  <ArrowPathIcon class="refresh-icon" />
                </button>
              </div>
            </div>

            <div v-if="recordingMode === 'region'" class="detail-item region-info">
              <p v-if="selectedRegion" class="selected-rect-info">
                已选区域: {{ selectedRegion.width }}x{{ selectedRegion.height }} ({{ Math.round(selectedRegion.x) }}, {{ Math.round(selectedRegion.y) }})
              </p>
              <p v-else class="hint-text">请在半透明窗口中拖动选择区域</p>
            </div>
          </div>
        </div>
      </div>

      <div class="action-section">
        <div class="record-actions-main">
          <button
            v-if="!isRecording && !isPaused"
            @click="handleStartRecording"
            class="action-btn start-btn"
          >
            <VideoCameraIcon class="action-icon" />
            <span>开始录制</span>
          </button>
          
          <div v-else class="recording-state-btns">
            <button
              v-if="!isPaused"
              @click="handlePauseRecording"
              class="action-btn pause-btn"
            >
              <PauseIcon class="action-icon" />
              <span>暂停</span>
            </button>
            <button
              v-else
              @click="handleResumeRecording"
              class="action-btn resume-btn"
            >
              <PlayIcon class="action-icon" />
              <span>继续</span>
            </button>
            
            <button
              @click="handleStopRecording"
              class="action-btn stop-btn active"
            >
              <StopIcon class="action-icon" />
              <span>停止</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 底部详细设置区 -->
    <div class="options-section">
      <div class="options-group">
        <h3 class="group-title">视频参数</h3>
        <div class="options-grid">
          <div class="option-field">
            <label><AdjustmentsHorizontalIcon class="field-icon" /> 清晰度</label>
            <select v-model="recordingOptions.quality" class="custom-select">
              <option value="highest">最高 (无损)</option>
              <option value="high">高 (推荐)</option>
              <option value="medium">中 (平衡)</option>
              <option value="low">低 (极速)</option>
              <option value="lowest">最低 (兼容)</option>
            </select>
          </div>
          
          <div class="option-field">
            <label><CpuChipIcon class="field-icon" /> 编码器</label>
            <select v-model="recordingOptions.encoder" class="custom-select" :disabled="recordingOptions.quality === 'highest'">
              <option value="libx264">H.264 (常用)</option>
              <option value="libx265">H.265 (高效)</option>
              <option value="vp9">VP9 (Google)</option>
              <option value="ffv1">FFV1 (无损)</option>
            </select>
          </div>
          
          <div class="option-field">
            <label><ClockIcon class="field-icon" /> 帧率</label>
            <div class="framerate-custom-wrapper">
              <select v-model="recordingOptions.framerate" class="custom-select">
                <option value="60">60 FPS</option>
                <option value="30">30 FPS</option>
                <option value="24">24 FPS</option>
                <option v-if="!['60', '30', '24'].includes(String(recordingOptions.framerate))" :value="recordingOptions.framerate">{{ recordingOptions.framerate }} FPS</option>
              </select>
              <button @click="handleCustomFramerate" class="refresh-btn" title="自定义帧率">
                <PlusIcon class="refresh-icon" />
              </button>
            </div>
          </div>
          
          <div class="option-field">
            <label><DocumentDuplicateIcon class="field-icon" /> 格式</label>
            <select v-model="recordingOptions.format" class="custom-select" :disabled="recordingOptions.quality === 'highest'">
              <option value="mp4">MP4</option>
              <option value="mkv">MKV</option>
              <option value="webm">WebM</option>
            </select>
          </div>
        </div>
      </div>

      <div class="options-group">
        <h3 class="group-title">其他选项</h3>
        <div class="options-grid">
          <div class="option-field full-width">
            <label><FolderIcon class="field-icon" /> 保存位置</label>
            <div class="output-folder-row">
              <div class="output-folder-path" :title="outputFolder">
                {{ outputFolder }}
                <button @click.stop="selectOutputFolder" class="folder-btn-inline" title="选择保存文件夹">
                  <FolderIcon class="refresh-icon" />
                </button>
              </div>
              <button @click="openOutputFolder" class="refresh-btn" title="打开文件夹">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M3 7V5C3 3.89543 3.89543 3 5 3H9.58579C9.851 3 10.1054 3.10536 10.2929 3.29289L12.7071 5.70711C12.8946 5.89464 13.149 6 13.4142 6H19C20.1046 6 21 6.89543 21 8V19C21 20.1046 20.1046 21 19 21H5C3.89543 21 3 20.1046 3 19V7Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
                  <path d="M3 7H21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                </svg>
              </button>
            </div>
          </div>

          <div class="option-field">
            <label><SpeakerWaveIcon class="field-icon" /> 音频源</label>
            <select v-model="recordingOptions.audio" class="custom-select">
              <option value="system">系统声音</option>
              <option value="microphone">麦克风</option>
              <option value="both">混音</option>
              <option value="none">静音</option>
            </select>
          </div>

          <div class="option-field">
            <label><ChartBarIcon class="field-icon" /> 比特率</label>
            <select v-model="recordingOptions.bitrate" class="custom-select">
              <option value="high">高 (8M)</option>
              <option value="medium">中 (5M)</option>
              <option value="low">低 (2M)</option>
            </select>
          </div>
          
          <div class="checkbox-options">
            <label class="custom-checkbox">
              <input type="checkbox" v-model="recordingOptions.showCursor" />
              <span class="checkmark"></span>
              <span class="checkbox-text">录制鼠标指针</span>
            </label>
          </div>
        </div>
      </div>

      <!-- 操作记录设置 -->
      <div class="options-group">
        <h3 class="group-title">操作记录</h3>
        <div class="options-grid">
          <div class="option-field full-width">
            <div class="recording-options-module">
              <!-- 鼠标记录 -->
              <div class="recording-option-group">
                <label class="recording-option-main">
                  <input type="checkbox" v-model="recordingOptions.recordMouse" />
                  <span class="option-main-text">鼠标记录</span>
                </label>
              </div>

              <!-- 键盘记录 -->
              <div class="recording-option-group">
                <label class="recording-option-main">
                  <input type="checkbox" v-model="recordingOptions.recordKeyboard" />
                  <span class="option-main-text">键盘记录</span>
                </label>
                <div v-if="recordingOptions.recordKeyboard" class="recording-option-sub">
                  <label class="recording-option-sub-item">
                    <input 
                      type="radio" 
                      name="keyboard-record-mode"
                      :checked="recordingOptions.recordAllKeys && !recordingOptions.recordModifierKeysOnly"
                      @change="recordingOptions.recordAllKeys = true; recordingOptions.recordModifierKeysOnly = false"
                    />
                    <span>所有按键</span>
                  </label>
                  <label class="recording-option-sub-item">
                    <input 
                      type="radio" 
                      name="keyboard-record-mode"
                      :checked="recordingOptions.recordModifierKeysOnly && !recordingOptions.recordAllKeys"
                      @change="recordingOptions.recordModifierKeysOnly = true; recordingOptions.recordAllKeys = false"
                    />
                    <span>组合键（如 Ctrl+C、Alt+Tab）</span>
                  </label>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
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
  FolderIcon,
  ComputerDesktopIcon,
  AdjustmentsHorizontalIcon,
  CpuChipIcon,
  ClockIcon,
  DocumentDuplicateIcon,
  SpeakerWaveIcon,
  ChartBarIcon,
  PlusIcon
} from '@heroicons/vue/24/outline'
import { open } from '@tauri-apps/plugin-dialog'
import { getCurrentWindow } from '@tauri-apps/api/window'

const recordingMode = ref<'fullscreen' | 'region'>('fullscreen')
const selectedScreenId = ref<number | null>(null)
const screens = ref<Array<{ id: number; name: string; x: number; y: number; width: number; height: number; is_primary: boolean }>>([])
const isRecording = ref(false)
const isPaused = ref(false)
const isSelectingRegion = ref(false)
const selectedRegion = ref<{ x: number; y: number; width: number; height: number } | null>(null)

// 用于在模式切换时通知区域选择器调整大小
const updateRegionSelectorRect = async (rect: { x: number; y: number; width: number; height: number }) => {
  try {
    // 将 rect 存入 localStorage，区域选择器窗口会监听到 storage 事件或在下次显示时读取
    localStorage.setItem('region_selector_rect', JSON.stringify(rect))
    // 同时通过 emit 通知，如果窗口已经打开
    await ipc.setRegionSelectorRect(rect)
  } catch (error) {
    console.error('Failed to update region selector rect:', error)
  }
}

// 监听全屏模式下的屏幕选择变化
watch(selectedScreenId, async (newScreenId) => {
  if (recordingMode.value !== 'fullscreen') return

  if (newScreenId === null) {
    // 选择所有屏幕时，计算所有屏幕的并集（即整个虚拟桌面区域）
    if (screens.value.length > 0) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      screens.value.forEach(s => {
        minX = Math.min(minX, s.x)
        minY = Math.min(minY, s.y)
        maxX = Math.max(maxX, s.x + (s.width || 0))
        maxY = Math.max(maxY, s.y + (s.height || 0))
      })
      
      await updateRegionSelectorRect({
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY
      })
    }
  } else {
    const screen = screens.value.find(s => s.id === newScreenId)
    if (screen) {
      await updateRegionSelectorRect({
        x: screen.x,
        y: screen.y,
        width: screen.width,
        height: screen.height
      })
    }
  }
})

const outputFolder = ref('recordings')
const recordingOptions = ref({
  quality: 'high',  // 清晰度：highest, high, medium, low, lowest
  encoder: 'libx264',
  framerate: '30',
  audio: 'system',
  bitrate: 'medium',
  format: 'mp4',
  showCursor: true,
  // 操作记录设置
  recordMouse: false, // 是否记录鼠标事件
  recordKeyboard: true, // 是否记录键盘事件（默认开启）
  recordAllKeys: false, // 记录所有按键
  recordModifierKeysOnly: true // 仅记录组合键（如 Ctrl+C、Alt+Tab）（默认开启）
})

// 保存之前的编码器和格式（用于从无损模式恢复）
const previousEncoder = ref('libx264')
const previousFormat = ref('mp4')

// 监听清晰度变化，自动切换编码器和格式
watch(() => recordingOptions.value.quality, (newQuality, oldQuality) => {
  if (newQuality === 'highest') {
    // 切换到无损模式：保存当前值并切换到 FFV1 + MKV
    if (oldQuality !== 'highest') {
      previousEncoder.value = recordingOptions.value.encoder
      previousFormat.value = recordingOptions.value.format
    }
    recordingOptions.value.encoder = 'ffv1'
    recordingOptions.value.format = 'mkv'
  } else if (oldQuality === 'highest') {
    // 从无损模式切换回来：恢复之前的值
    recordingOptions.value.encoder = previousEncoder.value
    recordingOptions.value.format = previousFormat.value
  }
})

// 监听录制选项变化，保存到 localStorage，以便区域选择器可以读取
watch(recordingOptions, (newOptions) => {
  localStorage.setItem('recording_quality', newOptions.quality)
  localStorage.setItem('recording_format', newOptions.format)
  localStorage.setItem('recording_show_cursor', String(newOptions.showCursor))
    localStorage.setItem('recording_record_mouse', String(newOptions.recordMouse))
    localStorage.setItem('recording_record_keyboard', String(newOptions.recordKeyboard))
    localStorage.setItem('recording_record_all_keys', String(newOptions.recordAllKeys))
    localStorage.setItem('recording_record_modifier_keys_only', String(newOptions.recordModifierKeysOnly))
  localStorage.setItem('recording_framerate', String(newOptions.framerate))
  localStorage.setItem('recording_encoder', newOptions.encoder)
  localStorage.setItem('recording_bitrate', newOptions.bitrate)
  localStorage.setItem('recording_audio', newOptions.audio)
}, { deep: true })

const handleCustomFramerate = () => {
  const custom = prompt('请输入自定义帧率 (1-144):', String(recordingOptions.value.framerate))
  if (custom !== null) {
    const val = parseInt(custom)
    if (!isNaN(val) && val >= 1 && val <= 144) {
      recordingOptions.value.framerate = String(val)
    } else {
      alert('请输入 1 到 144 之间的有效数字')
    }
  }
}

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

const openOutputFolder = async () => {
  try {
    const folder = outputFolder.value || 'recordings'
    await ipc.openFolder(folder)
  } catch (error) {
    console.error('Failed to open folder:', error)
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

const refreshScreens = async () => {
  try {
    const screenList = await ipc.getScreens()
    screens.value = screenList.map(screen => ({
      id: screen.id,
      name: screen.name,
      x: screen.x,
      y: screen.y,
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
      record_keyboard: recordingOptions.value.recordKeyboard || false, // 是否记录键盘事件
      record_all_keys: recordingOptions.value.recordAllKeys || false, // 记录所有按键
      record_modifier_keys_only: recordingOptions.value.recordModifierKeysOnly || false, // 仅记录组合键
        framerate: String(recordingOptions.value.framerate || '30'), // 帧率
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
    let finalMode: 'fullscreen' | 'region' = recordingMode.value
    
    await ipc.startRecording({
      mode: finalMode,
      rect: selectedRegion.value ? {
        x: Math.round(selectedRegion.value.x),
        y: Math.round(selectedRegion.value.y),
        width: Math.round(selectedRegion.value.width),
        height: Math.round(selectedRegion.value.height),
      } : null,
      window_id: null,
      output_path: outputPath,
      show_cursor: recordingOptions.value.showCursor !== false, // 默认为 true
      quality: (recordingOptions.value.quality as any) || 'high', // 清晰度设置
      screen_id: finalMode === 'fullscreen' ? (selectedScreenId.value ?? undefined) : undefined,
      record_mouse: recordingOptions.value.recordMouse || false, // 是否记录鼠标事件
      record_keyboard: recordingOptions.value.recordKeyboard || false, // 是否记录键盘事件
      record_all_keys: recordingOptions.value.recordAllKeys || false, // 记录所有按键
      record_modifier_keys_only: recordingOptions.value.recordModifierKeysOnly || false, // 仅记录组合键
      framerate: String(recordingOptions.value.framerate || '30'), // 帧率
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
    // 如果加载的是无损模式，自动设置编码器和格式
    if (savedQuality === 'highest') {
      recordingOptions.value.encoder = 'ffv1'
      recordingOptions.value.format = 'mkv'
    }
  } else {
    localStorage.setItem('recording_quality', recordingOptions.value.quality)
  }
  
  const savedFormat = localStorage.getItem('recording_format')
  if (savedFormat) {
    // 只有在不是无损模式时才加载保存的格式
    if (recordingOptions.value.quality !== 'highest') {
      recordingOptions.value.format = savedFormat
    }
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

  const savedRecordKeyboard = localStorage.getItem('recording_record_keyboard')
  if (savedRecordKeyboard !== null) {
    recordingOptions.value.recordKeyboard = savedRecordKeyboard === 'true'
  } else {
    localStorage.setItem('recording_record_keyboard', String(recordingOptions.value.recordKeyboard))
  }

  const savedRecordAllKeys = localStorage.getItem('recording_record_all_keys')
  if (savedRecordAllKeys !== null) {
    recordingOptions.value.recordAllKeys = savedRecordAllKeys === 'true'
  } else {
    localStorage.setItem('recording_record_all_keys', String(recordingOptions.value.recordAllKeys))
  }

  const savedRecordModifierKeysOnly = localStorage.getItem('recording_record_modifier_keys_only')
  if (savedRecordModifierKeysOnly !== null) {
    recordingOptions.value.recordModifierKeysOnly = savedRecordModifierKeysOnly === 'true'
  } else {
    localStorage.setItem('recording_record_modifier_keys_only', String(recordingOptions.value.recordModifierKeysOnly))
  }
  
  const savedFramerate = localStorage.getItem('recording_framerate')
  if (savedFramerate) {
    recordingOptions.value.framerate = savedFramerate
  } else {
    localStorage.setItem('recording_framerate', String(recordingOptions.value.framerate))
  }
  
  const savedEncoder = localStorage.getItem('recording_encoder')
  if (savedEncoder) {
    // 只有在不是无损模式时才加载保存的编码器
    if (recordingOptions.value.quality !== 'highest') {
      recordingOptions.value.encoder = savedEncoder
      previousEncoder.value = savedEncoder
    } else {
      previousEncoder.value = savedEncoder
    }
  } else {
    localStorage.setItem('recording_encoder', recordingOptions.value.encoder)
    previousEncoder.value = recordingOptions.value.encoder
  }
  
  // 保存之前的格式
  previousFormat.value = recordingOptions.value.format
  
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
  
  // 加载显示器列表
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
watch(recordingMode, async (newMode) => {
  if (newMode === 'region') {
    // 切换到区域模式，恢复默认大小（主屏幕的 60%）
    const primary = screens.value.find(s => s.is_primary) || screens.value[0]
    if (primary) {
      const w = Math.round(primary.width * 0.6)
      const h = Math.round(primary.height * 0.6)
      const x = primary.x + (primary.width - w) / 2
      const y = primary.y + (primary.height - h) / 2
      
      await updateRegionSelectorRect({ x, y, width: w, height: h })
    }
  } else if (newMode === 'fullscreen') {
    // 切换到全屏模式，根据当前选择的 screenId 调整
    if (selectedScreenId.value === null) {
      // 如果没有选择具体屏幕（即“所有屏幕”），计算并集
      if (screens.value.length > 0) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
        screens.value.forEach(s => {
          minX = Math.min(minX, s.x)
          minY = Math.min(minY, s.y)
          maxX = Math.max(maxX, s.x + (s.width || 0))
          maxY = Math.max(maxY, s.y + (s.height || 0))
        })
        await updateRegionSelectorRect({
          x: minX,
          y: minY,
          width: maxX - minX,
          height: maxY - minY
        })
      }
    } else {
      const targetScreen = screens.value.find(s => s.id === selectedScreenId.value)
      if (targetScreen) {
        await updateRegionSelectorRect({
          x: targetScreen.x,
          y: targetScreen.y,
          width: targetScreen.width,
          height: targetScreen.height
        })
      }
    }
  }
  
  // 确保区域选择器显示
  try {
    await new Promise(resolve => setTimeout(resolve, 100))
    localStorage.setItem('region_selector_mode', newMode)
    await ipc.showRegionSelector()
    isSelectingRegion.value = true
  } catch (error) {
    console.error('Failed to show region selector on mode change:', error)
  }
}, { immediate: false })
</script>

<style scoped>
.recording-panel {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  padding: 1rem;
  height: 100%;
  overflow-y: auto;
  background: var(--bg-primary);
}

.output-folder-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}

.output-folder-path {
  flex: 1;
  min-width: 0;
  position: relative;
  padding: 0.55rem 2.5rem 0.55rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-tertiary);
  color: var(--text-secondary);
  font-size: 0.8rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.folder-btn-inline {
  position: absolute;
  right: 0.25rem;
  top: 50%;
  transform: translateY(-50%);
  width: 28px;
  height: 28px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: 4px;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.2s ease;
}

.folder-btn-inline:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
}

.folder-btn-inline .refresh-icon {
  width: 16px;
  height: 16px;
}

/* Group Titles */
.group-title {
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: 0.75rem;
  display: flex;
  align-items: center;
}

/* Main Controls Section */
.main-controls-section {
  display: grid;
  grid-template-columns: 1fr 300px;
  gap: 1.5rem;
  padding: 1.25rem;
  background: var(--bg-secondary);
  border-radius: 12px;
  border: 1px solid var(--border);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
}

.mode-selector-wrapper {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.mode-buttons {
  display: flex;
  gap: 0.75rem;
}

.mode-btn {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.2s ease;
}

.mode-btn:hover {
  background: var(--bg-elevated);
  border-color: var(--border-hover);
  color: var(--text-primary);
}

.mode-btn.active {
  background: var(--accent-light);
  border-color: var(--accent);
  color: var(--accent);
  box-shadow: 0 0 0 1px var(--accent);
}

.mode-btn-icon {
  width: 24px;
  height: 24px;
}

.mode-details {
  background: var(--bg-tertiary);
  padding: 1rem;
  border-radius: 8px;
  min-height: 80px;
  display: flex;
  align-items: center;
}

.detail-item {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.detail-item label {
  font-size: 0.8rem;
  font-weight: 500;
  color: var(--text-secondary);
}

.select-with-refresh {
  display: flex;
  gap: 0.5rem;
}

.region-info {
  justify-content: center;
  text-align: center;
}

.hint-text {
  font-size: 0.875rem;
  color: var(--text-secondary);
  font-style: italic;
}

.selected-rect-info {
  font-family: monospace;
  font-size: 0.9rem;
  color: var(--accent);
  font-weight: 600;
}

/* Action Section */
.action-section {
  display: flex;
  flex-direction: column;
  justify-content: center;
  border-left: 1px solid var(--border);
  padding-left: 1.5rem;
}

.record-actions-main {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.action-btn {
  width: 100%;
  height: 60px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  border-radius: 12px;
  font-size: 1.1rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  border: none;
}

.start-btn {
  background: linear-gradient(135deg, #10b981 0%, #059669 100%);
  color: white;
  box-shadow: 0 4px 10px rgba(16, 185, 129, 0.3);
}

.start-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 15px rgba(16, 185, 129, 0.4);
}

.recording-state-btns {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.pause-btn, .resume-btn {
  height: 50px;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  color: var(--text-primary);
}

.pause-btn:hover, .resume-btn:hover {
  background: var(--bg-elevated);
}

.stop-btn {
  height: 50px;
  background: #ef4444;
  color: white;
  box-shadow: 0 4px 10px rgba(239, 68, 68, 0.2);
}

.stop-btn:hover {
  background: #dc2626;
  transform: translateY(-1px);
}

.action-icon {
  width: 24px;
  height: 24px;
}

/* Options Section */
.options-section {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(350px, 1fr));
  gap: 1.5rem;
}

.options-group {
  background: var(--bg-secondary);
  padding: 1.25rem;
  border-radius: 12px;
  border: 1px solid var(--border);
}

.options-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
}

.option-field {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.option-field.full-width {
  grid-column: 1 / -1;
}

.option-field label {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--text-secondary);
}

.field-icon {
  width: 14px;
  height: 14px;
  opacity: 0.7;
}

/* Custom Controls */
.custom-select, .custom-input {
  width: 100%;
  padding: 0.6rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.9rem;
  transition: all 0.15s ease;
}

.custom-select:hover, .custom-input:hover {
  border-color: var(--border-hover);
  background: var(--bg-elevated);
}

.custom-select:focus, .custom-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-light);
}

.path-input-group, .select-with-refresh, .framerate-custom-wrapper {
  display: flex;
  gap: 0.5rem;
}

.input-with-unit {
  position: relative;
  display: flex;
  align-items: center;
}

.input-with-unit .custom-input {
  padding-right: 3.5rem;
}

.unit-label {
  position: absolute;
  right: 0.75rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--text-secondary);
  pointer-events: none;
  background: var(--bg-tertiary);
  padding-left: 0.5rem;
}

.browse-btn {
  white-space: nowrap;
  padding: 0 1rem;
  background: var(--accent);
  color: white;
  border: none;
  border-radius: 6px;
  font-size: 0.85rem;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.2s;
}

.browse-btn:hover {
  background: var(--accent-hover);
}

.refresh-btn {
  padding: 0.5rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-secondary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.refresh-icon {
  width: 16px;
  height: 16px;
}

/* 操作记录设置模块 */
.recording-options-module {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1rem;
  background: var(--bg-tertiary);
  border-radius: 8px;
  border: 1px solid var(--border);
}

.recording-option-group {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.recording-option-main {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
  user-select: none;
}

.recording-option-main input[type="checkbox"] {
  width: 16px;
  height: 16px;
  cursor: pointer;
  accent-color: var(--accent);
}

.option-main-text {
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--text-primary);
}

.recording-option-sub {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-left: 1.75rem;
  padding-left: 0.75rem;
  border-left: 2px solid var(--border);
}

.recording-option-sub-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
  user-select: none;
}

.recording-option-sub-item input[type="checkbox"] {
  width: 14px;
  height: 14px;
  cursor: pointer;
  accent-color: var(--accent);
}

.recording-option-sub-item span {
  font-size: 0.8125rem;
  color: var(--text-secondary);
}

.recording-option-sub-item input[type="checkbox"]:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.recording-option-sub-item input[type="checkbox"]:disabled + span {
  opacity: 0.5;
}

/* Checkboxes */
.checkbox-options {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

.custom-checkbox {
  display: flex;
  align-items: center;
  position: relative;
  padding-left: 28px;
  cursor: pointer;
  font-size: 0.875rem;
  user-select: none;
  color: var(--text-primary);
}

.custom-checkbox input {
  position: absolute;
  opacity: 0;
  cursor: pointer;
  height: 0;
  width: 0;
}

.checkmark {
  position: absolute;
  top: 0;
  left: 0;
  height: 18px;
  width: 18px;
  background-color: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 4px;
}

.custom-checkbox:hover input ~ .checkmark {
  border-color: var(--accent);
}

.custom-checkbox input:checked ~ .checkmark {
  background-color: var(--accent);
  border-color: var(--accent);
}

.checkmark:after {
  content: "";
  position: absolute;
  display: none;
}

.custom-checkbox input:checked ~ .checkmark:after {
  display: block;
}

.custom-checkbox .checkmark:after {
  left: 6px;
  top: 2px;
  width: 4px;
  height: 9px;
  border: solid white;
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}

/* Scrollbar styling */
.recording-panel::-webkit-scrollbar {
  width: 6px;
}

.recording-panel::-webkit-scrollbar-track {
  background: transparent;
}

.recording-panel::-webkit-scrollbar-thumb {
  background: var(--border);
  border-radius: 10px;
}

.recording-panel::-webkit-scrollbar-thumb:hover {
  background: var(--text-secondary);
}

@media (max-width: 850px) {
  .main-controls-section {
    grid-template-columns: 1fr;
  }
  
  .action-section {
    border-left: none;
    padding-left: 0;
    padding-top: 1.5rem;
    border-top: 1px solid var(--border);
  }
}
</style>
