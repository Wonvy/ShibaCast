<template>
  <div v-if="show" class="preset-editor-overlay" @click.self="handleCancel">
    <div class="preset-editor-modal">
      <div class="preset-editor-header">
        <h2>编辑预设: {{ preset?.name }}</h2>
        <button @click="handleCancel" class="close-btn">
          <XMarkIcon class="icon" />
        </button>
      </div>
      <div class="preset-editor-content">
        <div ref="editorContainer" class="monaco-editor-container"></div>
      </div>
      <div class="preset-editor-footer">
        <button @click="handleCancel" class="btn btn-secondary">取消</button>
        <button @click="handleSave" class="btn btn-primary">保存</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch, nextTick } from 'vue'
import loader from '@monaco-editor/loader'
import type { editor } from 'monaco-editor'
import type { Preset } from '@/shared/types'
import * as ipc from '@/shared/ipc'
import { XMarkIcon } from '@heroicons/vue/24/outline'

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
      alert('预设格式无效')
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
    // @monaco-editor/loader 新版使用 init()；旧的 load() 已不存在
    const monaco = await loader.init()
    
    // 销毁旧编辑器
    if (editorInstance) {
      editorInstance.dispose()
      editorInstance = null
    }
    
    // 创建新编辑器
    editorInstance = monaco.editor.create(editorContainer.value, {
      value: JSON.stringify(props.preset, null, 2),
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
    })
  } catch (error) {
    console.error('Failed to initialize Monaco Editor:', error)
  }
}

watch(() => props.show, async (newVal) => {
  if (newVal && props.preset) {
    await nextTick()
    // 延迟一下确保 DOM 已渲染
    setTimeout(() => {
      initEditor()
    }, 100)
  } else if (!newVal && editorInstance) {
    // 关闭时销毁编辑器
    editorInstance.dispose()
    editorInstance = null
  }
})

watch(() => props.preset, async () => {
  if (props.show && props.preset && editorInstance) {
    // 如果编辑器已存在，更新内容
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
  background: rgba(0, 0, 0, 0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  backdrop-filter: blur(4px);
}

.preset-editor-modal {
  width: 90%;
  max-width: 1200px;
  height: 90%;
  max-height: 800px;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
}

.preset-editor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 1.5rem;
  border-bottom: 1px solid var(--border);
}

.preset-editor-header h2 {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 600;
  color: var(--text-primary);
}

.close-btn {
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 0.5rem;
  border-radius: 4px;
  color: var(--text-secondary);
  transition: all 0.15s ease;
}

.close-btn:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
}

.close-btn .icon {
  width: 20px;
  height: 20px;
}

.preset-editor-content {
  flex: 1;
  overflow: hidden;
  padding: 1rem;
}

.monaco-editor-container {
  width: 100%;
  height: 100%;
  border: 1px solid var(--border);
  border-radius: 4px;
}

.preset-editor-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.75rem;
  padding: 1rem 1.5rem;
  border-top: 1px solid var(--border);
}

.btn {
  padding: 0.5rem 1rem;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 0.875rem;
  font-weight: 500;
  transition: all 0.15s ease;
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

.btn-primary {
  background: var(--accent);
  color: white;
}

.btn-primary:hover {
  background: var(--accent-hover);
}
</style>

