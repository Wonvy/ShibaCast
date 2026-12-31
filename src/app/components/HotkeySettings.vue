<template>
  <section class="card hotkey-settings">
    <h3 class="card-title"><KeyboardIcon :size="16" /> {{ t('hotkey.title') }}</h3>
    <p class="card-hint">{{ t('hotkey.hint') }}</p>
    <div v-for="row in rows" :key="row.action" class="hotkey-row">
      <span :id="`hotkey-${row.action}`" class="hotkey-name">{{ t(row.label) }}</span>
      <button
        type="button" class="hotkey-field" :class="{ capturing: capturing === row.action, empty: !hotkeys[row.action] }"
        :aria-label="t('hotkey.change', { name: t(row.label) })" :title="t('hotkey.change', { name: t(row.label) })"
        @click="capturing === row.action ? cancelCapture() : startCapture(row.action)"
      >{{ capturing === row.action ? t('hotkey.press') : formatHotkey(hotkeys[row.action]) || t('hotkey.none') }}</button>
      <button type="button" class="hotkey-clear" :disabled="!hotkeys[row.action]" :title="t('hotkey.clear')" :aria-label="t('hotkey.clearNamed', { name: t(row.label) })" @click="save(row.action, null)"><X :size="14" /></button>
      <p v-if="messageFor(row.action)" class="hotkey-message" role="alert">{{ messageFor(row.action) }}</p>
    </div>
    <button v-if="!isDefault" type="button" class="hotkey-reset" @click="reset">{{ t('hotkey.reset') }}</button>
  </section>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { Keyboard as KeyboardIcon, X } from '@lucide/vue'
import { t } from '@/shared/i18n'
import { showToast } from '@/shared/toast'
import { DEFAULT_HOTKEYS, applyHotkeys, formatHotkey, hotkeyErrors, hotkeyFromEvent, hotkeys, resetHotkeys, setHotkey, suspendHotkeys, type HotkeyAction } from '@/shared/recordingHotkeys'

const rows: Array<{ action: HotkeyAction; label: string }> = [{ action: 'toggle', label: 'hotkey.toggle' }, { action: 'pause', label: 'hotkey.pause' }]
const capturing = ref<HotkeyAction | null>(null)
const problem = ref<{ action: HotkeyAction; key: string } | null>(null)
const isDefault = computed(() => hotkeys.toggle === DEFAULT_HOTKEYS.toggle && hotkeys.pause === DEFAULT_HOTKEYS.pause)
const messageFor = (action: HotkeyAction) => {
  if (problem.value?.action === action) return t(problem.value.key)
  const error = hotkeyErrors[action]
  return error && capturing.value !== action ? t(error === 'taken' ? 'hotkey.taken' : 'hotkey.invalid') : ''
}
const run = (task: Promise<unknown>) => { void task.catch(error => showToast(String(error))) }

function stopCapture() {
  capturing.value = null
  window.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('blur', cancelCapture)
}
function startCapture(action: HotkeyAction) {
  if (capturing.value) stopCapture()
  problem.value = null
  capturing.value = action
  run(suspendHotkeys())
  window.addEventListener('keydown', onKeydown, true)
  window.addEventListener('blur', cancelCapture)
}
function cancelCapture() {
  if (!capturing.value) return
  stopCapture()
  problem.value = null
  run(applyHotkeys())
}
function onKeydown(event: KeyboardEvent) {
  const action = capturing.value
  if (!action) return
  event.preventDefault(); event.stopPropagation()
  if (event.code === 'Escape') { cancelCapture(); return }
  const pressed = hotkeyFromEvent(event)
  if (!pressed) return
  if (pressed === 'needs-modifier') { problem.value = { action, key: 'hotkey.needsModifier' }; return }
  if (pressed === hotkeys[action === 'toggle' ? 'pause' : 'toggle']) { problem.value = { action, key: 'hotkey.duplicate' }; return }
  save(action, pressed)
}
function save(action: HotkeyAction, value: string | null) {
  stopCapture()
  problem.value = null
  run(setHotkey(action, value))
}
function reset() {
  stopCapture()
  problem.value = null
  run(resetHotkeys())
}
onUnmounted(cancelCapture)
</script>

<style scoped>
.card { padding: 14px 16px; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-lg); }
.card-title { display: flex; align-items: center; gap: 0.45rem; margin: 0 0 0.25rem; font-size: 0.875rem; font-weight: 600; color: var(--text-primary); }
.card-title :deep(svg) { color: var(--text-tertiary); }
.card-hint { margin: 0 0 0.5rem; font-size: 0.78rem; line-height: 1.55; color: var(--text-secondary); }
.hotkey-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(150px, auto) 30px; align-items: center; gap: 4px 8px; padding: 5px 0; }
.hotkey-name { font-size: 0.8125rem; color: var(--text-primary); }
.hotkey-field { height: 32px; padding: 0 12px; background: var(--bg-primary); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.8125rem; font-weight: 600; cursor: pointer; }
.hotkey-field:hover { border-color: var(--border-hover); }
.hotkey-field.empty { color: var(--text-secondary); font-weight: 500; }
.hotkey-field.capturing { border-color: var(--accent); color: var(--accent); box-shadow: 0 0 0 2px rgba(var(--accent-rgb), 0.2); }
.hotkey-clear { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; padding: 0; background: transparent; border: 0; border-radius: var(--radius-sm); color: var(--text-secondary); cursor: pointer; }
.hotkey-clear:hover:not(:disabled) { background: var(--bg-tertiary); color: var(--text-primary); }
.hotkey-clear:disabled { opacity: 0.35; cursor: default; }
.hotkey-message { grid-column: 1 / -1; margin: 0; font-size: 0.78rem; line-height: 1.5; color: var(--record); }
.hotkey-reset { margin-top: 4px; padding: 0; background: none; border: 0; color: var(--accent); font-size: 0.78rem; cursor: pointer; }
.hotkey-reset:hover { text-decoration: underline; }
</style>
