<template>
  <div class="key-display">
    <TransitionGroup name="key" tag="div" class="key-container">
      <div 
        v-for="(key, index) in activeKeys" 
        :key="`${key.keys.join('-')}-${key.timestamp}`"
        class="key-capsule"
        :class="{ 'has-label': key.label, 'pulse': key.isNew }"
        @animationend="key.isNew = false"
      >
        <div class="key-keys">
          <span v-for="(k, i) in key.keys" :key="i" class="key-item">
            {{ k }}<span v-if="i < key.keys.length - 1" class="key-separator">+</span>
          </span>
        </div>
        <div v-if="key.label" class="key-label">{{ key.label }}</div>
        <div class="key-glow"></div>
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
  isNew: boolean
}

const activeKeys = ref<ActiveKey[]>([])

// 格式化按键名称，使其更易读
const formatKeyName = (key: string): string => {
  const keyMap: Record<string, string> = {
    'ControlLeft': 'Ctrl',
    'ControlRight': 'Ctrl',
    'AltLeft': 'Alt',
    'AltRight': 'Alt',
    'ShiftLeft': 'Shift',
    'ShiftRight': 'Shift',
    'MetaLeft': 'Win',
    'MetaRight': 'Win',
    'Escape': 'Esc',
    'Enter': 'Enter',
    'Space': 'Space',
    'Backspace': 'Backspace',
    'Delete': 'Del',
    'ArrowUp': '↑',
    'ArrowDown': '↓',
    'ArrowLeft': '←',
    'ArrowRight': '→',
    'Tab': 'Tab',
    'CapsLock': 'Caps',
  }
  
  // 如果是单个字符，转为大写
  if (key.length === 1) {
    return key.toUpperCase()
  }
  
  // 查找映射
  if (keyMap[key]) {
    return keyMap[key]
  }
  
  // 移除 Left/Right 后缀
  const cleaned = key.replace(/(Left|Right)$/, '')
  if (keyMap[cleaned]) {
    return keyMap[cleaned]
  }
  
  // 默认返回原始值（首字母大写）
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase()
}

const handleKeyEvent = (event: TimelineEvent) => {
  console.log('KeyDisplay received event:', event) // 调试日志
  // 处理组合键和单键按下
  if (event.type === 'chord' || event.type === 'keyDown') {
    // 格式化按键名称
    const formattedKeys = event.keys.map(formatKeyName)
    
    const newKey: ActiveKey = {
      keys: formattedKeys,
      label: event.label,
      timestamp: event.t,
      isNew: true,
    }
    
    // 检查是否已存在相同的组合键，如果存在则更新
    const existingIndex = activeKeys.value.findIndex(
      k => k.keys.join('+') === formattedKeys.join('+')
    )
    
    if (existingIndex !== -1) {
      // 更新现有项
      activeKeys.value[existingIndex] = newKey
    } else {
      // 添加新项
      activeKeys.value.push(newKey)
    }
    
    // 3秒后自动移除
    setTimeout(() => {
      const index = activeKeys.value.findIndex(
        k => k.keys.join('+') === formattedKeys.join('+') && k.timestamp === event.t
      )
      if (index !== -1) {
        activeKeys.value.splice(index, 1)
      }
    }, 3000)
  } else if (event.type === 'keyUp') {
    // 按键释放时，移除对应的显示
    const formattedKeys = event.keys.map(formatKeyName)
    const index = activeKeys.value.findIndex(
      k => k.keys.join('+') === formattedKeys.join('+')
    )
    if (index !== -1) {
      activeKeys.value.splice(index, 1)
    }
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
  position: relative;
  width: 100%;
  z-index: 1;
  pointer-events: none;
}

.key-container {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  align-items: flex-start;
}

.key-capsule {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0.75rem 1rem;
  background: rgba(26, 26, 26, 0.95);
  border: 2px solid var(--accent);
  border-radius: 12px;
  box-shadow: 0 4px 20px rgba(74, 158, 255, 0.3), 0 0 0 1px rgba(74, 158, 255, 0.1);
  backdrop-filter: blur(15px);
  min-width: 140px;
  overflow: hidden;
}

.key-capsule.pulse {
  animation: pulse 0.5s ease-out;
}

.key-glow {
  position: absolute;
  top: -50%;
  left: -50%;
  width: 200%;
  height: 200%;
  background: radial-gradient(circle, rgba(74, 158, 255, 0.2) 0%, transparent 70%);
  opacity: 0;
  pointer-events: none;
}

.key-capsule.pulse .key-glow {
  animation: glow 0.5s ease-out;
}

.key-keys {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.1rem;
  font-size: 1rem;
  font-weight: 600;
  color: var(--accent);
  font-family: 'Courier New', monospace;
  position: relative;
  z-index: 1;
}

.key-item {
  display: inline-block;
  padding: 0.2rem 0.4rem;
  background: rgba(74, 158, 255, 0.15);
  border-radius: 4px;
  animation: keyPop 0.3s ease-out;
}

.key-separator {
  margin: 0 0.2rem;
  color: rgba(74, 158, 255, 0.6);
}

.key-label {
  font-size: 0.85rem;
  color: var(--text-primary);
  margin-top: 0.25rem;
  opacity: 0.9;
  position: relative;
  z-index: 1;
}

.key-capsule.has-label {
  padding-bottom: 0.75rem;
}

.key-enter-active {
  transition: all 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.key-leave-active {
  transition: all 0.3s ease-in;
}

.key-enter-from {
  opacity: 0;
  transform: translateY(-30px) scale(0.8) rotateX(-15deg);
  filter: blur(4px);
}

.key-leave-to {
  opacity: 0;
  transform: translateY(20px) scale(0.9);
  filter: blur(2px);
}

@keyframes pulse {
  0% {
    transform: scale(0.95);
    box-shadow: 0 4px 20px rgba(74, 158, 255, 0.3), 0 0 0 1px rgba(74, 158, 255, 0.1);
  }
  50% {
    transform: scale(1.05);
    box-shadow: 0 8px 30px rgba(74, 158, 255, 0.5), 0 0 0 3px rgba(74, 158, 255, 0.3);
  }
  100% {
    transform: scale(1);
    box-shadow: 0 4px 20px rgba(74, 158, 255, 0.3), 0 0 0 1px rgba(74, 158, 255, 0.1);
  }
}

@keyframes glow {
  0% {
    opacity: 0;
    transform: scale(0.5);
  }
  50% {
    opacity: 1;
    transform: scale(1);
  }
  100% {
    opacity: 0;
    transform: scale(1.2);
  }
}

@keyframes keyPop {
  0% {
    transform: scale(0.8);
    opacity: 0.5;
  }
  50% {
    transform: scale(1.1);
  }
  100% {
    transform: scale(1);
    opacity: 1;
  }
}
</style>

