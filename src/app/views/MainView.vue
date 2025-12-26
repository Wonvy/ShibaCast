<template>
  <div class="main-view">
    <header class="header">
      <h1>ShibaCast</h1>
      <div class="header-actions">
        <button 
          v-if="!sessionStore.isActive" 
          @click="handleStart" 
          class="btn btn-primary"
        >
          开始监听
        </button>
        <template v-else>
          <button
            v-if="!sessionStore.isPaused"
            @click="handlePause"
            class="btn btn-warning"
          >
            暂停
          </button>
          <button
            v-else
            @click="handleResume"
            class="btn btn-primary"
          >
            继续
          </button>
          <button @click="handleStop" class="btn btn-danger">
            停止
          </button>
        </template>
      </div>
    </header>

    <div class="content-wrapper">
      <!-- 左侧：快捷键显示区域 -->
      <aside class="key-display-sidebar">
        <h3>快捷键显示</h3>
        <div class="key-display-container">
          <!-- KeyDisplay 组件始终挂载，确保能接收事件 -->
          <KeyDisplay />
          <div v-if="!sessionStore.isActive" class="key-display-placeholder">
            <p>点击"开始监听"后，快捷键将显示在这里</p>
          </div>
        </div>
      </aside>

      <!-- 右侧：控制面板 -->
      <main class="main-content">
        <div class="panels">
          <section class="panel">
            <h2>预设管理</h2>
            <PresetManager />
          </section>

          <section class="panel">
            <h2>会话控制</h2>
            <SessionControl />
          </section>

          <section class="panel">
            <h2>导出</h2>
            <ExportPanel />
          </section>

          <section class="panel">
            <h2>录屏</h2>
            <RecordingPanel />
          </section>
        </div>
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { useSessionStore } from '@/shared/stores/session'
import { usePresetStore } from '@/shared/stores/preset'
import * as ipc from '@/shared/ipc'
import PresetManager from '../components/PresetManager.vue'
import SessionControl from '../components/SessionControl.vue'
import ExportPanel from '../components/ExportPanel.vue'
import RecordingPanel from '../components/RecordingPanel.vue'
import KeyDisplay from '@/overlay/components/KeyDisplay.vue'

const sessionStore = useSessionStore()
const presetStore = usePresetStore()

const handleStart = async () => {
  try {
    await sessionStore.start()
  } catch (e: any) {
    console.error('startListening failed:', e)
    window.alert(`开始监听失败：${e?.message ?? e}`)
  }
}

const handleStop = async () => {
  await sessionStore.stop()
}

const handlePause = async () => {
  await sessionStore.pause()
}

const handleResume = async () => {
  await sessionStore.resume()
}

onMounted(async () => {
  await presetStore.loadPresets()
  
  // 监听事件
  const unlistenKey = await ipc.onKeyEvent((event) => {
    sessionStore.addEvent(event)
  })
  
  const unlistenState = await ipc.onSessionStateChanged((state) => {
    sessionStore.isActive = state.active
    sessionStore.isPaused = state.paused
  })

  onUnmounted(() => {
    unlistenKey()
    unlistenState()
  })
})
</script>

<style scoped>
.main-view {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: var(--bg-primary);
  overflow: hidden;
}

.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1rem 2rem;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.header h1 {
  font-size: 1.5rem;
  font-weight: 600;
  margin: 0;
}

.header-actions {
  display: flex;
  gap: 0.5rem;
}

.btn {
  padding: 0.5rem 1rem;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 0.9rem;
  transition: background 0.2s;
}

.btn-primary {
  background: var(--accent);
  color: white;
}

.btn-primary:hover {
  background: var(--accent-hover);
}

.btn-secondary {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.btn-secondary:hover {
  background: #4a4a4a;
}

.btn-warning {
  background: var(--warning);
  color: white;
}

.btn-danger {
  background: var(--error);
  color: white;
}

.content-wrapper {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.key-display-sidebar {
  width: 300px;
  background: var(--bg-secondary);
  border-right: 1px solid var(--border);
  padding: 1.5rem;
  overflow-y: auto;
  flex-shrink: 0;
}

.key-display-sidebar h3 {
  margin: 0 0 1rem 0;
  font-size: 1.1rem;
  color: var(--text-primary);
  font-weight: 600;
}

.key-display-container {
  position: relative;
  min-height: 200px;
  width: 100%;
}

.key-display-placeholder {
  padding: 2rem 1rem;
  text-align: center;
  color: var(--text-secondary);
  font-size: 0.9rem;
}

.main-content {
  flex: 1;
  overflow: auto;
  padding: 2rem;
}

.panels {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 1.5rem;
}

.panel {
  background: var(--bg-secondary);
  border-radius: 8px;
  padding: 1.5rem;
  border: 1px solid var(--border);
}

.panel h2 {
  margin-bottom: 1rem;
  font-size: 1.2rem;
  color: var(--text-primary);
}
</style>
