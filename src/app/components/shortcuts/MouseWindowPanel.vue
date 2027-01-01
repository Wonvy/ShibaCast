<template>
  <div class="mouse-window-panel">
    <div class="preview-box">
      <!-- 在这里按真的鼠标键，预览跟着动 -->
      <div
        class="preview-stage"
        :class="{ light: current.light }"
        @pointerdown.prevent="press($event, true)"
        @pointerup="press($event, false)"
        @pointerleave="releaseAll"
        @pointercancel="releaseAll"
        @contextmenu.prevent
        @wheel.prevent="scroll"
      >
        <MouseFigure v-if="current.paint" class="mouse-preview" :paint="current.paint" :left="down.left" :right="down.right" :middle="down.middle" :wheel="wheel" />
        <MouseVisualization
          v-else
          class="mouse-preview"
          :light="current.light"
          :left-fill="down.left ? '#4a9effcc' : 'transparent'"
          :right-fill="down.right ? '#ff5252cc' : 'transparent'"
          :wheel-fill="down.middle || wheel ? '#a855f7cc' : 'transparent'"
        />
      </div>
      <p class="preview-hint">{{ t('keys.mousePreviewHint') }}</p>
    </div>

    <div class="style-gallery" role="radiogroup" :aria-label="t('keys.mouseWindow')">
      <button
        v-for="style in MOUSE_STYLES"
        :key="style.id"
        type="button"
        role="radio"
        class="style-card"
        :class="{ active: modelValue === style.id }"
        :aria-checked="modelValue === style.id"
        @click="emit('update:modelValue', style.id)"
        @pointerenter="hovered = style.id"
        @pointerleave="hovered = null"
      >
        <span class="swatch" :class="{ light: style.light }">
          <MouseFigure v-if="style.paint" class="mouse-swatch" :paint="style.paint" :left="hovered === style.id" />
          <MouseVisualization v-else class="mouse-swatch" :light="style.light" :left-fill="hovered === style.id ? '#4a9effcc' : 'transparent'" />
        </span>
        <span class="swatch-name">{{ t(style.labelKey) }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onUnmounted, reactive, ref } from 'vue'
import { t } from '@/shared/i18n'
import MouseVisualization from '@/shared/components/MouseVisualization.vue'
import MouseFigure from '@/shared/components/MouseFigure.vue'
import { MOUSE_STYLES, mouseStyleInfo, type MouseStyle } from '@/shared/mouseStyles'

const props = defineProps<{ modelValue: MouseStyle }>()
const emit = defineEmits<{ 'update:modelValue': [value: MouseStyle] }>()

const current = computed(() => mouseStyleInfo(props.modelValue))
const hovered = ref<MouseStyle | null>(null)
const down = reactive({ left: false, right: false, middle: false })
const wheel = ref<'up' | 'down' | null>(null)
let wheelTimer: number | undefined

const press = (event: PointerEvent, pressed: boolean) => {
  // 浏览器只在最后一个键松开时才发 pointerup，所以松开时全部弹起
  if (pressed) { if (event.button === 0) down.left = true; else if (event.button === 1) down.middle = true; else if (event.button === 2) down.right = true }
  else releaseAll()
}
const releaseAll = () => { down.left = down.right = down.middle = false }
const scroll = (event: WheelEvent) => {
  wheel.value = event.deltaY < 0 ? 'up' : 'down'
  window.clearTimeout(wheelTimer)
  wheelTimer = window.setTimeout(() => { wheel.value = null }, 260)
}
onUnmounted(() => window.clearTimeout(wheelTimer))
</script>

<style scoped>
.mouse-window-panel {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.preview-box {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.preview-stage {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 168px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: #16171c;
  cursor: pointer;
  touch-action: none;
}
.preview-stage.light,
.swatch.light {
  background: #eceef3;
}

.mouse-preview {
  width: 88px;
  height: 110px;
}

.preview-hint {
  margin: 0;
  text-align: center;
  font-size: 0.75rem;
  color: var(--text-tertiary);
}

.style-gallery {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
@media (max-width: 480px) {
  .style-gallery {
    grid-template-columns: repeat(3, minmax(0, 1fr));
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
  color: var(--text-secondary);
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}
.style-card:hover {
  border-color: var(--border-hover);
  background: var(--bg-tertiary);
}
.style-card.active {
  border-color: rgba(var(--accent-rgb), 0.75);
  background: var(--accent-light);
  color: var(--text-primary);
}

.swatch {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 72px;
  border-radius: 6px;
  background: #16171c;
}
.mouse-swatch {
  width: 42px;
  height: 52px;
}
.swatch-name {
  overflow: hidden;
  font-size: 0.75rem;
  font-weight: 500;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
