<template>
  <div class="shortcut-settings">
    <!-- 鼠标浮窗 / 快捷键浮窗配置卡片 -->
    <section class="window-card">
      <div class="window-tabs-header">
        <button
          type="button"
          class="window-tab"
          :class="{ active: activeWindowTab === 'mouse' }"
          @click="activeWindowTab = 'mouse'"
        >
          <span class="tab-title">
            <CursorArrowRaysIcon class="icon-sm" />
            <span>{{ t('keys.mouseWindow') }}</span>
          </span>
          <label class="switch" @click.stop>
            <input type="checkbox" v-model="showScreencastKeys" @click.stop />
            <span class="switch-track"></span>
          </label>
        </button>

        <button
          type="button"
          class="window-tab"
          :class="{ active: activeWindowTab === 'shortcut' }"
          @click="activeWindowTab = 'shortcut'"
        >
          <span class="tab-title">
            <CommandLineIcon class="icon-sm" />
            <span>{{ t('keys.shortcutWindow') }}</span>
          </span>
          <label class="switch" @click.stop>
            <input
              type="checkbox"
              :checked="showOverlayWindow"
              @change="handleOverlayWindowChange"
              @click.stop
            />
            <span class="switch-track"></span>
          </label>
        </button>
      </div>

      <div class="window-tab-body">
        <MouseWindowPanel
          v-show="activeWindowTab === 'mouse'"
          :model-value="mouseDisplayStyle"
          @update:model-value="selectMouseStyle"
        />

        <ShortcutWindowPanel
          v-show="activeWindowTab === 'shortcut'"
          :selected-style="selectedStyle"
          :styles="keyDisplayStyles"
          :custom-styles="settingsStore.customStyles || []"
          :current-custom-style-id="currentCustomStyleId"
          :custom-html="customHtml"
          :custom-css="customCss"
          :display-duration="displayDuration"
          :fade-out-duration="fadeOutDuration"
          :max-display-count="maxDisplayCount"
          :layout-adjustment-mode="layoutAdjustmentMode"
          @select-style="selectStyle"
          @select-custom-id="handleCustomStyleChange"
          @update:custom-html="customHtml = $event"
          @update:custom-css="customCss = $event"
          @update:display-duration="displayDuration = $event"
          @update:fade-out-duration="fadeOutDuration = $event"
          @update:max-display-count="maxDisplayCount = $event"
          @toggle-adjust="handleLayoutAdjustmentChange"
          @open-save="showSaveDialog = true"
          @open-manage="showManageDialog = true"
          @reset-custom="settingsStore.resetCustomStyle()"
        />
      </div>
    </section>

    <CustomStyleDialogs
      :show-save="showSaveDialog"
      :show-manage="showManageDialog"
      :is-updating="Boolean(currentCustomStyleId)"
      :style-name="newStyleName"
      :custom-styles="settingsStore.customStyles || []"
      :current-id="currentCustomStyleId"
      @close-save="showSaveDialog = false"
      @close-manage="showManageDialog = false"
      @update:style-name="newStyleName = $event"
      @save="handleSaveStyle"
      @load="loadStyle"
      @edit="editStyle"
      @delete="deleteStyle"
    />
  </div>
</template>

<script setup lang="ts">
import { showToast } from '@/shared/toast'
import { t } from '@/shared/i18n'
import { ref, computed, onMounted, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useSettingsStore } from '@/shared/stores/settings'
import * as ipc from '@/shared/ipc'
import type { KeyDisplayStyle } from '@/shared/types'
import { Terminal as CommandLineIcon, MousePointerClick as CursorArrowRaysIcon } from '@lucide/vue'
import { emit as emitEvent } from '@tauri-apps/api/event'
import { loadMouseStyle, saveMouseStyle, type MouseStyle } from '@/shared/mouseStyles'
import MouseWindowPanel from './shortcuts/MouseWindowPanel.vue'
import ShortcutWindowPanel, { type SavedCustomStyle } from './shortcuts/ShortcutWindowPanel.vue'
import CustomStyleDialogs from './shortcuts/CustomStyleDialogs.vue'

const settingsStore = useSettingsStore()

const {
  displayDuration,
  maxDisplayCount,
  fadeOutDuration,
  keyDisplayStyle: selectedStyle,
  customHtml,
  customCss,
  currentCustomStyleId,
  showOverlayWindow,
} = storeToRefs(settingsStore)

const showScreencastKeys = ref(settingsStore.showScreencastKeys ?? true)
watch(showScreencastKeys, (enabled) => {
  settingsStore.setShowScreencastKeys?.(enabled)
  void emitEvent('screencast-keys-changed', { enabled })
})
watch(
  () => settingsStore.showScreencastKeys,
  (val) => {
    if (val !== undefined && showScreencastKeys.value !== val) showScreencastKeys.value = val
  },
)

const handleOverlayWindowChange = (event: Event) => {
  const checked = (event.target as HTMLInputElement).checked
  settingsStore.setShowOverlayWindow?.(checked)
}

const activeWindowTab = ref<'mouse' | 'shortcut'>('mouse')
const mouseDisplayStyle = ref<MouseStyle>(loadMouseStyle())
const layoutAdjustmentMode = ref(false)

const showSaveDialog = ref(false)
const showManageDialog = ref(false)
const newStyleName = ref('')

watch([displayDuration, maxDisplayCount, fadeOutDuration], () => {
  void emitEvent('visual-params-changed', {
    displayDuration: displayDuration.value,
    maxDisplayCount: maxDisplayCount.value,
    fadeOutDuration: fadeOutDuration.value,
  })
})

watch([customHtml, customCss], () => {
  void emitEvent('visual-params-changed', {
    customHtml: customHtml.value,
    customCss: customCss.value,
  })
})

const handleLayoutAdjustmentChange = async (active: boolean) => {
  layoutAdjustmentMode.value = active
  if (active) {
    await ipc.overlayShow()
    await ipc.overlaySetLocked(false)
    settingsStore.setOverlayLocked(false)
    await emitEvent('adjustment-mode-changed', { active: true })
    await emitEvent('add-test-keys', {})
  } else {
    await ipc.overlaySetLocked(true)
    settingsStore.setOverlayLocked(true)
    await emitEvent('adjustment-mode-changed', { active: false })
    await emitEvent('clear-test-keys', {})
    if (!settingsStore.showOverlayWindow) await ipc.overlayHide()
  }
}

const keyDisplayStyles = computed(() => [
  { value: 'default' as KeyDisplayStyle, label: t('keys.styleDefault') },
  { value: 'minimal' as KeyDisplayStyle, label: t('keys.styleMinimal') },
  { value: '3d' as KeyDisplayStyle, label: t('keys.style3d') },
  { value: 'keycap-pbt' as KeyDisplayStyle, label: t('keys.styleKeycapPbt') },
  { value: 'apple' as KeyDisplayStyle, label: t('keys.styleApple') },
  { value: 'glass' as KeyDisplayStyle, label: t('keys.styleGlass') },
  { value: 'cyber-neon' as KeyDisplayStyle, label: t('keys.styleCyberNeon') },
  { value: 'aurora' as KeyDisplayStyle, label: t('keys.styleAurora') },
  { value: 'terminal' as KeyDisplayStyle, label: t('keys.styleTerminal') },
  { value: 'editorial' as KeyDisplayStyle, label: t('keys.styleEditorial') },
  { value: 'spotlight' as KeyDisplayStyle, label: t('keys.styleSpotlight') },
  { value: 'outline' as KeyDisplayStyle, label: t('keys.styleOutline') },
  { value: 'mech' as KeyDisplayStyle, label: t('keys.styleMech') },
  { value: 'rgb' as KeyDisplayStyle, label: t('keys.styleRgb') },
  { value: 'crystal' as KeyDisplayStyle, label: t('keys.styleCrystal') },
  { value: 'candy' as KeyDisplayStyle, label: t('keys.styleCandy') },
  { value: 'metal' as KeyDisplayStyle, label: t('keys.styleMetal') },
  { value: 'pixel' as KeyDisplayStyle, label: t('keys.stylePixel') },
  { value: 'keyboard-win' as KeyDisplayStyle, label: t('keys.styleKeyboardWin') },
  { value: 'keyboard-mac' as KeyDisplayStyle, label: t('keys.styleKeyboardMac') },
  { value: 'keyboard-mech' as KeyDisplayStyle, label: t('keys.styleKeyboardMech') },
  { value: 'keyboard-retro' as KeyDisplayStyle, label: t('keys.styleKeyboardRetro') },
  { value: 'keyboard-rgb' as KeyDisplayStyle, label: t('keys.styleKeyboardRgb') },
  { value: 'custom' as KeyDisplayStyle, label: t('keys.styleCustom') },
  ...(settingsStore.customStyles || []).map(s => ({ value: s.id as KeyDisplayStyle, label: s.name })),
])

const isCustomStyle = (style: KeyDisplayStyle) => String(style).startsWith('custom-')

const handleCustomStyleChange = (id: string) => {
  currentCustomStyleId.value = id || null
  if (id) {
    const style = settingsStore.loadCustomStyle(id)
    if (style) {
      settingsStore.setKeyDisplayStyle(style.id as KeyDisplayStyle)
      selectedStyle.value = style.id as KeyDisplayStyle
      void emitEvent('style-changed', { style: style.id })
    }
  } else {
    settingsStore.setKeyDisplayStyle('custom')
    selectedStyle.value = 'custom'
    settingsStore.resetCustomStyle()
  }
}

const handleSaveStyle = () => {
  if (!newStyleName.value.trim()) {
    showToast(t('keys.styleNameRequired'))
    return
  }
  const style = settingsStore.saveCustomStyle(
    newStyleName.value.trim(),
    customHtml.value,
    customCss.value,
    currentCustomStyleId.value || undefined,
  )
  currentCustomStyleId.value = style.id
  settingsStore.setKeyDisplayStyle(style.id as KeyDisplayStyle)
  selectedStyle.value = style.id as KeyDisplayStyle
  showSaveDialog.value = false
  newStyleName.value = ''
  void emitEvent('style-changed', { style: style.id })
}

const loadStyle = (id: string) => {
  const style = settingsStore.loadCustomStyle(id)
  if (style) {
    currentCustomStyleId.value = style.id
    settingsStore.setKeyDisplayStyle(style.id as KeyDisplayStyle)
    selectedStyle.value = style.id as KeyDisplayStyle
    showManageDialog.value = false
    void emitEvent('style-changed', { style: style.id })
  }
}

const editStyle = (style: SavedCustomStyle) => {
  currentCustomStyleId.value = style.id
  newStyleName.value = style.name
  settingsStore.loadCustomStyle(style.id)
  settingsStore.setKeyDisplayStyle(style.id as KeyDisplayStyle)
  selectedStyle.value = style.id as KeyDisplayStyle
  showManageDialog.value = false
  showSaveDialog.value = true
}

const deleteStyle = (id: string) => {
  settingsStore.deleteCustomStyle(id)
  if (selectedStyle.value === id) {
    currentCustomStyleId.value = null
    settingsStore.setKeyDisplayStyle('custom')
    selectedStyle.value = 'custom'
    settingsStore.resetCustomStyle()
  }
}

const selectStyle = async (style: KeyDisplayStyle) => {
  selectedStyle.value = style
  settingsStore.setKeyDisplayStyle(style)
  if (isCustomStyle(style)) {
    const customStyle = settingsStore.loadCustomStyle(style)
    if (customStyle) currentCustomStyleId.value = style
  } else if (style === 'custom') {
    currentCustomStyleId.value = null
  }
  await emitEvent('style-changed', { style })
}

const selectMouseStyle = (style: MouseStyle) => {
  mouseDisplayStyle.value = style
  saveMouseStyle(style)
  void emitEvent('mouse-style-changed', { style })
}

onMounted(() => {
  if (isCustomStyle(selectedStyle.value) && selectedStyle.value !== 'custom') {
    const style = settingsStore.loadCustomStyle(selectedStyle.value)
    if (style) currentCustomStyleId.value = style.id
  }
})
</script>

<style scoped>
.shortcut-settings,
.shortcut-settings * {
  box-sizing: border-box;
}

.shortcut-settings {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px 20px;
  max-width: 680px;
  width: 100%;
  margin: 0 auto;
  min-height: 100%;
  background: var(--bg-primary);
}

.window-card {
  display: flex;
  flex-direction: column;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  overflow: hidden;
}

.window-tabs-header {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.5rem;
  padding: 0.75rem;
  border-bottom: 1px solid var(--border);
}

@media (max-width: 520px) {
  .window-tabs-header {
    grid-template-columns: 1fr;
  }
}

.window-tab {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  padding: 0.65rem 0.9rem;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s, background 0.15s;
}

.window-tab:hover {
  border-color: var(--border-hover);
  color: var(--text-primary);
}

.window-tab.active {
  background: var(--bg-elevated);
  border-color: var(--border-hover);
  color: var(--text-primary);
}

.window-tab.active .icon-sm {
  color: var(--accent);
}

.tab-title {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
}

.window-tab-body {
  padding: 1.125rem;
}

.switch {
  position: relative;
  width: 34px;
  height: 19px;
  cursor: pointer;
  flex-shrink: 0;
}
.switch input {
  opacity: 0;
  width: 0;
  height: 0;
}
.switch-track {
  position: absolute;
  inset: 0;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 999px;
  transition: background 0.18s, border-color 0.18s;
}
.switch-track::before {
  content: '';
  position: absolute;
  width: 13px;
  height: 13px;
  left: 2px;
  top: 2px;
  border-radius: 50%;
  background: var(--text-tertiary);
  transition: transform 0.18s, background 0.18s;
}
.switch input:checked + .switch-track {
  background: var(--accent);
  border-color: var(--accent);
}
.switch input:checked + .switch-track::before {
  transform: translateX(15px);
  background: #ffffff;
}

.icon-sm {
  width: 16px;
  height: 16px;
}
</style>
