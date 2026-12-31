<template>
  <div class="toast-host" aria-live="polite">
    <TransitionGroup name="toast">
      <div v-for="toast in toasts" :key="toast.id" :class="['toast', toast.kind]" :role="toast.kind === 'error' ? 'alert' : 'status'">
        <component :is="icons[toast.kind]" class="toast-icon" :size="16" />
        <span class="toast-text">{{ toast.text }}</span>
        <button type="button" class="toast-close" :aria-label="t('common.close')" @click="dismissToast(toast.id)"><X :size="14" /></button>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup lang="ts">
import { CircleAlert, CircleCheck, Info, X } from '@lucide/vue'
import { toasts, dismissToast } from '@/shared/toast'
import { t } from '@/shared/i18n'

const icons = { error: CircleAlert, info: Info, success: CircleCheck }
</script>

<style scoped>
.toast-host { position: fixed; left: 50%; bottom: calc(var(--status-bar-height, 0px) + var(--bottom-nav-height, 0px) + 16px); z-index: 10000; display: flex; flex-direction: column; gap: 8px; width: min(520px, calc(100vw - 32px)); transform: translateX(-50%); pointer-events: none; }
.toast { display: flex; align-items: flex-start; gap: 10px; padding: 11px 12px; background: var(--bg-elevated); border: 1px solid var(--border-hover); border-radius: var(--radius-md); box-shadow: var(--shadow-lg); color: var(--text-primary); font-size: 0.8125rem; line-height: 1.55; pointer-events: auto; }
.toast.error { border-color: rgba(var(--record-rgb), 0.55); }
.toast-icon { flex-shrink: 0; margin-top: 2px; color: var(--accent); }
.toast.error .toast-icon { color: var(--record); }
.toast.success .toast-icon { color: var(--success); }
/* 报错可能带多行的技术细节：保留换行，过长时在提示条内滚动 */
.toast-text { flex: 1; min-width: 0; max-height: 9.5em; overflow-y: auto; white-space: pre-wrap; word-break: break-word; }
.toast-close { flex-shrink: 0; display: flex; padding: 3px; background: none; border: 0; border-radius: 4px; color: var(--text-tertiary); cursor: pointer; }
.toast-close:hover { color: var(--text-primary); background: var(--bg-tertiary); }
.toast-enter-active, .toast-leave-active { transition: opacity 0.18s ease, transform 0.18s ease; }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateY(8px); }
</style>
