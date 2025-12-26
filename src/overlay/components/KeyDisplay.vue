<template>
  <div class="key-display">
    <TransitionGroup name="key" tag="div" class="key-container">
      <div 
        v-for="(key, index) in activeKeys" 
        :key="`${key.keys.join('-')}-${index}`"
        class="key-capsule"
        :class="{ 'has-label': key.label }"
      >
        <div class="key-keys">{{ key.keys.join('+') }}</div>
        <div v-if="key.label" class="key-label">{{ key.label }}</div>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import * as ipc from '@/shared/ipc'
import type { TimelineEvent } from '@/shared/types'

interface ActiveKey {
  keys: string[]
  label?: string
  timestamp: number
}

const activeKeys = ref<ActiveKey[]>([])

const handleKeyEvent = (event: TimelineEvent) => {
  if (event.type === 'chord' || event.type === 'keyDown') {
    activeKeys.value.push({
      keys: event.keys,
      label: event.label,
      timestamp: event.t,
    })
    
    // 3秒后自动移除
    setTimeout(() => {
      const index = activeKeys.value.findIndex(
        k => k.keys.join('-') === event.keys.join('-') && k.timestamp === event.t
      )
      if (index !== -1) {
        activeKeys.value.splice(index, 1)
      }
    }, 3000)
  }
}

onMounted(async () => {
  const unlisten = await ipc.onKeyEvent(handleKeyEvent)
  onUnmounted(() => {
    unlisten()
  })
})
</script>

<style scoped>
.key-display {
  position: fixed;
  top: 20px;
  left: 20px;
  z-index: 1000;
}

.key-container {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.key-capsule {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0.75rem 1rem;
  background: rgba(26, 26, 26, 0.9);
  border: 2px solid var(--accent);
  border-radius: 8px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  backdrop-filter: blur(10px);
  min-width: 120px;
}

.key-keys {
  font-size: 1rem;
  font-weight: 600;
  color: var(--accent);
  font-family: 'Courier New', monospace;
}

.key-label {
  font-size: 0.85rem;
  color: var(--text-primary);
  margin-top: 0.25rem;
}

.key-enter-active,
.key-leave-active {
  transition: all 0.3s ease;
}

.key-enter-from {
  opacity: 0;
  transform: translateY(-20px) scale(0.9);
}

.key-leave-to {
  opacity: 0;
  transform: translateY(20px) scale(0.9);
}
</style>

