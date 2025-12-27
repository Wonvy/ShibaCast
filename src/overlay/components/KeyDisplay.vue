<template>
  <div class="key-display" :class="`style-${displayStyle}`">
    <!-- 传统列表模式 -->
    <template v-if="!displayStyle.startsWith('keyboard')">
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
            <template v-for="(k, i) in key.keys" :key="i">
              <span 
                class="key-item"
                :class="`style-${displayStyle}`"
              >
                {{ k }}
              </span>
              <span v-if="i < key.keys.length - 1" class="key-separator">+</span>
            </template>
          </div>
          <div v-if="key.label" class="key-label">{{ key.label }}</div>
          <div class="key-glow" v-if="displayStyle === 'default'"></div>
        </div>
      </TransitionGroup>
    </template>

    <!-- 虚拟键盘模式 -->
    <template v-else>
      <div class="virtual-keyboard" :class="displayStyle">
        <div class="kb-row" v-for="(row, rowIndex) in keyboardLayout" :key="rowIndex">
          <div 
            v-for="key in row" 
            :key="key.code"
            class="kb-key"
            :class="[
              key.size || '',
              { 'active': isKeyPressed(key.code) }
            ]"
          >
            <span class="kb-key-label">{{ getLabel(key) }}</span>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import * as ipc from '@/shared/ipc'
import { useSettingsStore } from '@/shared/stores/settings'
import { listen } from '@tauri-apps/api/event'
import type { TimelineEvent } from '@/shared/types'

const settingsStore = useSettingsStore()
const displayStyle = computed(() => settingsStore.keyDisplayStyle)

// 使用 computed 实时响应参数变化
const displayDuration = computed(() => settingsStore.displayDuration)
const maxDisplayCount = computed(() => settingsStore.maxDisplayCount)
const fadeOutDuration = computed(() => settingsStore.fadeOutDuration)
const fontSize = computed(() => settingsStore.fontSize)
const opacity = computed(() => settingsStore.opacity)

interface ActiveKey {
  keys: string[]
  label?: string
  timestamp: number
  isNew: boolean
}

const activeKeys = ref<ActiveKey[]>([])
const currentlyPressedCodes = ref<Set<string>>(new Set())

// --- 缓冲区，用于“放开后显示”逻辑 ---
const strokeBuffer = ref<Set<string>>(new Set())
const strokeLabel = ref<string>('')
let forceCommitTimer: number | null = null // 新增：强制提交计时器
// ---------------------------------

// 键盘布局数据 - 使用与后端/DOM Fallback一致的代码
const keyboardLayout = [
  // Row 1: Esc, F1-F12
  [
    { code: 'Escape', label: 'Esc', size: 'small' },
    { code: 'F1', label: 'F1', size: 'small' }, { code: 'F2', label: 'F2', size: 'small' }, { code: 'F3', label: 'F3', size: 'small' }, { code: 'F4', label: 'F4', size: 'small' },
    { code: 'F5', label: 'F5', size: 'small' }, { code: 'F6', label: 'F6', size: 'small' }, { code: 'F7', label: 'F7', size: 'small' }, { code: 'F8', label: 'F8', size: 'small' },
    { code: 'F9', label: 'F9', size: 'small' }, { code: 'F10', label: 'F10', size: 'small' }, { code: 'F11', label: 'F11', size: 'small' }, { code: 'F12', label: 'F12', size: 'small' }
  ],
  // Row 2: Numbers
  [
    { code: 'Backquote', label: '`' }, { code: '1', label: '1' }, { code: '2', label: '2' }, { code: '3', label: '3' }, { code: '4', label: '4' },
    { code: '5', label: '5' }, { code: '6', label: '6' }, { code: '7', label: '7' }, { code: '8', label: '8' }, { code: '9', label: '9' },
    { code: '0', label: '0' }, { code: 'Minus', label: '-' }, { code: 'Equal', label: '=' }, { code: 'Backspace', label: 'Delete', size: 'wide' }
  ],
  // Row 3: QWERTY
  [
    { code: 'Tab', label: 'Tab', size: 'wide' }, { code: 'Q', label: 'Q' }, { code: 'W', label: 'W' }, { code: 'E', label: 'E' }, { code: 'R', label: 'R' },
    { code: 'T', label: 'T' }, { code: 'Y', label: 'Y' }, { code: 'U', label: 'U' }, { code: 'I', label: 'I' }, { code: 'O', label: 'O' },
    { code: 'P', label: 'P' }, { code: 'BracketLeft', label: '[' }, { code: 'BracketRight', label: ']' }, { code: 'Backslash', label: '\\' }
  ],
  // Row 4: ASDF
  [
    { code: 'CapsLock', label: 'Caps', size: 'extra-wide' }, { code: 'A', label: 'A' }, { code: 'S', label: 'S' }, { code: 'D', label: 'D' }, { code: 'F', label: 'F' },
    { code: 'G', label: 'G' }, { code: 'H', label: 'H' }, { code: 'J', label: 'J' }, { code: 'K', label: 'K' }, { code: 'L', label: 'L' },
    { code: 'Semicolon', label: ';' }, { code: 'Quote', label: '\'' }, { code: 'Enter', label: 'Return', size: 'extra-wide' }
  ],
  // Row 5: ZXCV
  [
    { code: 'ShiftLeft', label: 'Shift', size: 'jumbo' }, { code: 'Z', label: 'Z' }, { code: 'X', label: 'X' }, { code: 'C', label: 'C' }, { code: 'V', label: 'V' },
    { code: 'B', label: 'B' }, { code: 'N', label: 'N' }, { code: 'M', label: 'M' }, { code: 'Comma', label: ',' }, { code: 'Period', label: '.' },
    { code: 'Slash', label: '/' }, { code: 'ShiftRight', label: 'Shift', size: 'jumbo' }
  ],
  // Row 6: Bottom
  [
    { code: 'ControlLeft', label: 'Ctrl' }, { code: 'AltLeft', label: 'Alt' }, { code: 'MetaLeft', label: 'Cmd' }, { code: 'Space', label: '', size: 'space' },
    { code: 'MetaRight', label: 'Cmd' }, { code: 'AltRight', label: 'Alt' }, { code: 'ArrowLeft', label: '←' }, { code: 'ArrowUp', label: '↑' }, { code: 'ArrowDown', label: '↓' }, { code: 'ArrowRight', label: '→' }
  ]
]

const getLabel = (key: any) => {
  if (displayStyle.value === 'keyboard-mac') {
    if (key.code === 'MetaLeft' || key.code === 'MetaRight') return '⌘'
    if (key.code === 'AltLeft' || key.code === 'AltRight') return '⌥'
    if (key.code === 'ControlLeft' || key.code === 'ControlRight') return '⌃'
    if (key.code === 'ShiftLeft' || key.code === 'ShiftRight') return '⇧'
    if (key.code === 'Backspace') return '⌫'
    if (key.code === 'Enter') return '↩'
  }
  return key.label
}

const isKeyPressed = (code: string) => currentlyPressedCodes.value.has(code)

// ... formatKeyName 保持之前优化后的逻辑 ...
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
  if (key.length === 1) return key.toUpperCase()
  
  if (keyMap[key]) return keyMap[key]
  
  let cleaned = key.replace(/^Key/, '')
  cleaned = cleaned.replace(/^Digit/, '')
  cleaned = cleaned.replace(/(Left|Right)$/, '')
  
  if (cleaned.length === 1) return cleaned.toUpperCase()
  if (keyMap[cleaned]) return keyMap[cleaned]
  if (cleaned.startsWith('VK')) return ''
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase()
}

// 辅助函数：判断是否为修饰键
const isModifier = (code: string) => {
  return ['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight'].includes(code)
}

// 按键排序函数：确保修饰键显示在主键之前
// 标准顺序：Ctrl -> Alt -> Shift -> Win -> 主键
const sortKeys = (keys: string[]): string[] => {
  const modifierOrder: Record<string, number> = {
    'ControlLeft': 1,
    'ControlRight': 1,
    'AltLeft': 2,
    'AltRight': 2,
    'ShiftLeft': 3,
    'ShiftRight': 3,
    'MetaLeft': 4,
    'MetaRight': 4,
  }
  
  // 创建副本避免修改原数组
  const sorted = [...keys]
  
  return sorted.sort((a, b) => {
    const aIsModifier = isModifier(a)
    const bIsModifier = isModifier(b)
    
    // 如果都是修饰键，按标准顺序排序
    if (aIsModifier && bIsModifier) {
      const aOrder = modifierOrder[a] || 99
      const bOrder = modifierOrder[b] || 99
      return aOrder - bOrder
    }
    
    // 修饰键总是在主键前面
    if (aIsModifier && !bIsModifier) return -1
    if (!aIsModifier && bIsModifier) return 1
    
    // 都不是修饰键，保持原顺序（通常只有一个主键）
    return 0
  })
}

let chordTimer: number | null = null

const handleKeyEvent = (event: TimelineEvent) => {
  console.log('[Overlay] KeyDisplay received key event:', event)
  
  // 1. 同步虚拟键盘状态 (保持实时，因为它是按键状态模拟)
  if (event.type === 'keyDown') {
    if (chordTimer) {
      window.clearTimeout(chordTimer)
      chordTimer = null
    }
    const nextSet = new Set(currentlyPressedCodes.value)
    const isCurrentModifier = event.keys?.every(isModifier) ?? false
    if (!isCurrentModifier) {
      const hasActiveNonModifier = Array.from(nextSet).some(k => !isModifier(k))
      if (hasActiveNonModifier) nextSet.clear()
    }
    event.keys?.forEach(k => nextSet.add(k))
    currentlyPressedCodes.value = nextSet

    // --- “放开后显示”逻辑：开始记录按键 ---
    event.keys?.forEach(k => strokeBuffer.value.add(k))
    if (event.label) strokeLabel.value = event.label
    
    // 如果长时间按住不放（超过显示时长），强制提交并清空，避免一直显示
    if (forceCommitTimer) window.clearTimeout(forceCommitTimer)
    forceCommitTimer = window.setTimeout(() => {
      if (strokeBuffer.value.size > 0) {
        commitStroke(Array.from(strokeBuffer.value), strokeLabel.value)
        strokeBuffer.value.clear()
        strokeLabel.value = ''
        // 同时如果是虚拟键盘模式，强制清空当前高亮
        currentlyPressedCodes.value.clear()
      }
    }, Math.max(displayDuration.value, 2000))
    // ------------------------------------

  } else if (event.type === 'keyUp') {
    const nextSet = new Set(currentlyPressedCodes.value)
    event.keys?.forEach(k => nextSet.delete(k))
    currentlyPressedCodes.value = nextSet

    // --- “放开后显示”逻辑：当所有按键放开时，提交显示 ---
    if (nextSet.size === 0 && strokeBuffer.value.size > 0) {
      if (forceCommitTimer) window.clearTimeout(forceCommitTimer)
      commitStroke(Array.from(strokeBuffer.value), strokeLabel.value)
      strokeBuffer.value.clear()
      strokeLabel.value = ''
    }
    // ------------------------------------------------

  } else if (event.type === 'chord') {
    currentlyPressedCodes.value = new Set(event.keys || [])
    if (chordTimer) window.clearTimeout(chordTimer)
    chordTimer = window.setTimeout(() => {
      currentlyPressedCodes.value = new Set()
      chordTimer = null
    }, 1500)

    // 对于组合键，通常意味着操作已完成，直接提交显示
    if (event.keys && event.keys.length > 0) {
      commitStroke(event.keys, event.label || '')
      // 清理缓冲区，防止 keyUp 再次触发
      strokeBuffer.value.clear()
      strokeLabel.value = ''
    }
  }
}

// 将按键记录提交到列表显示的辅助函数
const commitStroke = (keys: string[], label?: string) => {
  if (!keys || keys.length === 0) return
  
  // 排序并格式化
  const sortedKeys = sortKeys([...keys])
  const formattedKeys = sortedKeys.map(formatKeyName).filter(k => k !== '')
  if (formattedKeys.length === 0) return
  
  const keyId = formattedKeys.join('+')
  const now = Date.now()
  
  // 1. 查找是否存在完全相同的按键（用于重复触发置底）
  const existingIndex = activeKeys.value.findIndex(k => k.keys.join('+') === keyId)
  if (existingIndex !== -1) {
    activeKeys.value.splice(existingIndex, 1)
  }

  // 2. 检查数量限制
  if (activeKeys.value.length >= maxDisplayCount.value) {
    activeKeys.value.shift()
  }

  const entry: ActiveKey = {
    keys: formattedKeys,
    label: label || undefined,
    timestamp: now,
    isNew: true,
  }
  
  activeKeys.value.push(entry)
  
  // 3. 设置自动清理计时器
  const duration = Math.max(displayDuration.value || 2500, 500)
  setTimeout(() => {
    const index = activeKeys.value.findIndex(k => k.keys.join('+') === keyId && k.timestamp === now)
    if (index !== -1) activeKeys.value.splice(index, 1)
  }, duration)
}

// 添加测试按键函数
const addTestKeys = () => {
  // 创建测试按键，使用原始代码格式以便正确映射
  const testKeyData = [
    { keys: ['ControlLeft', 'S'], label: '保存文件' },
    { keys: ['ControlLeft', 'C'], label: '复制' },
    { keys: ['ControlLeft', 'V'], label: '粘贴' },
    { keys: ['AltLeft', 'Tab'], label: '切换应用' }
  ]
  
  // 格式化并创建 ActiveKey 对象
  const testKeys: ActiveKey[] = testKeyData.map((data, index) => {
    const formattedKeys = data.keys.map(formatKeyName).filter(k => k !== '')
    return {
      keys: formattedKeys,
      label: data.label,
      timestamp: Date.now() + index * 100,
      isNew: false
    }
  })
  
  // 限制数量（使用 computed 值）
  activeKeys.value = testKeys.slice(0, maxDisplayCount.value)
  
  // 如果是键盘模式，也高亮对应的按键
  if (displayStyle.value.startsWith('keyboard')) {
    const codes = new Set<string>()
    testKeyData.forEach(data => {
      data.keys.forEach(code => {
        codes.add(code)
      })
    })
    currentlyPressedCodes.value = codes
  }
}

// 清除测试按键
const clearTestKeys = () => {
  activeKeys.value = []
  currentlyPressedCodes.value = new Set()
}

// 监听视觉参数变化
onMounted(async () => {
  const unlisten = await ipc.onKeyEvent(handleKeyEvent)
  
  // 监听视觉参数变化事件
  const unlistenParams = await listen<{
    displayDuration?: number
    maxDisplayCount?: number
    fadeOutDuration?: number
    fontSize?: number
    opacity?: number
  }>('visual-params-changed', (event) => {
    if (event.payload.displayDuration !== undefined) {
      settingsStore.setDisplayDuration(event.payload.displayDuration)
    }
    if (event.payload.maxDisplayCount !== undefined) {
      settingsStore.setMaxDisplayCount(event.payload.maxDisplayCount)
    }
    if (event.payload.fadeOutDuration !== undefined) {
      settingsStore.setFadeOutDuration(event.payload.fadeOutDuration)
    }
    if (event.payload.fontSize !== undefined) {
      settingsStore.setFontSize(event.payload.fontSize)
    }
    if (event.payload.opacity !== undefined) {
      settingsStore.setOpacity(event.payload.opacity)
    }
  })
  
  // 标记是否在测试模式
  const isInTestMode = ref(false)
  
  // 监听测试按键事件
  const unlistenTestKeys = await listen('add-test-keys', () => {
    isInTestMode.value = true
    addTestKeys()
  })
  
  const unlistenClearTestKeys = await listen('clear-test-keys', () => {
    isInTestMode.value = false
    clearTestKeys()
  })
  
  // 监听调整模式变化
  const unlistenAdjustment = await listen<{ active: boolean }>('adjustment-mode-changed', (event) => {
    isInTestMode.value = event.payload.active
    if (!event.payload.active) {
      clearTestKeys()
    }
  })
  
  // 监听参数变化，实时更新显示
  watch(maxDisplayCount, (newCount) => {
    // 如果当前显示的按键数量超过新的最大值，移除多余的
    if (activeKeys.value.length > newCount) {
      activeKeys.value = activeKeys.value.slice(0, newCount)
    }
    // 如果在测试模式，重新添加测试按键以应用新的数量限制
    if (isInTestMode.value) {
      addTestKeys()
    }
  })
  
  watch([fontSize, opacity, fadeOutDuration], () => {
    // 这些参数的变化会自动通过 CSS v-bind 实时更新，无需额外操作
  })
  
  onUnmounted(() => {
    unlisten()
    unlistenParams()
    unlistenTestKeys()
    unlistenClearTestKeys()
    unlistenAdjustment()
    if (chordTimer) window.clearTimeout(chordTimer)
  })
})
</script>

<style scoped>
/* ==================== 基础样式 ==================== */
.key-display {
  position: relative;
  width: 100%;
  z-index: 1;
  pointer-events: none; /* 修改为 none，允许点击穿透到下方窗口 */
  user-select: none;
}

/* ==================== 列表模式样式 ==================== */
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
  min-width: 140px;
  overflow: hidden;
  opacity: v-bind('opacity');
  transition: all v-bind('`${fadeOutDuration}ms`') cubic-bezier(0.4, 0, 0.2, 1);
}

.key-keys {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.1rem;
  font-size: v-bind('`${fontSize}px`');
  font-weight: 600;
  font-family: 'Courier New', monospace;
}

.key-item {
  display: inline-block;
  padding: 0.2rem 0.4rem;
  border-radius: 4px;
}

.key-separator {
  display: inline-block;
  margin: 0 0.3rem;
  font-weight: 500;
  vertical-align: middle;
}

.key-label {
  font-size: 0.85rem;
  margin-top: 0.25rem;
  opacity: 0.9;
}

/* --- 默认风格 (Default) --- */
.style-default .key-capsule {
  background: rgba(26, 26, 26, 0.95);
  border: 2px solid var(--accent);
  border-radius: 12px;
}

.style-default .key-item {
  background: rgba(74, 158, 255, 0.15);
  color: var(--accent);
}

.style-default .key-label {
  color: var(--text-primary);
}

.style-default .key-separator {
  color: rgba(74, 158, 255, 0.6);
  margin: 0 0.1rem;
}

/* --- 3D 风格 --- */
.style-3d .key-capsule {
  background: linear-gradient(145deg, #2a2a2a, #1a1a1a);
  border: none;
  border-radius: 8px;
  padding: 1rem;
  box-shadow: 
    inset 0 1px 0 rgba(255, 255, 255, 0.1),
    0 0 0 1px rgba(0, 0, 0, 0.3);
}

.style-3d .key-item {
  display: inline-block;
  background: linear-gradient(145deg, #3a3a3a, #2a2a2a);
  border: 1px solid rgba(0, 0, 0, 0.3);
  border-top-color: rgba(255, 255, 255, 0.1);
  border-left-color: rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  padding: 0.4rem 0.6rem;
  box-shadow: 
    inset 0 1px 0 rgba(255, 255, 255, 0.15),
    inset 0 -1px 0 rgba(0, 0, 0, 0.2);
  color: #e0e0e0;
  font-weight: 600;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
}

.style-3d .key-separator {
  color: rgba(255, 255, 255, 0.3);
  margin: 0 0.2rem;
}

.style-3d .key-label {
  color: #e0e0e0;
  font-weight: 500;
}

/* --- 苹果风格 (Apple) --- */
.style-apple .key-capsule {
  background: rgba(255, 255, 255, 0.95);
  border: 1px solid rgba(0, 0, 0, 0.1);
  border-radius: 12px;
}

.style-apple .key-keys {
  color: #1d1d1f;
  font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif;
}

.style-apple .key-item {
  display: inline-block;
  background: rgba(0, 0, 0, 0.05);
  border: 0.5px solid rgba(0, 0, 0, 0.08);
  border-radius: 6px;
  padding: 0.35rem 0.55rem;
  color: #1d1d1f;
  font-weight: 500;
  font-size: 0.9rem;
  box-shadow: inset 0 0.5px 0 rgba(255, 255, 255, 0.8);
}

.style-apple .key-separator {
  color: rgba(0, 0, 0, 0.25);
  margin: 0 0.2rem;
}

.style-apple .key-label {
  color: #6e6e73;
  font-size: 0.8rem;
}

/* ==================== 虚拟键盘样式 ==================== */
.virtual-keyboard {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px;
  background: rgba(20, 20, 20, 0.8);
  border-radius: 12px;
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.1);
  width: fit-content;
  margin: 0 auto;
}

.kb-row {
  display: flex;
  gap: 4px;
  justify-content: center;
}

.kb-key {
  min-width: 32px;
  height: 32px;
  background: rgba(45, 45, 45, 0.9);
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-bottom: 2px solid rgba(0, 0, 0, 0.3);
  transition: all 0.1s;
}

.kb-key-label {
  font-size: 10px;
  font-weight: 600;
  color: #aaa;
}

.kb-key.active {
  background: #a855f7; /* 修改为紫色 */
  border-bottom-color: rgba(0, 0, 0, 0.5);
  transform: translateY(1px);
}

.kb-key.active .kb-key-label {
  color: white;
}

/* 按键尺寸 */
.kb-key.small { min-width: 28px; height: 24px; }
.kb-key.wide { min-width: 48px; }
.kb-key.extra-wide { min-width: 56px; }
.kb-key.jumbo { min-width: 72px; }
.kb-key.space { min-width: 160px; }

/* Mac 风格键盘额外微调 */
.keyboard-mac {
  background: rgba(230, 230, 230, 0.9);
  border: 1px solid rgba(0, 0, 0, 0.1);
}

.keyboard-mac .kb-key {
  background: #fff;
  border-bottom: 1.5px solid #ccc;
}

.keyboard-mac .kb-key-label {
  color: #333;
}

.keyboard-mac .kb-key.active {
  background: #333;
  border-bottom-color: #000;
}

.keyboard-mac .kb-key.active .kb-key-label {
  color: #fff;
}

.key-enter-active {
  transition: all 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.key-leave-active {
  transition: all v-bind('`${fadeOutDuration}ms`') ease-in;
}

.key-enter-from {
  opacity: 0;
  transform: translateY(-30px) scale(0.8);
}

.key-leave-to {
  opacity: 0;
  transform: translateY(20px) scale(0.9);
}
</style>

