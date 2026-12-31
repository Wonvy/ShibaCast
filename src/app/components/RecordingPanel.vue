<template>
  <div class="recording-panel">
    <!-- 顶部固定：录屏模式 / 直播模式（位于内容区上方，独立于标题栏） -->
    <div class="mode-header">
      <div class="work-mode-switch" role="tablist" :aria-label="t('mode.switcherLabel')">
        <button
          type="button"
          role="tab"
          :aria-selected="workMode === 'record'"
          class="work-mode-tab"
          :class="{ active: workMode === 'record' }"
          :title="t('mode.recordTip')"
          :disabled="busyState"
          @click="setWorkMode('record')"
        >
          <ClapperboardIcon :size="14" />
          <span>{{ t('mode.record') }}</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="workMode === 'live'"
          class="work-mode-tab"
          :class="{ active: workMode === 'live', broadcasting: liveActive }"
          :title="t('mode.liveTip')"
          @click="setWorkMode('live')"
        >
          <span v-if="liveActive" class="live-pulse-dot" aria-hidden="true" />
          <RadioIcon v-else :size="14" />
          <span>{{ t('mode.live') }}</span>
        </button>
      </div>
    </div>

    <!-- 中间可滚动核心区 -->
    <div class="recording-body">
      <div ref="panelShellEl" class="body-inner">
        <!-- 直播模式：专注“只直播不录屏”的极简浮窗控制 -->
        <template v-if="isLiveMode">
          <div class="live-hud-panel">
            <div class="live-hud-top">
              <div class="live-hud-status" :class="{ active: liveActive, paused: livePaused }">
                <span class="live-dot" aria-hidden="true" />
                <span>{{ liveActive ? (livePaused ? t('live.statusPaused') : t('live.statusActive')) : t('live.statusIdle') }}</span>
              </div>
              <button type="button" class="text-link" @click="emit('open-live-settings')">
                <span>{{ t('live.styleSettings') }}</span>
                <span aria-hidden="true">›</span>
              </button>
            </div>

            <div class="live-switch-list">
              <label class="kv-row kv-switch-row">
                <span class="live-switch-label">
                  <KeyboardIcon :size="14" />
                  <span>{{ t('live.shortcutsHud') }}</span>
                </span>
                <span class="mini-switch">
                  <input
                    type="checkbox"
                    :checked="liveShortcutsOn"
                    @change="toggleLiveShortcutsHud(($event.target as HTMLInputElement).checked)"
                  >
                  <span class="mini-switch-track" aria-hidden="true" />
                </span>
              </label>

              <label class="kv-row kv-switch-row">
                <span class="live-switch-label">
                  <MousePointerClickIcon :size="14" />
                  <span>{{ t('live.mouseHud') }}</span>
                </span>
                <span class="mini-switch">
                  <input
                    type="checkbox"
                    :checked="liveMouseOn"
                    @change="toggleLiveMouseHud(($event.target as HTMLInputElement).checked)"
                  >
                  <span class="mini-switch-track" aria-hidden="true" />
                </span>
              </label>
            </div>
          </div>

          <!-- 直播模式下的“同步录屏”默认折叠，不干扰纯直播 -->
          <div class="sync-record-section">
            <button
              type="button"
              class="sync-record-toggle"
              :class="{ open: syncRecordExpanded }"
              :aria-expanded="syncRecordExpanded"
              @click="syncRecordGroupOpen = !syncRecordGroupOpen"
            >
              <span class="group-title">
                <ChevronRightIcon :size="14" class="group-chevron" aria-hidden="true" />
                <span>{{ t('live.syncRecordGroup') }}</span>
              </span>
              <span class="group-summary-value">
                <span>{{ isRecording ? formatElapsed(elapsedSeconds) : t('live.syncRecordIdle') }}</span>
              </span>
            </button>
          </div>
        </template>

        <!-- 录屏采集区：录屏模式直接展示；直播模式仅在展开“同步录屏”或正在录制时展示 -->
        <div v-if="showCaptureControls" class="capture-section" :class="{ 'is-nested': isLiveMode }">
          <!-- 1. 录制范围（全屏 / 区域 / 窗口）与上下文选择器 -->
          <div class="target-group">
          <div class="mode-buttons" role="radiogroup" :aria-label="t('rec.scope')">
            <button
              type="button"
              role="radio"
              :aria-checked="recordingMode === 'fullscreen'"
              :disabled="busyState"
              :class="['mode-btn', { active: recordingMode === 'fullscreen' }]"
              :title="t('rec.fullscreenTip')"
              @click="recordingMode = 'fullscreen'"
            >
              <ComputerDesktopIcon :size="14" />
              <span>{{ t('rec.fullscreen') }}</span>
            </button>
            <button
              type="button"
              role="radio"
              :aria-checked="recordingMode === 'region'"
              :disabled="busyState"
              :class="['mode-btn', { active: recordingMode === 'region' }]"
              :title="t('rec.regionTip')"
              @click="recordingMode = 'region'"
            >
              <ViewfinderCircleIcon :size="14" />
              <span>{{ t('rec.region') }}</span>
            </button>
            <button
              type="button"
              role="radio"
              :aria-checked="recordingMode === 'window'"
              :disabled="busyState"
              :class="['mode-btn', { active: recordingMode === 'window' }]"
              :title="t('rec.windowTip')"
              @click="recordingMode = 'window'"
            >
              <AppWindowIcon :size="14" />
              <span>{{ t('rec.window') }}</span>
            </button>
          </div>

          <div v-if="recordingMode === 'fullscreen' && screens.length > 1" class="context-picker">
            <select :value="screenSelectValue" class="target-select" :disabled="busyState" :aria-label="t('rec.chooseScreen')" @change="onScreenSelectChange">
              <option v-for="screen in screens" :key="screen.id" :value="String(screen.id)">
                {{ screen.name }} {{ screen.is_primary ? t('rec.primaryScreen') : '' }} · {{ screen.width }}×{{ screen.height }}
              </option>
              <option value="all">{{ t('rec.allScreens') }}</option>
            </select>
            <button type="button" class="ghost-icon-btn" :disabled="busyState" :title="t('rec.refreshScreens')" @click="refreshScreens">
              <ArrowPathIcon :size="14" />
            </button>
          </div>

          <div v-else-if="recordingMode === 'window'" class="context-picker">
            <button
              ref="windowTriggerEl"
              type="button"
              role="combobox"
              class="window-select-trigger"
              :class="{ open: windowDropdownOpen, 'has-value': Boolean(selectedWindow) }"
              :aria-expanded="windowDropdownOpen"
              aria-haspopup="listbox"
              :aria-label="t('rec.chooseWindow')"
              :disabled="busyState"
              @click="toggleWindowDropdown"
            >
              <span class="win-icon-wrap" :class="{ fallback: !selectedWindow?.icon }">
                <img v-if="selectedWindow?.icon" :src="iconDataUrl(selectedWindow.icon)" class="win-app-icon" alt="">
                <AppWindowIcon v-else :size="14" />
              </span>
              <span class="win-trigger-text">
                <span class="win-trigger-title" :class="{ placeholder: !selectedWindow }">
                  {{ selectedWindow ? selectedWindow.title : t('rec.chooseWindowPlaceholder') }}
                </span>
              </span>
              <ChevronDownIcon :size="14" class="dropdown-caret" :class="{ open: windowDropdownOpen }" aria-hidden="true" />
            </button>
            <button type="button" class="ghost-icon-btn" :disabled="busyState" :title="t('rec.refreshWindows')" @click="refreshWindows">
              <ArrowPathIcon :size="14" />
            </button>

            <Teleport to="body">
              <div v-if="windowDropdownOpen" class="window-dropdown-backdrop" @mousedown="closeWindowDropdown">
                <div
                  class="window-dropdown-menu"
                  role="listbox"
                  :aria-label="t('rec.chooseWindow')"
                  :style="windowDropdownStyle"
                  @mousedown.stop
                >
                  <div v-if="!windows.length" class="window-dropdown-empty">{{ t('rec.noWindowsAvailable') }}</div>
                  <button
                    v-for="win in windows"
                    :key="win.id"
                    type="button"
                    role="option"
                    class="window-dropdown-option"
                    :class="{ active: selectedWindowId === win.id }"
                    :aria-selected="selectedWindowId === win.id"
                    @click="selectWindow(win.id)"
                  >
                    <span class="win-icon-wrap" :class="{ fallback: !win.icon }">
                      <img v-if="win.icon" :src="iconDataUrl(win.icon)" class="win-app-icon" alt="">
                      <AppWindowIcon v-else :size="14" />
                    </span>
                    <span class="win-option-text">
                      <span class="win-option-title">{{ win.title }}</span>
                      <span v-if="formatWindowProcess(win)" class="win-option-proc">{{ formatWindowProcess(win) }}</span>
                    </span>
                    <CheckIcon v-if="selectedWindowId === win.id" :size="13" class="win-option-check" />
                  </button>
                </div>
              </div>
            </Teleport>
          </div>

          <div v-else-if="recordingMode === 'region'" class="region-badge-row">
            <span v-if="selectedRegion" class="region-coords">
              {{ selectedRegion.width }} × {{ selectedRegion.height }}
            </span>
            <span class="hint-text">{{ selectedRegion ? t('rec.regionReadyHint') : t('rec.regionHint') }}</span>
          </div>
        </div>

        <!-- 2. 无边框采集源行（系统音 / 麦克风 / 摄像头）—— 图标与文字严格居中 -->
        <div class="device-toggles" role="group" :aria-label="t('rec.devicesGroup')">
          <button
            type="button"
            class="device-pill"
            :class="{ active: systemAudioOn }"
            :aria-pressed="systemAudioOn"
            :disabled="!audioSupport.system || busyState"
            :title="audioSupport.system ? t('rec.audioSystem') : t('rec.audioUnsupported', { label: t('rec.audioSystem') })"
            @click="toggleSystemAudio"
          >
            <SpeakerWaveIcon :size="14" />
            <span>{{ t('rec.audioSystem') }}</span>
          </button>

          <button
            type="button"
            class="device-pill"
            :class="{ active: micAudioOn }"
            :aria-pressed="micAudioOn"
            :disabled="!audioSupport.microphone || busyState"
            :title="audioSupport.microphone ? t('rec.audioMicrophone') : t(micDisabledReason, { label: t('rec.audioMicrophone') })"
            @click="toggleMicAudio"
          >
            <MicIcon :size="14" />
            <span>{{ t('rec.audioMicrophone') }}</span>
          </button>

          <button
            type="button"
            class="device-pill"
            :class="{ active: cameraMode !== 'off' }"
            :aria-pressed="cameraMode !== 'off'"
            :disabled="busyState"
            :title="t('rec.camera')"
            @click="toggleCameraQuick"
          >
            <CameraIcon :size="14" />
            <span>{{ t('rec.camera') }}</span>
          </button>
        </div>

        <!-- 仅在开启麦克风时显示轻量试音条 -->
        <div v-if="usesMicrophone && !isRecording" class="inline-subrow">
          <button type="button" class="text-link" :disabled="busyState" @click="micMeter.active.value ? micMeter.stop() : micMeter.start()">
            {{ micMeter.active.value ? t('rec.micTestStop') : t('rec.micTest') }}
          </button>
          <div v-if="micMeter.active.value" class="mic-meter" role="meter" :aria-label="t('rec.micLevel')" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(micMeter.level.value * 100)">
            <div class="mic-meter-fill" :style="{ width: `${Math.round(micMeter.level.value * 100)}%` }"></div>
          </div>
          <span v-else-if="micMeter.error.value" class="mic-error" role="alert">{{ t(micTestErrorKey) }}</span>
        </div>

        <!-- 仅在开启摄像头时按需展开形状与尺寸 -->
        <div v-if="cameraMode !== 'off'" class="inline-subrow camera-subrow">
          <div class="mini-segments" role="radiogroup" :aria-label="t('rec.cameraShape')">
            <button
              v-for="shape in cameraShapeChoices"
              :key="shape.value"
              type="button"
              role="radio"
              :aria-checked="cameraMode === shape.value"
              :class="{ active: cameraMode === shape.value }"
              @click="setCameraShape(shape.value)"
            >{{ t(shape.label) }}</button>
          </div>
          <div class="mini-segments" role="radiogroup" :aria-label="t('rec.cameraSize')">
            <button
              v-for="sz in cameraSizeChoices"
              :key="sz.value"
              type="button"
              role="radio"
              :aria-checked="cameraSize === sz.value"
              :class="{ active: cameraSize === sz.value }"
              @click="cameraSize = sz.value"
            >{{ t(sz.label) }}</button>
          </div>
        </div>

        <!-- 3. 默认折叠的参数分组：次要设置统统收敛，保持主界面安静 -->
        <div class="collapsed-groups">
          <!-- 分组 1：画质与编码（默认折叠） -->
          <details
            class="param-group fine-tune-details"
            :open="qualityGroupOpen"
            @toggle="qualityGroupOpen = ($event.target as HTMLDetailsElement).open"
          >
            <summary class="param-group-summary">
              <span class="group-title">
                <ChevronRightIcon :size="14" class="group-chevron" aria-hidden="true" />
                <span>{{ t('rec.groupQuality') }}</span>
              </span>
              <span class="group-summary-value">
                <span v-if="usingHardwareEncoder" class="gpu-dot" :title="t('rec.gpuActiveBadge')" aria-hidden="true" />
                <span>{{ settingsSummary }}</span>
              </span>
            </summary>

            <fieldset class="param-group-body" :disabled="busyState">
              <div class="kv-row">
                <span class="kv-label">{{ t('rec.qualityPreset') }}</span>
                <div class="inline-profile-switch" role="radiogroup" :aria-label="t('rec.perfProfileTitle')">
                  <button
                    v-for="item in perfProfiles"
                    :key="item.id"
                    type="button"
                    role="radio"
                    class="profile-pill"
                    :class="{ active: activePerfProfile === item.id }"
                    :aria-checked="activePerfProfile === item.id"
                    :title="t(item.desc)"
                    @click="applyPerfProfile(item.id)"
                  >{{ t(item.title) }}</button>
                </div>
              </div>

              <div class="option-field kv-row">
                <label class="kv-label">{{ t('rec.resolution') }}</label>
                <select v-model="recordingOptions.resolution" class="kv-select">
                  <option value="1080p">1080p ({{ t('rec.recommendedTag') }})</option>
                  <option value="1440p">2K / 1440p</option>
                  <option value="2160p">4K / 2160p</option>
                  <option value="source">{{ t('rec.resolutionSource') }}</option>
                </select>
              </div>

              <div class="option-field kv-row">
                <label class="kv-label">{{ t('rec.framerate') }}</label>
                <div class="kv-inline-group">
                  <select v-model="recordingOptions.framerate" class="kv-select">
                    <option value="30">30 FPS ({{ t('rec.recommendedTag') }})</option>
                    <option value="60">60 FPS</option>
                    <option value="24">24 FPS</option>
                    <option v-if="!['60', '30', '24'].includes(String(recordingOptions.framerate))" :value="recordingOptions.framerate">{{ recordingOptions.framerate }} FPS</option>
                  </select>
                  <button type="button" class="ghost-icon-btn small" :title="t('rec.customFramerate')" @click="handleCustomFramerate">
                    <PlusIcon :size="13" />
                  </button>
                </div>
              </div>

              <div class="option-field kv-row">
                <label class="kv-label">{{ t('rec.quality') }}</label>
                <select v-model="recordingOptions.quality" class="kv-select">
                  <option value="medium">{{ t('rec.qualityMedium') }}</option>
                  <option value="high">{{ t('rec.qualityHigh') }}</option>
                  <option value="highest">{{ t('rec.qualityHighest') }}</option>
                  <option value="low">{{ t('rec.qualityLow') }}</option>
                </select>
              </div>

              <div class="option-field kv-row">
                <label class="kv-label">{{ t('rec.encoder') }}</label>
                <select :value="recordingOptions.encoder" class="kv-select" @change="onManualEncoderChange">
                  <option v-if="hardwareEncoder" :value="hardwareEncoder">{{ t('rec.encoderHardware') }}</option>
                  <option value="libx264">{{ t('rec.encoderH264') }}</option>
                </select>
              </div>

              <label class="kv-row kv-switch-row">
                <span class="kv-label">{{ t('rec.captureMouse') }}</span>
                <span class="mini-switch">
                  <input v-model="recordingOptions.recordMouse" type="checkbox">
                  <span class="mini-switch-track" aria-hidden="true" />
                </span>
              </label>

              <label class="kv-row kv-switch-row">
                <span class="kv-label">{{ t('rec.captureKeyboard') }}</span>
                <span class="mini-switch">
                  <input v-model="recordingOptions.recordKeyboard" type="checkbox">
                  <span class="mini-switch-track" aria-hidden="true" />
                </span>
              </label>

              <div v-if="recordingOptions.recordKeyboard" class="sub-radios">
                <label>
                  <input
                    type="radio"
                    name="keyboard-record-mode"
                    :checked="recordingOptions.recordModifierKeysOnly && !recordingOptions.recordAllKeys"
                    @change="recordingOptions.recordModifierKeysOnly = true; recordingOptions.recordAllKeys = false"
                  >
                  <span>{{ t('rec.shortcutsOnly') }}</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="keyboard-record-mode"
                    :checked="recordingOptions.recordAllKeys && !recordingOptions.recordModifierKeysOnly"
                    @change="recordingOptions.recordAllKeys = true; recordingOptions.recordModifierKeysOnly = false"
                  >
                  <span>{{ t('rec.allKeys') }}</span>
                </label>
              </div>

              <label v-if="!recordingOptions.recordMouse" class="kv-row kv-switch-row">
                <span class="kv-label">{{ t('rec.bakeCursor') }}</span>
                <span class="mini-switch">
                  <input v-model="recordingOptions.showCursor" type="checkbox">
                  <span class="mini-switch-track" aria-hidden="true" />
                </span>
              </label>
            </fieldset>
          </details>

          <!-- 分组 2：录制偏好（默认折叠） -->
          <details
            class="param-group"
            :open="prefsGroupOpen"
            @toggle="prefsGroupOpen = ($event.target as HTMLDetailsElement).open"
          >
            <summary class="param-group-summary">
              <span class="group-title">
                <ChevronRightIcon :size="14" class="group-chevron" aria-hidden="true" />
                <span>{{ t('rec.groupPreferences') }}</span>
              </span>
              <span class="group-summary-value">
                <span>{{ prefsSummary }}</span>
              </span>
            </summary>

            <fieldset class="param-group-body" :disabled="busyState">
              <div class="kv-row">
                <label class="kv-label" for="rec-countdown">{{ t('rec.countdown') }}</label>
                <select id="rec-countdown" v-model.number="countdownSeconds" class="kv-select">
                  <option :value="0">{{ t('rec.countdownOff') }}</option>
                  <option v-for="count in [3, 5, 10]" :key="count" :value="count">{{ t('rec.countdownSeconds', { count }) }}</option>
                </select>
              </div>

              <div class="kv-row">
                <label class="kv-label" for="after-recording">{{ t('rec.after') }}</label>
                <select id="after-recording" v-model="afterRecording" class="kv-select">
                  <option value="stay">{{ t('rec.afterStay') }}</option>
                  <option value="editor">{{ t('rec.afterEditor') }}</option>
                  <option value="folder">{{ t('rec.afterFolder') }}</option>
                </select>
              </div>

              <div class="kv-row">
                <label class="kv-label" for="default-3d-preset">{{ t('rec.default3dPreset') }}</label>
                <select id="default-3d-preset" v-model="default3dPreset" class="kv-select">
                  <option v-for="choice in preset3dChoices" :key="choice.value" :value="choice.value">{{ t(choice.label) }}</option>
                </select>
              </div>

              <div class="kv-row">
                <span class="kv-label">{{ t('rec.saveLocation') }}</span>
                <div class="kv-inline-group">
                  <button type="button" class="kv-value-btn" :title="resolvedOutputFolder || outputFolder" @click="selectOutputFolder">
                    <span>{{ shortFolderName }}</span>
                    <span class="kv-arrow" aria-hidden="true">›</span>
                  </button>
                  <button type="button" class="ghost-icon-btn small" :title="t('rec.openOutputFolder')" @click="openOutputFolder">
                    <FolderIcon :size="13" />
                  </button>
                </div>
              </div>

              <label class="kv-row kv-switch-row">
                <span class="kv-label">{{ t('rec.hideMain') }}</span>
                <span class="mini-switch">
                  <input v-model="hideMainWhileRecording" type="checkbox">
                  <span class="mini-switch-track" aria-hidden="true" />
                </span>
              </label>
            </fieldset>
          </details>
        </div>

          <!-- 直播模式展开“同步录屏”后提供的次级同步录屏入口 -->
          <button
            v-if="isLiveMode && !isRecording && !isPaused && !isStarting"
            type="button"
            class="action-btn sync-record-btn"
            :disabled="busyState"
            @click="handleStartRecording"
          >
            <span class="record-dot" aria-hidden="true"></span>
            <span>{{ t('live.recordTogether') }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- 底部固定主动作区：录屏模式为“开始录制”，直播模式为“开启直播显示” -->
    <div class="cta-dock">
      <div class="cta-dock-inner">
        <!-- 正在录制或倒计时：任何模式下均优先展示停止与暂停控制 -->
        <div v-if="isRecording || isPaused || isStarting" class="recording-state-btns">
          <span v-if="countdown > 0" class="countdown-number" aria-hidden="true">{{ countdown }}</span>
          <span role="status" class="capture-phase" :class="{ counting: countdown > 0 }">
            {{
              countdown > 0
                ? t('rec.countdownState')
                : isStopping
                  ? t('rec.savingState')
                  : isStarting
                    ? t('rec.startingState')
                    : isSwitchingPause
                      ? t(isPaused ? 'rec.resuming' : 'rec.pausing')
                      : (isPaused ? t('rec.pausedState') : t('rec.inProgress')) + (isRecording ? ' · ' + formatElapsed(elapsedSeconds) : '')
            }}
          </span>

          <div class="live-btn-row">
            <button v-if="isRecording && !isStarting" type="button" class="action-btn pause-btn" :disabled="isStopping || isSwitchingPause" :title="activeHotkeyLabel('pause') || undefined" @click="handleTogglePause">
              <component :is="isPaused ? PlayIcon : PauseIcon" :size="15" />
              <span>{{ isPaused ? t('rec.resume') : t('rec.pause') }}</span>
            </button>
            <button type="button" class="action-btn stop-btn" :disabled="isStopping || isSwitchingPause" :title="activeHotkeyLabel('toggle') || undefined" @click="handleStopRecording">
              <StopIcon :size="15" />
              <span>{{ countdown > 0 ? t('rec.countdownCancel') : isStopping ? t('rec.savingState') : isStarting ? t('rec.cancelStarting') : t('rec.stopAndSave') }}</span>
            </button>
          </div>
        </div>

        <!-- 直播模式主按钮：只直播不录屏 -->
        <template v-else-if="isLiveMode">
          <button
            v-if="!liveActive"
            type="button"
            class="action-btn live-start-btn"
            :disabled="liveBusy"
            @click="handleStartLiveHud"
          >
            <RadioIcon :size="15" />
            <span>{{ t('live.startHud') }}</span>
          </button>
          <div v-else class="live-btn-row">
            <button type="button" class="action-btn pause-btn" :disabled="liveBusy" @click="toggleLiveModePause">
              <component :is="livePaused ? PlayIcon : PauseIcon" :size="15" />
              <span>{{ livePaused ? t('rec.resume') : t('rec.pause') }}</span>
            </button>
            <button type="button" class="action-btn stop-btn" :disabled="liveBusy" @click="stopLiveModeSession">
              <StopIcon :size="15" />
              <span>{{ t('live.stopHud') }}</span>
            </button>
          </div>
        </template>

        <!-- 录屏模式主按钮；上方一行说清楚按下去会录到什么 -->
        <template v-else>
          <p class="capture-summary" :title="captureSummary">{{ captureSummary }}</p>
          <button type="button" class="action-btn start-btn" :disabled="busyState" @click="handleStartRecording">
            <span class="record-dot" aria-hidden="true"></span>
            <span>{{ t('rec.start') }}</span>
            <kbd v-if="activeHotkeyLabel('toggle')" class="hotkey-chip" aria-hidden="true">{{ activeHotkeyLabel('toggle') }}</kbd>
          </button>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { showToast } from '@/shared/toast'
import { t } from '@/shared/i18n'
import { formatElapsed } from '@/shared/format'
import { storedCountdownSeconds, useCountdown } from '@/shared/countdown'
import { useMicMeter } from '@/shared/micMeter'
import { AFTER_RECORDING_KEY, DEFAULT_3D_PRESET_KEY, HIDE_MAIN_KEY, storedAfterRecording, storedDefault3DPreset, storedHideMain, type Default3DPreset } from '@/shared/recordingWorkflow'
import { useWorkMode } from '@/shared/workMode'
import { activeHotkeyLabel, hotkeyStartPending } from '@/shared/recordingHotkeys'
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import * as ipc from '@/shared/ipc'
import {
  AppWindow as AppWindowIcon,
  Camera as CameraIcon,
  Check as CheckIcon,
  ChevronDown as ChevronDownIcon,
  ChevronRight as ChevronRightIcon,
  Clapperboard as ClapperboardIcon,
  Keyboard as KeyboardIcon,
  Mic as MicIcon,
  MousePointerClick as MousePointerClickIcon,
  Radio as RadioIcon,
  Square as StopIcon,
  RefreshCw as ArrowPathIcon,
  Scan as ViewfinderCircleIcon,
  Pause as PauseIcon,
  Play as PlayIcon,
  Folder as FolderIcon,
  Monitor as ComputerDesktopIcon,
  Volume2 as SpeakerWaveIcon,
  Plus as PlusIcon,
} from '@lucide/vue'
import { open } from '@tauri-apps/plugin-dialog'

withDefaults(defineProps<{ activeAppName?: string }>(), { activeAppName: '' })

const {
  workMode,
  isLiveMode,
  liveActive,
  livePaused,
  liveBusy,
  liveShortcutsOn,
  liveMouseOn,
  setWorkMode,
  startLiveModeSession,
  stopLiveModeSession,
  toggleLiveModePause,
  toggleLiveShortcutsHud,
  toggleLiveMouseHud,
} = useWorkMode()

async function handleStartLiveHud() {
  try {
    await startLiveModeSession()
  } catch (error) {
    showToast(t('keys.startFailed', { error: String(error) }))
  }
}

const recordingMode = ref<'fullscreen' | 'region' | 'window'>('fullscreen')
const selectedWindowId = ref('')
const windows = ref<ipc.WindowInfo[]>([])
const windowDropdownOpen = ref(false)
const windowTriggerEl = ref<HTMLButtonElement | null>(null)
const windowDropdownStyle = ref<Record<string, string>>({})
const selectedWindow = computed(() => windows.value.find(w => w.id === selectedWindowId.value) ?? null)

const iconDataUrl = (icon: string) => (icon.startsWith('data:') ? icon : `data:image/png;base64,${icon}`)
const formatWindowProcess = (win: ipc.WindowInfo) => {
  const raw = (win.process_name || '').replace(/\.exe$/i, '').trim()
  if (!raw || raw.toLowerCase() === win.title.trim().toLowerCase()) return ''
  return raw
}
const positionWindowDropdown = () => {
  const rect = windowTriggerEl.value?.getBoundingClientRect()
  if (!rect) return
  const gap = 6
  const margin = 10
  const spaceBelow = window.innerHeight - rect.bottom - margin
  const spaceAbove = rect.top - margin
  const openUp = spaceBelow < 150 && spaceAbove > spaceBelow
  const maxHeight = Math.max(120, Math.min(260, (openUp ? spaceAbove : spaceBelow) - gap))
  windowDropdownStyle.value = openUp
    ? {
        left: `${Math.round(rect.left)}px`,
        bottom: `${Math.round(window.innerHeight - rect.top + gap)}px`,
        width: `${Math.round(rect.width)}px`,
        maxHeight: `${Math.round(maxHeight)}px`,
      }
    : {
        left: `${Math.round(rect.left)}px`,
        top: `${Math.round(rect.bottom + gap)}px`,
        width: `${Math.round(rect.width)}px`,
        maxHeight: `${Math.round(maxHeight)}px`,
      }
}
const closeWindowDropdown = () => { windowDropdownOpen.value = false }
const toggleWindowDropdown = async () => {
  if (busyState.value) return
  if (windowDropdownOpen.value) {
    windowDropdownOpen.value = false
    return
  }
  if (!windows.value.length) await refreshWindows()
  positionWindowDropdown()
  windowDropdownOpen.value = true
}
const selectWindow = (id: string) => {
  selectedWindowId.value = id
  windowDropdownOpen.value = false
}
const onWindowDropdownKeydown = (e: KeyboardEvent) => {
  if (windowDropdownOpen.value && e.key === 'Escape') {
    e.preventDefault()
    windowDropdownOpen.value = false
  }
}
const refreshWindows = async () => {
  try { windows.value = (await ipc.getWindows()).filter(w => !w.is_minimized && w.is_visible) }
  catch (error) { showToast(t('rec.readWindowsFailed', { error: String(error) })) }
}

const selectedScreenId = ref<number | null>(null)
const screens = ref<Array<{ id: number; name: string; x: number; y: number; width: number; height: number; is_primary: boolean }>>([])
const isStarting = ref(false)
const isStopping = ref(false)
const isRecording = ref(false)
const isPaused = ref(false)
const busyState = computed(() => isRecording.value || isStarting.value || isStopping.value)

// 摄像头画中画：关闭时不展示多余形状与大小控件，开启后展示
type CameraShape = 'circle' | 'rounded' | 'square'
type CameraMode = 'off' | CameraShape
const lastCameraShape = ref<CameraShape>((localStorage.getItem('camera_last_shape') as CameraShape) || 'circle')
const cameraShapeChoices: { value: CameraShape; label: string }[] = [
  { value: 'circle', label: 'rec.cameraCircle' },
  { value: 'rounded', label: 'rec.cameraRounded' },
  { value: 'square', label: 'rec.cameraSquare' },
]
const cameraSizeChoices = [
  { value: 160, label: 'rec.cameraSmall' },
  { value: 240, label: 'rec.cameraMedium' },
  { value: 320, label: 'rec.cameraLarge' },
]
const cameraMode = ref<CameraMode>('off')
const storedCameraSize = Number(localStorage.getItem('camera_size'))
const cameraSize = ref(storedCameraSize >= ipc.CAMERA_MIN_SIZE && storedCameraSize <= ipc.CAMERA_MAX_SIZE ? Math.round(storedCameraSize) : 240)

function toggleCameraQuick() {
  cameraMode.value = cameraMode.value === 'off' ? lastCameraShape.value : 'off'
}
function setCameraShape(shape: CameraShape) {
  lastCameraShape.value = shape
  localStorage.setItem('camera_last_shape', shape)
  cameraMode.value = shape
}

let unlistenCameraMenu: (() => void) | null = null
onMounted(async () => {
  unlistenCameraMenu = await ipc.onCameraMenu(({ action, value }) => {
    if (action === 'close') cameraMode.value = 'off'
    else if (action === 'shape' && (value === 'circle' || value === 'rounded' || value === 'square')) setCameraShape(value)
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

const elapsedSeconds = ref(0)
const countdownSeconds = ref(storedCountdownSeconds())
watch(countdownSeconds, value => localStorage.setItem('recording_countdown', String(value)))

const hideMainWhileRecording = ref(storedHideMain())
watch(hideMainWhileRecording, value => localStorage.setItem(HIDE_MAIN_KEY, value ? '1' : '0'))

const afterRecording = ref(storedAfterRecording())
watch(afterRecording, value => localStorage.setItem(AFTER_RECORDING_KEY, value))

const default3dPreset = ref<Default3DPreset>(storedDefault3DPreset())
watch(default3dPreset, value => localStorage.setItem(DEFAULT_3D_PRESET_KEY, value))
const preset3dChoices: { value: Default3DPreset; label: string }[] = [
  { value: 'off', label: 'editor.scene3dPresetOff' },
  { value: 'cinema', label: 'editor.scene3dPresetCinema' },
  { value: 'orbit', label: 'editor.scene3dPresetOrbit' },
  { value: 'intro', label: 'editor.scene3dPresetIntro' },
  { value: 'left', label: 'editor.scene3dPresetLeft' },
  { value: 'right', label: 'editor.scene3dPresetRight' },
]

const { remaining: countdown, run: runCountdown, cancel: cancelCountdown } = useCountdown()
const isSelectingRegion = ref(false)
const selectedRegion = ref<{ x: number; y: number; width: number; height: number } | null>(null)

const screenSelectValue = computed(() => selectedScreenId.value === null ? 'all' : String(selectedScreenId.value))
function onScreenSelectChange(e: Event) {
  const val = (e.target as HTMLSelectElement).value
  if (val === 'all') {
    selectedScreenId.value = null
    localStorage.setItem('recording_screen_choice', 'all')
  } else {
    const id = Number(val)
    selectedScreenId.value = Number.isFinite(id) ? id : null
    localStorage.setItem('recording_screen_choice', String(id))
  }
}

const updateRegionSelectorRect = async (rect: { x: number; y: number; width: number; height: number }) => {
  try {
    localStorage.setItem('region_selector_rect', JSON.stringify(rect))
    await ipc.setRegionSelectorRect(rect)
  } catch (error) {
    console.error('Failed to update region selector rect:', error)
  }
}

const syncFullscreenRect = async (newScreenId: number | null = selectedScreenId.value) => {
  localStorage.setItem('recording_screen_id', JSON.stringify(newScreenId))
  if (recordingMode.value !== 'fullscreen') return
  if (newScreenId === null) {
    if (screens.value.length > 0) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      screens.value.forEach(s => {
        minX = Math.min(minX, s.x)
        minY = Math.min(minY, s.y)
        maxX = Math.max(maxX, s.x + (s.width || 0))
        maxY = Math.max(maxY, s.y + (s.height || 0))
      })
      await updateRegionSelectorRect({ x: minX, y: minY, width: maxX - minX, height: maxY - minY })
    }
  } else {
    const screen = screens.value.find(s => s.id === newScreenId)
    if (screen) await updateRegionSelectorRect({ x: screen.x, y: screen.y, width: screen.width, height: screen.height })
  }
}
watch(selectedScreenId, syncFullscreenRect)

const outputFolder = ref('recordings')
const resolvedOutputFolder = ref('')
watch(outputFolder, async folder => {
  try { resolvedOutputFolder.value = (await ipc.resolveOutputFolder(folder || 'recordings')) || '' } catch { resolvedOutputFolder.value = '' }
}, { immediate: true })

const shortFolderName = computed(() => {
  const raw = (resolvedOutputFolder.value || outputFolder.value || 'recordings').replace(/\\/g, '/')
  const parts = raw.split('/').filter(Boolean)
  return parts[parts.length - 1] || raw
})

const emit = defineEmits<{
  'drawer-change': [open: boolean]
  'card-height': [height: number]
  'open-live-settings': []
}>()

const panelShellEl = ref<HTMLElement | null>(null)
let cardResizeObserver: ResizeObserver | null = null
onMounted(() => {
  if (typeof ResizeObserver !== 'undefined') {
    cardResizeObserver = new ResizeObserver(entries => {
      const h = entries[0]?.borderBoxSize?.[0]?.blockSize ?? panelShellEl.value?.offsetHeight ?? 0
      // 模式栏 44 + 底部开始录制停靠区 70 + 中间内容区
      if (h > 0) emit('card-height', Math.ceil(h + 114))
    })
    if (panelShellEl.value) cardResizeObserver.observe(panelShellEl.value)
  }
})
onUnmounted(() => {
  cardResizeObserver?.disconnect()
  cardResizeObserver = null
})

// 不重要参数默认全部折叠分组，保持主界面极简
const qualityGroupOpen = ref(false)
const prefsGroupOpen = ref(false)
const syncRecordGroupOpen = ref(false)
const syncRecordExpanded = computed(() => syncRecordGroupOpen.value || isRecording.value || isPaused.value || isStarting.value)
const showCaptureControls = computed(() => !isLiveMode.value || syncRecordExpanded.value)
const anyGroupOpen = computed(() => qualityGroupOpen.value || prefsGroupOpen.value || (isLiveMode.value && syncRecordExpanded.value))
watch(anyGroupOpen, open => emit('drawer-change', open), { immediate: true })

const prefsSummary = computed(() => {
  const cd = countdownSeconds.value > 0
    ? t('rec.countdownSeconds', { count: countdownSeconds.value })
    : t('rec.countdownOff')
  return `${cd} · ${shortFolderName.value}`
})

// 默认采用“流畅推荐”参数（1080p 上限 + 30 FPS + 平衡画质 + 自动硬件加速），避免高分屏软编卡顿
const recordingOptions = ref({
  quality: 'medium' as 'highest' | 'high' | 'medium' | 'low' | 'lowest',
  encoder: 'libx264',
  framerate: '30',
  resolution: '1080p' as 'source' | '1080p' | '1440p' | '2160p',
  audio: 'system' as 'none' | 'system' | 'microphone' | 'both',
  bitrate: 'low' as 'high' | 'medium' | 'low',
  format: 'mp4',
  showCursor: false,
  recordMouse: true,
  recordKeyboard: true,
  recordAllKeys: false,
  recordModifierKeysOnly: true,
})

// 硬件编码探测与自动优先启用（用户未手动锁定软编时，优先使用 GPU 编码降低 CPU 占用）
const hardwareEncoder = ref('')
let hardwareDetected = false
const encoderManuallyChosen = ref(localStorage.getItem('recording_encoder_manual') === '1')
const usingHardwareEncoder = computed(() => Boolean(hardwareEncoder.value && recordingOptions.value.encoder === hardwareEncoder.value))

function syncBestEncoder() {
  if (!hardwareDetected) return
  if (hardwareEncoder.value && !encoderManuallyChosen.value) {
    recordingOptions.value.encoder = hardwareEncoder.value
    return
  }
  if (recordingOptions.value.encoder !== 'libx264' && recordingOptions.value.encoder !== hardwareEncoder.value) {
    recordingOptions.value.encoder = hardwareEncoder.value || 'libx264'
  }
}

function onManualEncoderChange(e: Event) {
  const val = (e.target as HTMLSelectElement).value
  encoderManuallyChosen.value = true
  localStorage.setItem('recording_encoder_manual', '1')
  recordingOptions.value.encoder = val
}

const detectHardwareEncoder = async () => {
  hardwareEncoder.value = await ipc.detectHardwareEncoder().catch(() => '')
  hardwareDetected = true
  syncBestEncoder()
}

// 三档一键性能与画质预设
type PerfProfileId = 'smooth' | 'hd' | 'native'
const perfProfiles: Array<{ id: PerfProfileId; title: string; spec: string; desc: string }> = [
  { id: 'smooth', title: 'rec.profileSmooth', spec: 'rec.profileSmoothSpec', desc: 'rec.profileSmoothDesc' },
  { id: 'hd', title: 'rec.profileHd', spec: 'rec.profileHdSpec', desc: 'rec.profileHdDesc' },
  { id: 'native', title: 'rec.profileNative', spec: 'rec.profileNativeSpec', desc: 'rec.profileNativeDesc' },
]

const activePerfProfile = computed<PerfProfileId | 'custom'>(() => {
  const o = recordingOptions.value
  const fps = String(o.framerate)
  if (o.resolution === '1080p' && fps === '30' && o.quality === 'medium') return 'smooth'
  if (o.resolution === '1440p' && fps === '60' && o.quality === 'high') return 'hd'
  if (o.resolution === 'source' && fps === '60' && o.quality === 'highest') return 'native'
  return 'custom'
})

function applyPerfProfile(id: PerfProfileId) {
  encoderManuallyChosen.value = false
  localStorage.removeItem('recording_encoder_manual')
  const bestEncoder = hardwareEncoder.value || 'libx264'
  if (id === 'smooth') {
    Object.assign(recordingOptions.value, { resolution: '1080p', framerate: '30', quality: 'medium', bitrate: 'low', encoder: bestEncoder })
  } else if (id === 'hd') {
    Object.assign(recordingOptions.value, { resolution: '1440p', framerate: '60', quality: 'high', bitrate: 'medium', encoder: bestEncoder })
  } else {
    Object.assign(recordingOptions.value, { resolution: 'source', framerate: '60', quality: 'highest', bitrate: 'high', encoder: bestEncoder })
  }
}

const settingsSummary = computed(() => {
  const o = recordingOptions.value
  const profileLabel = activePerfProfile.value === 'smooth'
    ? t('rec.profileSmooth')
    : activePerfProfile.value === 'hd'
      ? t('rec.profileHd')
      : activePerfProfile.value === 'native'
        ? t('rec.profileNative')
        : ({ source: t('rec.resolutionSource'), '1080p': '1080p', '1440p': '2K', '2160p': '4K' }[o.resolution] || o.resolution)
  return `${profileLabel} · ${o.framerate} FPS`
})

// 独立切换系统声音与麦克风（自动组合成 none / system / microphone / both）
const audioSupport = ref<{ system: boolean; microphone: boolean; microphoneMissing?: boolean }>({ system: true, microphone: true })
const micDisabledReason = computed(() => audioSupport.value.microphoneMissing ? 'rec.noMicrophone' : 'rec.audioUnsupported')
const systemAudioOn = computed(() => recordingOptions.value.audio === 'system' || recordingOptions.value.audio === 'both')
const micAudioOn = computed(() => recordingOptions.value.audio === 'microphone' || recordingOptions.value.audio === 'both')
const captureSummary = computed(() => {
  const size = (box: { width: number; height: number }) => `${box.width}×${box.height}`
  let target: string
  if (recordingMode.value === 'window') target = `${t('rec.window')} ${selectedWindow.value?.title ?? t('rec.summaryUnset')}`
  else if (recordingMode.value === 'region') target = `${t('rec.region')} ${selectedRegion.value ? size(selectedRegion.value) : t('rec.summaryUnset')}`
  else {
    const screen = screens.value.find(item => item.id === selectedScreenId.value)
    target = screen ? `${t('rec.fullscreen')} ${size(screen)}` : t('rec.allScreens')
  }
  const sources = [systemAudioOn.value && t('rec.audioSystem'), micAudioOn.value && t('rec.audioMicrophone'), cameraMode.value !== 'off' && t('rec.camera')].filter(Boolean)
  return [target, ...(sources.length ? sources : [t('rec.summaryPictureOnly')])].join(' · ')
})

function setAudioFlags(sys: boolean, mic: boolean) {
  const s = sys && audioSupport.value.system
  const m = mic && audioSupport.value.microphone
  recordingOptions.value.audio = s && m ? 'both' : s ? 'system' : m ? 'microphone' : 'none'
}
function toggleSystemAudio() { setAudioFlags(!systemAudioOn.value, micAudioOn.value) }
function toggleMicAudio() { setAudioFlags(systemAudioOn.value, !micAudioOn.value) }

const applyAudioSupport = async () => {
  try {
    const status = await ipc.getSetupStatus()
    audioSupport.value = status.audio
  } catch { return }
  syncBestEncoder()
  setAudioFlags(systemAudioOn.value, micAudioOn.value)
}

const micMeter = useMicMeter()
const usesMicrophone = computed(() => micAudioOn.value)
const micTestErrorKey = computed(() => ({ denied: 'rec.micTestDenied', missing: 'rec.micTestMissing', failed: 'rec.micTestFailed', '': 'rec.micTestFailed' })[micMeter.error.value])
watch(() => [usesMicrophone.value, isRecording.value, isStarting.value], ([uses, recording, starting]) => { if (!uses || recording || starting) micMeter.stop() })

watch(() => recordingOptions.value.recordMouse, enabled => {
  if (enabled && recordingOptions.value.showCursor) recordingOptions.value.showCursor = false
})
watch(recordingOptions, newOptions => {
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
    if (!isNaN(val) && val >= 1 && val <= 60) recordingOptions.value.framerate = String(val)
    else showToast(t('rec.framerateInvalid'))
  }
}

const selectOutputFolder = async () => {
  try {
    const selected = await open({ directory: true, multiple: false, title: t('rec.chooseFolder') })
    if (selected && typeof selected === 'string') {
      outputFolder.value = selected
      localStorage.setItem('recording_output_folder', selected)
    }
  } catch (error) {
    console.error('Failed to select folder:', error)
  }
}

const openOutputFolder = async () => {
  try { await ipc.openFolder(outputFolder.value || 'recordings') }
  catch (error) { console.error('Failed to open folder:', error) }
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
      is_primary: screen.is_primary,
    }))
    // 默认优先选中主屏幕，避免多屏拼接成超大虚拟桌面导致录制掉帧
    const choice = localStorage.getItem('recording_screen_choice')
    if (choice === 'all') {
      selectedScreenId.value = null
    } else if (choice && screens.value.some(s => s.id === Number(choice))) {
      selectedScreenId.value = Number(choice)
    } else if (screens.value.length > 0) {
      const primary = screens.value.find(s => s.is_primary) ?? screens.value[0]
      selectedScreenId.value = primary.id
    }
  } catch (error) {
    console.error('Failed to get screens:', error)
  }
}

/** 计算当前采集目标像素尺寸，用于防止小区域被 1080p/1440p 档位反向放大消耗算力 */
function effectiveResolutionParam(): 'source' | '1080p' | '1440p' | '2160p' {
  const wanted = recordingOptions.value.resolution
  if (wanted === 'source') return 'source'
  const caps: Record<'1080p' | '1440p' | '2160p', [number, number]> = {
    '1080p': [1920, 1080],
    '1440p': [2560, 1440],
    '2160p': [3840, 2160],
  }
  const [capW, capH] = caps[wanted]
  let targetW = 0, targetH = 0
  if (recordingMode.value === 'region' && selectedRegion.value) {
    targetW = selectedRegion.value.width
    targetH = selectedRegion.value.height
  } else if (recordingMode.value === 'window' && selectedWindowId.value) {
    const win = windows.value.find(w => w.id === selectedWindowId.value)
    if (win) { targetW = win.rect.width; targetH = win.rect.height }
  } else if (recordingMode.value === 'fullscreen') {
    if (selectedScreenId.value !== null) {
      const s = screens.value.find(item => item.id === selectedScreenId.value)
      if (s) { targetW = s.width; targetH = s.height }
    }
  }
  if (targetW > 0 && targetH > 0) {
    const maxLong = Math.max(capW, capH), maxShort = Math.min(capW, capH)
    if (Math.max(targetW, targetH) <= maxLong && Math.min(targetW, targetH) <= maxShort) {
      return 'source'
    }
  }
  return wanted
}

const handleStartRecording = async () => {
  if (isStarting.value || isStopping.value) return
  isStarting.value = true
  try {
    const status = await ipc.getRecordingStatus()
    isRecording.value = status.recording
    isPaused.value = status.recording && status.paused
    if (status.recording) return
    // 直播模式下点击“直播同步录屏”时，若尚未开启桌面实时键鼠浮窗，则自动一并开启；
    // 录屏模式下若残留了直播浮窗，则先收起确保后期原片干净无重叠。
    if (isLiveMode.value && !liveActive.value) {
      await startLiveModeSession().catch(() => {})
    } else if (!isLiveMode.value && liveActive.value) {
      await stopLiveModeSession().catch(() => {})
    }
    const ready = recordingMode.value === 'window' ? !!selectedWindowId.value : recordingMode.value !== 'region' || !!selectedRegion.value
    if (ready && !(await runCountdown(countdownSeconds.value))) return 'cancelled'
    await startRecording()
  } catch (error) { showToast(t('rec.startFailed', { error: String(error) })) }
  finally { isStarting.value = false; await syncRecordingStatus() }
}

const startRecording = async () => {
  try {
    if (recordingMode.value === 'window' && !selectedWindowId.value) {
      showToast(t('rec.windowRequired'))
      return
    }
    if (recordingMode.value === 'region' && !selectedRegion.value) {
      showToast(t('rec.regionRequired'))
      return
    }

    const timestamp = Date.now()
    const folder = outputFolder.value || 'recordings'
    const outputPath = `${folder}/recording_${timestamp}.mp4`

    if (recordingMode.value === 'region' || isSelectingRegion.value) {
      try { await ipc.closeRegionSelector() } catch (error) { console.error('Failed to close region selector:', error) }
      isSelectingRegion.value = false
    }

    const finalMode = recordingMode.value
    const bakeCursor = !recordingOptions.value.recordMouse && Boolean(recordingOptions.value.showCursor)
    stoppedWithOutput = false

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
      show_cursor: bakeCursor,
      quality: recordingOptions.value.quality || 'medium',
      screen_id: finalMode === 'fullscreen' ? (selectedScreenId.value ?? undefined) : undefined,
      record_mouse: recordingOptions.value.recordMouse || false,
      record_keyboard: recordingOptions.value.recordKeyboard || false,
      record_all_keys: recordingOptions.value.recordAllKeys || false,
      record_modifier_keys_only: recordingOptions.value.recordModifierKeysOnly || false,
      framerate: String(recordingOptions.value.framerate || '30'),
      encoder: recordingOptions.value.encoder || hardwareEncoder.value || 'libx264',
      bitrate: recordingOptions.value.bitrate || 'low',
      audio: recordingOptions.value.audio || 'none',
      resolution: effectiveResolutionParam(),
    })

    isRecording.value = true
    isPaused.value = false
  } catch (error: any) {
    console.error('Failed to start recording:', error)
    const errorMessage = error?.toString() || error?.message || t('rec.unknownError')
    showToast(t('rec.launchFailed', { error: errorMessage }))
    isSelectingRegion.value = false
    isRecording.value = false
  }
}

const isSwitchingPause = ref(false)
// 全局快捷键开始录制：主窗口可能藏着，也可能刚从别的页面切过来，所以等界面就绪后再开始。
const panelReady = ref(false)
const startFromHotkey = async () => {
  // 区域模式下选区窗口要过一会儿才报告选区
  for (let i = 0; i < 20 && recordingMode.value === 'region' && !selectedRegion.value; i++) await new Promise(resolve => setTimeout(resolve, 100))
  if (isUnmounted || busyState.value) return
  const outcome = await handleStartRecording()
  // 没录起来（比如还没选窗口）时原因显示在主窗口里，要让用户看得到
  if (outcome !== 'cancelled' && !isRecording.value && !isUnmounted) await ipc.setMainWindowVisible(true).catch(() => {})
}
watch([hotkeyStartPending, panelReady], ([pending, ready]) => {
  if (!ready || !pending) return
  hotkeyStartPending.value = false
  void startFromHotkey()
})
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
  if (cancelCountdown()) return
  if (isStopping.value) return
  isStopping.value = true
  try {
    await ipc.stopRecording()
    isRecording.value = false
    isPaused.value = false
    selectedRegion.value = null
    // 若录制正常产出了新视频，主窗口将自动跳转至视频库并选中该视频，不再弹回桌面选区框
    if (!isUnmounted && !stoppedWithOutput && (recordingMode.value === 'fullscreen' || recordingMode.value === 'region')) {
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
  } finally { isStopping.value = false; isStarting.value = false; if (!isUnmounted) await syncRecordingStatus() }
}

let statusPoll: ReturnType<typeof setInterval> | null = null
let statusQueryPending = false
const syncRecordingStatus = async () => {
  if (statusQueryPending) return
  statusQueryPending = true
  try {
    const status = await ipc.getRecordingStatus()
    if (status.busy) return
    isRecording.value = status.recording
    isPaused.value = status.recording && status.paused
  } catch (error) { console.error('同步录制状态失败:', error) }
  finally { statusQueryPending = false }
}

let isUnmounted = false
let stoppedWithOutput = false
let unlistenSelected: (() => void) | null = null
let unlistenCancelled: (() => void) | null = null
let unlistenRecordingState: (() => void) | null = null
let unlistenRecordingStopped: (() => void) | null = null
let unlistenElapsed: (() => void) | null = null
let unlistenNotice: (() => void) | null = null
let unlistenHotkey: (() => void) | null = null

onUnmounted(() => {
  isUnmounted = true
  window.removeEventListener('focus', applyAudioSupport)
  window.removeEventListener('keydown', onWindowDropdownKeydown)
  window.removeEventListener('resize', closeWindowDropdown)
  if (statusPoll) clearInterval(statusPoll)
  unlistenSelected?.()
  unlistenCancelled?.()
  unlistenRecordingState?.()
  unlistenRecordingStopped?.()
  unlistenElapsed?.()
  unlistenNotice?.()
  unlistenHotkey?.()
  micMeter.stop()
  cancelCountdown()
  if (isSelectingRegion.value) {
    ipc.closeRegionSelector().catch(err => console.error('Failed to close region selector on unmount:', err))
    isSelectingRegion.value = false
  }
})

onMounted(async () => {
  localStorage.setItem('region_selector_mode', recordingMode.value)
  await syncRecordingStatus()
  statusPoll = setInterval(syncRecordingStatus, 2000)

  const savedFolder = localStorage.getItem('recording_output_folder')
  if (savedFolder) outputFolder.value = savedFolder

  // 一次性迁移旧版过重的默认录屏参数（source + high），升级到更流畅的 1080p 平衡档
  const migratedPerf = localStorage.getItem('recording_perf_v2_migrated') === '1'
  if (!migratedPerf) {
    localStorage.setItem('recording_perf_v2_migrated', '1')
    const wasOldHeavyDefault =
      (!localStorage.getItem('recording_resolution') || localStorage.getItem('recording_resolution') === 'source') &&
      (!localStorage.getItem('recording_quality') || localStorage.getItem('recording_quality') === 'high') &&
      (!localStorage.getItem('recording_framerate') || localStorage.getItem('recording_framerate') === '30')
    if (wasOldHeavyDefault) {
      localStorage.setItem('recording_resolution', '1080p')
      localStorage.setItem('recording_quality', 'medium')
      localStorage.setItem('recording_bitrate', 'low')
    }
  }

  const savedQuality = localStorage.getItem('recording_quality')
  if (savedQuality && ['highest', 'high', 'medium', 'low', 'lowest'].includes(savedQuality)) {
    recordingOptions.value.quality = savedQuality as any
  }
  const savedResolution = localStorage.getItem('recording_resolution')
  if (savedResolution && ['source', '1080p', '1440p', '2160p'].includes(savedResolution)) {
    recordingOptions.value.resolution = savedResolution as any
  }
  const savedFramerate = localStorage.getItem('recording_framerate')
  if (savedFramerate) {
    recordingOptions.value.framerate = String(Math.max(1, Math.min(60, Number(savedFramerate) || 30)))
  }
  const savedEncoder = localStorage.getItem('recording_encoder')
  if (savedEncoder && encoderManuallyChosen.value) {
    recordingOptions.value.encoder = savedEncoder
  }
  const savedBitrate = localStorage.getItem('recording_bitrate')
  if (savedBitrate && ['high', 'medium', 'low'].includes(savedBitrate)) {
    recordingOptions.value.bitrate = savedBitrate as any
  }
  const savedAudio = localStorage.getItem('recording_audio')
  if (savedAudio && ['none', 'system', 'microphone', 'both'].includes(savedAudio)) {
    recordingOptions.value.audio = savedAudio as any
  }
  const savedShowCursor = localStorage.getItem('recording_show_cursor')
  if (savedShowCursor !== null) recordingOptions.value.showCursor = savedShowCursor === 'true'
  const savedRecordMouse = localStorage.getItem('recording_editable_cursor')
  if (savedRecordMouse !== null) recordingOptions.value.recordMouse = savedRecordMouse === 'true'
  const savedRecordKeyboard = localStorage.getItem('recording_record_keyboard')
  if (savedRecordKeyboard !== null) recordingOptions.value.recordKeyboard = savedRecordKeyboard === 'true'
  const savedRecordAllKeys = localStorage.getItem('recording_record_all_keys')
  if (savedRecordAllKeys !== null) recordingOptions.value.recordAllKeys = savedRecordAllKeys === 'true'
  const savedRecordModifierKeysOnly = localStorage.getItem('recording_record_modifier_keys_only')
  if (savedRecordModifierKeysOnly !== null) recordingOptions.value.recordModifierKeysOnly = savedRecordModifierKeysOnly === 'true'

  if (recordingOptions.value.recordMouse && recordingOptions.value.showCursor) {
    recordingOptions.value.showCursor = false
  }
  recordingOptions.value.format = 'mp4'

  void detectHardwareEncoder()
  await applyAudioSupport()
  window.addEventListener('focus', applyAudioSupport)
  window.addEventListener('keydown', onWindowDropdownKeydown)
  window.addEventListener('resize', closeWindowDropdown)

  await new Promise(resolve => setTimeout(resolve, 80))
  await refreshScreens()
  await refreshWindows()

  try {
    unlistenSelected = await ipc.onRegionSelected(rect => { selectedRegion.value = rect })
    unlistenCancelled = await ipc.onRegionSelectionCancelled(() => {
      isSelectingRegion.value = false
      selectedRegion.value = null
    })
  } catch (error) {
    console.error('Failed to set up region selection listeners:', error)
  }

  try {
    unlistenElapsed = await ipc.onRecordingElapsed(state => { elapsedSeconds.value = state.recording ? state.seconds : 0 })
    unlistenNotice = await ipc.onRecordingNotice(message => showToast(message))
    unlistenHotkey = await ipc.onRecordingHotkey(action => { if (action === 'cancel') cancelCountdown() })
    unlistenRecordingState = await ipc.onRecordingStateChanged(state => {
      if (!state.recording) elapsedSeconds.value = 0
      isRecording.value = !!state.recording
      isPaused.value = !!state.paused
    })
    unlistenRecordingStopped = await ipc.onRecordingStopped(({ output_path }) => {
      if (output_path) stoppedWithOutput = true
    })
  } catch (error) {
    console.error('Failed to set up recording state listener:', error)
  }

  if (!isRecording.value && showCaptureControls.value && (recordingMode.value === 'fullscreen' || recordingMode.value === 'region')) {
    try {
      await new Promise(resolve => setTimeout(resolve, 500))
      if (isUnmounted || !showCaptureControls.value) return
      localStorage.setItem('region_selector_mode', recordingMode.value)
      await ipc.showRegionSelector()
      await syncFullscreenRect()
      isSelectingRegion.value = true
    } catch (error) {
      console.warn('区域选择器窗口显示失败，将在模式切换时重试:', error)
    } finally { panelReady.value = true }
  }
  panelReady.value = true
})

// 纯直播模式不显示录屏桌面选区框；展开同步录屏或切回录屏模式时按需恢复
watch(showCaptureControls, async visible => {
  if (isRecording.value || isStarting.value) return
  if (!visible) {
    if (isSelectingRegion.value) {
      await ipc.closeRegionSelector().catch(() => {})
      isSelectingRegion.value = false
    }
    return
  }
  if (recordingMode.value === 'fullscreen' || recordingMode.value === 'region') {
    try {
      localStorage.setItem('region_selector_mode', recordingMode.value)
      await ipc.showRegionSelector()
      if (recordingMode.value === 'fullscreen') await syncFullscreenRect()
      isSelectingRegion.value = true
    } catch (error) {
      console.warn('恢复区域选择器失败:', error)
    }
  }
})

watch(recordingMode, async newMode => {
  windowDropdownOpen.value = false
  localStorage.setItem('region_selector_mode', newMode)
  if (!showCaptureControls.value) return
  if (newMode === 'window') {
    await ipc.closeRegionSelector()
    isSelectingRegion.value = false
    await refreshWindows()
    return
  }
  if (newMode === 'region') {
    const primary = screens.value.find(s => s.id === selectedScreenId.value) || screens.value.find(s => s.is_primary) || screens.value[0]
    if (primary) {
      const w = Math.round(primary.width * 0.6)
      const h = Math.round(primary.height * 0.6)
      const x = primary.x + (primary.width - w) / 2
      const y = primary.y + (primary.height - h) / 2
      await updateRegionSelectorRect({ x, y, width: w, height: h })
    }
  } else if (newMode === 'fullscreen') {
    await syncFullscreenRect()
  }

  try {
    await new Promise(resolve => setTimeout(resolve, 80))
    localStorage.setItem('region_selector_mode', newMode)
    await ipc.showRegionSelector()
    isSelectingRegion.value = true
  } catch (error) {
    console.error('Failed to show region selector on mode change:', error)
  }
})
</script>

<style scoped>
/* 极简录屏启动台：顶部模式栏 + 中部宽松核心区（次要参数默认折叠分组）+ 底部固定开始录制 */
.recording-panel,
.recording-panel * {
  box-sizing: border-box;
}

.recording-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
  background: var(--bg-primary);
}

/* 0. 顶部固定模式切换栏（位于内容区最上方，独立于窗口标题栏） */
.mode-header {
  flex-shrink: 0;
  display: flex;
  justify-content: center;
  border-bottom: 1px solid var(--border);
  background: var(--bg-primary);
}

.work-mode-switch {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 32px;
  width: 100%;
  max-width: 448px;
  height: 44px;
  padding: 0 24px;
}

.work-mode-tab {
  position: relative;
  height: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  transition: color 0.14s ease;
}
.work-mode-tab svg {
  display: block;
  flex-shrink: 0;
}
.work-mode-tab span {
  display: inline-flex;
  align-items: center;
  line-height: 1;
}
.work-mode-tab:hover:not(:disabled) {
  color: var(--text-secondary);
}
.work-mode-tab:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.work-mode-tab.active {
  color: var(--text-primary);
  font-weight: 600;
}
.work-mode-tab.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  border-radius: 1px;
  background: var(--accent);
}
.work-mode-tab.active svg {
  color: var(--accent);
}
.work-mode-tab.broadcasting svg {
  color: var(--success);
}
.live-pulse-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--success);
  box-shadow: 0 0 6px rgba(34, 197, 94, 0.7);
}

/* 中间可滚动核心区 */
.recording-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
}

.body-inner {
  display: flex;
  flex-direction: column;
  gap: 18px;
  max-width: 448px;
  width: 100%;
  margin: 0 auto;
  padding: 20px 24px 16px;
}

/* 直播模式：专注“只直播不录屏”的极简控制区 */
.live-hud-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.live-hud-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 28px;
}

.live-hud-status {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1;
  color: var(--text-primary);
}
.live-hud-status span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.live-dot {
  width: 7px;
  height: 7px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--text-tertiary);
}
.live-hud-status.active .live-dot {
  background: var(--success);
  box-shadow: 0 0 6px rgba(34, 197, 94, 0.75);
}
.live-hud-status.paused .live-dot {
  background: var(--accent);
  box-shadow: none;
}

.live-switch-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px 12px;
  border-radius: 10px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
}

.live-switch-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1;
  color: var(--text-primary);
}
.live-switch-label svg {
  display: block;
  flex-shrink: 0;
  color: var(--text-secondary);
}

/* 直播模式：折叠式同步录屏入口 */
.sync-record-section {
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
}

.sync-record-toggle {
  width: 100%;
  min-height: 42px;
  padding: 0;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  cursor: pointer;
  text-align: left;
}
.sync-record-toggle:hover .group-title,
.sync-record-toggle.open .group-title {
  color: var(--text-primary);
}
.sync-record-toggle.open .group-chevron {
  transform: rotate(90deg);
  color: var(--text-secondary);
}

.capture-section {
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.capture-section.is-nested {
  gap: 14px;
  margin-top: -6px;
}

.text-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 24px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.75rem;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.14s ease;
}
.text-link:hover:not(:disabled) {
  color: var(--text-primary);
}

/* 1. 录制范围（全页唯一的分段控制器）与上下文选择器 */
.target-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.mode-buttons {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px;
  padding: 3px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 10px;
}

.mode-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  background: transparent;
  border: 0;
  border-radius: 7px;
  color: var(--text-secondary);
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  transition: color 0.14s ease, background-color 0.14s ease;
}
.mode-btn svg {
  display: block;
  flex-shrink: 0;
}
.mode-btn span {
  display: inline-flex;
  align-items: center;
  line-height: 1;
}
.mode-btn:hover:not(:disabled) {
  color: var(--text-primary);
}
.mode-btn.active {
  background: var(--bg-elevated);
  color: var(--text-primary);
  box-shadow: var(--shadow-sm);
}
.mode-btn.active svg {
  color: var(--accent);
}
.mode-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.context-picker {
  display: flex;
  align-items: center;
  gap: 6px;
}

.region-badge-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 36px;
  padding: 0 12px;
  border-radius: 9px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
}
.region-coords {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.78125rem;
  font-weight: 600;
  color: var(--accent);
}
.hint-text {
  font-size: 0.75rem;
  color: var(--text-secondary);
}

/* 2. 采集源开关：无描边，用底色和右侧状态点区分开与关 */
.device-toggles {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.device-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  padding: 0 8px;
  border: 0;
  border-radius: 8px;
  background: var(--bg-secondary);
  color: var(--text-secondary);
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.14s ease, color 0.14s ease;
}
.device-pill svg {
  display: block;
  flex-shrink: 0;
}
.device-pill span {
  display: inline-flex;
  align-items: center;
  line-height: 1;
}
.device-pill::after {
  content: '';
  flex-shrink: 0;
  width: 6px;
  height: 6px;
  margin-left: 2px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px var(--text-tertiary);
}
.device-pill:hover:not(:disabled) {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}
.device-pill.active {
  background: rgba(var(--accent-rgb), 0.14);
  color: var(--text-primary);
}
.device-pill.active::after {
  background: var(--accent);
  box-shadow: none;
}
.device-pill.active svg {
  color: var(--accent);
}
.device-pill:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.inline-subrow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: -6px;
}
.camera-subrow {
  flex-wrap: wrap;
}

.mini-segments {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  background: var(--bg-secondary);
  border-radius: 7px;
}
.mini-segments button {
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.75rem;
  cursor: pointer;
  transition: color 0.12s ease, background-color 0.12s ease;
}
.mini-segments button:hover {
  color: var(--text-primary);
}
.mini-segments button.active {
  background: var(--bg-elevated);
  color: var(--text-primary);
}

.mic-meter {
  flex: 1;
  height: 4px;
  background: var(--bg-secondary);
  border-radius: 999px;
  overflow: hidden;
}
.mic-meter-fill {
  height: 100%;
  background: var(--success);
  border-radius: 999px;
  transition: width 0.06s linear;
}
.mic-error {
  font-size: 0.75rem;
  color: var(--record);
}

/* 3. 底部固定主操作区：开始录制始终锚定在最下方 */
.cta-dock {
  flex-shrink: 0;
  border-top: 1px solid var(--border);
  background: var(--bg-primary);
}

.cta-dock-inner {
  max-width: 448px;
  width: 100%;
  margin: 0 auto;
  padding: 12px 24px 14px;
}

.hotkey-chip {
  margin-left: 4px;
  padding: 3px 6px;
  border-radius: 5px;
  background: rgba(0, 0, 0, 0.22);
  font: inherit;
  font-size: 0.75rem;
  font-weight: 500;
  line-height: 1;
}

.capture-summary {
  margin: 0 0 8px;
  overflow: hidden;
  color: var(--text-secondary);
  font-size: 0.75rem;
  line-height: 1.4;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.action-btn {
  width: 100%;
  height: 42px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 0;
  border-radius: 10px;
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  transition: background-color 0.14s ease, opacity 0.14s ease, border-color 0.14s ease;
}
.action-btn svg {
  display: block;
  flex-shrink: 0;
}
.action-btn span {
  display: inline-flex;
  align-items: center;
  line-height: 1;
}

.start-btn {
  background: var(--record);
  color: #ffffff;
}
.start-btn:hover:not(:disabled) {
  background: var(--record-hover);
}
.start-btn:disabled {
  opacity: 0.55;
  cursor: wait;
}

.live-start-btn {
  background: #16a34a;
  color: #ffffff;
}
.live-start-btn:hover:not(:disabled) {
  background: #22c55e;
}
.live-start-btn:disabled {
  opacity: 0.55;
  cursor: wait;
}

.sync-record-btn {
  height: 36px;
  border-radius: 8px;
  background: rgba(var(--record-rgb), 0.12);
  border: 1px solid rgba(var(--record-rgb), 0.34);
  color: var(--record);
  font-size: 0.8125rem;
}
.sync-record-btn:hover:not(:disabled) {
  background: rgba(var(--record-rgb), 0.2);
}
.sync-record-btn .record-dot {
  width: 7px;
  height: 7px;
  background: var(--record);
}

.record-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #ffffff;
}

.recording-state-btns {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.live-btn-row {
  display: flex;
  gap: 8px;
}
.countdown-number {
  display: block;
  text-align: center;
  font-size: 2.5rem;
  font-weight: 650;
  line-height: 1.05;
  color: var(--record);
  font-variant-numeric: tabular-nums;
}
.capture-phase {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 0.8125rem;
}
.capture-phase::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--record);
}
.capture-phase.counting::before {
  display: none;
}

.pause-btn {
  flex: 1;
  height: 40px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  color: var(--text-primary);
  font-size: 0.8125rem;
}
.pause-btn:hover:not(:disabled) {
  background: var(--bg-elevated);
  border-color: var(--border-hover);
}

.stop-btn {
  flex: 1.3;
  height: 40px;
  background: rgba(var(--record-rgb), 0.12);
  border: 1px solid rgba(var(--record-rgb), 0.34);
  color: var(--record);
  font-size: 0.8125rem;
}
.stop-btn:hover:not(:disabled) {
  background: rgba(var(--record-rgb), 0.2);
}

/* 默认折叠的次要参数分组（干净单列左标签右数值，零嵌套套娃） */
.collapsed-groups {
  display: flex;
  flex-direction: column;
  margin-top: 2px;
  border-top: 1px solid var(--border);
}

.param-group {
  border-bottom: 1px solid var(--border);
}

.param-group-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 42px;
  list-style: none;
  cursor: pointer;
  user-select: none;
  transition: color 0.14s ease;
}
.param-group-summary::-webkit-details-marker {
  display: none;
}

.group-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1;
  color: var(--text-secondary);
  transition: color 0.14s ease;
}
.group-title svg {
  display: block;
  flex-shrink: 0;
}
.param-group-summary:hover .group-title,
.param-group[open] .group-title {
  color: var(--text-primary);
}

.group-chevron {
  flex-shrink: 0;
  color: var(--text-tertiary);
  transition: transform 0.16s ease, color 0.14s ease;
}
.param-group[open] .group-chevron {
  transform: rotate(90deg);
  color: var(--text-secondary);
}

.group-summary-value {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 0.75rem;
  color: var(--text-tertiary);
}
.group-summary-value span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.param-group-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 2px 0 12px 20px;
  border: 0;
  min-width: 0;
}

.kv-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 36px;
}

.kv-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  font-size: 0.8125rem;
  color: var(--text-secondary);
}

.gpu-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--success);
}

/* 画质档位：极简单行分段（替代三张大卡片） */
.inline-profile-switch {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: var(--bg-secondary);
}
.profile-pill {
  height: 26px;
  padding: 0 9px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 0.75rem;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.14s ease, background-color 0.14s ease;
}
.profile-pill:hover:not(:disabled) {
  color: var(--text-primary);
}
.profile-pill.active {
  background: var(--bg-elevated);
  color: var(--text-primary);
}

/* 静谧无边框下拉选择器（悬停时浮现柔和底色，右边缘与开关严格对齐） */
.recording-panel select.kv-select {
  width: auto;
  max-width: 204px;
  height: 30px;
  min-height: 30px;
  margin-right: -6px;
  border-color: transparent;
  border-radius: 7px;
  background-color: transparent;
  box-shadow: none;
  color: var(--text-primary);
  font-size: 0.8125rem;
  font-weight: 500;
  text-align: right;
  text-align-last: right;
}
.kv-inline-group select.kv-select {
  margin-right: 0;
}
@supports (appearance: base-select) {
  .recording-panel select.kv-select {
    background-image: none;
  }
  .recording-panel select.kv-select::picker-icon {
    background-color: transparent;
  }
}
.recording-panel select.kv-select:hover:not(:disabled) {
  background-color: var(--bg-secondary);
  border-color: transparent;
  box-shadow: none;
}

.kv-inline-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.kv-value-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 176px;
  height: 30px;
  padding: 0 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text-primary);
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease;
}
.kv-value-btn span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kv-value-btn:hover {
  background: var(--bg-secondary);
}
.kv-arrow {
  color: var(--text-tertiary);
}

/* 极简切换开关 */
.kv-switch-row {
  cursor: pointer;
  user-select: none;
}
.mini-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 32px;
  height: 18px;
  flex-shrink: 0;
}
.mini-switch input {
  position: absolute;
  opacity: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  cursor: pointer;
}
.mini-switch-track {
  position: relative;
  width: 32px;
  height: 18px;
  border-radius: 999px;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  transition: background-color 0.16s ease, border-color 0.16s ease;
}
.mini-switch-track::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--text-secondary);
  transition: transform 0.16s ease, background-color 0.16s ease;
}
.mini-switch input:checked + .mini-switch-track {
  background: var(--accent);
  border-color: var(--accent);
}
.mini-switch input:checked + .mini-switch-track::after {
  transform: translateX(14px);
  background: var(--accent-contrast);
}
.mini-switch input:focus-visible + .mini-switch-track {
  box-shadow: 0 0 0 2px rgba(var(--accent-rgb), 0.3);
}

/* 目标选择器（多显示器 / 窗口） */
.recording-panel select.target-select {
  flex: 1;
  min-width: 0;
  height: 36px;
  min-height: 36px;
  border-radius: 9px;
  border-color: var(--border);
  background-color: var(--bg-secondary);
  box-shadow: none;
  color: var(--text-primary);
  font-size: 0.8125rem;
  font-weight: 500;
}
@supports (appearance: base-select) {
  .recording-panel select.target-select {
    background-image: none;
  }
  .recording-panel select.target-select::picker-icon {
    background-color: transparent;
  }
}

.window-select-trigger {
  flex: 1;
  min-width: 0;
  height: 36px;
  padding: 0 10px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: 0.8125rem;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}
.window-select-trigger:hover:not(:disabled) {
  border-color: var(--border-hover);
}
.window-select-trigger.open {
  border-color: rgba(var(--accent-rgb), 0.58);
}
.window-select-trigger:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.win-icon-wrap {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.win-icon-wrap.fallback {
  color: var(--text-tertiary);
}
.win-app-icon {
  width: 16px;
  height: 16px;
  object-fit: contain;
  display: block;
}

.win-trigger-text {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
}
.win-trigger-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.win-trigger-title.placeholder {
  color: var(--text-tertiary);
  font-weight: 400;
}

.dropdown-caret {
  flex-shrink: 0;
  color: var(--text-tertiary);
  transition: transform 0.16s ease, color 0.14s ease;
}
.window-select-trigger:hover:not(:disabled) .dropdown-caret {
  color: var(--text-secondary);
}
.dropdown-caret.open {
  transform: rotate(180deg);
  color: var(--accent);
}

.window-dropdown-backdrop {
  position: fixed;
  inset: 0;
  z-index: 10050;
}
.window-dropdown-menu {
  position: fixed;
  z-index: 10051;
  padding: 4px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 2px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-hover);
  border-radius: 9px;
  box-shadow: var(--shadow-lg);
  overflow-y: auto;
}
.window-dropdown-empty {
  padding: 12px 10px;
  text-align: center;
  font-size: 0.75rem;
  color: var(--text-tertiary);
}
.window-dropdown-option {
  width: 100%;
  min-height: 34px;
  padding: 6px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-primary);
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  font-size: 0.8125rem;
  cursor: pointer;
  transition: background-color 0.12s ease;
}
.window-dropdown-option:hover {
  background: rgba(128, 128, 144, 0.14);
}
.window-dropdown-option.active {
  background: var(--accent-light);
  color: var(--text-primary);
}
.win-option-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.win-option-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
  line-height: 1.25;
}
.win-option-proc {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.75rem;
  color: var(--text-tertiary);
  line-height: 1.2;
}
.win-option-check {
  flex-shrink: 0;
  color: var(--accent);
}

/* 无边框幽灵图标按钮（刷新 / 暂停 / 添加自定义帧率） */
.ghost-icon-btn {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 0;
  border-radius: 7px;
  color: var(--text-tertiary);
  cursor: pointer;
  transition: color 0.14s ease, background-color 0.14s ease;
}
.ghost-icon-btn.small {
  width: 26px;
  height: 26px;
}
.ghost-icon-btn:hover:not(:disabled) {
  color: var(--text-primary);
  background: var(--bg-secondary);
}
.ghost-icon-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.sub-radios {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  padding: 4px 0 6px 12px;
  font-size: 0.75rem;
  color: var(--text-secondary);
}
.sub-radios label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
.sub-radios input {
  margin: 0;
  accent-color: var(--accent);
}
</style>
