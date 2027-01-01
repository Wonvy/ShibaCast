<template>
  <div class="shortcut-window-panel">
    <!-- 1. 顶部实时 1:1 预览舞台（支持切换深色 / 彩绘桌面 / 浅色背景测试不同风格观感） -->
    <div class="preview-box">
      <div class="preview-stage" :class="`bg-${previewBg}`">
        <div class="stage-bg-switcher" role="radiogroup" :aria-label="t('keys.livePreview')">
          <button
            v-for="bg in previewBgChoices"
            :key="bg.id"
            type="button"
            role="radio"
            class="bg-dot"
            :class="[`dot-${bg.id}`, { active: previewBg === bg.id }]"
            :aria-checked="previewBg === bg.id"
            :title="t(bg.label)"
            @click="previewBg = bg.id"
          />
        </div>

        <template v-if="selectedStyle && selectedStyle.startsWith('keyboard')">
          <div class="virtual-keyboard-mini" :class="selectedStyle">
            <div class="kb-row-mini">
              <div class="kb-key-mini kb-cap">Q</div>
              <div class="kb-key-mini kb-cap" :class="{ active: pressDemo }">W</div>
              <div class="kb-key-mini kb-cap">E</div>
              <div class="kb-key-mini kb-cap">R</div>
            </div>
            <div class="kb-row-mini">
              <div class="kb-key-mini kb-cap">A</div>
              <div class="kb-key-mini kb-cap">S</div>
              <div class="kb-key-mini kb-cap">D</div>
              <div class="kb-key-mini kb-cap">F</div>
            </div>
          </div>
        </template>

        <template v-else-if="isCustomMode">
          <div class="custom-live-preview" v-html="renderedCustomPreview" />
        </template>

        <template v-else>
          <div class="kd-capsule" :class="`kd-style-${selectedStyle || 'default'}`">
            <div class="kd-keys">
              <span class="kd-key" :class="{ 'is-down': pressDemo }">Ctrl</span>
              <span class="kd-sep">+</span>
              <span class="kd-key" :class="{ 'is-down': pressDemo }">S</span>
            </div>
            <div class="kd-label">{{ t('keys.sampleLabel') }}</div>
          </div>
        </template>
      </div>
    </div>

    <!-- 2. 可视化风格画廊（点击即预览并生效） -->
    <div class="gallery-section">
      <div class="gallery-header">
        <span class="style-label">{{ t('keys.chooseStyle') }}</span>
        <span class="style-active-name">{{ activeStyleLabel }}</span>
      </div>

      <div class="style-gallery" role="radiogroup" :aria-label="t('keys.chooseStyle')">
        <button
          v-for="item in styles"
          :key="item.value"
          type="button"
          role="radio"
          class="style-card"
          :class="{ active: selectedStyle === item.value }"
          :aria-checked="selectedStyle === item.value"
          @click="emit('select-style', item.value)"
          @pointerenter="hoveredStyle = item.value; playPressDemo()"
          @pointerleave="hoveredStyle = null"
        >
          <div class="swatch-stage" :class="swatchBackdropClass(item.value)">
            <template v-if="String(item.value).startsWith('keyboard')">
              <div class="mini-scale-wrap">
                <div class="virtual-keyboard-mini compact" :class="item.value">
                  <div class="kb-row-mini">
                    <div class="kb-key-mini kb-cap">Q</div>
                    <div class="kb-key-mini kb-cap active">W</div>
                    <div class="kb-key-mini kb-cap">E</div>
                  </div>
                  <div class="kb-row-mini">
                    <div class="kb-key-mini kb-cap">A</div>
                    <div class="kb-key-mini kb-cap">S</div>
                    <div class="kb-key-mini kb-cap">D</div>
                  </div>
                </div>
              </div>
            </template>

            <template v-else-if="item.value === 'custom' || String(item.value).startsWith('custom-')">
              <div class="custom-swatch-badge">
                <CodeBracketIcon class="icon-sm" />
                <span>HTML/CSS</span>
              </div>
            </template>

            <template v-else>
              <div class="mini-scale-wrap">
                <div class="kd-capsule" :class="`kd-style-${item.value}`">
                  <div class="kd-keys">
                    <span class="kd-key" :class="{ 'is-down': hoveredStyle === item.value && pressDemo }">Ctrl</span>
                    <span class="kd-sep">+</span>
                    <span class="kd-key" :class="{ 'is-down': hoveredStyle === item.value && pressDemo }">S</span>
                  </div>
                </div>
              </div>
            </template>
          </div>
          <span class="swatch-name">{{ item.label }}</span>
        </button>
      </div>
    </div>

    <!-- 自定义 HTML / CSS 模板编辑器（仅在选中自定义风格时展开） -->
    <div v-if="isCustomMode" class="custom-engine-box">
      <div class="engine-header">
        <div class="engine-title">
          <CodeBracketIcon class="icon-xs" />
          <span>{{ t('keys.customEngine') }}</span>
        </div>
        <div class="engine-actions">
          <select
            v-if="customStyles.length > 0"
            :value="currentCustomStyleId ?? ''"
            class="custom-preset-select"
            @change="emit('select-custom-id', ($event.target as HTMLSelectElement).value)"
          >
            <option value="">{{ t('keys.newStyle') }}</option>
            <option v-for="style in customStyles" :key="style.id" :value="style.id">
              {{ style.name }}
            </option>
          </select>
          <button type="button" class="btn-subtle" @click="emit('open-save')">
            <BookmarkIcon class="icon-xs" />
            <span>{{ currentCustomStyleId ? t('keys.update') : t('common.save') }}</span>
          </button>
          <button type="button" class="btn-subtle" @click="emit('open-manage')">
            <Cog6ToothIcon class="icon-xs" />
            <span>{{ t('keys.manage') }}</span>
          </button>
          <button type="button" class="btn-subtle" @click="emit('reset-custom')">
            <ArrowPathIcon class="icon-xs" />
            <span>{{ t('common.reset') }}</span>
          </button>
        </div>
      </div>

      <div class="editor-grid">
        <label class="editor-col">
          <span>{{ t('keys.htmlTemplate') }}</span>
          <textarea
            :value="customHtml"
            :placeholder="t('keys.htmlPlaceholder')"
            class="code-textarea"
            @input="emit('update:customHtml', ($event.target as HTMLTextAreaElement).value)"
          ></textarea>
        </label>
        <label class="editor-col">
          <span>{{ t('keys.cssLabel') }}</span>
          <textarea
            :value="customCss"
            :placeholder="t('keys.cssPlaceholder')"
            class="code-textarea"
            @input="emit('update:customCss', ($event.target as HTMLTextAreaElement).value)"
          ></textarea>
        </label>
      </div>
    </div>

    <!-- 3. 视觉与布局参数 -->
    <div class="params-grid">
      <div class="param-row">
        <span class="param-label">{{ t('keys.displayDuration') }}</span>
        <div class="param-control">
          <input
            type="number"
            :value="displayDuration"
            min="500"
            max="5000"
            step="100"
            class="param-input"
            @input="updateNumber('displayDuration', $event, 500, 5000)"
            @wheel.prevent="wheelNumber('displayDuration', $event, 100, 500, 5000)"
          />
          <span class="param-unit">ms</span>
        </div>
      </div>

      <div class="param-row">
        <span class="param-label">{{ t('keys.fadeDuration') }}</span>
        <div class="param-control">
          <input
            type="number"
            :value="fadeOutDuration"
            min="0"
            max="1000"
            step="50"
            class="param-input"
            @input="updateNumber('fadeOutDuration', $event, 0, 1000)"
            @wheel.prevent="wheelNumber('fadeOutDuration', $event, 50, 0, 1000)"
          />
          <span class="param-unit">ms</span>
        </div>
      </div>

      <div class="param-row">
        <span class="param-label">{{ t('keys.maxCount') }}</span>
        <div class="param-control">
          <input
            type="number"
            :value="maxDisplayCount"
            min="1"
            max="8"
            step="1"
            class="param-input"
            @input="updateNumber('maxDisplayCount', $event, 1, 8)"
            @wheel.prevent="wheelNumber('maxDisplayCount', $event, 1, 1, 8)"
          />
          <span class="param-unit">{{ t('keys.countUnit') }}</span>
        </div>
      </div>

      <div class="param-row">
        <span class="param-label">{{ t('keys.adjustPosition') }}</span>
        <label class="switch">
          <input
            type="checkbox"
            :checked="layoutAdjustmentMode"
            @change="emit('toggle-adjust', ($event.target as HTMLInputElement).checked)"
          />
          <span class="switch-track"></span>
        </label>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { t } from '@/shared/i18n'
import '@/shared/ui/key-display-styles.css'
import type { KeyDisplayStyle } from '@/shared/types'
import { Code as CodeBracketIcon, Bookmark as BookmarkIcon, Settings as Cog6ToothIcon, RefreshCw as ArrowPathIcon } from '@lucide/vue'

export interface SavedCustomStyle {
  id: string
  name: string
  html: string
  css: string
  createdAt: number
  updatedAt: number
}

const props = defineProps<{
  selectedStyle: KeyDisplayStyle
  styles: Array<{ value: KeyDisplayStyle; label: string }>
  customStyles: SavedCustomStyle[]
  currentCustomStyleId: string | null
  customHtml: string
  customCss: string
  displayDuration: number
  fadeOutDuration: number
  maxDisplayCount: number
  layoutAdjustmentMode: boolean
}>()

const emit = defineEmits<{
  'select-style': [style: KeyDisplayStyle]
  'select-custom-id': [id: string]
  'update:customHtml': [value: string]
  'update:customCss': [value: string]
  'update:displayDuration': [value: number]
  'update:fadeOutDuration': [value: number]
  'update:maxDisplayCount': [value: number]
  'toggle-adjust': [active: boolean]
  'open-save': []
  'open-manage': []
  'reset-custom': []
}>()

const isCustomMode = computed(() => props.selectedStyle === 'custom' || String(props.selectedStyle).startsWith('custom-'))

const activeStyleLabel = computed(() => props.styles.find(item => item.value === props.selectedStyle)?.label || '')

// 预览里的键帽隔一会儿自动按一下，让人看到按下的样子；鼠标移到某个样式卡片上时它也跟着按
const pressDemo = ref(false)
const hoveredStyle = ref<KeyDisplayStyle | null>(null)
let pressDemoTimer: number | undefined
function playPressDemo() {
  window.clearTimeout(pressDemoTimer)
  pressDemo.value = false
  pressDemoTimer = window.setTimeout(() => {
    pressDemo.value = true
    pressDemoTimer = window.setTimeout(() => {
      pressDemo.value = false
      pressDemoTimer = window.setTimeout(playPressDemo, 1300)
    }, 420)
  }, 120)
}
onMounted(playPressDemo)
onUnmounted(() => window.clearTimeout(pressDemoTimer))
watch(() => props.selectedStyle, playPressDemo)

type PreviewBg = 'mesh' | 'dark' | 'light'
const previewBg = ref<PreviewBg>('mesh')
const previewBgChoices: Array<{ id: PreviewBg; label: string }> = [
  { id: 'dark', label: 'keys.previewBgDark' },
  { id: 'mesh', label: 'keys.previewBgMesh' },
  { id: 'light', label: 'keys.previewBgLight' },
]

function swatchBackdropClass(style: KeyDisplayStyle): string {
  if (style === 'glass' || style === 'outline' || style === 'aurora' || style === 'crystal') return 'swatch-mesh'
  if (style === 'apple' || style === 'editorial' || style === 'keycap-pbt' || style === 'candy' || style === 'keyboard-mac' || style === 'keyboard-retro') return 'swatch-dim'
  return 'swatch-dark'
}

const renderedCustomPreview = computed(() => {
  const html = props.customHtml || ''
  return html
    .replace(/\{\{keys\}\}/g, 'Ctrl+S')
    .replace(/\{\{label\}\}/g, t('keys.sampleLabel'))
})

// 仅在选中自定义代码模式时动态注入预览样式，离开时清空，避免污染主界面
let customPreviewStyleEl: HTMLStyleElement | null = null
watch(
  [isCustomMode, () => props.customCss],
  ([active, css]) => {
    if (!active) {
      if (customPreviewStyleEl) customPreviewStyleEl.textContent = ''
      return
    }
    if (!customPreviewStyleEl) {
      customPreviewStyleEl = document.createElement('style')
      customPreviewStyleEl.dataset.shibacastCustomPreview = '1'
      document.head.appendChild(customPreviewStyleEl)
    }
    customPreviewStyleEl.textContent = css || ''
  },
  { immediate: true },
)
onUnmounted(() => {
  customPreviewStyleEl?.remove()
  customPreviewStyleEl = null
})

type NumberKey = 'displayDuration' | 'fadeOutDuration' | 'maxDisplayCount'

function emitNumber(key: NumberKey, value: number) {
  if (key === 'displayDuration') emit('update:displayDuration', value)
  else if (key === 'fadeOutDuration') emit('update:fadeOutDuration', value)
  else emit('update:maxDisplayCount', value)
}

function updateNumber(key: NumberKey, event: Event, min: number, max: number) {
  const raw = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(raw)) return
  emitNumber(key, Math.min(max, Math.max(min, raw)))
}

function wheelNumber(key: NumberKey, event: WheelEvent, step: number, min: number, max: number) {
  const current = props[key]
  const next = event.deltaY < 0 ? Math.min(max, current + step) : Math.max(min, current - step)
  if (next !== current) emitNumber(key, next)
}
</script>

<style scoped>
.shortcut-window-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* 1. 实时 1:1 预览舞台 */
.preview-box {
  display: flex;
  flex-direction: column;
}

.preview-stage {
  position: relative;
  width: 100%;
  min-height: 132px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px 16px;
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
  transition: background 0.2s ease;
}
.preview-stage.bg-dark {
  background: radial-gradient(circle at 50% 0%, #1c1d24 0%, #0e0e12 100%);
}
.preview-stage.bg-mesh {
  background:
    radial-gradient(circle at 18% 22%, rgba(99, 102, 241, 0.42), transparent 52%),
    radial-gradient(circle at 82% 76%, rgba(236, 72, 153, 0.34), transparent 52%),
    radial-gradient(circle at 55% 45%, rgba(14, 165, 233, 0.24), transparent 55%),
    #12131c;
}
.preview-stage.bg-light {
  background: linear-gradient(135deg, #f3f4f8 0%, #e4e7ef 100%);
}

.stage-bg-switcher {
  position: absolute;
  top: 10px;
  right: 10px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 6px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.32);
  backdrop-filter: blur(8px);
}
.bg-dot {
  width: 14px;
  height: 14px;
  padding: 0;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.32);
  cursor: pointer;
  transition: transform 0.14s ease, border-color 0.14s ease;
}
.bg-dot:hover {
  transform: scale(1.1);
}
.bg-dot.active {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px rgba(var(--accent-rgb), 0.32);
}
.bg-dot.dot-dark {
  background: #141418;
}
.bg-dot.dot-mesh {
  background: linear-gradient(135deg, #6366f1 0%, #ec4899 100%);
}
.bg-dot.dot-light {
  background: #eceef4;
}

.custom-live-preview {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

/* 2. 可视化风格画廊 */
.gallery-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gallery-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.style-label {
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--text-secondary);
}

.style-active-name {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--accent);
}

.style-gallery {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

@media (max-width: 480px) {
  .style-gallery {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.style-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--bg-primary);
  cursor: pointer;
  text-align: center;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}
.style-card:hover {
  border-color: var(--border-hover);
  background: var(--bg-tertiary);
}
.style-card.active {
  border-color: rgba(var(--accent-rgb), 0.75);
  background: var(--accent-light);
}

.swatch-stage {
  position: relative;
  width: 100%;
  height: 56px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  pointer-events: none;
}
.swatch-stage.swatch-dark {
  background: #101116;
}
.swatch-stage.swatch-dim {
  background: #1c1d24;
}
.swatch-stage.swatch-mesh {
  background:
    radial-gradient(circle at 20% 20%, rgba(99, 102, 241, 0.55), transparent 60%),
    radial-gradient(circle at 85% 80%, rgba(236, 72, 153, 0.45), transparent 60%),
    #141522;
}

.mini-scale-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transform: scale(0.68);
  transform-origin: center;
}
.mini-scale-wrap :deep(.kd-capsule) {
  min-width: 0;
  padding: 8px 12px;
}

.custom-swatch-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 6px;
  border: 1px dashed var(--border-hover);
  color: var(--text-secondary);
  font-size: 0.75rem;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.swatch-name {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0 2px;
}
.style-card.active .swatch-name {
  color: var(--text-primary);
  font-weight: 600;
}

/* 迷你虚拟键盘预览（配色和按下效果在 key-display-styles.css） */
.virtual-keyboard-mini {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--kb-board);
  border: 1px solid var(--kb-edge);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.36);
}
.virtual-keyboard-mini.compact {
  padding: 7px 9px;
}
.kb-row-mini {
  display: flex;
  gap: 5px;
  justify-content: center;
}
.kb-key-mini {
  min-width: 26px;
  height: 26px;
  padding: 0 6px;
}

/* 自定义代码编辑器 */
.custom-engine-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 10px;
}

.engine-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}

.engine-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--text-primary);
}

.engine-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.custom-preset-select {
  min-width: 130px;
}

.btn-subtle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-secondary);
  font-size: 0.75rem;
  font-weight: 500;
  cursor: pointer;
  transition: color 0.14s ease, border-color 0.14s ease;
}
.btn-subtle:hover {
  color: var(--text-primary);
  border-color: var(--border-hover);
}

.editor-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 560px) {
  .editor-grid {
    grid-template-columns: 1fr;
  }
}

.editor-col {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.editor-col span {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--text-tertiary);
}

.code-textarea {
  width: 100%;
  height: 124px;
  padding: 8px 10px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.75rem;
  resize: vertical;
}
.code-textarea:focus {
  outline: none;
  border-color: var(--accent);
}

/* 3. 参数矩阵 */
.params-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
@media (max-width: 540px) {
  .params-grid {
    grid-template-columns: 1fr;
  }
}

.param-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 40px;
  padding: 6px 12px;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 8px;
}

.param-label {
  font-size: 0.8125rem;
  color: var(--text-secondary);
  font-weight: 500;
}

.param-control {
  display: flex;
  align-items: center;
  gap: 6px;
}

.param-input {
  width: 68px;
  padding: 4px 6px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.8125rem;
  text-align: right;
}
.param-input:focus {
  outline: none;
  border-color: var(--accent);
}

.param-unit {
  font-size: 0.75rem;
  color: var(--text-tertiary);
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

.icon-xs {
  width: 14px;
  height: 14px;
}
.icon-sm {
  width: 15px;
  height: 15px;
}
</style>
