<template>
  <div class="export-panel">
    <div v-if="sessionStore.currentSessionId" class="export-form">
      <div class="form-group">
        <label>会话 ID</label>
        <input 
          v-model="sessionId" 
          type="text" 
          :placeholder="sessionStore.currentSessionId || ''"
        />
      </div>
      <div class="form-group">
        <label>字幕时长 (毫秒)</label>
        <input v-model.number="subtitleDuration" type="number" />
      </div>
      <button @click="handleExport" class="btn btn-primary" :disabled="exporting">
        {{ exporting ? '导出中...' : '导出 SRT' }}
      </button>
      <div v-if="exportPath" class="export-result">
        导出成功: {{ exportPath }}
      </div>
    </div>
    <div v-else class="empty-state">
      请先开始一个会话
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useSessionStore } from '@/shared/stores/session'
import * as ipc from '@/shared/ipc'

const sessionStore = useSessionStore()
const sessionId = ref('')
const subtitleDuration = ref(1500)
const exporting = ref(false)
const exportPath = ref('')

const handleExport = async () => {
  if (!sessionId.value && !sessionStore.currentSessionId) {
    return
  }
  
  exporting.value = true
  try {
    const path = await ipc.exportSrt(
      sessionId.value || sessionStore.currentSessionId || '',
      subtitleDuration.value
    )
    exportPath.value = path
  } catch (error) {
    console.error('Export failed:', error)
  } finally {
    exporting.value = false
  }
}
</script>

<style scoped>
.export-panel {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.export-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.form-group label {
  font-size: 0.9rem;
  color: var(--text-secondary);
}

.form-group input {
  padding: 0.5rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-primary);
}

.btn {
  padding: 0.5rem 1rem;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 0.9rem;
}

.btn-primary {
  background: var(--accent);
  color: white;
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.export-result {
  padding: 0.75rem;
  background: var(--bg-tertiary);
  border-radius: 4px;
  font-size: 0.85rem;
  color: var(--success);
}

.empty-state {
  padding: 2rem;
  text-align: center;
  color: var(--text-secondary);
}
</style>

