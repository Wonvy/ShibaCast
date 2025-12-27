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
              <span>可视化编辑</span>
            </button>
            <button 
              class="tab-btn" 
              :class="{ active: activeTab === 'json' }"
              @click="switchTab('json')"
            >
              <CodeBracketIcon class="icon-xs" />
              <span>JSON 代码</span>
            </button>
          </div>

          <button @click="handleCancel" class="close-btn" title="关闭 (Esc)">
            <XMarkIcon class="icon" />
          </button>
        </div>
        
        <div class="preset-editor-content">
          <!-- 可视化编辑面板 -->
          <div v-if="activeTab === 'visual'" class="visual-editor custom-scrollbar">
            <div class="editor-section">
              <h3>基本信息</h3>
              <div class="form-grid">
                <div class="form-group">
                  <label>预设名称</label>
                  <input v-model="localPreset.name" type="text" placeholder="例如：Photoshop 常用快捷键" />
                </div>
                <div class="form-group">
                  <label>应用标识 (ID)</label>
                  <input v-model="localPreset.app_id" type="text" placeholder="例如：com.adobe.Photoshop" />
                </div>
                <div class="form-group full-width">
                  <label>绑定程序 (自动识别描述的关键)</label>
                  <div class="binding-input">
                    <input v-model="localPreset.exe_path" type="text" placeholder="程序可执行文件路径" readonly />
                    <div class="binding-actions">
                      <button @click.stop="handleOpenAppPicker" class="btn-picker" title="从运行中的应用列表中选择">
                        <WindowIcon class="icon-xs" />
                        <span>选择窗口...</span>
                      </button>
                      <button @click="handleCaptureActiveApp" class="btn-capture" :class="{ 'is-capturing': captureCountdown > 0 }">
                        <SparklesIcon v-if="captureCountdown === 0" class="icon-xs" />
                        <span v-else class="countdown-num">{{ captureCountdown }}</span>
                        <span>{{ captureCountdown > 0 ? '请切换到目标窗口...' : '一键捕获' }}</span>
                      </button>
                      <button @click="handleBrowseExe" class="btn-browse">浏览文件...</button>
                    </div>
                  </div>
                  <p class="input-hint">绑定后，当该程序窗口激活时，系统将自动应用此预设。</p>
                </div>

                <!-- 窗口选择器弹出层 -->
                <div v-if="showAppPicker" class="app-picker-popover" v-click-outside="() => showAppPicker = false">
                  <div class="picker-header">
                    <span>选择运行中的程序</span>
                    <button @click="showAppPicker = false" class="close-picker">
                      <XMarkIcon class="icon-xs" />
                    </button>
                  </div>
                  <div class="picker-search">
                    <input v-model="appSearchQuery" type="text" placeholder="搜索程序名称..." ref="appSearchInput" />
                  </div>
                  <div class="picker-list custom-scrollbar">
                    <div v-if="loadingApps" class="picker-loading">
                      <ArrowPathIcon class="icon-sm spin" />
                      <span>正在获取应用列表...</span>
                    </div>
                    <div v-else-if="filteredApps.length === 0" class="picker-empty">
                      未找到匹配的运行程序
                    </div>
                    <div 
                      v-for="app in filteredApps" 
                      :key="app.name" 
                      class="picker-item"
                      @click="handleSelectApp(app)"
                    >
                      <div class="app-icon-wrapper">
                        <img v-if="app.icon" :src="app.icon" class="app-icon" />
                        <div v-else class="app-icon-placeholder">
                          <WindowIcon class="icon-xs" />
                        </div>
                      </div>
                      <div class="app-info">
                        <div class="app-name">{{ app.name }}</div>
                        <div class="app-path" :title="app.windows[0]?.process_path || ''">
                          {{ app.windows[0]?.process_path || '未知路径' }}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div class="picker-footer">
                    <button @click="handleOpenAppPicker" class="btn-refresh">
                      <ArrowPathIcon class="icon-xs" />
                      <span>刷新列表</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div class="editor-section">
              <div class="section-header">
                <h3>快捷键映射 ({{ localPreset.mappings.length }})</h3>
                <button @click="handleAddMapping" class="btn-add">
                  <PlusIcon class="icon-xs" />
                  <span>添加映射</span>
                </button>
              </div>
              
              <div class="mappings-list">
                <div v-for="(mapping, index) in localPreset.mappings" :key="index" class="mapping-item">
                  <div class="mapping-fields">
                    <div class="field-keys">
                      <label>按键组合</label>
                      <input v-model="mapping.keys" type="text" placeholder="Ctrl+S" @keydown.prevent="handleKeyCapture($event, index)" />
                    </div>
                    <div class="field-label">
                      <label>显示标签</label>
                      <input v-model="mapping.label" type="text" placeholder="保存文件" />
                    </div>
                    <div class="field-desc">
                      <label>详细描述</label>
                      <input v-model="mapping.description" type="text" placeholder="保存当前编辑的文档" />
                    </div>
                  </div>
                  <button @click="handleRemoveMapping(index)" class="btn-remove" title="删除">
                    <TrashIcon class="icon-sm" />
                  </button>
                </div>
                
                <div v-if="localPreset.mappings.length === 0" class="mapping-empty">
                  点击“添加映射”按钮开始创建快捷键
                </div>
              </div>
            </div>
          </div>

          <!-- JSON 编辑面板 -->
          <div v-show="activeTab === 'json'" class="json-editor">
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
        </div>
        
        <div class="preset-editor-footer">
          <div class="footer-left">
            <span class="editor-hint">所有更改在保存后生效</span>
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
import { ref, onMounted, onUnmounted, watch, nextTick, reactive } from 'vue'
import loader from '@monaco-editor/loader'
import type { editor } from 'monaco-editor'
import type { Preset, PresetMapping } from '@/shared/types'
import * as ipc from '@/shared/ipc'
import { 
  XMarkIcon, 
  PencilIcon, 
  ExclamationTriangleIcon, 
  QueueListIcon, 
  CodeBracketIcon,
  PlusIcon,
  TrashIcon,
  WindowIcon,
  ArrowPathIcon,
  SparklesIcon
} from '@heroicons/vue/24/outline'
import { open } from '@tauri-apps/plugin-dialog'
import { computed } from 'vue'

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

// App Picker 状态
const showAppPicker = ref(false)
const appSearchQuery = ref('')
const loadingApps = ref(false)
const runningApps = ref<ipc.AppInfo[]>([])
const appSearchInput = ref<HTMLInputElement | null>(null)

// 捕获状态
const captureCountdown = ref(0)
let captureTimer: any = null

const handleCaptureActiveApp = async () => {
  if (captureCountdown.value > 0) return
  
  captureCountdown.value = 3
  captureTimer = setInterval(async () => {
    captureCountdown.value--
    if (captureCountdown.value <= 0) {
      clearInterval(captureTimer)
      try {
        const appInfo = await ipc.getActiveApp()
        if (appInfo && appInfo.app_path) {
          localPreset.exe_path = appInfo.app_path
          localPreset.app_id = appInfo.app_id
          if (!localPreset.name) localPreset.name = appInfo.app_name
          console.log('[PresetEditor] Captured active app:', appInfo)
        }
      } catch (error) {
        console.error('Failed to capture active app:', error)
      }
    }
  }, 1000)
}

const filteredApps = computed(() => {
  if (!appSearchQuery.value) return runningApps.value
  const query = appSearchQuery.value.toLowerCase()
  return runningApps.value.filter(app => 
    app.name.toLowerCase().includes(query) || 
    app.windows.some(w => w.process_name?.toLowerCase().includes(query))
  )
})

const handleOpenAppPicker = async () => {
  console.log('[PresetEditor] Opening App Picker...')
  showAppPicker.value = true
  loadingApps.value = true
  try {
    const apps = await ipc.getApps()
    console.log('[PresetEditor] Apps fetched:', apps)
    // 过滤掉没有窗口或路径的应用
    runningApps.value = apps.filter(app => app.windows.length > 0 && app.windows[0].process_path)
    nextTick(() => {
      appSearchInput.value?.focus()
    })
  } catch (error) {
    console.error('Failed to fetch apps:', error)
    alert('无法获取应用列表: ' + error)
  } finally {
    loadingApps.value = false
  }
}

const handleSelectApp = (app: ipc.AppInfo) => {
  console.log('[PresetEditor] Selected app:', app)
  const window = app.windows[0]
  if (window && window.process_path) {
    localPreset.exe_path = window.process_path
    // 如果没有名字，使用应用名称
    if (!localPreset.name) {
      localPreset.name = app.name
    }
    // 设置 app_id 为进程名称或 ID
    localPreset.app_id = window.process_name || app.name.toLowerCase()
    showAppPicker.value = false
  }
}

// 指令实现：点击外部关闭
const vClickOutside = {
  mounted(el: any, binding: any) {
    el.clickOutsideEvent = (event: any) => {
      // 增加一个判断：如果点击的是打开按钮本身，不触发关闭
      const isPickerBtn = event.target.closest('.btn-picker')
      if (!(el === event.target || el.contains(event.target)) && !isPickerBtn) {
        binding.value(event)
      }
    }
    // 延迟添加监听，防止捕获当前的点击
    setTimeout(() => {
      document.addEventListener('click', el.clickOutsideEvent)
    }, 100)
  },
  unmounted(el: any) {
    if (el.clickOutsideEvent) {
      document.removeEventListener('click', el.clickOutsideEvent)
    }
  },
}

// 本地可编辑的预设数据副本
const localPreset = reactive<Preset>({
  preset_id: '',
  name: '',
  mappings: []
})

// 初始化本地副本
watch(() => props.preset, (newPreset) => {
  if (newPreset) {
    Object.assign(localPreset, JSON.parse(JSON.stringify(newPreset)))
  }
}, { immediate: true })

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
        alert('JSON 格式错误，请先修复后再切换回可视化界面')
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
      alert('JSON 格式错误')
      return
    }
  } else {
    finalPreset = JSON.parse(JSON.stringify(localPreset))
  }
  
  try {
    // 验证预设格式
    if (!finalPreset.preset_id || !finalPreset.name || !Array.isArray(finalPreset.mappings)) {
      alert('预设格式无效：缺少必要字段 (preset_id, name, mappings)')
      return
    }
    
    await ipc.savePreset(finalPreset)
    emit('saved')
    emit('close')
  } catch (error) {
    console.error('Failed to save preset:', error)
    alert(`保存失败: ${error}`)
  }
}

// 可视化编辑操作
const handleAddMapping = () => {
  localPreset.mappings.push({
    keys: '',
    label: '',
    description: '',
    tags: []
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
    localPreset.exe_path = selected
    // 尝试从路径中提取应用名称和 ID（简单处理）
    const fileName = selected.split(/[\\/]/).pop() || ''
    if (fileName && !localPreset.name) {
      localPreset.name = fileName.replace('.exe', '')
    }
    if (fileName && !localPreset.app_id) {
      localPreset.app_id = fileName.toLowerCase()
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

    editorInstance.onDidChangeModelContent(() => {
      try {
        JSON.parse(editorInstance!.getValue())
        isValid.value = true
      } catch {
        isValid.value = false
      }
    })

    editorInstance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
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
  width: 95%;
  max-width: 1100px;
  height: 90%;
  background: var(--bg-primary);
  border: 1px solid var(--border-hover);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6);
  overflow: hidden;
}

.preset-editor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border);
  gap: 1.5rem;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 180px;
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

.header-text h2 { margin: 0; font-size: 0.95rem; font-weight: 700; color: var(--text-primary); }
.preset-filename { margin: 0; font-size: 0.7rem; color: var(--text-tertiary); }

.header-tabs {
  display: flex;
  background: var(--bg-tertiary);
  padding: 0.2rem;
  border-radius: 6px;
  gap: 0.2rem;
}

.tab-btn {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.75rem;
  border: none;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  border-radius: 4px;
  transition: all 0.2s;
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
}

.visual-editor {
  flex: 1;
  padding: 0.75rem;
  overflow-y: auto;
  background: var(--bg-primary);
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.editor-section {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.editor-section h3 {
  margin: 0;
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--text-primary);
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
  grid-template-columns: repeat(2, 1fr);
  gap: 0.6rem;
  padding: 0.75rem;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.form-group.full-width { grid-column: span 2; position: relative; }

.form-group label {
  font-size: 0.65rem;
  font-weight: 600;
  color: var(--text-tertiary);
}

.form-group input {
  padding: 0.4rem 0.6rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.8rem;
}

.binding-input {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.binding-actions {
  display: flex;
  gap: 0.4rem;
}

.btn-picker, .btn-capture, .btn-browse {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  padding: 0.5rem 0.75rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.75rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}

.btn-picker:hover, .btn-capture:hover, .btn-browse:hover {
  background: var(--bg-elevated);
  border-color: var(--border-hover);
}

.btn-picker {
  background: var(--accent-light);
  border-color: var(--accent);
  color: var(--accent);
}

.btn-capture.is-capturing {
  background: var(--error);
  color: white;
  border-color: var(--error);
  animation: pulse 1s infinite;
}

@keyframes pulse {
  0% { opacity: 1; }
  50% { opacity: 0.7; }
  100% { opacity: 1; }
}

.countdown-num {
  font-weight: 800;
  font-size: 1rem;
  margin-right: 0.2rem;
}

.btn-picker:hover {
  background: var(--accent);
  color: white;
}

/* App Picker Popover */
.app-picker-popover {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  margin-top: 0.5rem;
  background: var(--bg-elevated);
  border: 1px solid var(--accent); /* 变成高亮色，更醒目 */
  border-radius: 10px;
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.6);
  z-index: 9999; /* 确保在最顶层 */
  display: flex;
  flex-direction: column;
  max-height: 400px;
  overflow: hidden;
  animation: slideDown 0.2s ease-out;
}

@keyframes slideDown {
  from { opacity: 0; transform: translateY(-10px); }
  to { opacity: 1; transform: translateY(0); }
}

.picker-header {
  padding: 0.75rem;
  border-bottom: 1px solid #333;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--text-primary);
}

.close-picker {
  background: transparent;
  border: none;
  color: var(--text-tertiary);
  cursor: pointer;
  padding: 0.2rem;
  border-radius: 4px;
}

.close-picker:hover {
  background: rgba(255, 255, 255, 0.1);
  color: var(--text-primary);
}

.picker-search {
  padding: 0.5rem;
  border-bottom: 1px solid #333;
}

.picker-search input {
  width: 100%;
  padding: 0.4rem 0.6rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.8rem;
}

.picker-list {
  flex: 1;
  overflow-y: auto;
  padding: 0.25rem;
}

.picker-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.6rem 0.75rem;
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.2s;
}

.picker-item:hover {
  background: var(--bg-tertiary);
}

.app-icon-wrapper {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-secondary);
  border-radius: 6px;
  flex-shrink: 0;
}

.app-icon {
  width: 24px;
  height: 24px;
  object-fit: contain;
}

.app-icon-placeholder {
  color: var(--text-tertiary);
}

.app-info {
  min-width: 0;
  flex: 1;
}

.app-name {
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.app-path {
  font-size: 0.7rem;
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  direction: rtl;
  text-align: left;
}

.picker-loading, .picker-empty {
  padding: 2rem;
  text-align: center;
  color: var(--text-tertiary);
  font-size: 0.8rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.picker-footer {
  padding: 0.5rem;
  border-top: 1px solid #333;
  display: flex;
  justify-content: flex-end;
}

.btn-refresh {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.3rem 0.6rem;
  background: transparent;
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-secondary);
  font-size: 0.7rem;
  cursor: pointer;
}

.btn-refresh:hover {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.input-hint {
  margin: 0;
  font-size: 0.65rem;
  color: var(--text-tertiary);
  font-style: italic;
}

.mappings-list {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.mapping-item {
  display: flex;
  align-items: flex-end;
  gap: 0.6rem;
  padding: 0.6rem 0.75rem;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  transition: all 0.2s;
  min-width: 0; /* 防止溢出 */
}

.mapping-item:hover {
  border-color: var(--border-hover);
  background: var(--bg-tertiary);
}

.mapping-fields {
  flex: 1;
  display: grid;
  grid-template-columns: 100px 120px 1fr;
  gap: 0.6rem;
  min-width: 0; /* 允许网格项缩小 */
}

.mapping-fields .form-group { 
  gap: 0.25rem;
  min-width: 0; /* 允许 input 缩小 */
}

.mapping-fields label {
  font-size: 0.65rem;
  font-weight: 600;
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mapping-fields input {
  padding: 0.4rem 0.5rem;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 0.75rem;
  width: 100%; /* 填充容器 */
  min-width: 0; /* 允许缩小 */
}

.btn-add {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.4rem 0.75rem;
  background: var(--accent);
  color: white;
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
  flex: 1;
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
  font-size: 0.7rem;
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
  padding: 0.75rem 1rem;
  background: var(--bg-secondary);
  border-top: 1px solid var(--border);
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
.btn-primary { background: var(--accent); color: white; box-shadow: 0 4px 12px rgba(var(--accent-rgb), 0.3); }
.btn-primary:hover:not(:disabled) { filter: brightness(1.1); transform: translateY(-1px); }
.btn-primary:disabled { opacity: 0.5; cursor: not-allowed; filter: grayscale(0.5); }

.icon-xs { width: 14px; height: 14px; }
.icon-sm { width: 16px; height: 16px; }

.custom-scrollbar::-webkit-scrollbar { width: 6px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: var(--border); border-radius: 10px; }
</style>
