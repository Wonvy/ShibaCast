<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="show" class="preset-editor-overlay" @click.self="handleCancel">
      <div class="preset-editor-modal">
        <header class="preset-editor-header">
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
              type="button"
              class="tab-btn"
              :class="{ active: activeTab === 'visual' }"
              @click="switchTab('visual')"
            >
              <QueueListIcon class="icon-xs" />
              <span>{{ t('presetEditor.visual') }}</span>
            </button>
            <button
              type="button"
              class="tab-btn"
              :class="{ active: activeTab === 'json' }"
              @click="switchTab('json')"
            >
              <CodeBracketIcon class="icon-xs" />
              <span>{{ t('presetEditor.json') }}</span>
            </button>
          </div>

          <button type="button" @click="handleCancel" class="close-btn" :title="t('presetEditor.closeTip')">
            <XMarkIcon class="icon-sm" />
          </button>
        </header>

        <div class="preset-editor-content">
          <div v-if="activeTab === 'visual'" class="visual-editor">
            <div class="visual-inner">
              <section class="editor-section">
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
                    <label>{{ t('presetEditor.boundApp') }}</label>
                    <div class="binding-input">
                      <input v-model="localPreset.exe_path" type="text" :placeholder="t('presetEditor.boundAppPlaceholder')" />
                      <button type="button" @click="handleBrowseExe" class="btn-browse">{{ t('presetEditor.browse') }}</button>
                    </div>
                    <p class="input-hint">{{ t('presetEditor.boundAppHint') }}</p>
                  </div>
                  <div class="form-group full-width">
                    <label>{{ t('presetEditor.appIcon') }}</label>
                    <div class="icon-input-container">
                      <div class="icon-preview" v-if="localPreset.app_icon && (localPreset.app_icon.startsWith('data:image') || sanitizeSvgIcon(localPreset.app_icon))">
                        <img
                          v-if="localPreset.app_icon.startsWith('data:image')"
                          :src="localPreset.app_icon"
                          :alt="t('presetEditor.iconPreview')"
                          class="icon-preview-img"
                        />
                        <div
                          v-else
                          class="icon-preview-svg"
                          v-html="sanitizeSvgIcon(localPreset.app_icon)"
                        ></div>
                      </div>
                      <textarea
                        v-model="localPreset.app_icon"
                        :placeholder="t('presetEditor.iconPlaceholder')"
                        class="icon-input"
                        rows="2"
                      ></textarea>
                    </div>
                    <p class="input-hint">{{ t('presetEditor.iconHint') }}</p>
                  </div>
                </div>
              </section>

              <section class="editor-section">
                <div class="section-header">
                  <h3>{{ t('presetEditor.mappings', { count: localPreset.mappings.length }) }}</h3>
                  <button type="button" @click="handleAddMapping" class="btn-add">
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
                      <button type="button" @click="handleRemoveMapping(index)" class="btn-remove" :title="t('common.delete')">
                        <TrashIcon class="icon-sm" />
                      </button>
                    </div>
                  </div>

                  <div v-if="localPreset.mappings.length === 0" class="mapping-empty">
                    {{ t('presetEditor.emptyMappings') }}
                  </div>
                </div>
              </section>
            </div>
          </div>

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

        <footer class="preset-editor-footer">
          <span class="footer-left">{{ t('presetEditor.savedAfterSave') }}</span>
          <div class="footer-actions">
            <button type="button" @click="handleCancel" class="btn btn-ghost">{{ t('common.cancel') }}</button>
            <button type="button" @click="handleSave" class="btn btn-primary" :disabled="!isValid">
              {{ t('presetEditor.saveChanges') }}
            </button>
          </div>
        </footer>
      </div>
    </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { showToast } from '@/shared/toast'
import { t } from '@/shared/i18n'
import { sanitizeSvgIcon } from '@/shared/sanitizeSvg'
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

const localPreset = reactive<Preset>({
  preset_id: '',
  name: '',
  mappings: [],
})

/** 打开弹窗时完整初始化一次可编辑副本（按使用次数初始排序）。 */
const loadInitialPreset = async () => {
  if (!props.preset) return
  const presets = await ipc.listPresets().catch(() => [])
  const source = presets.find(p => p.preset_id === props.preset?.preset_id) ?? props.preset
  const cloned = JSON.parse(JSON.stringify(source)) as Preset
  if (Array.isArray(cloned.mappings)) {
    cloned.mappings = cloned.mappings
      .map(m => ({ ...m, click_count: m.click_count ?? 0 }))
      .sort((a, b) => (b.click_count || 0) - (a.click_count || 0))
  } else {
    cloned.mappings = []
  }
  localPreset.preset_id = cloned.preset_id
  localPreset.name = cloned.name
  localPreset.app_name = cloned.app_name
  localPreset.app_icon = cloned.app_icon
  localPreset.exe_path = cloned.exe_path
  localPreset.enabled = cloned.enabled
  localPreset.mappings = cloned.mappings
}

/** 编辑期间仅静默同步使用次数（不覆盖用户正在编辑的名称/按键/标签，也不重排列表）。 */
const syncClickCountsOnly = async () => {
  if (!props.preset || activeTab.value !== 'visual') return
  const presets = await ipc.listPresets().catch(() => [])
  const updated = presets.find(p => p.preset_id === localPreset.preset_id)
  if (!updated?.mappings) return
  const countByKeys = new Map<string, number>()
  for (const m of updated.mappings) {
    if (m.keys) countByKeys.set(m.keys.toLowerCase(), m.click_count ?? 0)
  }
  for (const item of localPreset.mappings) {
    const key = item.keys?.toLowerCase()
    if (key && countByKeys.has(key)) {
      item.click_count = countByKeys.get(key)
    }
  }
}

let refreshInterval: number | null = null
watch(
  () => [props.show, props.preset?.preset_id] as const,
  ([isShow]) => {
    if (refreshInterval !== null) {
      clearInterval(refreshInterval)
      refreshInterval = null
    }
    if (isShow && props.preset) {
      activeTab.value = 'visual'
      isValid.value = true
      void loadInitialPreset()
      refreshInterval = window.setInterval(() => {
        void syncClickCountsOnly()
      }, 3000)
    } else if (!isShow && editorInstance) {
      editorInstance.dispose()
      editorInstance = null
    }
  },
  { immediate: true },
)

onUnmounted(() => {
  if (refreshInterval !== null) clearInterval(refreshInterval)
  if (editorInstance) {
    editorInstance.dispose()
    editorInstance = null
  }
})

const switchTab = async (tab: 'visual' | 'json') => {
  if (activeTab.value === tab) return
  if (tab === 'json') {
    activeTab.value = tab
    await nextTick()
    if (!editorInstance) await initEditor()
    editorInstance?.setValue(JSON.stringify(localPreset, null, 2))
  } else if (editorInstance) {
    try {
      const parsed = JSON.parse(editorInstance.getValue())
      Object.assign(localPreset, parsed)
      activeTab.value = tab
    } catch {
      showToast(t('presetEditor.fixJsonFirst'))
    }
  } else {
    activeTab.value = tab
  }
}

const handleCancel = () => emit('close')

const handleSave = async () => {
  let finalPreset: Preset
  if (activeTab.value === 'json' && editorInstance) {
    try {
      finalPreset = JSON.parse(editorInstance.getValue())
    } catch {
      showToast(t('presetEditor.jsonError'))
      return
    }
  } else {
    finalPreset = JSON.parse(JSON.stringify(localPreset))
  }

  if (!finalPreset.preset_id || !finalPreset.name || !Array.isArray(finalPreset.mappings)) {
    showToast(t('presetEditor.invalidPreset'))
    return
  }

  try {
    finalPreset.mappings = finalPreset.mappings.map(m => ({ ...m, click_count: m.click_count ?? 0 }))
    await ipc.savePreset(finalPreset)
    emit('saved')
    emit('close')
  } catch (error) {
    showToast(t('presetEditor.saveFailed', { error: String(error) }))
  }
}

const handleAddMapping = () => {
  localPreset.mappings.push({ keys: '', label: '', description: '', tags: [], click_count: 0 })
}

const handleRemoveMapping = (index: number) => {
  localPreset.mappings.splice(index, 1)
}

const handleBrowseExe = async () => {
  const selected = await open({ multiple: false, filters: [{ name: 'Executable', extensions: ['exe'] }] })
  if (selected && typeof selected === 'string') {
    const fileName = selected.split(/[\\/]/).pop() || ''
    localPreset.exe_path = fileName.toLowerCase()
    if (fileName && !localPreset.name) {
      localPreset.name = t('presetEditor.defaultNameSuffix', { name: fileName.replace(/\.exe$/i, '') })
    }
    if (fileName) localPreset.app_name = fileName.toLowerCase()
  }
}

const handleKeyCapture = (e: KeyboardEvent, index: number) => {
  const modifiers: string[] = []
  if (e.ctrlKey) modifiers.push('Ctrl')
  if (e.altKey) modifiers.push('Alt')
  if (e.shiftKey) modifiers.push('Shift')
  if (e.metaKey) modifiers.push('Win')

  const key = e.key
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) {
    localPreset.mappings[index].keys = modifiers.join('+')
    return
  }

  const keyName = key === ' ' ? 'Space' : key.toUpperCase()
  const allKeys = modifiers.includes(keyName) ? modifiers : [...modifiers, keyName]
  localPreset.mappings[index].keys = allKeys.join('+')
}

const initEditor = async () => {
  if (!editorContainer.value) return
  try {
    const monaco = await loader.init()
    editorInstance?.dispose()
    editorInstance = monaco.editor.create(editorContainer.value, {
      value: JSON.stringify(localPreset, null, 2),
      language: 'json',
      theme: 'vs-dark',
      automaticLayout: true,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      fontSize: 13,
      lineNumbers: 'on',
      wordWrap: 'on',
      formatOnPaste: true,
      formatOnType: true,
      padding: { top: 12, bottom: 12 },
    })
    const ed = editorInstance
    if (!ed) return
    ed.onDidChangeModelContent(() => {
      try {
        JSON.parse(ed.getValue())
        isValid.value = true
      } catch {
        isValid.value = false
      }
    })
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      if (isValid.value) void handleSave()
    })
  } catch (error) {
    console.error('Failed to initialize Monaco Editor:', error)
  }
}
</script>

<style scoped>
.preset-editor-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.72);
  display: flex;
  z-index: 2000;
  backdrop-filter: blur(6px);
}

.fade-enter-active, .fade-leave-active { transition: opacity 0.16s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

.preset-editor-modal {
  width: 100%;
  height: 100%;
  background: var(--bg-primary);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.preset-editor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 1.25rem;
  height: 52px;
  background: var(--bg-primary);
  border-bottom: 1px solid var(--border);
  gap: 1rem;
  flex-shrink: 0;
}

.header-left { display: flex; align-items: center; gap: 0.65rem; min-width: 0; flex: 1; }
.preset-icon { width: 28px; height: 28px; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 6px; display: flex; align-items: center; justify-content: center; color: var(--accent); flex-shrink: 0; }
.preset-icon svg { width: 14px; height: 14px; }
.header-text { min-width: 0; flex: 1; }
.header-text h2 { margin: 0; font-size: 0.875rem; font-weight: 600; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.preset-filename { margin: 0; font-size: 0.75rem; color: var(--text-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.header-tabs { display: flex; background: var(--bg-secondary); border: 1px solid var(--border); padding: 3px; border-radius: var(--radius-md); gap: 2px; flex-shrink: 0; }
.tab-btn { display: inline-flex; align-items: center; gap: 0.375rem; padding: 0.32rem 0.85rem; border: 0; background: transparent; color: var(--text-secondary); font-size: 0.8125rem; font-weight: 500; cursor: pointer; border-radius: var(--radius-sm); transition: color 0.15s, background 0.15s; white-space: nowrap; }
.tab-btn:hover { color: var(--text-primary); }
.tab-btn.active { background: var(--bg-elevated); color: var(--text-primary); box-shadow: var(--shadow-sm); }

.close-btn { background: transparent; border: 0; cursor: pointer; padding: 0.35rem; border-radius: 6px; color: var(--text-secondary); display: inline-flex; align-items: center; justify-content: center; }
.close-btn:hover { background: var(--bg-secondary); color: var(--text-primary); }

.preset-editor-content { flex: 1; display: flex; flex-direction: column; overflow: hidden; min-height: 0; position: relative; }
.visual-editor { position: absolute; inset: 0; padding: 1.5rem 1.25rem; overflow-y: auto; background: var(--bg-primary); }
.visual-inner { max-width: 780px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 1.5rem; }

.editor-section { display: flex; flex-direction: column; gap: 0.65rem; }
.editor-section h3 { margin: 0; font-size: 0.8125rem; font-weight: 600; color: var(--text-secondary); }
.section-header { display: flex; align-items: center; justify-content: space-between; }

.form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.9rem; padding: 1.125rem 1.25rem; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-lg); }
@media (max-width: 640px) { .form-grid { grid-template-columns: 1fr; } }

.form-group { display: flex; flex-direction: column; gap: 0.35rem; min-width: 0; }
.form-group.full-width { grid-column: 1 / -1; }
.form-group label { font-size: 0.75rem; font-weight: 500; color: var(--text-secondary); }
.form-group input, .icon-input { padding: 0.45rem 0.65rem; background: var(--bg-tertiary); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.8125rem; width: 100%; min-width: 0; transition: border-color 0.15s; }
.form-group input:focus, .icon-input:focus { outline: none; border-color: var(--accent); }
.icon-input { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; resize: vertical; }

.binding-input { display: flex; gap: 0.5rem; align-items: center; }
.binding-input input { flex: 1; }
.btn-browse { padding: 0.45rem 0.85rem; background: var(--bg-tertiary); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.78rem; font-weight: 500; cursor: pointer; white-space: nowrap; }
.btn-browse:hover { background: var(--bg-elevated); border-color: var(--border-hover); }
.input-hint { margin: 0; font-size: 0.75rem; color: var(--text-tertiary); line-height: 1.5; }

.icon-input-container { display: flex; align-items: flex-start; gap: 0.65rem; }
.icon-preview { width: 40px; height: 40px; flex-shrink: 0; border: 1px solid var(--border); border-radius: 6px; display: flex; align-items: center; justify-content: center; background: var(--bg-tertiary); overflow: hidden; }
.icon-preview-img { width: 100%; height: 100%; object-fit: contain; }
.icon-preview-svg { width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; }
.icon-preview-svg :deep(svg) { width: 100%; height: 100%; }

.btn-add { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.38rem 0.75rem; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.78rem; font-weight: 500; cursor: pointer; }
.btn-add:hover { border-color: var(--border-hover); background: var(--bg-elevated); }

.mappings-list { display: flex; flex-direction: column; gap: 0.5rem; }
.mapping-item { display: flex; align-items: center; gap: 0.85rem; padding: 0.85rem 1rem; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-md); min-width: 0; }
.mapping-keys-section { display: flex; flex-direction: column; gap: 0.35rem; width: 168px; flex-shrink: 0; padding-right: 0.85rem; border-right: 1px solid var(--border); }
.keys-label { font-size: 0.75rem; font-weight: 500; color: var(--text-tertiary); }
.keys-input { padding: 0.45rem 0.65rem; background: var(--bg-primary); border: 1px solid var(--border-hover); border-radius: var(--radius-sm); color: var(--accent); font-size: 0.875rem; font-weight: 600; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; text-align: center; }
.keys-input:focus { outline: none; border-color: var(--accent); }
.click-count-badge { display: flex; align-items: center; justify-content: space-between; font-size: 0.75rem; color: var(--text-tertiary); }
.click-count-value { color: var(--text-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 600; }

.mapping-fields { flex: 1; display: grid; grid-template-columns: minmax(130px, 180px) 1fr; gap: 0.75rem; min-width: 0; }
@media (max-width: 720px) {
  .mapping-item { flex-direction: column; align-items: stretch; }
  .mapping-keys-section { width: 100%; padding-right: 0; padding-bottom: 0.75rem; border-right: 0; border-bottom: 1px solid var(--border); }
  .mapping-fields { grid-template-columns: 1fr; }
}
.mapping-actions { display: flex; align-items: center; }
.btn-remove { padding: 0.4rem; background: transparent; border: 0; color: var(--text-tertiary); border-radius: 6px; cursor: pointer; display: inline-flex; }
.btn-remove:hover { background: rgba(var(--record-rgb), 0.12); color: var(--record); }
.mapping-empty { padding: 2rem; text-align: center; background: var(--bg-secondary); border: 1px dashed var(--border); border-radius: var(--radius-md); color: var(--text-tertiary); font-size: 0.8125rem; }

.json-editor { position: absolute; inset: 0; display: flex; flex-direction: column; background: #141418; }
.editor-toolbar { height: 28px; background: var(--bg-secondary); border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; padding: 0 0.85rem; font-size: 0.75rem; }
.toolbar-hint { color: var(--text-tertiary); }
.key-hint { background: var(--bg-tertiary); padding: 1px 5px; border-radius: 4px; color: var(--text-secondary); margin-right: 4px; }
.toolbar-status { display: flex; align-items: center; gap: 0.3rem; color: var(--error); font-weight: 500; }
.err-icon { width: 13px; height: 13px; }
.editor-main { flex: 1; position: relative; }
.monaco-editor-container { position: absolute; inset: 0; }

.preset-editor-footer { display: flex; align-items: center; justify-content: space-between; padding: 0.75rem 1.25rem; background: var(--bg-primary); border-top: 1px solid var(--border); flex-shrink: 0; gap: 1rem; }
.footer-left { font-size: 0.78rem; color: var(--text-tertiary); }
.footer-actions { display: flex; gap: 0.5rem; }
.btn { padding: 0.45rem 0.95rem; border-radius: var(--radius-sm); cursor: pointer; font-size: 0.8125rem; font-weight: 500; border: 1px solid transparent; transition: background 0.15s, border-color 0.15s; }
.btn-ghost { background: transparent; color: var(--text-secondary); border-color: var(--border); }
.btn-ghost:hover { background: var(--bg-secondary); color: var(--text-primary); }
.btn-primary { background: var(--accent); color: var(--accent-contrast); font-weight: 600; }
.btn-primary:hover:not(:disabled) { filter: brightness(1.06); }
.btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }
.icon-xs { width: 14px; height: 14px; }
.icon-sm { width: 16px; height: 16px; }
</style>
