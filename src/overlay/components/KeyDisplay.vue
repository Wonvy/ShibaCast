<template>
  <div class="key-display" :class="[`style-${displayStyle}`, { 'is-single-mode': maxDisplayCount === 1 }]">
    <!-- 预设胶囊 / 键帽列表模式 -->
    <template v-if="!displayStyle.startsWith('keyboard') && !isCustomStyle(displayStyle)">
      <div class="key-stack">
        <TransitionGroup
          :css="maxDisplayCount !== 1"
          name="key"
          tag="div"
          class="key-container"
          move-class="key-move"
        >
          <div
            v-for="(key, index) in activeKeys"
            :key="`${key.keys.join('-')}-${key.timestamp}`"
            v-show="!key.isExpired"
            class="key-capsule kd-capsule"
            :class="[
              `kd-style-${displayStyle}`,
              `style-${displayStyle}`,
              {
                'has-label': key.label,
                'pulse': key.isNew,
                'is-expired': key.isExpired,
              },
            ]"
            :style="{ opacity: getStackItemOpacity(index, activeKeys.length) }"
            @animationend="key.isNew = false"
          >
            <div class="key-keys kd-keys">
              <template v-for="(k, i) in key.keys" :key="i">
                <span class="key-item kd-key" :class="{ 'is-down': isKeyDown(key, i) }">{{ k }}</span>
                <span v-if="i < key.keys.length - 1" class="key-separator kd-sep">+</span>
              </template>
            </div>
            <div v-if="key.label" class="key-label kd-label">{{ key.label }}</div>
          </div>
        </TransitionGroup>
      </div>
    </template>

    <!-- 自定义 HTML/CSS 模式 -->
    <template v-else-if="isCustomStyle(displayStyle)">
      <div class="key-stack">
        <TransitionGroup name="key" tag="div" class="key-container" move-class="key-move">
          <div 
            v-for="(key, index) in activeKeys" 
            :key="`${key.keys.join('-')}-${key.timestamp}`"
            class="custom-key-wrapper"
            :style="{ opacity: getStackItemOpacity(index, activeKeys.length) }"
            v-html="renderCustomTemplate(key)"
          ></div>
        </TransitionGroup>
      </div>
    </template>

    <!-- 虚拟键盘模式 -->
    <template v-else>
      <div class="virtual-keyboard" :class="displayStyle">
        <div class="kb-row" v-for="(row, rowIndex) in keyboardLayout" :key="rowIndex">
          <div 
            v-for="key in row" 
            :key="key.code"
            class="kb-key kb-cap"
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
import { t } from '@/shared/i18n'
import '@/shared/ui/key-display-styles.css'
import { altKeyLabel, metaKeyLabel } from '@/shared/platform'
import { KEY_SYMBOLS } from '@/shared/editor/keyNames'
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
const customHtml = computed(() => settingsStore.customHtml)
const customCss = computed(() => settingsStore.customCss)

const fontSize = 16 // 固定字体大小，由 CSS 或用户自定义 CSS 控制
const opacity = 1.0 // 默认不透明，具体透明度由各个风格的 CSS 控制

const fadeOutDurationMs = computed(() => `${fadeOutDuration.value}ms`)
const fontSizePx = '16px'

// 为“最新按键固定位置”预留固定堆叠高度（避免条目数量变化导致整体上下漂移）
// 这里用一个与字体大小相关的经验估算，足够稳定且无需实际测量 DOM。
const stackGapPx = 8
const estimatedItemHeightPx = computed(() => Math.round(fontSize * 2.2 + 40)) // 增加一点余量
const reservedStackHeightPx = computed(() => {
  const n = Math.max(1, maxDisplayCount.value || 1)
  // 单键模式下高度固定为一个条目的高度，多键模式下累加
  return `${estimatedItemHeightPx.value * n + stackGapPx * (n - 1)}px`
})

// 每个条目的固定/最小高度，防止因为 label 有无导致的位置跳动
const itemMinHeightPx = computed(() => `${estimatedItemHeightPx.value}px`)

// 堆叠透明度：最底下（最新）永远最不透明，上面的按数量递减
const MIN_STACK_OPACITY_FACTOR = 0.35
const STACK_OPACITY_GAMMA = 1.6
const getStackItemOpacity = (index: number, total: number): number => {
  const item = activeKeys.value[index]
  if (!item || item.isExpired) return 0

  const base = opacity
  // 计算在“非过期”条目中的相对位置
  const visibleKeys = activeKeys.value.filter(k => !k.isExpired)
  const visibleIndex = visibleKeys.indexOf(item)
  
  if (visibleKeys.length <= 1) return base
  if (visibleIndex === -1) return 0

  const t = visibleIndex / (visibleKeys.length - 1) // 顶部=0，底部(最新)=1
  const factor = MIN_STACK_OPACITY_FACTOR + (1 - MIN_STACK_OPACITY_FACTOR) * Math.pow(t, STACK_OPACITY_GAMMA)
  const out = base * factor
  return Math.max(0, Math.min(1, Number(out.toFixed(3))))
}

// 判断是否为自定义风格（包括 custom 和 custom-xxx）
const isCustomStyle = (style: string) => {
  return style === 'custom' || style.startsWith('custom-')
}

// 动态注入自定义 CSS
const customStyleTag = ref<HTMLStyleElement | null>(null)
watch(customCss, (newCss) => {
  if (!isCustomStyle(displayStyle.value)) return
  if (!customStyleTag.value) {
    customStyleTag.value = document.createElement('style')
    document.head.appendChild(customStyleTag.value)
  }
  customStyleTag.value.textContent = newCss
}, { immediate: true })

watch(displayStyle, (newStyle) => {
  if (isCustomStyle(newStyle)) {
    if (!customStyleTag.value) {
      customStyleTag.value = document.createElement('style')
      document.head.appendChild(customStyleTag.value)
    }
    customStyleTag.value.textContent = customCss.value
  } else if (customStyleTag.value) {
    customStyleTag.value.textContent = ''
  }
})

const renderCustomTemplate = (key: ActiveKey) => {
  let html = customHtml.value || ''
  html = html.replace(/\{\{keys\}\}/g, key.keys.join('+'))
  html = html.replace(/\{\{label\}\}/g, key.label || '')
  return html
}

interface ActiveKey {
  keys: string[]
  /** 和 keys 一一对应的按键代码，用来判断这个键现在是不是还按着 */
  codes?: string[]
  /** rest：刚出现，键帽还是弹起的；tap：播放按下的动作；live：跟着实际按键走 */
  press?: 'rest' | 'tap' | 'live'
  label?: string
  timestamp: number
  isNew: boolean
  isExpired?: boolean
}

const activeKeys = ref<ActiveKey[]>([])
const currentlyPressedCodes = ref<Set<string>>(new Set())
const isInTestMode = ref(false)

// 现在真正按着的键。和 currentlyPressedCodes 分开：那个会在 1.5 秒后清空，长按时键帽会提前弹起。
const heldCodes = ref<Set<string>>(new Set())
const trackHeldKeys = (event: TimelineEvent) => {
  const codes = event.keys ?? []
  if (event.type === 'keyUp') codes.forEach(code => heldCodes.value.delete(code))
  // 组合键事件带着当前按住的全部按键；单键按下说明此刻没有按住辅助键。都以后端为准，漏掉的松开事件会自己纠正。
  else if (event.type === 'chord') heldCodes.value = new Set(codes)
  else heldCodes.value = new Set([...Array.from(heldCodes.value).filter(code => !isModifier(code)), ...codes])
}
/** 敲得再快，键帽也至少沉下去这么久，否则看不出按过 */
const TAP_MS = 130
const isKeyDown = (entry: ActiveKey, index: number) => {
  if (entry.press === 'tap') return true
  // 只有最新的一条跟着手指动，上面的历史记录保持弹起
  return entry.press === 'live' && activeKeys.value[activeKeys.value.length - 1] === entry && !!entry.codes && heldCodes.value.has(entry.codes[index])
}
/** 先让键帽以弹起的样子出现一帧，再按下去，这样才有下沉的过程 */
const playPress = (timestamp: number) => {
  const find = () => activeKeys.value.find(k => k.timestamp === timestamp)
  // 电脑忙或窗口被隐藏时，动画帧可能比下面的定时器还晚到：那时已经是 live，不能再改回 tap，否则键帽弹不起来
  requestAnimationFrame(() => requestAnimationFrame(() => { const entry = find(); if (entry?.press === 'rest') entry.press = 'tap' }))
  window.setTimeout(() => { const entry = find(); if (entry) entry.press = 'live' }, TAP_MS + 32)
}

// --- 缓冲区，用于“放开后显示”逻辑 ---
const strokeBuffer = ref<Set<string>>(new Set())
const strokeLabel = ref<string>('')
let forceCommitTimer: number | null = null // 强制提交计时器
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

const formatKeyName = (key: string): string => {
  const keyMap: Record<string, string> = {
    ...KEY_SYMBOLS,
    'ControlLeft': 'Ctrl',
    'ControlRight': 'Ctrl',
    'AltLeft': altKeyLabel,
    'AltRight': altKeyLabel,
    'ShiftLeft': 'Shift',
    'ShiftRight': 'Shift',
    'MetaLeft': metaKeyLabel,
    'MetaRight': metaKeyLabel,
    'Escape': 'Esc',
    'Enter': 'Enter',
    'Space': 'Space',
    'Backspace': 'Backspace',
    'Delete': 'Del',
    'Tab': 'Tab',
    'CapsLock': 'Caps',
  }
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

const isModifier = (code: string) => {
  return ['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight'].includes(code)
}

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
  const sorted = [...keys]
  return sorted.sort((a, b) => {
    const aIsModifier = isModifier(a)
    const bIsModifier = isModifier(b)
    if (aIsModifier && bIsModifier) {
      const aOrder = modifierOrder[a] || 99
      const bOrder = modifierOrder[b] || 99
      return aOrder - bOrder
    }
    if (aIsModifier && !bIsModifier) return -1
    if (!aIsModifier && bIsModifier) return 1
    return 0
  })
}

let chordTimer: number | null = null
let lastCommitTime = 0
let lastCommitKeyId = ''

const handleKeyEvent = (event: TimelineEvent) => {
  trackHeldKeys(event)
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

    // 关键修复：如果是普通按键（非修饰键）且当前没有按住修饰键，立即提交，不进入缓冲区
    // 这样快速打字 "ni" 会立即显示为 "N", "I"，而不是等待合并成 "N+I"
    const hasActiveModifier = Array.from(nextSet).some(k => isModifier(k))
    if (!isCurrentModifier && !hasActiveModifier) {
      if (forceCommitTimer) window.clearTimeout(forceCommitTimer)
      commitStroke(event.keys || [])
      strokeBuffer.value.clear()
      strokeLabel.value = ''
      return
    }

    event.keys?.forEach(k => strokeBuffer.value.add(k))
    if (event.label) strokeLabel.value = event.label
    
    if (forceCommitTimer) window.clearTimeout(forceCommitTimer)
    forceCommitTimer = window.setTimeout(() => {
      if (strokeBuffer.value.size > 0) {
        commitStroke(Array.from(strokeBuffer.value), strokeLabel.value)
        strokeBuffer.value.clear()
        strokeLabel.value = ''
        currentlyPressedCodes.value.clear()
      }
    }, Math.max(displayDuration.value, 2000))

  } else if (event.type === 'keyUp') {
    const nextSet = new Set(currentlyPressedCodes.value)
    event.keys?.forEach(k => nextSet.delete(k))
    currentlyPressedCodes.value = nextSet

    if (nextSet.size === 0 && strokeBuffer.value.size > 0) {
      if (forceCommitTimer) window.clearTimeout(forceCommitTimer)
      commitStroke(Array.from(strokeBuffer.value), strokeLabel.value)
      strokeBuffer.value.clear()
      strokeLabel.value = ''
    }

  } else if (event.type === 'chord') {
    // 取消 keyDown 设置的定时器，避免重复提交
    if (forceCommitTimer) {
      window.clearTimeout(forceCommitTimer)
      forceCommitTimer = null
    }
    
    currentlyPressedCodes.value = new Set(event.keys || [])
    if (chordTimer) window.clearTimeout(chordTimer)
    chordTimer = window.setTimeout(() => {
      currentlyPressedCodes.value = new Set()
      chordTimer = null
    }, 1500)

    if (event.keys && event.keys.length > 0) {
      commitStroke(event.keys, event.label || '')
      strokeBuffer.value.clear()
      strokeLabel.value = ''
    }
  }
}

const commitStroke = (keys: string[], label?: string) => {
  if (!keys || keys.length === 0) return
  const sortedKeys = sortKeys([...keys])
  const shown = sortedKeys.map(code => ({ code, name: formatKeyName(code) })).filter(k => k.name !== '')
  const formattedKeys = shown.map(k => k.name)
  if (formattedKeys.length === 0) return
  const keyId = formattedKeys.join('+')
  const now = Date.now()
  
  // 防抖：如果相同的按键组合在 100ms 内重复提交，则忽略
  if (keyId === lastCommitKeyId && now - lastCommitTime < 100) {
    return
  }
  
  lastCommitTime = now
  lastCommitKeyId = keyId

  const entry: ActiveKey = {
    keys: formattedKeys,
    codes: shown.map(k => k.code),
    press: 'rest',
    label: label || undefined,
    timestamp: now,
    isNew: true,
  }

  // 关键修复：如果最大数量为 1，直接原子替换数组，防止 TransitionGroup 出现两个元素的瞬时堆叠
  if (maxDisplayCount.value === 1) {
    activeKeys.value = [entry]
  } else {
    // 正常模式：添加并处理过期
    activeKeys.value.push(entry)
    
    const visibleKeys = activeKeys.value.filter(k => !k.isExpired)
    if (visibleKeys.length > maxDisplayCount.value) {
      const oldestVisible = activeKeys.value.find(k => !k.isExpired)
      if (oldestVisible) {
        oldestVisible.isExpired = true
      }
    }
  }

  // 数组清理：当总数显著超过（例如超过 2 倍限制）时，强制 shift，防止内存堆积
  if (activeKeys.value.length > maxDisplayCount.value * 2) {
    activeKeys.value.shift()
  }

  playPress(now)

  const duration = Math.max(displayDuration.value || 2500, 500)
  setTimeout(() => {
    const index = activeKeys.value.findIndex(k => k.keys.join('+') === keyId && k.timestamp === now)
    if (index !== -1) {
      activeKeys.value[index].isExpired = true
      // 1秒后真正移除 DOM
      setTimeout(() => {
        const finalIndex = activeKeys.value.findIndex(k => k.keys.join('+') === keyId && k.timestamp === now)
        if (finalIndex !== -1) activeKeys.value.splice(finalIndex, 1)
      }, 1000)
    }
  }, duration)
}

const addTestKeys = () => {
  const testKeyData = [
    { keys: ['ControlLeft', 'S'], label: t('overlay.sampleSave') },
    { keys: ['ControlLeft', 'C'], label: t('overlay.sampleCopy') },
    { keys: ['ControlLeft', 'V'], label: t('overlay.samplePaste') },
    { keys: ['AltLeft', 'Tab'], label: t('overlay.sampleSwitch') }
  ]
  const testKeys: ActiveKey[] = testKeyData.map((data, index) => {
    const formattedKeys = data.keys.map(formatKeyName).filter(k => k !== '')
    return {
      keys: formattedKeys,
      label: data.label,
      timestamp: Date.now() + index * 100,
      isNew: false
    }
  })
  activeKeys.value = testKeys.slice(0, maxDisplayCount.value)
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

const clearTestKeys = () => {
  activeKeys.value = []
  currentlyPressedCodes.value = new Set()
}

const cleanupFns: (() => void)[] = []

onMounted(async () => {
  const unlistenKey = await ipc.onKeyEvent(handleKeyEvent)
  cleanupFns.push(unlistenKey)
  
  const unlistenParams = await listen<{
    displayDuration?: number
    maxDisplayCount?: number
    fadeOutDuration?: number
    customHtml?: string
    customCss?: string
  }>('visual-params-changed', (event) => {
    if (event.payload.displayDuration !== undefined) settingsStore.setDisplayDuration(event.payload.displayDuration)
    if (event.payload.maxDisplayCount !== undefined) settingsStore.setMaxDisplayCount(event.payload.maxDisplayCount)
    if (event.payload.fadeOutDuration !== undefined) settingsStore.setFadeOutDuration(event.payload.fadeOutDuration)
    if (event.payload.customHtml !== undefined) settingsStore.setCustomHtml(event.payload.customHtml)
    if (event.payload.customCss !== undefined) settingsStore.setCustomCss(event.payload.customCss)
  })
  cleanupFns.push(unlistenParams)
  
  const unlistenTestKeys = await listen('add-test-keys', () => {
    isInTestMode.value = true
    addTestKeys()
  })
  cleanupFns.push(unlistenTestKeys)
  
  const unlistenClearTestKeys = await listen('clear-test-keys', () => {
    isInTestMode.value = false
    clearTestKeys()
  })
  cleanupFns.push(unlistenClearTestKeys)
  
  const unlistenAdjustment = await listen<{ active: boolean }>('adjustment-mode-changed', (event) => {
    isInTestMode.value = event.payload.active
    if (!event.payload.active) clearTestKeys()
  })
  cleanupFns.push(unlistenAdjustment)
})

onUnmounted(() => {
  cleanupFns.forEach(fn => fn())
  if (chordTimer) window.clearTimeout(chordTimer)
  if (forceCommitTimer) window.clearTimeout(forceCommitTimer)
  if (customStyleTag.value) customStyleTag.value.remove()
})

watch(maxDisplayCount, (newCount) => {
  if (activeKeys.value.length > newCount) {
    activeKeys.value = activeKeys.value.slice(0, newCount)
  }
  if (isInTestMode.value) {
    addTestKeys()
  }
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
.key-stack {
  position: relative;
  /* 固定堆叠高度：保证“最新按键”永远出现在同一位置（尤其 max=1 时避免上下飘） */
  height: v-bind('reservedStackHeightPx');
  width: 100%;
}

.key-container {
  /* 关键：使用绝对定位挂载在底部，容器会向上撑开 */
  position: absolute;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%); /* 水平居中 */
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  align-items: center; /* 按键整体居中 */
}

.key-capsule {
  min-height: v-bind('itemMinHeightPx'); /* 关键：固定最小高度，防止上下跳动 */
}
.key-capsule.kd-style-minimal,
.key-capsule.kd-style-spotlight {
  min-height: 44px;
}

/* 超时条目：淡出但保留占位，避免列表下坠 */
.is-expired {
  opacity: 0 !important;
}

/* ==================== 虚拟键盘样式（配色和按下效果在 key-display-styles.css） ==================== */
.virtual-keyboard {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px;
  background: var(--kb-board);
  border-radius: 12px;
  backdrop-filter: blur(10px);
  border: 1px solid var(--kb-edge);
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
  padding: 0 4px;
}

/* 按键尺寸 */
.kb-key.small { min-width: 28px; height: 24px; }
.kb-key.wide { min-width: 48px; }
.kb-key.extra-wide { min-width: 56px; }
.kb-key.jumbo { min-width: 72px; }
.kb-key.space { min-width: 160px; }

/* --- 基础动画效果 (当 maxDisplayCount > 1 时生效) --- */
.key-enter-active {
  transition: all 0.3s ease-out;
}

.key-leave-active {
  transition: all v-bind('fadeOutDurationMs') ease-in;
  position: absolute;
}

.key-enter-from, .key-leave-to {
  opacity: 0;
}

.key-move {
  transition: transform 0.3s ease-out;
}

/* 苹果风格特定的动画效果 */
.style-apple .key-enter-active {
  transition: all 0.4s cubic-bezier(0.25, 0.46, 0.45, 0.94);
}

.style-apple .key-enter-from, .style-apple .key-leave-to {
  opacity: 0;
}

.style-apple .key-leave-active {
  transition: all 0.25s cubic-bezier(0.55, 0.06, 0.68, 0.19);
  position: absolute;
}

.style-apple .key-leave-to {
  transform: translateY(-15px);
}

.style-apple .key-move {
  transition: transform 0.4s cubic-bezier(0.25, 0.46, 0.45, 0.94);
}

/* Pulse 动画效果 */
/* Pulse 动画效果 - 移除 scale，避免大小跳动 */
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.8; }
}

.pulse {
  animation: pulse 0.3s ease-out;
}

/* 苹果风格的 pulse 动画 */
.style-apple .pulse {
  animation: pulse-apple 0.4s cubic-bezier(0.25, 0.46, 0.45, 0.94);
}

@keyframes pulse-apple {
  0%, 100% {
    opacity: 1;
    box-shadow: 0 0 0 0 rgba(0, 0, 0, 0);
  }
  50% {
    opacity: 0.9;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  }
}
</style>
