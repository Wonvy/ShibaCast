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
              <h2>编辑预设</h2>
              <p class="preset-filename">{{ preset?.name }}</p>
            </div>
          </div>
          <button @click="handleCancel" class="close-btn" title="关闭 (Esc)">
            <XMarkIcon class="icon" />
          </button>
        </div>
        
        <div class="preset-editor-content">
          <div class="editor-toolbar">
            <div class="toolbar-hint">
              <span class="key-hint">Ctrl + S</span> 保存
            </div>
            <div class="toolbar-status" v-if="isValid === false">
              <ExclamationTriangleIcon class="err-icon" />
              JSON 格式错误
            </div>
          </div>
          <div class="editor-main">
            <div ref="editorContainer" class="monaco-editor-container"></div>
          </div>
        </div>
        
        <div class="preset-editor-footer">
          <div class="footer-left">
            <span class="editor-hint">修改后点击保存生效</span>
          </div>
          <div class="footer-actions">
            <button @click="handleCancel" class="btn btn-ghost">取消</button>
            <button @click="handleSave" class="btn btn-primary" :disabled="!isValid">
              保存更改
            </button>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch, nextTick } from 'vue'
import loader from '@monaco-editor/loader'
import type { editor } from 'monaco-editor'
import type { Preset } from '@/shared/types'
import * as ipc from '@/shared/ipc'
import { XMarkIcon, PencilIcon, ExclamationTriangleIcon } from '@heroicons/vue/24/outline'

const props = defineProps<{
  show: boolean
  preset: Preset | null
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const editorContainer = ref<HTMLDivElement | null>(null)
let editorInstance: editor.IStandaloneCodeEditor | null = null
const isValid = ref(true)

const handleCancel = () => {
  emit('close')
}

const handleSave = async () => {
  if (!editorInstance || !props.preset) return
  
  try {
    const content = editorInstance.getValue()
    const preset: Preset = JSON.parse(content)
    
    // 验证预设格式
    if (!preset.preset_id || !preset.name || !Array.isArray(preset.mappings)) {
      alert('预设格式无效：缺少必要字段 (preset_id, name, mappings)')
      return
    }
    
    await ipc.savePreset(preset)
    emit('saved')
    emit('close')
  } catch (error) {
    console.error('Failed to save preset:', error)
    alert(`保存失败: ${error}`)
  }
}

const initEditor = async () => {
  if (!editorContainer.value || !props.preset) return
  
  try {
    const monaco = await loader.init()
    
    if (editorInstance) {
      editorInstance.dispose()
      editorInstance = null
    }
    
    editorInstance = monaco.editor.create(editorContainer.value, {
      value: JSON.stringify(props.preset, null, 2),
      language: 'json',
      theme: 'vs-dark',
      automaticLayout: true,
      minimap: { enabled: true },
      scrollBeyondLastLine: false,
      fontSize: 14,
      fontFamily: "'Fira Code', 'Cascadia Code', Consolas, monospace",
      lineNumbers: 'on',
      renderWhitespace: 'selection',
      wordWrap: 'on',
      formatOnPaste: true,
      formatOnType: true,
      padding: { top: 10, bottom: 10 },
      scrollbar: {
        verticalScrollbarSize: 10,
        horizontalScrollbarSize: 10
      }
    })

    // 监听内容变化
    editorInstance.onDidChangeModelContent(() => {
      try {
        JSON.parse(editorInstance!.getValue())
        isValid.value = true
      } catch {
        isValid.value = false
      }
    })

    // 添加保存快捷键
    editorInstance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      if (isValid.value) {
        handleSave()
      }
    })

  } catch (error) {
    console.error('Failed to initialize Monaco Editor:', error)
  }
}

watch(() => props.show, async (newVal) => {
  if (newVal && props.preset) {
    await nextTick()
    setTimeout(() => {
      initEditor()
    }, 100)
  } else if (!newVal && editorInstance) {
    editorInstance.dispose()
    editorInstance = null
  }
})

watch(() => props.preset, async () => {
  if (props.show && props.preset && editorInstance) {
    editorInstance.setValue(JSON.stringify(props.preset, null, 2))
  }
})

onMounted(async () => {
  if (props.show && props.preset) {
    await nextTick()
    setTimeout(() => {
      initEditor()
    }, 100)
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
  align-items: center;
  justify-content: center;
  z-index: 2000;
  backdrop-filter: blur(8px);
}

.fade-enter-active, .fade-leave-active {
  transition: opacity 0.25s ease, backdrop-filter 0.25s ease;
}

.fade-enter-from, .fade-leave-to {
  opacity: 0;
  backdrop-filter: blur(0px);
}

.preset-editor-modal {
  width: 92%;
  max-width: 1000px;
  height: 85%;
  background: var(--bg-primary);
  border: 1px solid var(--border-hover);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6);
  overflow: hidden;
  animation: modal-pop 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
}

@keyframes modal-pop {
  from { transform: scale(0.95) translateY(20px); opacity: 0; }
  to { transform: scale(1) translateY(0); opacity: 1; }
}

.preset-editor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1.25rem 1.5rem;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border);
}

.header-left {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.preset-icon {
  width: 40px;
  height: 40px;
  background: var(--bg-tertiary);
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--accent);
}

.preset-icon svg {
  width: 20px;
  height: 20px;
}

.header-text h2 {
  margin: 0;
  font-size: 1.1rem;
  font-weight: 700;
  color: var(--text-primary);
}

.preset-filename {
  margin: 0;
  font-size: 0.8rem;
  color: var(--text-secondary);
  opacity: 0.8;
}

.close-btn {
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 0.6rem;
  border-radius: 8px;
  color: var(--text-secondary);
  transition: all 0.2s ease;
}

.close-btn:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
  transform: rotate(90deg);
}

.preset-editor-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  background: #1e1e1e; /* Monaco default dark background */
}

.editor-toolbar {
  height: 32px;
  background: #252526;
  border-bottom: 1px solid #333;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 1rem;
  font-size: 0.75rem;
}

.toolbar-hint {
  color: #888;
}

.key-hint {
  background: #333;
  padding: 1px 4px;
  border-radius: 3px;
  color: #ccc;
  margin-right: 4px;
}

.toolbar-status {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  color: var(--error);
  font-weight: 500;
}

.err-icon {
  width: 14px;
  height: 14px;
}

.editor-main {
  flex: 1;
  position: relative;
}

.monaco-editor-container {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
}

.preset-editor-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 1.5rem;
  background: var(--bg-secondary);
  border-top: 1px solid var(--border);
}

.footer-left {
  font-size: 0.85rem;
  color: var(--text-secondary);
  font-style: italic;
}

.footer-actions {
  display: flex;
  gap: 0.75rem;
}

.btn {
  padding: 0.6rem 1.25rem;
  border: none;
  border-radius: 8px;
  cursor: pointer;
  font-size: 0.9rem;
  font-weight: 600;
  transition: all 0.2s ease;
}

.btn-ghost {
  background: transparent;
  color: var(--text-secondary);
  border: 1px solid var(--border);
}

.btn-ghost:hover {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.btn-primary {
  background: var(--accent);
  color: white;
  box-shadow: 0 4px 12px rgba(var(--accent-rgb), 0.3);
}

.btn-primary:hover:not(:disabled) {
  filter: brightness(1.1);
  transform: translateY(-1px);
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  filter: grayscale(0.5);
}
</style>

