<template>
  <!-- 保存/更新自定义风格对话框 -->
  <div v-if="showSave" class="modal-overlay" @click.self="emit('close-save')">
    <div class="modal-card" role="dialog" aria-modal="true">
      <header class="modal-header">
        <h3>{{ isUpdating ? t('keys.updateStyleTitle') : t('keys.saveStyleTitle') }}</h3>
        <button type="button" class="icon-close" @click="emit('close-save')"><X :size="16" /></button>
      </header>
      <div class="modal-body">
        <label class="field-group">
          <span>{{ t('keys.styleName') }}</span>
          <input
            :value="styleName"
            type="text"
            class="field-input"
            :placeholder="t('keys.styleNamePlaceholder')"
            @input="emit('update:styleName', ($event.target as HTMLInputElement).value)"
            @keyup.enter="emit('save')"
          />
        </label>
      </div>
      <footer class="modal-footer">
        <button type="button" class="btn-secondary" @click="emit('close-save')">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary" @click="emit('save')">{{ t('common.save') }}</button>
      </footer>
    </div>
  </div>

  <!-- 管理自定义风格对话框 -->
  <div v-if="showManage" class="modal-overlay" @click.self="closeManage">
    <div class="modal-card modal-wide" role="dialog" aria-modal="true">
      <header class="modal-header">
        <h3>{{ t('keys.manageStylesTitle') }}</h3>
        <button type="button" class="icon-close" @click="closeManage"><X :size="16" /></button>
      </header>
      <div class="modal-body">
        <div v-if="customStyles.length === 0" class="empty-state">
          <p>{{ t('keys.noStyles') }}</p>
        </div>
        <div v-else class="style-list">
          <div
            v-for="style in customStyles"
            :key="style.id"
            class="style-item"
            :class="{ active: currentId === style.id }"
          >
            <div class="style-info">
              <div class="style-name">{{ style.name }}</div>
              <div class="style-meta">
                {{ t('keys.createdAt', { date: formatDate(style.createdAt) }) }}
                <span v-if="style.updatedAt !== style.createdAt">
                  {{ t('keys.updatedAt', { date: formatDate(style.updatedAt) }) }}
                </span>
              </div>
            </div>
            <div class="style-actions">
              <button type="button" class="btn-icon" :title="t('common.import')" @click="emit('load', style.id)">
                <ArrowDownTrayIcon class="icon-xs" />
              </button>
              <button type="button" class="btn-icon" :title="t('keys.update')" @click="emit('edit', style)">
                <PencilIcon class="icon-xs" />
              </button>
              <button
                type="button"
                class="btn-icon danger"
                :class="{ confirming: pendingDeleteId === style.id }"
                :title="pendingDeleteId === style.id ? t('library.deleteConfirm') : t('common.delete')"
                @click="onDeleteClick(style.id)"
              >
                <TrashIcon class="icon-xs" />
                <span v-if="pendingDeleteId === style.id" class="confirm-text">{{ t('common.delete') }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
      <footer class="modal-footer">
        <button type="button" class="btn-secondary" @click="closeManage">{{ t('common.close') }}</button>
      </footer>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { t, locale } from '@/shared/i18n'
import { X, Download as ArrowDownTrayIcon, Pencil as PencilIcon, Trash2 as TrashIcon } from '@lucide/vue'
import type { SavedCustomStyle } from './ShortcutWindowPanel.vue'

defineProps<{
  showSave: boolean
  showManage: boolean
  isUpdating: boolean
  styleName: string
  customStyles: SavedCustomStyle[]
  currentId: string | null
}>()

const emit = defineEmits<{
  'close-save': []
  'close-manage': []
  'update:styleName': [value: string]
  save: []
  load: [id: string]
  edit: [style: SavedCustomStyle]
  delete: [id: string]
}>()

const pendingDeleteId = ref<string | null>(null)

function onDeleteClick(id: string) {
  if (pendingDeleteId.value === id) {
    pendingDeleteId.value = null
    emit('delete', id)
  } else {
    pendingDeleteId.value = id
  }
}

function closeManage() {
  pendingDeleteId.value = null
  emit('close-manage')
}

function formatDate(timestamp: number) {
  return new Date(timestamp).toLocaleString(locale.value, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: rgba(0, 0, 0, 0.68);
  backdrop-filter: blur(4px);
}

.modal-card {
  width: 100%;
  max-width: 420px;
  max-height: 86vh;
  display: flex;
  flex-direction: column;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
}

.modal-wide {
  max-width: 560px;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.9rem 1.2rem;
  border-bottom: 1px solid var(--border);
}

.modal-header h3 {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--text-primary);
}

.icon-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  background: transparent;
  border: 0;
  border-radius: 6px;
  color: var(--text-tertiary);
  cursor: pointer;
}

.icon-close:hover {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.modal-body {
  padding: 1.2rem;
  overflow-y: auto;
  flex: 1;
}

.modal-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.5rem;
  padding: 0.85rem 1.2rem;
  border-top: 1px solid var(--border);
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.field-group span {
  font-size: 0.78rem;
  font-weight: 500;
  color: var(--text-secondary);
}

.field-input {
  padding: 0.5rem 0.7rem;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font-size: 0.8125rem;
}

.field-input:focus {
  outline: none;
  border-color: var(--accent);
}

.btn-primary,
.btn-secondary {
  padding: 0.42rem 0.9rem;
  border-radius: var(--radius-sm);
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
}

.btn-primary {
  background: var(--accent);
  border: 1px solid var(--accent);
  color: var(--accent-contrast);
  font-weight: 600;
}

.btn-secondary {
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  color: var(--text-primary);
}

.btn-secondary:hover {
  background: var(--bg-elevated);
}

.empty-state {
  padding: 2rem 1rem;
  text-align: center;
  color: var(--text-tertiary);
  font-size: 0.8125rem;
}

.style-list {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.style-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.65rem 0.85rem;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}

.style-item.active {
  border-color: var(--accent);
}

.style-info {
  flex: 1;
  min-width: 0;
}

.style-name {
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.style-meta {
  font-size: 0.75rem;
  color: var(--text-tertiary);
  margin-top: 2px;
}

.style-actions {
  display: flex;
  align-items: center;
  gap: 0.3rem;
}

.btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  min-width: 28px;
  height: 28px;
  padding: 0 0.4rem;
  background: transparent;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 0.75rem;
  cursor: pointer;
}

.btn-icon:hover {
  background: var(--bg-tertiary);
  color: var(--text-primary);
  border-color: var(--border-hover);
}

.btn-icon.danger:hover,
.btn-icon.danger.confirming {
  background: rgba(var(--record-rgb), 0.14);
  border-color: rgba(var(--record-rgb), 0.4);
  color: var(--record);
}

.confirm-text {
  font-size: 0.75rem;
  font-weight: 600;
}

.icon-xs {
  width: 14px;
  height: 14px;
}
</style>
