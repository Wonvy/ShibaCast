<template>
  <div class="window-controls" data-no-drag>
    <button
      type="button"
      class="win-ctrl-btn"
      :title="t('window.minimize')"
      :aria-label="t('window.minimize')"
      @click="minimizeWindow"
    >
      <Minus :size="14" />
    </button>
    <button
      v-if="showMaximize"
      type="button"
      class="win-ctrl-btn"
      :title="t('window.maximize')"
      :aria-label="t('window.maximize')"
      @click="toggleWindowMaximize"
    >
      <Square :size="11" />
    </button>
    <button
      type="button"
      class="win-ctrl-btn close"
      :title="t('window.close')"
      :aria-label="t('window.close')"
      @click="closeWindow"
    >
      <X :size="14" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { Minus, Square, X } from '@lucide/vue'
import { t } from '@/shared/i18n'
import { closeWindow, minimizeWindow, toggleWindowMaximize } from '@/shared/windowFrame'

withDefaults(defineProps<{ showMaximize?: boolean }>(), {
  showMaximize: false,
})
</script>

<style scoped>
.window-controls {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  margin-left: 4px;
}

.win-ctrl-btn {
  width: 28px;
  height: 26px;
  min-height: 26px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-tertiary, #8c8c98);
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

.win-ctrl-btn:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-primary, #f4f4f8);
}

.win-ctrl-btn.close:hover {
  background: #e11d48;
  color: #ffffff;
}
</style>
