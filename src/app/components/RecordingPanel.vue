<template>
  <div class="recording-panel">
    <!-- 顶部主要控制区 -->
    <div class="main-controls-section">
      <div class="control-group">
        <h3 class="group-title"><ViewfinderCircleIcon class="title-icon" /> {{ t('rec.scope') }}</h3>
        <div class="mode-selector-wrapper">
          <div class="mode-buttons">
            <button 
              :disabled="isRecording || isStarting || isStopping" @click="recordingMode = 'fullscreen'"
              :class="['mode-btn', { active: recordingMode === 'fullscreen' }]"
              :title="t('rec.fullscreenTip')"
            >
              <ComputerDesktopIcon class="mode-btn-icon" />
              <span>{{ t('rec.fullscreen') }}</span>
            </button>
            <button 
              :disabled="isRecording || isStarting || isStopping" @click="recordingMode = 'region'"
              :class="['mode-btn', { active: recordingMode === 'region' }]"
              :title="t('rec.regionTip')"
            >
              <ViewfinderCircleIcon class="mode-btn-icon" />
              <span>{{ t('rec.region') }}</span>
            </button>
            <button :disabled="isRecording || isStarting || isStopping" @click="recordingMode = 'window'" :class="['mode-btn', { active: recordingMode === 'window' }]" :title="t('rec.windowTip')">
              <ComputerDesktopIcon class="mode-btn-icon" /><span>{{ t('rec.window') }}</span>
            </button>
          </div>

          <div class="mode-details">
            <div v-if="recordingMode === 'fullscreen'" class="detail-item">
              <label>{{ t('rec.chooseScreen') }}</label>
              <div class="select-with-refresh">
                <select v-model="selectedScreenId" class="custom-select" :disabled="isRecording || isStarting || isStopping">
                  <option :value="null">{{ t('rec.allScreens') }}</option>
                  <option v-for="screen in screens" :key="screen.id" :value="screen.id">
                    {{ screen.name }} {{ screen.is_primary ? t('rec.primaryScreen') : '' }} - {{ screen.width }}x{{ screen.height }}
                  </option>
                </select>
                <button @click="refreshScreens" class="refresh-btn" :title="t('rec.refreshScreens')">
                  <ArrowPathIcon class="refresh-icon" />
                </button>
              </div>
            </div>

            <div v-if="recordingMode === 'window'" class="detail-item">
              <label>{{ t('rec.chooseWindow') }}</label>
              <div class="select-with-refresh"><select v-model="selectedWindowId" class="custom-select" :disabled="isRecording || isStarting || isStopping">
                <option value="">{{ t('rec.chooseWindowPlaceholder') }}</option>
                <option v-for="win in windows" :key="win.id" :value="win.id">{{ win.title }}</option>
              </select><button @click="refreshWindows" class="refresh-btn" :title="t('rec.refreshWindows')"><ArrowPathIcon class="refresh-icon" /></button></div>
              <p class="hint-text">{{ t('rec.windowHint') }}</p>
            </div>
            <div v-if="recordingMode === 'region'" class="detail-item region-info">
              <p v-if="selectedRegion" class="selected-rect-info">
                {{ t('rec.selectedRegion', { width: selectedRegion.width, height: selectedRegion.height, x: Math.round(selectedRegion.x), y: Math.round(selectedRegion.y) }) }}
              </p>
              <p v-else class="hint-text">{{ t('rec.regionHint') }}</p>
            </div>
          </div>
        </div>
      </div>

      <div class="control-group">
        <h3 class="group-title"><SpeakerWaveIcon class="title-icon" /> {{ t('rec.audio') }}</h3>
        <div class="segmented" role="radiogroup" :aria-label="t('rec.audioSource')">
          <button
            v-for="choice in audioChoices" :key="choice.value" type="button" role="radio"
            :aria-checked="recordingOptions.audio === choice.value"
            :class="['segment', { active: recordingOptions.audio === choice.value }]"
            :disabled="!choice.supported || isRecording || isStarting || isStopping"
            :title="choice.supported ? t(choice.label) : t(choice.reason, { label: t(choice.label) })"
            @click="recordingOptions.audio = choice.value"
          >{{ t(choice.label) }}</button>
        </div>
        <div v-if="usesMicrophone" class="mic-test">
          <button type="button" class="mic-test-btn" :disabled="isRecording || isStarting || isStopping" @click="micMeter.active.value ? micMeter.stop() : micMeter.start()">
            {{ micMeter.active.value ? t('rec.micTestStop') : t('rec.micTest') }}
          </button>
          <div v-if="micMeter.active.value" class="mic-meter" role="meter" :aria-label="t('rec.micLevel')" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(micMeter.level.value * 100)">
            <div class="mic-meter-fill" :style="{ width: `${Math.round(micMeter.level.value * 100)}%` }"></div>
          </div>
          <small v-if="micMeter.active.value" class="mic-test-note">{{ t('rec.micTestHint') }}</small>
          <small v-else-if="micMeter.error.value" class="mic-test-note mic-test-error" role="alert">{{ t(micTestErrorKey) }}</small>
        </div>
      </div>

      <div class="control-group">
        <h3 class="group-title"><CameraIcon class="title-icon" /> {{ t('rec.camera') }}</h3>
        <div class="camera-row">
          <div class="segmented" role="radiogroup" :aria-label="t('rec.cameraShape')">
            <button
              v-for="choice in cameraChoices" :key="choice.value" type="button" role="radio"
              :aria-checked="cameraMode === choice.value" :class="['segment', { active: cameraMode === choice.value }]"
              @click="cameraMode = choice.value"
            >{{ t(choice.label) }}</button>
          </div>
          <select v-model.number="cameraSize" class="custom-select camera-size" :disabled="cameraMode === 'off'" :aria-label="t('rec.cameraSize')">
            <option :value="160">{{ t('rec.cameraSmall') }}</option><option :value="240">{{ t('rec.cameraMedium') }}</option><option :value="320">{{ t('rec.cameraLarge') }}</option><option v-if="![160, 240, 320].includes(cameraSize)" :value="cameraSize">{{ t('rec.cameraCustomSize', { size: cameraSize }) }}</option>
          </select>
        </div>
        <p v-if="cameraMode !== 'off'" class="hint-text camera-hint">{{ t('rec.cameraHintMenu') }}</p>
      </div>

      <div class="action-section">
        <div class="record-actions-main">
          <button
            v-if="!isRecording && !isPaused && !isStarting"
            @click="handleStartRecording"
            :disabled="isStarting || isStopping"
            class="action-btn start-btn"
          >
            <span class="record-dot" aria-hidden="true"></span>
            <span>{{ t('rec.start') }}</span>
          </button>
          <button v-if="!isRecording && !isPaused && !isStarting" type="button" class="save-location" :title="t('rec.saveToTip')" @click="openOutputFolder">
            <FolderIcon :size="13" /><span>{{ t('rec.saveTo', { path: resolvedOutputFolder || outputFolder }) }}</span>
          </button>
          
          <div v-else class="recording-state-btns">
            <span v-if="countdown > 0" class="countdown-number" aria-hidden="true">{{ countdown }}</span>
            <span role="status" class="capture-phase" :class="{ counting: countdown > 0 }">{{ countdown > 0 ? t('rec.countdownState') : isStopping ? t('rec.savingState') : isStarting ? t('rec.startingState') : isSwitchingPause ? t(isPaused ? 'rec.resuming' : 'rec.pausing') : (isPaused ? t('rec.pausedState') : t('rec.inProgress')) + (isRecording ? ' · ' + formatElapsed(elapsedSeconds) : '') }}</span>
            
            <button v-if="isRecording && !isStarting" @click="handleTogglePause" :disabled="isStopping || isSwitchingPause" class="action-btn pause-btn">
              <component :is="isPaused ? PlayIcon : PauseIcon" class="action-icon" />
              <span>{{ isPaused ? t('rec.resume') : t('rec.pause') }}</span>
            </button>
            <button
              @click="handleStopRecording"
            :disabled="isStopping || isSwitchingPause"
              class="action-btn stop-btn active"
            >
              <StopIcon class="action-icon" />
              <span>{{ countdown > 0 ? t('rec.countdownCancel') : isStopping ? t('rec.savingState') : isStarting ? t('rec.cancelStarting') : t('rec.stopAndSave') }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 高级设置：默认收起，只显示一行当前参数摘要 -->
    <button type="button" class="advanced-toggle" :aria-expanded="showAdvanced" @click="showAdvanced = !showAdvanced">
      <AdjustmentsHorizontalIcon class="title-icon" />
      <span class="advanced-title">{{ t('rec.advanced') }}</span>
      <span class="advanced-summary">{{ settingsSummary }}</span>
      <span class="advanced-chevron" :class="{ open: showAdvanced }" aria-hidden="true">›</span>
    </button>
    <fieldset v-show="showAdvanced" class="options-section" :disabled="isRecording || isStarting || isStopping">
      <div class="options-group">
        <h3 class="group-title">{{ t('rec.videoParams') }}</h3>
        <div class="options-grid">
          <div class="option-field"><label>{{ t('rec.resolution') }}</label><select v-model="recordingOptions.resolution" class="custom-select">
            <option value="source">{{ t('rec.resolutionSource') }}</option><option value="1080p">1080p</option><option value="1440p">2K / 1440p</option><option value="2160p">4K / 2160p</option>
          </select><small>{{ t('rec.resolutionHint') }}</small></div>
          <div class="option-field">
            <label><AdjustmentsHorizontalIcon class="field-icon" /> {{ t('rec.quality') }}</label>
            <select v-model="recordingOptions.quality" class="custom-select">
              <option value="highest">{{ t('rec.qualityHighest') }}</option>
              <option value="high">{{ t('rec.qualityHigh') }}</option>
              <option value="medium">{{ t('rec.qualityMedium') }}</option>
              <option value="low">{{ t('rec.qualityLow') }}</option>
              <option value="lowest">{{ t('rec.qualityLowest') }}</option>
            </select>
          </div>
          
          <div class="option-field">
            <label><CpuChipIcon class="field-icon" /> {{ t('rec.encoder') }}</label>
            <select v-model="recordingOptions.encoder" class="custom-select">
              <option value="libx264">{{ t('rec.encoderH264') }}</option>
              <option v-if="hardwareEncoder" :value="hardwareEncoder">{{ t('rec.encoderHardware') }}</option>
            </select>
            <small v-if="hardwareEncoder">{{ t('rec.encoderHint') }}</small>
          </div>
          
          <div class="option-field">
            <label><ClockIcon class="field-icon" /> {{ t('rec.framerate') }}</label>
            <div class="framerate-custom-wrapper">
              <select v-model="recordingOptions.framerate" class="custom-select">
                <option value="60">60 FPS</option>
                <option value="30">30 FPS</option>
                <option value="24">24 FPS</option>
                <option v-if="!['60', '30', '24'].includes(String(recordingOptions.framerate))" :value="recordingOptions.framerate">{{ recordingOptions.framerate }} FPS</option>
              </select>
              <button @click="handleCustomFramerate" class="refresh-btn" :title="t('rec.customFramerate')">
                <PlusIcon class="refresh-icon" />
              </button>
            </div>
          </div>
          
          <div class="option-field">
            <label><DocumentDuplicateIcon class="field-icon" /> {{ t('rec.format') }}</label>
            <select v-model="recordingOptions.format" class="custom-select">
              <option value="mp4">MP4</option>
            </select>
          </div>
        </div>
      </div>

      <div class="options-group">
        <h3 class="group-title">{{ t('rec.otherOptions') }}</h3>
        <div class="options-grid">
          <div class="option-field full-width">
            <label><FolderIcon class="field-icon" /> {{ t('rec.saveLocation') }}</label>
            <div class="output-folder-row">
              <div class="output-folder-path" :title="resolvedOutputFolder || outputFolder">
                {{ resolvedOutputFolder || outputFolder }}
                <button @click.stop="selectOutputFolder" class="folder-btn-inline" :title="t('rec.chooseFolder')">
                  <FolderIcon class="refresh-icon" />
                </button>
              </div>
              <button @click="openOutputFolder" class="refresh-btn" :title="t('common.openFolder')">
                <FolderIcon :size="16" />
              </button>
            </div>
          </div>


          <div class="option-field">
            <label><ChartBarIcon class="field-icon" /> {{ t('rec.bitrate') }}</label>
            <select v-model="recordingOptions.bitrate" class="custom-select">
              <option value="high">{{ t('rec.bitrateHigh') }}</option>
              <option value="medium">{{ t('rec.bitrateMedium') }}</option>
              <option value="low">{{ t('rec.bitrateLow') }}</option>
            </select>
          </div>
          
          <div class="checkbox-options">
            <label class="custom-checkbox">
              <input type="checkbox" v-model="recordingOptions.showCursor" :disabled="recordingOptions.recordMouse" />
              <span class="checkmark"></span>
              <span class="checkbox-text">{{ t('rec.bakeCursor') }}</span>
            </label>
          </div>
        </div>
      </div>

      <div class="options-group">
        <h3 class="group-title">{{ t('rec.countdown') }}</h3>
        <div class="options-grid">
          <div class="option-field"><select v-model.number="countdownSeconds" class="custom-select" :aria-label="t('rec.countdown')">
            <option :value="0">{{ t('rec.countdownOff') }}</option><option v-for="count in [3, 5, 10]" :key="count" :value="count">{{ t('rec.countdownSeconds', { count }) }}</option>
          </select><small>{{ t('rec.countdownHint') }}</small></div>
        </div>
      </div>

      <div class="options-group">
        <h3 class="group-title">{{ t('rec.workflow') }}</h3>
        <div class="options-grid">
          <div class="option-field">
            <label for="after-recording">{{ t('rec.after') }}</label>
            <select id="after-recording" v-model="afterRecording" class="custom-select">
              <option value="stay">{{ t('rec.afterStay') }}</option><option value="editor">{{ t('rec.afterEditor') }}</option><option value="folder">{{ t('rec.afterFolder') }}</option>
            </select>
          </div>
          <div class="checkbox-options">
            <label class="custom-checkbox">
              <input type="checkbox" v-model="hideMainWhileRecording" />
              <span class="checkmark"></span>
              <span class="checkbox-text">{{ t('rec.hideMain') }}</span>
            </label>
            <small>{{ t('rec.hideMainHint') }}</small>
          </div>
        </div>
      </div>

      <!-- 操作记录设置 -->
      <div class="options-group">
        <h3 class="group-title">{{ t('rec.inputCapture') }}</h3>
        <div class="options-grid">
          <div class="option-field full-width">
            <div class="recording-options-module">
              <!-- 鼠标记录 -->
              <div class="recording-option-group">
                <label class="recording-option-main">
                  <input type="checkbox" v-model="recordingOptions.recordMouse" />
                  <span class="option-main-text">{{ t('rec.captureMouse') }}</span>
                </label>
              </div>

              <!-- 键盘记录 -->
              <div class="recording-option-group">
                <label class="recording-option-main">
                  <input type="checkbox" v-model="recordingOptions.recordKeyboard" />
                  <span class="option-main-text">{{ t('rec.captureKeyboard') }}</span>
                </label>
                <div v-if="recordingOptions.recordKeyboard" class="recording-option-sub">
                  <label class="recording-option-sub-item">
                    <input 
                      type="radio" 
                      name="keyboard-record-mode"
                      :checked="recordingOptions.recordAllKeys && !recordingOptions.recordModifierKeysOnly"
                      @change="recordingOptions.recordAllKeys = true; recordingOptions.recordModifierKeysOnly = false"
                    />
                    <span>{{ t('rec.allKeys') }}</span>
                  </label>
                  <label class="recording-option-sub-item">
                    <input 
                      type="radio" 
                      name="keyboard-record-mode"
                      :checked="recordingOptions.recordModifierKeysOnly && !recordingOptions.recordAllKeys"
                      @change="recordingOptions.recordModifierKeysOnly = true; recordingOptions.recordAllKeys = false"
                    />
                    <span>{{ t('rec.shortcutsOnly') }}</span>
                  </label>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </fieldset>

    <RecentRecordings :folder="outputFolder" @view-all="emit('view-library')" />
  </div>
</template>

<script setup lang="ts">
import RecentRecordings from './RecentRecordings.vue'
import { showToast } from '@/shared/toast'
import { t } from '@/shared/i18n'
import { formatElapsed } from '@/shared/format'
import { storedCountdownSeconds, useCountdown } from '@/shared/countdown'
import { useMicMeter } from '@/shared/micMeter'
import { AFTER_RECORDING_KEY, HIDE_MAIN_KEY, storedAfterRecording, storedHideMain } from '@/shared/recordingWorkflow'
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import * as ipc from '@/shared/ipc'
import { Camera as CameraIcon, Video as VideoCameraIcon, Square as StopIcon, RefreshCw as ArrowPathIcon, Scan as ViewfinderCircleIcon, Pause as PauseIcon, Play as PlayIcon, Folder as FolderIcon, Monitor as ComputerDesktopIcon, SlidersHorizontal as AdjustmentsHorizontalIcon, Cpu as CpuChipIcon, Clock as ClockIcon, Copy as DocumentDuplicateIcon, Volume2 as SpeakerWaveIcon, ChartColumn as ChartBarIcon, Plus as PlusIcon } from '@lucide/vue'
import { open } from '@tauri-apps/plugin-dialog'
import { getCurrentWindow } from '@tauri-apps/api/window'

localStorage.setItem('region_selector_mode', 'fullscreen')
localStorage.setItem('recording_screen_id', 'null')
const recordingMode = ref<'fullscreen' | 'region' | 'window'>('fullscreen')
const selectedWindowId = ref('')
const windows = ref<ipc.WindowInfo[]>([])
const refreshWindows = async () => {
  try { windows.value = (await ipc.getWindows()).filter(w => !w.is_minimized && w.is_visible) }
  catch (error) { showToast(t('rec.readWindowsFailed', { error: String(error) })) }
}
const selectedScreenId = ref<number | null>(null)
const screens = ref<Array<{ id: number; name: string; x: number; y: number; width: number; height: number; is_primary: boolean }>>([])
const isStarting = ref(false)
// 摄像头画中画：一个置顶的小窗，显示在屏幕上并被一起录进视频。每次启动默认关闭，形状和大小会记住。
type CameraMode = 'off' | 'circle' | 'rounded' | 'square'
const cameraChoices: { value: CameraMode; label: string }[] = [
  { value: 'off', label: 'rec.cameraOff' }, { value: 'circle', label: 'rec.cameraCircle' }, { value: 'rounded', label: 'rec.cameraRounded' }, { value: 'square', label: 'rec.cameraSquare' },
]
const cameraMode = ref<CameraMode>('off')
const storedCameraSize = Number(localStorage.getItem('camera_size'))
const cameraSize = ref(storedCameraSize >= ipc.CAMERA_MIN_SIZE && storedCameraSize <= ipc.CAMERA_MAX_SIZE ? Math.round(storedCameraSize) : 240)
// 摄像头小窗上的右键菜单和 Ctrl + 滚轮改了形状 / 大小 / 关闭：这里保存着这些设置，跟着更新
let unlistenCameraMenu: (() => void) | null = null
onMounted(async () => {
  unlistenCameraMenu = await ipc.onCameraMenu(({ action, value }) => {
    if (action === 'close') cameraMode.value = 'off'
    else if (action === 'shape' && (value === 'circle' || value === 'rounded' || value === 'square')) cameraMode.value = value
    else if (action === 'size' && Number(value) >= ipc.CAMERA_MIN_SIZE && Number(value) <= ipc.CAMERA_MAX_SIZE) cameraSize.value = Math.round(Number(value))
  })
})
onUnmounted(() => unlistenCameraMenu?.())
watch([cameraMode, cameraSize], async ([mode, size]) => {
  localStorage.setItem('camera_size', String(size))
  try {
    if (mode === 'off') await ipc.cameraWindowHide()
    else await ipc.cameraWindowShow(size, mode)
  } catch (error) {
    showToast(t('rec.cameraFailed', { error: String(error) }))
    cameraMode.value = 'off'
  }
})
// 已录制的时长（不含暂停），由后端每秒报告
const elapsedSeconds = ref(0)
// 开始前倒计时：留出时间切到要录的窗口。countdown 是剩余秒数，0 表示没有在倒数。
const countdownSeconds = ref(storedCountdownSeconds())
watch(countdownSeconds, value => localStorage.setItem('recording_countdown', String(value)))
// 录制时是否隐藏主窗口、录完之后做什么：由 MainView 在录制开始 / 结束时读取（见 shared/recordingWorkflow）
const hideMainWhileRecording = ref(storedHideMain())
watch(hideMainWhileRecording, value => localStorage.setItem(HIDE_MAIN_KEY, value ? '1' : '0'))
const afterRecording = ref(storedAfterRecording())
watch(afterRecording, value => localStorage.setItem(AFTER_RECORDING_KEY, value))
const { remaining: countdown, run: runCountdown, cancel: cancelCountdown } = useCountdown()
const isStopping = ref(false)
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
const syncFullscreenRect = async (newScreenId: number | null = selectedScreenId.value) => {
  localStorage.setItem('recording_screen_id', JSON.stringify(newScreenId))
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
}
watch(selectedScreenId, syncFullscreenRect)

// “最近录制”里的“查看全部”交给主窗口切换到视频库
const emit = defineEmits<{ (event: 'view-library'): void }>()
const outputFolder = ref('recordings')
// 界面上显示保存位置的完整路径，让用户知道录屏实际存到了哪里。
const resolvedOutputFolder = ref('')
watch(outputFolder, async folder => {
  try { resolvedOutputFolder.value = (await ipc.resolveOutputFolder(folder || 'recordings')) || '' } catch { resolvedOutputFolder.value = '' }
}, { immediate: true })
// “高级设置”默认收起，记住用户上次的选择
const showAdvanced = ref(localStorage.getItem('recording_show_advanced') === 'true')
watch(showAdvanced, open => localStorage.setItem('recording_show_advanced', String(open)))
const settingsSummary = computed(() => {
  const o = recordingOptions.value
  const resolution = ({ source: t('rec.resolutionSource'), '1080p': '1080p', '1440p': '1440p', '2160p': '4K' } as Record<string, string>)[o.resolution] || o.resolution
  const quality = ['highest', 'high', 'medium', 'low', 'lowest'].includes(o.quality) ? t(`rec.summaryQuality${o.quality[0].toUpperCase()}${o.quality.slice(1)}`) : o.quality
  return t('rec.summary', { resolution, fps: o.framerate, quality, format: String(o.format).toUpperCase() })
})
const audioChoices = computed(() => {
  const { system, microphone, microphoneMissing } = audioSupport.value
  // 没接麦克风和“系统不支持”是两回事，给出不同的说明
  const micReason = microphoneMissing ? 'rec.noMicrophone' : 'rec.audioUnsupported'
  return [
    { value: 'microphone', label: 'rec.audioMicrophone', supported: microphone, reason: micReason },
    { value: 'system', label: 'rec.audioSystem', supported: system, reason: 'rec.audioUnsupported' },
    { value: 'both', label: 'rec.audioBoth', supported: system && microphone, reason: system ? micReason : 'rec.audioUnsupported' },
    { value: 'none', label: 'rec.audioNone', supported: true, reason: 'rec.audioUnsupported' },
  ]
})
// 当前系统支持的音频源（查询失败时按全部支持处理，不妨碍 Windows 上的现有行为）
const audioSupport = ref<{ system: boolean; microphone: boolean; microphoneMissing?: boolean }>({ system: true, microphone: true })
// 当前系统可用的硬件编码器（macOS 的 VideoToolbox，或 Windows 上探测通过的显卡编码器）；没有时为空
const hardwareEncoder = ref('')
// Windows 上探测要试编码几帧（一两秒），所以不阻塞界面加载；探测完成前不判断保存的编码器是否可用。
let hardwareDetected = false
const useSoftwareEncoderIfUnavailable = () => {
  if (hardwareDetected && recordingOptions.value.encoder !== 'libx264' && recordingOptions.value.encoder !== hardwareEncoder.value) recordingOptions.value.encoder = 'libx264'
}
const detectHardwareEncoder = async () => {
  hardwareEncoder.value = await ipc.detectHardwareEncoder().catch(() => '')
  hardwareDetected = true
  useSoftwareEncoderIfUnavailable()
}
const applyAudioSupport = async () => {
  try {
    const status = await ipc.getSetupStatus()
    audioSupport.value = status.audio
  } catch { return }
  // 保存的编码器在这台电脑上不可用时，退回软件编码
  useSoftwareEncoderIfUnavailable()
  const { system, microphone } = audioSupport.value
  const current = recordingOptions.value.audio
  const supported = current === 'none' || (current === 'system' && system) || (current === 'microphone' && microphone) || (current === 'both' && system && microphone)
  // 选中的音频源在这台电脑上不可用时，换成最接近的可用选项。
  if (!supported) recordingOptions.value.audio = microphone ? 'microphone' : system ? 'system' : 'none'
}
const recordingOptions = ref({
  quality: 'high',  // 清晰度：highest, high, medium, low, lowest
  encoder: 'libx264',
  framerate: '30',
  resolution: 'source' as 'source' | '1080p' | '1440p' | '2160p',
  audio: 'system',
  bitrate: 'medium',
  format: 'mp4',
  showCursor: false,
  // 操作记录设置
  recordMouse: true, // 是否记录鼠标事件
  recordKeyboard: true, // 是否记录键盘事件（默认开启）
  recordAllKeys: false, // 记录所有按键
  recordModifierKeysOnly: true // 仅记录组合键（如 Ctrl+C、Alt+Tab）（默认开启）
})
// 麦克风测试：只在音频源包含麦克风时提供；开始录制或换了音频源就自动停止
const micMeter = useMicMeter()
const usesMicrophone = computed(() => recordingOptions.value.audio === 'microphone' || recordingOptions.value.audio === 'both')
const micTestErrorKey = computed(() => ({ denied: 'rec.micTestDenied', missing: 'rec.micTestMissing', failed: 'rec.micTestFailed', '': 'rec.micTestFailed' })[micMeter.error.value])
watch(() => [usesMicrophone.value, isRecording.value, isStarting.value], ([uses, recording, starting]) => { if (!uses || recording || starting) micMeter.stop() })

// 新工程统一使用可直接编辑和预览的 H.264 / MP4。
const previousEncoder = ref('libx264')
const previousFormat = ref('mp4')

// 监听录制选项变化，保存到 localStorage，以便区域选择器可以读取
watch(recordingOptions, (newOptions) => {
  localStorage.setItem('recording_quality', newOptions.quality)
  localStorage.setItem('recording_format', newOptions.format)
  localStorage.setItem('recording_show_cursor', String(newOptions.showCursor))
    localStorage.setItem('recording_record_mouse', String(newOptions.recordMouse))
    localStorage.setItem('recording_editable_cursor', String(newOptions.recordMouse))
    localStorage.setItem('recording_record_keyboard', String(newOptions.recordKeyboard))
    localStorage.setItem('recording_record_all_keys', String(newOptions.recordAllKeys))
    localStorage.setItem('recording_record_modifier_keys_only', String(newOptions.recordModifierKeysOnly))
  localStorage.setItem('recording_framerate', String(newOptions.framerate))
  localStorage.setItem('recording_encoder', newOptions.encoder)
  localStorage.setItem('recording_bitrate', newOptions.bitrate)
  localStorage.setItem('recording_audio', newOptions.audio)
  localStorage.setItem('recording_resolution', newOptions.resolution)
}, { deep: true })

const handleCustomFramerate = () => {
  const custom = prompt(t('rec.frameratePrompt'), String(recordingOptions.value.framerate))
  if (custom !== null) {
    const val = parseInt(custom)
    if (!isNaN(val) && val >= 1 && val <= 60) {
      recordingOptions.value.framerate = String(val)
    } else {
      showToast(t('rec.framerateInvalid'))
    }
  }
}

const selectOutputFolder = async () => {
  try {
    const selected = await open({
      directory: true,
      multiple: false,
      title: t('rec.chooseFolder')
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
  if (isStarting.value || isStopping.value) return
  isStarting.value = true
  try {
    const status = await ipc.getRecordingStatus()
    isRecording.value = status.recording
    isPaused.value = status.recording && status.paused
    if (status.recording) return
  // 缺少窗口或区域时 startRecording 会直接提示，不必先倒数
  const ready = recordingMode.value === 'window' ? !!selectedWindowId.value : recordingMode.value !== 'region' || !!selectedRegion.value
  if (ready && !(await runCountdown(countdownSeconds.value))) return
  // 区域选择器会在 startRecording 中隐藏
  await startRecording()
  } catch (error) { showToast(t('rec.startFailed', { error: String(error) })) }
  finally { isStarting.value = false; await syncRecordingStatus() }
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
    if (recordingMode.value === 'window' && !selectedWindowId.value) { showToast(t('rec.windowRequired')); return }
    // 如果区域选择器正在显示，优先使用选择的区域
    // 如果选择了区域，强制使用区域模式录制绿色边框内的画面
    if (recordingMode.value === 'region' && selectedRegion.value) {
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
        audio: recordingOptions.value.audio || 'none',
        resolution: recordingOptions.value.resolution
      })
      
      isRecording.value = true
      isPaused.value = false
      console.log('录屏已开始（区域模式），输出路径:', outputPath)
      return
    }
    
    // 区域模式必须选择区域
    if (recordingMode.value === 'region' && !selectedRegion.value) {
      showToast(t('rec.regionRequired'))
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
    
    await ipc.startRecording({
      mode: finalMode,
      rect: selectedRegion.value ? {
        x: Math.round(selectedRegion.value.x),
        y: Math.round(selectedRegion.value.y),
        width: Math.round(selectedRegion.value.width),
        height: Math.round(selectedRegion.value.height),
      } : null,
      window_id: finalMode === 'window' ? selectedWindowId.value : null,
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
      audio: recordingOptions.value.audio || 'none',
        resolution: recordingOptions.value.resolution
    })
    
    isRecording.value = true
    isPaused.value = false
    console.log('录屏已开始，输出路径:', outputPath)
  } catch (error: any) {
    console.error('Failed to start recording:', error)
    const errorMessage = error?.toString() || error?.message || t('rec.unknownError')
    
    showToast(t('rec.launchFailed', { error: errorMessage }))
    isSelectingRegion.value = false
    isRecording.value = false
  }
}

// 暂停 / 继续：后端会把当前这一段收尾，继续时开始新的一段，停止时自动拼成一个视频。
const isSwitchingPause = ref(false)
const handleTogglePause = async () => {
  if (isSwitchingPause.value || isStopping.value) return
  const pausing = !isPaused.value
  isSwitchingPause.value = true
  try {
    await ipc.setRecordingUiState(true, pausing)
    isPaused.value = pausing
  } catch (error) {
    showToast(t(pausing ? 'rec.pauseFailed' : 'rec.resumeFailed', { error: String(error) }))
  } finally { isSwitchingPause.value = false }
}

const handleStopRecording = async () => {
  // 还在倒数：只是取消，什么都没开始录
  if (cancelCountdown()) return
  if (isStopping.value) return
  isStopping.value = true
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
    showToast(t('rec.saveFailed', { error: String(error) }))
  } finally { isStopping.value = false; isStarting.value = false; await syncRecordingStatus() }
}

let statusPoll: ReturnType<typeof setInterval> | null = null
let statusQueryPending = false
const syncRecordingStatus = async () => {
  if (statusQueryPending) return
  statusQueryPending = true
  try {
    const status = await ipc.getRecordingStatus()
    isRecording.value = status.recording
    isPaused.value = status.recording && status.paused
  } catch (error) { console.error('同步录制状态失败:', error) }
  finally { statusQueryPending = false }
}
// 先注册 onUnmounted，避免在异步函数中注册导致的问题
let unlistenSelected: (() => void) | null = null
let unlistenCancelled: (() => void) | null = null
let unlistenRecordingState: (() => void) | null = null
let unlistenElapsed: (() => void) | null = null
let unlistenNotice: (() => void) | null = null

onUnmounted(() => {
  window.removeEventListener('focus', applyAudioSupport)
  if (statusPoll) clearInterval(statusPoll)
  if (unlistenSelected) unlistenSelected()
  if (unlistenCancelled) unlistenCancelled()
  if (unlistenRecordingState) unlistenRecordingState()
  unlistenElapsed?.()
  unlistenNotice?.()
  micMeter.stop()
  cancelCountdown()
  
  // 组件卸载时隐藏区域选择器窗口
  // 注意：如果切换到其他选项卡，MainView 也会处理隐藏
  // 但这里作为保险，确保组件销毁时窗口也被隐藏
  if (isSelectingRegion.value) {
    ipc.closeRegionSelector().catch(err => console.error('Failed to close region selector on unmount:', err))
    isSelectingRegion.value = false
  }
})

onMounted(async () => {
  await syncRecordingStatus()
  statusPoll = setInterval(syncRecordingStatus, 1000)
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
      recordingOptions.value.encoder = 'libx264'
      recordingOptions.value.format = 'mp4'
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
  
  const savedRecordMouse = localStorage.getItem('recording_editable_cursor')
  if (savedRecordMouse !== null) {
    recordingOptions.value.recordMouse = savedRecordMouse === 'true'
  } else {
    localStorage.setItem('recording_record_mouse', String(recordingOptions.value.recordMouse))
    localStorage.setItem('recording_editable_cursor', String(recordingOptions.value.recordMouse))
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
  
  const savedResolution = localStorage.getItem('recording_resolution')
  if (savedResolution && ['source', '1080p', '1440p', '2160p'].includes(savedResolution)) recordingOptions.value.resolution = savedResolution as any
  const savedFramerate = localStorage.getItem('recording_framerate')
  if (savedFramerate) {
    recordingOptions.value.framerate = String(Math.max(1, Math.min(60, Number(savedFramerate) || 30)))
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
  
  recordingOptions.value.format = 'mp4'
  void detectHardwareEncoder()
  await applyAudioSupport()
  // 用户接上或拔掉麦克风后回到窗口时，重新检测可用的音频源
  window.addEventListener('focus', applyAudioSupport)
  localStorage.setItem('recording_encoder', recordingOptions.value.encoder)
  localStorage.setItem('recording_format', 'mp4')

  // 延迟一下，确保后端 setup 完成
  await new Promise(resolve => setTimeout(resolve, 100))
  
  // 加载显示器列表
  try {
    await refreshScreens()
    await refreshWindows()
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
    unlistenElapsed = await ipc.onRecordingElapsed(state => { elapsedSeconds.value = state.recording ? state.seconds : 0 })
    unlistenNotice = await ipc.onRecordingNotice(message => showToast(message))
    unlistenRecordingState = await ipc.onRecordingStateChanged((state) => {
      if (!state.recording) elapsedSeconds.value = 0
      isRecording.value = !!state.recording
      isPaused.value = !!state.paused
    })
  } catch (error) {
    console.error('Failed to set up recording state listener:', error)
  }
  
  // 初始模式为全屏，显示区域选择器窗口
  if (!isRecording.value && (recordingMode.value === 'fullscreen' || recordingMode.value === 'region')) {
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
      await syncFullscreenRect()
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
  localStorage.setItem('region_selector_mode', newMode)
  if (newMode === 'window') { await ipc.closeRegionSelector(); isSelectingRegion.value = false; await refreshWindows(); return }
  if (newMode === 'region') {
    // 切换到区域模式，恢复默认大小（主屏幕的 60%）
    // 在全屏模式里选过某台显示器的话，选区默认也放在那台上
    const primary = screens.value.find(s => s.id === selectedScreenId.value) || screens.value.find(s => s.is_primary) || screens.value[0]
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
fieldset.options-section { margin: 0; border: 0; min-width: 0; }
.capture-phase { color: #aaa; font-size: 13px; }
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
  color: var(--accent-contrast);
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

/* ---------- 界面改版：单列流程（范围 → 声音 → 录制），其余参数收进“高级设置” ---------- */
.recording-panel { gap: 0.875rem; padding: 1.25rem; }
.group-title { gap: 0.4rem; text-transform: none; letter-spacing: 0; font-size: 0.8125rem; margin-bottom: 0.625rem; }
.title-icon { width: 15px; height: 15px; color: var(--text-tertiary); }

.main-controls-section {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  padding: 1.25rem;
  border-radius: var(--radius-lg);
  box-shadow: none;
}
.mode-selector-wrapper { gap: 0.75rem; }
.mode-btn { flex-direction: row; justify-content: center; padding: 0.7rem; border-radius: var(--radius-md); font-size: 0.875rem; font-weight: 600; }
.mode-btn.active { box-shadow: none; }
.mode-btn-icon { width: 18px; height: 18px; }
/* 去掉“框套框”：选项明细不再有自己的底色和边框 */
.mode-details { background: transparent; padding: 0; border: 0; }

.segmented { display: flex; gap: 0.25rem; padding: 0.25rem; background: var(--bg-primary); border: 1px solid var(--border); border-radius: var(--radius-md); }
.segment { flex: 1; padding: 0.5rem 0.25rem; background: transparent; border: 0; border-radius: var(--radius-sm); color: var(--text-secondary); font-size: 0.8125rem; font-weight: 600; cursor: pointer; white-space: nowrap; transition: color 0.15s ease, background 0.15s ease; }
.segment:hover:not(:disabled) { color: var(--text-primary); }
.segment.active { background: var(--bg-elevated); color: var(--accent); }
.segment:disabled { opacity: 0.4; cursor: not-allowed; }
.mic-test { display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem 0.75rem; margin-top: 0.5rem; }
.mic-test-btn { padding: 0.35rem 0.75rem; background: transparent; border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-secondary); font-size: 0.8125rem; font-weight: 600; cursor: pointer; }
.mic-test-btn:hover:not(:disabled) { color: var(--text-primary); border-color: var(--text-secondary); }
.mic-test-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.mic-meter { flex: 1; min-width: 120px; height: 8px; background: var(--bg-primary); border: 1px solid var(--border); border-radius: 999px; overflow: hidden; }
.mic-meter-fill { height: 100%; background: #34c759; border-radius: 999px; transition: width 0.06s linear; }
.mic-test-note { flex-basis: 100%; color: var(--text-secondary); font-size: 0.75rem; }
.mic-test-error { color: var(--record); }

.action-section { border-left: 0; padding-left: 0; }
.action-btn { height: 56px; border-radius: var(--radius-md); font-size: 1rem; }
/* 录制统一用红色 */
.start-btn { background: var(--record); color: #fff; box-shadow: 0 6px 18px rgba(var(--record-rgb), 0.28); }
.start-btn:hover { background: var(--record-hover); transform: none; box-shadow: 0 6px 22px rgba(var(--record-rgb), 0.4); }
.start-btn:disabled { opacity: 0.6; cursor: wait; }
.record-dot { width: 14px; height: 14px; border-radius: 50%; background: #fff; }
.stop-btn { height: 56px; background: var(--bg-elevated); color: var(--text-primary); border: 1px solid rgba(var(--record-rgb), 0.6); box-shadow: none; }
.stop-btn:hover { background: rgba(var(--record-rgb), 0.16); transform: none; }
.stop-btn .action-icon { color: var(--record); width: 20px; height: 20px; }
.save-location { display: flex; align-items: center; justify-content: center; gap: 0.35rem; width: 100%; padding: 2px 0; background: none; border: 0; color: var(--text-tertiary); font-size: 0.75rem; cursor: pointer; min-width: 0; }
.save-location span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.save-location:hover { color: var(--accent); }
.pause-btn { height: 48px; border-radius: var(--radius-md); font-size: 0.9375rem; }
.pause-btn .action-icon { width: 18px; height: 18px; color: var(--accent); }
.pause-btn:disabled, .stop-btn:disabled { opacity: 0.6; cursor: wait; }
.capture-phase { display: flex; align-items: center; justify-content: center; gap: 0.5rem; color: var(--text-secondary); }
.capture-phase::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--record); }

.advanced-toggle { display: flex; align-items: center; gap: 0.5rem; width: 100%; padding: 0.8rem 1.25rem; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-lg); color: var(--text-primary); cursor: pointer; text-align: left; flex-shrink: 0; }
.advanced-toggle:hover { border-color: var(--border-hover); }
.advanced-title { font-size: 0.8125rem; font-weight: 600; white-space: nowrap; }
.advanced-summary { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; font-size: 0.75rem; color: var(--text-tertiary); }
.advanced-chevron { color: var(--text-tertiary); font-size: 1.1rem; line-height: 1; transition: transform 0.15s ease; }
.advanced-chevron.open { transform: rotate(90deg); }

.options-section { gap: 0.875rem; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); }
.options-group { border-radius: var(--radius-lg); }
/* 开始前倒计时：一个大数字，下面是“即将开始录制”和取消按钮 */
.countdown-number { display: block; text-align: center; font-size: 3.5rem; font-weight: 700; line-height: 1.1; color: var(--record); font-variant-numeric: tabular-nums; }
.capture-phase.counting::before { display: none; }
.camera-row { display: flex; gap: 0.6rem; align-items: stretch; }
.camera-row .segmented { flex: 1; }
.camera-size { width: 6.5rem; flex-shrink: 0; }
.camera-hint { margin: 0.5rem 0 0; }
</style>
