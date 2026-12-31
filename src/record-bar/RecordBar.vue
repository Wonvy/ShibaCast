<template>
  <!-- 录制时的悬浮控制条：计时、暂停/继续、停止。压在录制画面上时闲置几秒会缩成小标签。 -->
  <div class="record-bar" :class="{ paused, collapsed }" data-tauri-drag-region @mousedown.left="onDragStart" @mouseenter="expand" @mousemove="collapsed && expand()">
    <span class="dot" aria-hidden="true" data-tauri-drag-region></span>
    <output class="time" data-tauri-drag-region>{{ formatElapsed(seconds) }}</output>
    <template v-if="!collapsed">
      <button type="button" :disabled="busy" :title="withHotkey(t(paused ? 'rec.resume' : 'rec.pause'), 'pause')" :aria-label="t(paused ? 'rec.resume' : 'rec.pause')" @click="togglePause">
        <component :is="paused ? Play : Pause" :size="15" />
      </button>
      <button type="button" class="stop" :disabled="busy" :title="withHotkey(t('rec.stopAndSave'), 'toggle')" :aria-label="t('rec.stopAndSave')" @click="stop">
        <Square :size="12" fill="currentColor" />
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { Pause, Play, Square } from '@lucide/vue'
import { t } from '@/shared/i18n'
import { formatElapsed } from '@/shared/format'
import { logToFile } from '@/shared/diagnostics'
import { isMac } from '@/shared/platform'
import { clampBar, intersects, placeBar, screenFor, type Box, type PlacementScreen } from '@/shared/barPlacement'
import { useIdleCollapse } from '@/shared/idleCollapse'
import * as ipc from '@/shared/ipc'
import { formatHotkey, storedHotkeys, type HotkeyAction } from '@/shared/recordingHotkeys'

/** 展开 / 收起时的窗口大小（逻辑像素）。 */
const EXPANDED = { width: 172, height: 40 }, COLLAPSED = { width: 84, height: 26 }
const ANCHOR_KEY = 'record_bar_anchor'
/** 用户拖放的位置：展开状态下窗口底边中点的物理坐标。收起和展开都以底边中点对齐，不会越缩越偏。 */
type Anchor = { x: number; y: number }

/** 按钮提示后面带上快捷键。设置在主窗口里改，所以每次显示时重新读取。 */
const shortcuts = ref(storedHotkeys())
const withHotkey = (text: string, action: HotkeyAction) => shortcuts.value[action] ? `${text} (${formatHotkey(shortcuts.value[action])})` : text

const seconds = ref(0), paused = ref(false), busy = ref(false)
const overlapping = ref(false), visible = ref(false)
let bounds: Box | null = null, capture: Box | null = null
let screens: ipc.ScreenInfo[] = []
let anchor: Anchor | null = null
// 只有用户按住拖动引起的移动才记住位置；自动摆放和收起/展开引起的移动不算。
let dragging = false, settle: ReturnType<typeof setTimeout> | undefined
const unlisteners: Array<() => void> = []

const { collapsed, expand, dispose } = useIdleCollapse(overlapping, async () => {
  if (!bounds) return false
  const { x, y } = await ipc.getGlobalMousePosition()
  return x >= bounds.x && x <= bounds.x + bounds.width && y >= bounds.y && y <= bounds.y + bounds.height
})

function readAnchor(): Anchor | null {
  try {
    const stored = JSON.parse(localStorage.getItem(ANCHOR_KEY) || 'null')
    return Number.isFinite(stored?.x) && Number.isFinite(stored?.y) ? { x: stored.x, y: stored.y } : null
  } catch { return null }
}

const toPlacement = (screen: ipc.ScreenInfo): PlacementScreen => {
  const box = { x: screen.x, y: screen.y, width: screen.width, height: screen.height }
  const dock = isMac ? 80 * (screen.scale || window.devicePixelRatio || 1) : 0
  return { bounds: box, work: screen.work_area ?? { ...box, height: box.height - dock } }
}
const scaleAt = (box: Box) => {
  const home = screenFor(box, screens.map(toPlacement))
  const screen = screens.find(item => item.x === home?.bounds.x && item.y === home?.bounds.y)
  return screen?.scale || window.devicePixelRatio || 1
}
const scaled = (size: { width: number; height: number }, scale: number) => ({ width: Math.round(size.width * scale), height: Math.round(size.height * scale) })

/** 算出位置并交给后端移动窗口。`refresh` 时重新读取录制范围和显示器。 */
async function place(refresh = false) {
  if (refresh || !screens.length) {
    screens = await ipc.getScreens()
    const status = await ipc.getRecordingStatus()
    capture = status.capture_rect
  }
  if (!screens.length) return
  const all = screens.map(toPlacement)
  const primary = screens.find(screen => screen.is_primary) ?? screens[0]
  const target = capture ?? toPlacement(primary).bounds
  // 用户放过的位置优先；那块屏幕已经拔掉时回到自动摆放
  if (anchor && !all.some(({ bounds: b }) => anchor!.x >= b.x && anchor!.x <= b.x + b.width && anchor!.y >= b.y && anchor!.y <= b.y + b.height + 1)) anchor = null
  let spot: Anchor
  if (anchor) spot = anchor
  else {
    // 摆到另一块缩放比例不同的屏幕上时，按那块屏幕的比例再算一次
    let scale = scaleAt(target), size = scaled(EXPANDED, scale)
    let placed = placeBar(target, size, all, { gap: 12 * scale, margin: 8 * scale, otherScreens: true })
    const actual = scaleAt({ ...placed, ...size })
    if (actual !== scale) {
      scale = actual; size = scaled(EXPANDED, scale)
      placed = placeBar(target, size, all, { gap: 12 * scale, margin: 8 * scale, otherScreens: true })
    }
    spot = { x: placed.x + size.width / 2, y: placed.y + size.height }
  }
  const at = { x: spot.x - 1, y: spot.y - 2, width: 2, height: 2 }
  const scale = scaleAt(at), home = screenFor(at, all)!
  const boxFor = (size: { width: number; height: number }): Box => {
    const physical = scaled(size, scale)
    return { ...clampBar({ x: spot.x - physical.width / 2, y: spot.y - physical.height }, physical, home.bounds, 0), ...physical }
  }
  overlapping.value = intersects(boxFor(EXPANDED), target)
  bounds = boxFor(collapsed.value ? COLLAPSED : EXPANDED)
  dragging = false
  await ipc.recordBarPlace(bounds)
}
const safePlace = (refresh = false) => place(refresh).catch(error => logToFile('error', `悬浮控制条摆放失败: ${String(error)}`))

watch(collapsed, () => { if (visible.value) void safePlace() })

function onDragStart(event: MouseEvent) {
  if ((event.target as HTMLElement).closest('button')) return
  dragging = true
}
function onWindowMoved(position: { x: number; y: number }) {
  if (!dragging || !bounds) return
  bounds = { ...bounds, x: position.x, y: position.y }
  clearTimeout(settle)
  settle = setTimeout(() => {
    dragging = false
    if (!bounds) return
    anchor = { x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height) }
    try { localStorage.setItem(ANCHOR_KEY, JSON.stringify(anchor)) } catch { /* 记不住也不影响使用 */ }
    void safePlace()
  }, 400)
}

async function show() {
  visible.value = true
  anchor = readAnchor()
  shortcuts.value = storedHotkeys()
  expand()
  await safePlace(true)
}

const run = async (label: string, action: () => Promise<unknown>) => {
  if (busy.value) return
  busy.value = true
  try { await action() } catch (error) { logToFile('error', `悬浮控制条${label}失败: ${String(error)}`) }
  finally { busy.value = false }
}
const togglePause = () => run('切换暂停', () => ipc.setRecordingUiState(true, !paused.value))
const stop = () => run('停止录制', () => ipc.stopRecording())

onMounted(async () => {
  unlisteners.push(await ipc.onRecordingElapsed(state => {
    seconds.value = state.seconds; paused.value = state.paused
    if (!state.recording) visible.value = false
    // 刚开始录制时后端可能还没给出录制范围：拿到之后再摆一次
    else if (visible.value && !capture) void safePlace(true)
  }))
  unlisteners.push(await listen('record-bar-show', () => { void show() }))
  unlisteners.push(await getCurrentWindow().onMoved(({ payload }) => onWindowMoved(payload)))
  const status = await ipc.getRecordingStatus().catch(() => null)
  if (status?.recording) await show()
})
onUnmounted(() => { unlisteners.forEach(stopListening => stopListening()); dispose(); clearTimeout(settle) })
</script>

<style>
html, body, #app { margin: 0; height: 100%; overflow: hidden; background: #1b1a1f; }
</style>
<style scoped>
.record-bar { display: flex; align-items: center; gap: 6px; height: 100%; box-sizing: border-box; padding: 0 6px 0 12px; color: #f4f1ec; font-family: -apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif; cursor: grab; user-select: none; -webkit-user-select: none; }
.record-bar.collapsed { justify-content: center; padding: 0 8px; }
.dot { width: 9px; height: 9px; flex-shrink: 0; border-radius: 50%; background: #ff4d4f; animation: pulse 1.4s ease-in-out infinite; }
.collapsed .dot { width: 7px; height: 7px; }
.paused .dot { background: #f29a38; animation: none; }
.time { flex: 1; font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: 0.02em; }
.collapsed .time { flex: none; font-size: 12px; }
button { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; flex-shrink: 0; padding: 0; border: 0; border-radius: 6px; background: #2e2d33; color: inherit; cursor: pointer; }
button:hover:not(:disabled) { background: #3d3c43; }
button:focus-visible { outline: 2px solid #f29a38; outline-offset: 1px; }
button:disabled { opacity: 0.5; cursor: default; }
.stop { background: #e5484d; color: #fff; }
.stop:hover:not(:disabled) { background: #f0595e; }
@keyframes pulse { 50% { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) { .dot { animation: none; } }
</style>
