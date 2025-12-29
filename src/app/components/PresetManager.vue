<template>
  <div class="preset-manager">
    <div class="header-actions">
      <h3>快捷键预设</h3>
      <div class="action-buttons">
        <button @click="handleRefresh" class="btn-icon-text" title="重新加载文件">
          <ArrowPathIcon class="icon" />
          <span>刷新</span>
        </button>
        <button @click="handleImport" class="btn-icon-text" title="导入 .json 预设">
          <FolderArrowDownIcon class="icon" />
          <span>导入</span>
        </button>
      </div>
    </div>

    <div class="preset-list custom-scrollbar">
      <div 
        v-for="preset in presetStore.presets" 
        :key="preset.preset_id"
        class="preset-card"
        :class="{ 
          'is-active': presetStore.activePreset?.preset_id === preset.preset_id,
          'is-enabled': preset.enabled 
        }"
        @click="handleSelectPreset(preset.preset_id)"
      >
        <div class="card-status-indicator"></div>
        <div class="preset-icon-container">
          <img 
            v-if="preset.app_icon && preset.app_icon.startsWith('data:image')" 
            :src="preset.app_icon" 
            :alt="preset.app_name || preset.name"
            class="preset-icon"
          />
          <div 
            v-else-if="preset.app_icon" 
            class="preset-icon preset-icon-svg" 
            v-html="preset.app_icon"
          ></div>
          <div v-else class="preset-icon preset-icon-placeholder">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
              <circle cx="8.5" cy="8.5" r="1.5"/>
              <polyline points="21 15 16 10 5 21"/>
            </svg>
          </div>
        </div>
        <div class="preset-info">
          <div class="preset-main">
            <span class="preset-name">{{ preset.name }}</span>
            <span v-if="presetStore.activePreset?.preset_id === preset.preset_id" class="active-badge">当前使用</span>
          </div>
          <div class="preset-details">
            <span class="app-name" v-if="preset.app_name">{{ preset.app_name }}</span>
            <span class="mapping-count">{{ preset.mappings.length }} 个快捷键</span>
          </div>
        </div>
        
        <div class="preset-controls" @click.stop>
          <button 
            @click="handleEditPreset(preset)"
            class="action-btn"
            title="编辑预设 (JSON)"
          >
            <PencilIcon class="icon" />
          </button>
          <label class="modern-toggle">
            <input 
              type="checkbox" 
              :checked="preset.enabled"
              @change="handleToggleEnabled(preset.preset_id)"
            />
            <span class="toggle-track">
              <span class="toggle-thumb"></span>
            </span>
          </label>
        </div>
      </div>

      <div v-if="presetStore.presets.length === 0" class="empty-placeholder">
        <div class="empty-icon">
          <FolderArrowDownIcon />
        </div>
        <p>暂无预设</p>
        <button @click="handleImport" class="btn-primary-small">立即导入</button>
      </div>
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
  height: 100%;
  gap: 1rem;
  padding: 1rem;
}

.header-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 0.75rem;
  border-bottom: 1px solid var(--border-light);
}

.header-actions h3 {
  margin: 0;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--text-primary);
}

.action-buttons {
  display: flex;
  gap: 0.4rem;
}

.btn-icon-text {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.3rem 0.6rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-secondary);
  font-size: 0.75rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.btn-icon-text:hover {
  background: var(--bg-elevated);
  border-color: var(--accent);
  color: var(--accent);
}

.btn-icon-text .icon {
  width: 13px;
  height: 13px;
}

.preset-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding-right: 0.4rem;
  min-height: 0;
  max-height: 100%;
}

.preset-card {
  position: relative;
  display: flex;
  align-items: center;
  padding: 0.6rem 0.8rem;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s ease;
  overflow: hidden;
  min-height: 64px;
  max-height: 64px;
  flex-shrink: 0;
}

.preset-card:hover {
  border-color: var(--border-hover);
  background: var(--bg-tertiary);
  transform: translateY(-1px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

.preset-card.is-active {
  border-color: var(--accent);
  background: var(--bg-active, rgba(var(--accent-rgb), 0.05));
}

.card-status-indicator {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: transparent;
  transition: all 0.2s ease;
}

.preset-card.is-enabled .card-status-indicator {
  background: var(--success);
}

.preset-card.is-active .card-status-indicator {
  background: var(--accent);
}

.preset-icon-container {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  margin-right: 0.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
}

.preset-icon {
  width: 32px;
  height: 32px;
  object-fit: contain;
  border-radius: 6px;
}

.preset-icon-svg {
  display: flex;
  align-items: center;
  justify-content: center;
}

.preset-icon-svg :deep(svg) {
  width: 100%;
  height: 100%;
}

.preset-icon-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  opacity: 0.4;
}

.preset-icon-placeholder svg {
  width: 18px;
  height: 18px;
  color: var(--text-tertiary);
}

.preset-info {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.preset-main {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.preset-name {
  font-weight: 600;
  color: var(--text-primary);
  font-size: 0.85rem;
}

.active-badge {
  font-size: 0.65rem;
  padding: 0.05rem 0.4rem;
  background: var(--accent);
  color: white;
  border-radius: 8px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.02em;
}

.preset-details {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  font-size: 0.75rem;
  color: var(--text-secondary);
}

.app-name {
  opacity: 0.7;
  font-weight: 500;
}

.mapping-count {
  opacity: 0.5;
}

.preset-controls {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.action-btn {
  background: transparent;
  border: none;
  color: var(--text-secondary);
  padding: 0.4rem;
  border-radius: 6px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s ease;
}

.action-btn:hover {
  background: var(--bg-elevated);
  color: var(--accent);
}

.action-btn .icon {
  width: 16px;
  height: 16px;
}

/* Modern Toggle Style */
.modern-toggle {
  position: relative;
  width: 32px;
  height: 18px;
  cursor: pointer;
}

.modern-toggle input {
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-track {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: var(--bg-tertiary);
  border-radius: 18px;
  transition: 0.3s;
  border: 1px solid var(--border);
}

.toggle-thumb {
  position: absolute;
  height: 12px;
  width: 12px;
  left: 2px;
  bottom: 2px;
  background: var(--text-secondary);
  border-radius: 50%;
  transition: 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.modern-toggle input:checked + .toggle-track {
  background: var(--success);
  border-color: var(--success);
}

.modern-toggle input:checked + .toggle-track .toggle-thumb {
  transform: translateX(14px);
  background: white;
}

.empty-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 4rem 2rem;
  text-align: center;
  background: var(--bg-secondary);
  border: 2px dashed var(--border);
  border-radius: 12px;
  color: var(--text-secondary);
  gap: 1rem;
}

.empty-icon {
  width: 48px;
  height: 48px;
  opacity: 0.2;
}

.empty-placeholder p {
  margin: 0;
  font-size: 0.9rem;
}

.btn-primary-small {
  background: var(--accent);
  color: white;
  border: none;
  padding: 0.5rem 1rem;
  border-radius: 6px;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
}

.btn-primary-small:hover {
  filter: brightness(1.1);
  transform: scale(1.02);
}

/* Custom Scrollbar */
.custom-scrollbar::-webkit-scrollbar {
  width: 6px;
}

.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}

.custom-scrollbar::-webkit-scrollbar-thumb {
  background: var(--border);
  border-radius: 10px;
}

.custom-scrollbar::-webkit-scrollbar-thumb:hover {
  background: var(--text-secondary);
}
</style>

