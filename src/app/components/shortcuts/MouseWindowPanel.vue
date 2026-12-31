<template>
  <div class="mouse-window-panel">
    <div class="segmented" role="radiogroup" :aria-label="t('keys.mouseWindow')">
      <button
        type="button"
        role="radio"
        :aria-checked="modelValue === 'dark'"
        class="segment"
        :class="{ active: modelValue === 'dark' }"
        @click="select('dark')"
      >
        {{ t('keys.dark') }}
      </button>
      <button
        type="button"
        role="radio"
        :aria-checked="modelValue === 'light'"
        class="segment"
        :class="{ active: modelValue === 'light' }"
        @click="select('light')"
      >
        {{ t('keys.light') }}
      </button>
    </div>

    <div class="preview-box">
      <div class="preview-stage" :class="`preview-mouse-${modelValue}`">
        <div class="mouse-preview-item">
          <div class="mouse-icon-wrapper">
            <MouseVisualization
              class="mouse-icon-preview"
              :light="modelValue === 'light'"
              left-fill="#f29a384d"
              right-fill="#f29a384d"
            />
          </div>
          <span class="mouse-preview-label">{{ t('keys.mousePreview') }}</span>
        </div>
      </div>
      <p class="preview-hint">{{ t('keys.mousePreviewHint') }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { t } from '@/shared/i18n'
import MouseVisualization from '@/shared/components/MouseVisualization.vue'

defineProps<{
  modelValue: 'dark' | 'light'
}>()

const emit = defineEmits<{
  'update:modelValue': [value: 'dark' | 'light']
}>()

const select = (value: 'dark' | 'light') => {
  emit('update:modelValue', value)
}
</script>

<style scoped>
.mouse-window-panel {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.segmented {
  display: flex;
  gap: 2px;
  padding: 3px;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}

.segment {
  flex: 1;
  padding: 0.42rem 0.5rem;
  background: transparent;
  border: 0;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  transition: color 0.15s ease, background 0.15s ease;
}

.segment:hover {
  color: var(--text-primary);
}

.segment.active {
  background: var(--bg-elevated);
  color: var(--text-primary);
  box-shadow: var(--shadow-sm);
}

.preview-box {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.preview-stage {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 168px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
}

.preview-mouse-dark {
  background: var(--bg-primary);
  color: #ffffff;
}

.preview-mouse-light {
  background: #f5f5f7;
  border-color: rgba(0, 0, 0, 0.08);
  color: #18181b;
}

.mouse-preview-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 16px;
}

.mouse-icon-wrapper {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 88px;
}

.mouse-icon-preview {
  width: 64px;
  height: 80px;
}

.mouse-preview-label {
  font-size: 0.8125rem;
  font-weight: 500;
  opacity: 0.78;
}

.preview-hint {
  margin: 0;
  text-align: center;
  font-size: 0.75rem;
  color: var(--text-tertiary);
}
</style>
