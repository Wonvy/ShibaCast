<template>
  <div class="preset-manager">
    <div class="preset-list">
      <div 
        v-for="preset in presetStore.presets" 
        :key="preset.preset_id"
        class="preset-item"
        :class="{ active: presetStore.activePreset?.preset_id === preset.preset_id, enabled: preset.enabled }"
      >
        <div class="preset-content" @click="handleSelectPreset(preset.preset_id)">
          <div class="preset-name">{{ preset.name }}</div>
          <div class="preset-meta">
            <span v-if="preset.app_id">{{ preset.app_id }}</span>
            <span>{{ preset.mappings.length }} 个映射</span>
          </div>
        </div>
        <div class="preset-actions-item">
          <button 
            @click.stop="handleEditPreset(preset)"
            class="btn-icon-only"
            title="编辑预设"
          >
            <PencilIcon class="icon" />
          </button>
          <label class="toggle-switch">
            <input 
              type="checkbox" 
              :checked="preset.enabled"
              @change="handleToggleEnabled(preset.preset_id)"
              @click.stop
            />
            <span class="toggle-slider"></span>
          </label>
        </div>
      </div>
      <div v-if="presetStore.presets.length === 0" class="empty-state">
        暂无预设，请导入预设文件
      </div>
    </div>
    <div class="preset-actions">
      <button @click="handleRefresh" class="btn btn-secondary">
        <ArrowPathIcon class="btn-icon" />
        <span>刷新预设</span>
      </button>
      <button @click="handleImport" class="btn btn-secondary">
        <FolderArrowDownIcon class="btn-icon" />
        <span>导入预设</span>
      </button>
    </div>
    
    <PresetEditor
      :show="showEditor"
      :preset="editingPreset"
      @close="handleEditorClose"
      @saved="handleEditorSaved"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { usePresetStore } from '@/shared/stores/preset'
import { open } from '@tauri-apps/plugin-dialog'
import { ArrowPathIcon, FolderArrowDownIcon, PencilIcon } from '@heroicons/vue/24/outline'
import PresetEditor from './PresetEditor.vue'
import type { Preset } from '@/shared/types'

const presetStore = usePresetStore()
const editingPreset = ref<Preset | null>(null)
const showEditor = ref(false)

// 组件挂载时自动加载预设
onMounted(async () => {
  await presetStore.loadPresets()
})

const handleSelectPreset = async (presetId: string) => {
  await presetStore.setActive(presetId)
}

const handleToggleEnabled = async (presetId: string) => {
  await presetStore.toggleEnabled(presetId)
}

const handleImport = async () => {
  const file = await open({
    filters: [{ name: 'JSON', extensions: ['json'] }],
  })
  
  if (file && typeof file === 'string') {
    await presetStore.importPreset(file)
    // 导入后重新加载预设列表
    await presetStore.loadPresets()
  }
}

const handleRefresh = async () => {
  await presetStore.loadPresets()
}

const handleEditPreset = (preset: Preset) => {
  editingPreset.value = preset
  showEditor.value = true
}

const handleEditorClose = () => {
  showEditor.value = false
  editingPreset.value = null
}

const handleEditorSaved = async () => {
  await presetStore.loadPresets()
}
</script>

<style scoped>
.preset-manager {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  height: 100%;
  overflow-y: auto;
}

.preset-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  flex: 1;
  overflow-y: auto;
  min-height: 0;
}

.preset-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  background: var(--bg-secondary);
  border-radius: 4px;
  border: 1px solid var(--border);
  transition: all 0.15s ease;
  gap: 0.75rem;
}

.preset-content {
  flex: 1;
  cursor: pointer;
}

.preset-item:hover {
  background: var(--bg-tertiary);
  border-color: var(--border-hover);
}

.preset-item.active .preset-content {
  color: var(--accent);
}

.preset-item.enabled {
  border-left: 2px solid var(--success);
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
  font-size: 0.875rem;
  font-weight: 500;
  transition: all 0.15s ease;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.btn-secondary {
  background: var(--bg-tertiary);
  color: var(--text-primary);
  border: 1px solid var(--border);
}

.btn-secondary:hover {
  background: var(--bg-elevated);
  border-color: var(--border-hover);
}

.btn-icon {
  width: 16px;
  height: 16px;
  margin-right: 0.5rem;
}

.btn {
  display: inline-flex;
  align-items: center;
}

.preset-actions-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.btn-icon-only {
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 0.375rem;
  border-radius: 4px;
  color: var(--text-secondary);
  transition: all 0.15s ease;
  display: flex;
  align-items: center;
  justify-content: center;
}

.btn-icon-only:hover {
  background: var(--bg-elevated);
  color: var(--accent);
}

.btn-icon-only .icon {
  width: 16px;
  height: 16px;
}

.toggle-switch {
  position: relative;
  display: inline-block;
  width: 36px;
  height: 20px;
}

.toggle-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: var(--bg-tertiary);
  border: 1px solid var(--border);
  transition: all 0.15s ease;
  border-radius: 10px;
}

.toggle-slider:before {
  position: absolute;
  content: "";
  height: 14px;
  width: 14px;
  left: 2px;
  bottom: 2px;
  background-color: var(--text-primary);
  transition: all 0.15s ease;
  border-radius: 50%;
}

.toggle-switch input:checked + .toggle-slider {
  background-color: var(--accent);
  border-color: var(--accent);
}

.toggle-switch input:checked + .toggle-slider:before {
  transform: translateX(16px);
}
</style>

