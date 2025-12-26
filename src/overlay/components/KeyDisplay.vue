<template>
  <div class="key-display" :class="`style-${displayStyle}`">
    <TransitionGroup name="key" tag="div" class="key-container">
      <div 
        v-for="(key, index) in activeKeys" 
        :key="`${key.keys.join('-')}-${key.timestamp}`"
        class="key-capsule"
        :class="{ 
          'has-label': key.label, 
          'pulse': key.isNew,
          [`style-${displayStyle}`]: true
        }"
        @animationend="key.isNew = false"
      >
        <div class="key-keys">
          <span 
            v-for="(k, i) in key.keys" 
            :key="i" 
            class="key-item"
            :class="`style-${displayStyle}`"
          >
            {{ k }}<span v-if="i < key.keys.length - 1" class="key-separator">+</span>
          </span>
        </div>
        <div v-if="key.label" class="key-label">{{ key.label }}</div>
        <div class="key-glow" v-if="displayStyle === 'default'"></div>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import * as ipc from '@/shared/ipc'
import { useSettingsStore } from '@/shared/stores/settings'
import type { TimelineEvent } from '@/shared/types'

const settingsStore = useSettingsStore()
const displayStyle = computed(() => settingsStore.keyDisplayStyle)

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
  console.log('KeyDisplay received event:', JSON.stringify(event, null, 2)) // 详细调试日志
  
  // 处理组合键和单键按下
  if (event.type === 'chord' || event.type === 'keyDown') {
    // 确保 keys 数组存在
    if (!event.keys || event.keys.length === 0) {
      console.warn('Event has no keys:', event)
      return
    }
    
    // 格式化按键名称
    const formattedKeys = event.keys.map(formatKeyName)
    console.log('Formatted keys:', formattedKeys)
    
    const newKey: ActiveKey = {
      keys: formattedKeys,
      label: event.label || undefined,
      timestamp: event.t || Date.now(),
      isNew: true,
    }
    
    // 检查是否已存在相同的组合键，如果存在则更新
    const existingIndex = activeKeys.value.findIndex(
      k => k.keys.join('+') === formattedKeys.join('+')
    )
    
    if (existingIndex !== -1) {
      // 更新现有项
      activeKeys.value[existingIndex] = newKey
      console.log('Updated existing key:', formattedKeys.join('+'))
    } else {
      // 添加新项
      activeKeys.value.push(newKey)
      console.log('Added new key:', formattedKeys.join('+'))
    }
    
    // 3秒后自动移除
    setTimeout(() => {
      const index = activeKeys.value.findIndex(
        k => k.keys.join('+') === formattedKeys.join('+') && k.timestamp === newKey.timestamp
      )
      if (index !== -1) {
        activeKeys.value.splice(index, 1)
        console.log('Removed key after timeout:', formattedKeys.join('+'))
      }
    }, 3000)
  } else if (event.type === 'keyUp') {
    // 按键释放时，移除对应的显示
    if (!event.keys || event.keys.length === 0) {
      return
    }
    const formattedKeys = event.keys.map(formatKeyName)
    const index = activeKeys.value.findIndex(
      k => k.keys.join('+') === formattedKeys.join('+')
    )
    if (index !== -1) {
      activeKeys.value.splice(index, 1)
      console.log('Removed key on keyUp:', formattedKeys.join('+'))
    }
  }
}

onMounted(async () => {
  console.log('KeyDisplay mounted, setting up event listener')
  try {
    const unlisten = await ipc.onKeyEvent(handleKeyEvent)
    console.log('KeyDisplay event listener registered')
    
    // 发送一个测试事件来验证监听器工作
    setTimeout(() => {
      console.log('Sending test event to verify listener')
      handleKeyEvent({
        type: 'chord',
        t: Date.now(),
        keys: ['Control', 'T'],
        label: '测试快捷键'
      })
    }, 1000)
    
    onUnmounted(() => {
      console.log('KeyDisplay unmounted, cleaning up listener')
      unlisten()
    })
  } catch (error) {
    console.error('Failed to set up key event listener:', error)
  }
})
</script>

<style scoped>
.key-display {
  position: relative;
  width: 100%;
  z-index: 1;
  pointer-events: auto;
  user-select: none;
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

/* 3D 真实样式 */
.key-capsule.style-3d {
  background: linear-gradient(145deg, #2a2a2a, #1a1a1a);
  border: none;
  border-radius: 8px;
  box-shadow: 
    0 8px 16px rgba(0, 0, 0, 0.4),
    inset 0 1px 0 rgba(255, 255, 255, 0.1),
    0 0 0 1px rgba(0, 0, 0, 0.3);
  transform-style: preserve-3d;
  perspective: 1000px;
}

.key-capsule.style-3d.pulse {
  animation: pulse3d 0.5s ease-out;
}

.key-item.style-3d {
  background: linear-gradient(145deg, #3a3a3a, #2a2a2a);
  border: 1px solid rgba(0, 0, 0, 0.3);
  border-top-color: rgba(255, 255, 255, 0.1);
  border-left-color: rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  padding: 0.4rem 0.6rem;
  box-shadow: 
    0 2px 4px rgba(0, 0, 0, 0.3),
    inset 0 1px 0 rgba(255, 255, 255, 0.15),
    inset 0 -1px 0 rgba(0, 0, 0, 0.2);
  color: #e0e0e0;
  font-weight: 600;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
  transform: translateZ(0);
  transition: transform 0.1s, box-shadow 0.1s;
}

.key-item.style-3d:active {
  transform: translateY(1px) translateZ(0);
  box-shadow: 
    0 1px 2px rgba(0, 0, 0, 0.3),
    inset 0 1px 0 rgba(0, 0, 0, 0.2);
}

@keyframes pulse3d {
  0% {
    transform: scale(0.95) translateZ(0);
    box-shadow: 
      0 8px 16px rgba(0, 0, 0, 0.4),
      inset 0 1px 0 rgba(255, 255, 255, 0.1);
  }
  50% {
    transform: scale(1.05) translateZ(10px);
    box-shadow: 
      0 12px 24px rgba(0, 0, 0, 0.5),
      inset 0 1px 0 rgba(255, 255, 255, 0.15),
      0 0 20px rgba(74, 158, 255, 0.3);
  }
  100% {
    transform: scale(1) translateZ(0);
    box-shadow: 
      0 8px 16px rgba(0, 0, 0, 0.4),
      inset 0 1px 0 rgba(255, 255, 255, 0.1);
  }
}

/* 苹果键盘样式 */
.key-capsule.style-apple {
  background: rgba(255, 255, 255, 0.95);
  border: 1px solid rgba(0, 0, 0, 0.1);
  border-radius: 12px;
  box-shadow: 
    0 4px 12px rgba(0, 0, 0, 0.15),
    0 0 0 0.5px rgba(0, 0, 0, 0.05);
  backdrop-filter: blur(20px) saturate(180%);
  min-width: 140px;
}

.key-capsule.style-apple.pulse {
  animation: pulseApple 0.4s cubic-bezier(0.4, 0, 0.2, 1);
}

.key-keys.style-apple {
  color: #1d1d1f;
  font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif;
}

.key-item.style-apple {
  background: rgba(0, 0, 0, 0.05);
  border: 0.5px solid rgba(0, 0, 0, 0.08);
  border-radius: 6px;
  padding: 0.35rem 0.55rem;
  color: #1d1d1f;
  font-weight: 500;
  font-size: 0.9rem;
  box-shadow: 
    0 1px 2px rgba(0, 0, 0, 0.05),
    inset 0 0.5px 0 rgba(255, 255, 255, 0.8);
  transition: all 0.15s cubic-bezier(0.4, 0, 0.2, 1);
}

.key-item.style-apple:active {
  background: rgba(0, 0, 0, 0.1);
  transform: scale(0.98);
  box-shadow: 
    0 0.5px 1px rgba(0, 0, 0, 0.1),
    inset 0 0.5px 0 rgba(255, 255, 255, 0.6);
}

.key-separator {
  color: rgba(0, 0, 0, 0.3);
}

.style-apple .key-separator {
  color: rgba(0, 0, 0, 0.25);
}

.key-label.style-apple {
  color: #6e6e73;
  font-size: 0.8rem;
  font-weight: 400;
}

@keyframes pulseApple {
  0% {
    transform: scale(0.96);
    opacity: 0.8;
  }
  50% {
    transform: scale(1.02);
    opacity: 1;
  }
  100% {
    transform: scale(1);
    opacity: 1;
  }
}

.key-enter-from.style-3d {
  transform: translateY(-30px) scale(0.8) rotateX(-15deg) translateZ(-20px);
}

.key-enter-from.style-apple {
  transform: translateY(-20px) scale(0.9);
  opacity: 0;
}
</style>

