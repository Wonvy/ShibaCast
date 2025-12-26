<template>
  <div class="preset-manager">
    <div class="preset-list">
      <div 
        v-for="preset in presetStore.presets" 
        :key="preset.preset_id"
        class="preset-item"
        :class="{ active: presetStore.activePreset?.preset_id === preset.preset_id }"
        @click="handleSelectPreset(preset.preset_id)"
      >
        <div class="preset-name">{{ preset.name }}</div>
        <div class="preset-meta">
          <span v-if="preset.app_id">{{ preset.app_id }}</span>
          <span>{{ preset.mappings.length }} 个映射</span>
        </div>
      </div>
      <div v-if="presetStore.presets.length === 0" class="empty-state">
        暂无预设，请导入预设文件
      </div>
    </div>
    <div class="preset-actions">
      <button @click="handleImport" class="btn btn-secondary">导入预设</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { usePresetStore } from '@/shared/stores/preset'
import { open } from '@tauri-apps/plugin-dialog'

const presetStore = usePresetStore()

const handleSelectPreset = async (presetId: string) => {
  await presetStore.setActive(presetId)
}

const handleImport = async () => {
  const file = await open({
    filters: [{ name: 'JSON', extensions: ['json'] }],
  })
  
  if (file && typeof file === 'string') {
    await presetStore.importPreset(file)
  }
}
</script>

<style scoped>
.preset-manager {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.preset-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  max-height: 300px;
  overflow-y: auto;
}

.preset-item {
  padding: 0.75rem;
  background: var(--bg-tertiary);
  border-radius: 4px;
  cursor: pointer;
  transition: background 0.2s;
}

.preset-item:hover {
  background: #4a4a4a;
}

.preset-item.active {
  background: var(--accent);
  color: white;
}

.preset-name {
  font-weight: 500;
  margin-bottom: 0.25rem;
}

.preset-meta {
  font-size: 0.85rem;
  opacity: 0.7;
  display: flex;
  gap: 0.5rem;
}

.empty-state {
  padding: 2rem;
  text-align: center;
  color: var(--text-secondary);
}

.preset-actions {
  display: flex;
  gap: 0.5rem;
}

.btn {
  padding: 0.5rem 1rem;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 0.9rem;
}

.btn-secondary {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}
</style>

