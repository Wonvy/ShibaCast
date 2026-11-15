<template>
  <Transition name="fade">
    <div v-if="show" class="preset-editor-overlay" @click.self="handleCancel">
      <div class="preset-editor-modal">
        <div class="preset-editor-header">
          <div class="header-left">
            <div class="preset-icon">
              <PencilIcon />
            </div>
            <div class="header-text">
              <h2>{{ t('presetEditor.title') }}</h2>
              <p class="preset-filename">{{ localPreset.name }}</p>
            </div>
          </div>
          
          <div class="header-tabs">
            <button 
              class="tab-btn" 
              :class="{ active: activeTab === 'visual' }"
              @click="switchTab('visual')"
            >
              <QueueListIcon class="icon-xs" />
              <span>{{ t('presetEditor.visual') }}</span>
            </button>
            <button 
              class="tab-btn" 
              :class="{ active: activeTab === 'json' }"
              @click="switchTab('json')"
            >
              <CodeBracketIcon class="icon-xs" />
              <span>{{ t('presetEditor.json') }}</span>
            </button>
          </div>

          <button @click="handleCancel" class="close-btn" :title="t('presetEditor.closeTip')">
            <XMarkIcon class="icon" />
          </button>
        </div>
        
        <div class="preset-editor-content">
          <!-- 可视化编辑面板 -->
          <div v-if="activeTab === 'visual'" class="visual-editor custom-scrollbar">
            <div class="editor-section">
              <h3>{{ t('presetEditor.basics') }}</h3>
              <div class="form-grid">
                <div class="form-group">
                  <label>{{ t('presetEditor.name') }}</label>
                  <input v-model="localPreset.name" type="text" :placeholder="t('presetEditor.namePlaceholder')" />
                </div>
                <div class="form-group">
                  <label>{{ t('presetEditor.appName') }}</label>
                  <input v-model="localPreset.app_name" type="text" :placeholder="t('presetEditor.appNamePlaceholder')" />
                </div>
                <div class="form-group full-width">
                  <label>{{ t('presetEditor.appIcon') }}</label>
                  <div class="icon-input-container">
                    <div class="icon-preview" v-if="localPreset.app_icon">
                      <img 
                        v-if="localPreset.app_icon.startsWith('data:image')" 
                        :src="localPreset.app_icon" 
                        :alt="t('presetEditor.iconPreview')"
                        class="icon-preview-img"
                      />
                      <div 
                        v-else 
                        class="icon-preview-svg" 
                        v-html="localPreset.app_icon"
                      ></div>
                    </div>
                    <textarea 
                      v-model="localPreset.app_icon" 
                      type="text" 
                      :placeholder="t('presetEditor.iconPlaceholder')"
                      class="icon-input"
                      rows="3"
                    ></textarea>
                  </div>
                  <p class="input-hint">{{ t('presetEditor.iconHint') }}</p>
                </div>
                <div class="form-group full-width">
                  <label>{{ t('presetEditor.boundApp') }}</label>
                  <div class="binding-input">
                    <input v-model="localPreset.exe_path" type="text" :placeholder="t('presetEditor.boundAppPlaceholder')" />
                    <div class="binding-actions">
                      <button @click="handleBrowseExe" class="btn-browse">{{ t('presetEditor.browse') }}</button>
                    </div>
                  </div>
                  <p class="input-hint">{{ t('presetEditor.boundAppHint') }}</p>
                </div>
              </div>
            </div>

            <div class="editor-section">
              <div class="section-header">
                <h3>{{ t('presetEditor.mappings', { count: localPreset.mappings.length }) }}</h3>
                <button @click="handleAddMapping" class="btn-add">
                  <PlusIcon class="icon-xs" />
                  <span>{{ t('presetEditor.addMapping') }}</span>
                </button>
              </div>
              
              <div class="mappings-list">
                <div v-for="(mapping, index) in localPreset.mappings" :key="index" class="mapping-item">
                  <div class="mapping-keys-section">
                    <label class="keys-label">{{ t('presetEditor.keys') }}</label>
                    <input 
                      v-model="mapping.keys" 
                      type="text" 
                      placeholder="Ctrl+S" 
                      @keydown.prevent="handleKeyCapture($event, index)" 
                      class="keys-input"
                    />
                    <div class="click-count-badge">
                      <span class="click-count-label">{{ t('presetEditor.useCount') }}</span>
                      <span class="click-count-value">{{ mapping.click_count ?? 0 }}</span>
                    </div>
                  </div>
                  <div class="mapping-fields">
                    <div class="form-group">
                      <label>{{ t('presetEditor.label') }}</label>
                      <input v-model="mapping.label" type="text" :placeholder="t('presetEditor.labelPlaceholder')" />
                    </div>
                    <div class="form-group">
                      <label>{{ t('presetEditor.description') }}</label>
                      <input v-model="mapping.description" type="text" :placeholder="t('presetEditor.descriptionPlaceholder')" />
                    </div>
                  </div>
                  <div class="mapping-actions">
                    <button @click="handleRemoveMapping(index)" class="btn-remove" :title="t('common.delete')">
                      <TrashIcon class="icon-sm" />
                    </button>
                  </div>
                </div>
                
                <div v-if="localPreset.mappings.length === 0" class="mapping-empty">
                  {{ t('presetEditor.emptyMappings') }}
                </div>
              </div>
            </div>
          </div>

          <!-- JSON 编辑面板 -->
          <div v-show="activeTab === 'json'" class="json-editor">
            <div class="editor-toolbar">
              <div class="toolbar-hint">
                <span class="key-hint">Ctrl + S</span> {{ t('common.save') }}
              </div>
              <div class="toolbar-status" v-if="isValid === false">
                <ExclamationTriangleIcon class="err-icon" />
                {{ t('presetEditor.jsonError') }}
              </div>
            </div>
            <div class="editor-main">
              <div ref="editorContainer" class="monaco-editor-container"></div>
            </div>
          </div>
        </div>
        
        <div class="preset-editor-footer">
          <div class="footer-left">
            <span class="editor-hint">{{ t('presetEditor.savedAfterSave') }}</span>
          </div>
          <div class="footer-actions">
            <button @click="handleCancel" class="btn btn-ghost">{{ t('common.cancel') }}</button>
            <button @click="handleSave" class="btn btn-primary" :disabled="!isValid">
              {{ t('presetEditor.saveChanges') }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { showToast } from '@/shared/toast'
import { t } from '@/shared/i18n'
import { ref, onUnmounted, watch, nextTick, reactive } from 'vue'
import loader from '@monaco-editor/loader'
import type { editor } from 'monaco-editor'
import type { Preset } from '@/shared/types'
import * as ipc from '@/shared/ipc'
import { X as XMarkIcon, Pencil as PencilIcon, TriangleAlert as ExclamationTriangleIcon, ListOrdered as QueueListIcon, Code as CodeBracketIcon, Plus as PlusIcon, Trash2 as TrashIcon } from '@lucide/vue'
import { open } from '@tauri-apps/plugin-dialog'

const props = defineProps<{
  show: boolean
  preset: Preset | null
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const activeTab = ref<'visual' | 'json'>('visual')
const editorContainer = ref<HTMLDivElement | null>(null)
let editorInstance: editor.IStandaloneCodeEditor | null = null
const isValid = ref(true)


// 本地可编辑的预设数据副本
const localPreset = reactive<Preset>({
  preset_id: '',
  name: '',
  mappings: []
})

// 初始化本地副本
const refreshPresetData = async () => {
  if (props.preset) {
    // 重新加载预设数据以获取最新的点击次数
    const presets = await ipc.listPresets()
    const updatedPreset = presets.find(p => p.preset_id === props.preset?.preset_id)
    if (updatedPreset) {
      const cloned = JSON.parse(JSON.stringify(updatedPreset))
      // 确保每个映射都有 click_count 字段
      if (cloned.mappings && Array.isArray(cloned.mappings)) {
        cloned.mappings = cloned.mappings.map((m: any) => ({
          ...m,
          click_count: m.click_count ?? 0
        }))
        // 按点击次数排序（降序）
        cloned.mappings.sort((a: any, b: any) => {
          const aCount = a.click_count || 0
          const bCount = b.click_count || 0
          return bCount - aCount
        })
      }
      Object.assign(localPreset, cloned)
    }
  }
}

watch(() => props.preset, (newPreset) => {
  if (newPreset) {
    refreshPresetData()
  }
}, { immediate: true })

// 定期刷新点击次数（每2秒）
let refreshInterval: number | null = null
watch(() => props.show, (isShow) => {
  if (isShow) {
    // 打开编辑器时立即刷新一次
    refreshPresetData()
    // 设置定时刷新
    refreshInterval = window.setInterval(() => {
      refreshPresetData()
    }, 2000)
  } else {
    // 关闭编辑器时清除定时器
    if (refreshInterval !== null) {
      clearInterval(refreshInterval)
      refreshInterval = null
    }
  }
})

onUnmounted(() => {
  if (refreshInterval !== null) {
    clearInterval(refreshInterval)
  }
})

const switchTab = async (tab: 'visual' | 'json') => {
  if (activeTab.value === tab) return
  
  if (tab === 'json') {
    // 从可视化同步到 JSON
    activeTab.value = tab
    await nextTick()
    if (!editorInstance) {
      await initEditor()
    }
    editorInstance?.setValue(JSON.stringify(localPreset, null, 2))
  } else {
    // 从 JSON 同步到可视化
    if (editorInstance) {
      try {
        const content = editorInstance.getValue()
        const parsed = JSON.parse(content)
        Object.assign(localPreset, parsed)
        activeTab.value = tab
      } catch (e) {
        showToast(t('presetEditor.fixJsonFirst'))
      }
    } else {
      activeTab.value = tab
    }
  }
}

const handleCancel = () => {
  emit('close')
}

const handleSave = async () => {
  let finalPreset: Preset
  
  if (activeTab.value === 'json' && editorInstance) {
    try {
      finalPreset = JSON.parse(editorInstance.getValue())
    } catch (e) {
      showToast(t('presetEditor.jsonError'))
      return
    }
  } else {
    finalPreset = JSON.parse(JSON.stringify(localPreset))
  }
  
  try {
    // 验证预设格式
    if (!finalPreset.preset_id || !finalPreset.name || !Array.isArray(finalPreset.mappings)) {
      showToast(t('presetEditor.invalidPreset'))
      return
    }
    
    // 确保 click_count 字段存在（如果不存在则设为 0）
    finalPreset.mappings = finalPreset.mappings.map(m => ({
      ...m,
      click_count: m.click_count ?? 0
    }))
    
    await ipc.savePreset(finalPreset)
    emit('saved')
    emit('close')
  } catch (error) {
    console.error('Failed to save preset:', error)
    showToast(t('presetEditor.saveFailed', { error: String(error) }))
  }
}

// 可视化编辑操作
const handleAddMapping = () => {
  localPreset.mappings.push({
    keys: '',
    label: '',
    description: '',
    tags: [],
    click_count: 0
  })
}

const handleRemoveMapping = (index: number) => {
  localPreset.mappings.splice(index, 1)
}

const handleBrowseExe = async () => {
  const selected = await open({
    multiple: false,
    filters: [{ name: 'Executable', extensions: ['exe'] }]
  })
  if (selected && typeof selected === 'string') {
    // 只保存exe文件名，不保存完整路径
    const fileName = selected.split(/[\\/]/).pop() || ''
    localPreset.exe_path = fileName.toLowerCase() // 统一转为小写便于匹配
    // 尝试从文件名中提取应用名称和 ID
    if (fileName && !localPreset.name) {
      localPreset.name = t('presetEditor.defaultNameSuffix', { name: fileName.replace(/\.exe$/i, '') })
    }
    if (fileName) {
      // app_name 应该设置为实际的 exe 文件名
      localPreset.app_name = fileName.toLowerCase()
    }
  }
}

const handleKeyCapture = (e: KeyboardEvent, index: number) => {
  // 简单的按键捕获逻辑
  const modifiers = []
  if (e.ctrlKey) modifiers.push('Ctrl')
  if (e.altKey) modifiers.push('Alt')
  if (e.shiftKey) modifiers.push('Shift')
  if (e.metaKey) modifiers.push('Win')
  
  const key = e.key
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) {
    localPreset.mappings[index].keys = modifiers.join('+')
    return
  }
  
  let keyName = key.toUpperCase()
  if (key === ' ') keyName = 'Space'
  
  const allKeys = [...modifiers]
  if (!allKeys.includes(keyName)) {
    allKeys.push(keyName)
  }
  
  localPreset.mappings[index].keys = allKeys.join('+')
}

// Monaco Editor 逻辑
const initEditor = async () => {
  if (!editorContainer.value) return
  
  try {
    const monaco = await loader.init()
    
    if (editorInstance) {
      editorInstance.dispose()
      editorInstance = null
    }
    
    editorInstance = monaco.editor.create(editorContainer.value, {
      value: JSON.stringify(localPreset, null, 2),
      language: 'json',
      theme: 'vs-dark',
      automaticLayout: true,
      minimap: { enabled: true },
      scrollBeyondLastLine: false,
      fontSize: 14,
      lineNumbers: 'on',
      wordWrap: 'on',
      formatOnPaste: true,
      formatOnType: true,
      padding: { top: 10, bottom: 10 },
    })

    const editor = editorInstance
    if (!editor) return

    editor.onDidChangeModelContent(() => {
      try {
        JSON.parse(editor.getValue())
        isValid.value = true
      } catch {
        isValid.value = false
      }
    })

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      if (isValid.value) handleSave()
    })

  } catch (error) {
    console.error('Failed to initialize Monaco Editor:', error)
  }
}

watch(() => props.show, async (newVal) => {
  if (newVal) {
    activeTab.value = 'visual'
  } else if (editorInstance) {
    editorInstance.dispose()
    editorInstance = null
  }
})

onUnmounted(() => {
  if (editorInstance) {
    editorInstance.dispose()
    editorInstance = null
  }
})
</script>

<style scoped>
.preset-editor-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.75);
  display: flex;
  align-items: stretch;
  justify-content: stretch;
  z-index: 2000;
  backdrop-filter: blur(8px);
  padding: 0;
  box-sizing: border-box;
  overflow: hidden;
}

.fade-enter-active, .fade-leave-active {
  transition: opacity 0.25s ease, backdrop-filter 0.25s ease;
}

.fade-enter-from, .fade-leave-to {
  opacity: 0;
  backdrop-filter: blur(0px);
}

.preset-editor-modal {
  width: 100%;
  height: 100%;
  background: var(--bg-primary);
  border: none;
  border-radius: 0;
  display: flex;
  flex-direction: column;
  box-shadow: none;
  overflow: hidden;
  margin: 0;
}

.preset-editor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 1.25rem;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border);
  gap: 1.5rem;
  flex-shrink: 0;
  min-height: 60px;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 0;
  flex: 1;
  overflow: hidden;
}

.preset-icon {
  width: 32px;
  height: 32px;
  background: var(--bg-tertiary);
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--accent);
}

.preset-icon svg { width: 16px; height: 16px; }

.header-text {
  min-width: 0;
  flex: 1;
  overflow: hidden;
}

.header-text h2 { 
  margin: 0; 
  font-size: 0.95rem; 
  font-weight: 700; 
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.preset-filename { 
  margin: 0; 
  font-size: 0.75rem; 
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.header-tabs {
  display: flex;
  background: var(--bg-tertiary);
  padding: 0.25rem;
  border-radius: 8px;
  gap: 0.25rem;
  flex-shrink: 0;
  margin: 0 1rem;
}

.tab-btn {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.45rem 1.25rem;
  border: none;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
  border-radius: 6px;
  transition: all 0.2s;
  white-space: nowrap;
}

.tab-btn.active {
  background: var(--bg-primary);
  color: var(--accent);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
}

.close-btn {
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 0.4rem;
  border-radius: 6px;
  color: var(--text-secondary);
}

.preset-editor-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  background: #1e1e1e;
  overflow: hidden;
  min-height: 0;
  position: relative;
}

.visual-editor {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 1.25rem;
  overflow-y: auto;
  overflow-x: hidden;
  background: var(--bg-primary);
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.editor-section {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.editor-section h3 {
  margin: 0;
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  opacity: 0.8;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
  gap: 1.25rem;
  padding: 1.5rem;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  width: 100%;
  box-sizing: border-box;
}

@media (max-width: 768px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.form-group.full-width { grid-column: span 2; position: relative; }

.form-group label {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.02em;
}

.form-group input {
  padding: 0.5rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.85rem;
  transition: all 0.2s;
  width: 100%;
  box-sizing: border-box;
  min-width: 0;
}

.form-group input:focus {
  outline: none;
  border-color: var(--accent);
  background: var(--bg-primary);
  box-shadow: 0 0 0 2px rgba(var(--accent-rgb), 0.1);
}

.binding-input {
  display: flex;
  flex-direction: row;
  gap: 0.75rem;
  align-items: center;
  width: 100%;
  min-width: 0;
}

.binding-input input {
  flex: 1;
}

.binding-actions {
  display: flex;
  flex-shrink: 0;
}

.btn-browse {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  padding: 0.45rem 1rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}

.btn-browse:hover {
  background: var(--bg-elevated);
  border-color: var(--border-hover);
}

.input-hint {
  margin: 0;
  font-size: 0.75rem;
  color: var(--text-tertiary);
  font-style: italic;
}

.icon-input-container {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  width: 100%;
  box-sizing: border-box;
}

.icon-preview {
  width: 48px;
  height: 48px;
  border: 1px solid var(--border);
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-tertiary);
  overflow: hidden;
}

.icon-preview-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.icon-preview-svg {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.icon-preview-svg :deep(svg) {
  width: 100%;
  height: 100%;
}

.icon-input {
  padding: 0.5rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.8rem;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  resize: vertical;
  transition: all 0.2s;
  width: 100%;
  box-sizing: border-box;
  min-width: 0;
  word-break: break-all;
}

.icon-input:focus {
  outline: none;
  border-color: var(--accent);
  background: var(--bg-primary);
  box-shadow: 0 0 0 2px rgba(var(--accent-rgb), 0.1);
}

.mappings-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.mapping-item {
  display: flex;
  align-items: stretch;
  gap: 1rem;
  padding: 1rem;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 10px;
  transition: all 0.2s;
  min-width: 0;
  width: 100%;
  box-sizing: border-box;
}

.mapping-keys-section {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 180px;
  flex-shrink: 0;
  padding-right: 1rem;
  border-right: 2px solid var(--border);
}

.keys-label {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--accent);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.keys-input {
  padding: 0.75rem 1rem;
  background: var(--bg-tertiary);
  border: 2px solid var(--accent);
  border-radius: 8px;
  color: var(--text-primary);
  font-size: 1rem;
  font-weight: 700;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  text-align: center;
  transition: all 0.2s;
  letter-spacing: 0.05em;
}

.keys-input:focus {
  outline: none;
  border-color: var(--accent);
  background: var(--bg-primary);
  box-shadow: 0 0 0 4px rgba(var(--accent-rgb), 0.15);
  transform: scale(1.02);
}

.keys-input::placeholder {
  color: var(--text-tertiary);
  opacity: 0.5;
}

.click-count-badge {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 0.5rem;
  padding: 0.4rem 0.6rem;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 6px;
  font-size: 0.75rem;
}

.click-count-label {
  color: var(--text-secondary);
  font-weight: 500;
}

.click-count-value {
  color: var(--accent);
  font-weight: 700;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.9rem;
}

.mapping-fields {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(150px, 200px) 1fr;
  gap: 1rem;
  min-width: 0;
}

@media (max-width: 768px) {
  .mapping-item {
    flex-direction: column;
  }
  
  .mapping-keys-section {
    min-width: 100%;
    padding-right: 0;
    padding-bottom: 1rem;
    border-right: none;
    border-bottom: 2px solid var(--border);
  }
  
  .mapping-fields {
    grid-template-columns: 1fr;
  }
}

.mapping-fields .form-group { 
  gap: 0.4rem;
  min-width: 0;
}

.mapping-fields label {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mapping-fields input {
  padding: 0.5rem 0.75rem;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.85rem;
  width: 100%;
  min-width: 0;
  transition: all 0.2s;
}

.mapping-fields input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px rgba(var(--accent-rgb), 0.1);
}

.mapping-actions {
  display: flex;
  align-items: center;
  padding-left: 0.5rem;
  border-left: 1px solid var(--border);
}

.btn-remove {
  padding: 0.6rem;
  background: transparent;
  border: none;
  color: var(--text-tertiary);
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-remove:hover {
  background: rgba(255, 82, 82, 0.1);
  color: #ff5252;
}

.btn-add {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.4rem 0.75rem;
  background: var(--accent);
  color: var(--accent-contrast);
  border: none;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
}

.btn-remove {
  padding: 0.5rem;
  background: transparent;
  border: 1px solid transparent;
  color: #ff5252;
  border-radius: 6px;
  cursor: pointer;
}

.btn-remove:hover {
  background: rgba(255, 82, 82, 0.1);
  border-color: rgba(255, 82, 82, 0.2);
}

.mapping-empty {
  padding: 2rem;
  text-align: center;
  background: var(--bg-secondary);
  border: 2px dashed var(--border);
  border-radius: 10px;
  color: var(--text-tertiary);
  font-size: 0.8rem;
}

.json-editor {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
}

.editor-toolbar {
  height: 28px;
  background: #252526;
  border-bottom: 1px solid #333;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 0.75rem;
  font-size: 0.75rem;
}

.toolbar-hint { color: #888; }
.key-hint { background: #333; padding: 1px 4px; border-radius: 3px; color: #ccc; margin-right: 4px; }
.toolbar-status { display: flex; align-items: center; gap: 0.3rem; color: var(--error); font-weight: 500; }
.err-icon { width: 12px; height: 12px; }

.editor-main { flex: 1; position: relative; }
.monaco-editor-container { position: absolute; inset: 0; }

.preset-editor-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1.25rem 1.5rem;
  background: var(--bg-secondary);
  border-top: 1px solid var(--border);
  flex-shrink: 0;
  min-height: 60px;
  gap: 1rem;
}

@media (max-width: 768px) {
  .preset-editor-footer {
    flex-direction: column;
    align-items: stretch;
  }
  
  .footer-actions {
    width: 100%;
    display: flex;
    gap: 0.6rem;
  }
  
  .footer-actions .btn {
    flex: 1;
  }
}

.footer-left { font-size: 0.8rem; color: var(--text-secondary); font-style: italic; }
.footer-actions { display: flex; gap: 0.6rem; }

.btn {
  padding: 0.5rem 1rem;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.85rem;
  font-weight: 600;
  transition: all 0.2s ease;
}

.btn-ghost { background: transparent; color: var(--text-secondary); border: 1px solid var(--border); }
.btn-ghost:hover { background: var(--bg-tertiary); color: var(--text-primary); }
.btn-primary { background: var(--accent); color: var(--accent-contrast); box-shadow: 0 4px 12px rgba(var(--accent-rgb), 0.3); }
.btn-primary:hover:not(:disabled) { filter: brightness(1.1); transform: translateY(-1px); }
.btn-primary:disabled { opacity: 0.5; cursor: not-allowed; filter: grayscale(0.5); }

.icon-xs { width: 14px; height: 14px; }
.icon-sm { width: 16px; height: 16px; }
</style>
