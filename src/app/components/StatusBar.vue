<template>
  <!-- 主窗口底部固定的状态栏：录制状态、最新的一条提示；向上拖动顶边可以把它拉高，查看之前的提示记录。 -->
  <footer class="status-bar" :class="{ expanded }" :style="{ height: `${height}px` }">
    <div
      class="status-resizer" role="separator" aria-orientation="horizontal" tabindex="0"
      :aria-label="t('status.resize')" :title="t('status.resizeTip')" :aria-valuenow="height" :aria-valuemin="MIN_HEIGHT" :aria-valuemax="maxHeight()"
      @pointerdown.prevent="startResize" @dblclick="setHeight(height > MIN_HEIGHT ? MIN_HEIGHT : 160)"
      @keydown.up.prevent="setHeight(height + 16)" @keydown.down.prevent="setHeight(height - 16)"
    ></div>
    <div class="status-row">
      <slot name="live"></slot>
      <div v-if="latest" :class="['status-message', latest.kind]" :role="latest.kind === 'error' ? 'alert' : 'status'">
        <component :is="icons[latest.kind]" :class="['status-icon', { spinning: latest.kind === 'progress' }]" :size="14" />
        <span class="status-text" :title="latest.text">{{ latest.text }}</span>
        <button v-if="latest.action" type="button" class="status-action" @click="latest.action.run()">{{ latest.action.label }}</button>
      </div>
      <span v-else class="status-message idle" role="status">{{ t('status.ready') }}</span>
      <button v-if="history.length" type="button" class="status-toggle" :aria-expanded="expanded" :title="t(expanded ? 'status.collapse' : 'status.expand')" :aria-label="t(expanded ? 'status.collapse' : 'status.expand')" @click="setHeight(expanded ? MIN_HEIGHT : 160)">
        <ChevronDown v-if="expanded" :size="14" /><ChevronUp v-else :size="14" />
      </button>
    </div>
    <ul v-if="expanded" class="status-history" :aria-label="t('status.history')">
      <li v-for="entry in history" :key="entry.id" :class="entry.kind">
        <time>{{ clock(entry.time) }}</time>
        <span class="status-text">{{ entry.text }}</span>
        <button v-if="entry.action" type="button" class="status-action" @click="entry.action.run()">{{ entry.action.label }}</button>
      </li>
      <li v-if="!history.length" class="empty">{{ t('status.noHistory') }}</li>
    </ul>
  </footer>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ChevronDown, ChevronUp, CircleAlert, CircleCheck, Info, LoaderCircle } from '@lucide/vue'
import { t } from '@/shared/i18n'
import { statusEntries } from '@/shared/statusBar'

const MIN_HEIGHT = 32
const STORAGE_KEY = 'main_statusbar_height'
const icons = { info: Info, success: CircleCheck, error: CircleAlert, progress: LoaderCircle }

/** 最高占窗口的一半，留出地方给主要内容。 */
const maxHeight = () => Math.max(MIN_HEIGHT, Math.round(window.innerHeight * 0.5))
const stored = Number(localStorage.getItem(STORAGE_KEY))
const height = ref(Number.isFinite(stored) && stored >= MIN_HEIGHT ? Math.min(stored, maxHeight()) : MIN_HEIGHT)
/** 高到能放下至少一行记录时，才显示记录列表。 */
const expanded = computed(() => height.value >= MIN_HEIGHT + 28)
const latest = computed(() => statusEntries.value[0])
const history = computed(() => statusEntries.value.slice(1))

function setHeight(value: number) {
  const next = Math.min(maxHeight(), Math.max(MIN_HEIGHT, Math.round(value)))
  // 拖到接近最小高度时直接收起，避免留一条放不下内容的缝
  height.value = next < MIN_HEIGHT + 28 && next > MIN_HEIGHT ? (next > height.value ? MIN_HEIGHT + 28 : MIN_HEIGHT) : next
}
function startResize(event: PointerEvent) {
  const startY = event.clientY, startHeight = height.value
  const move = (e: PointerEvent) => setHeight(startHeight + startY - e.clientY)
  const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); document.body.style.cursor = '' }
  document.body.style.cursor = 'ns-resize'
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop)
}
const clock = (time: number) => new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

// 把高度告诉页面里其它悬浮的东西（比如提示条），让它们避开状态栏
watch(height, value => {
  localStorage.setItem(STORAGE_KEY, String(value))
  document.documentElement.style.setProperty('--status-bar-height', `${value}px`)
}, { immediate: true })
const onWindowResize = () => setHeight(height.value)
onMounted(() => window.addEventListener('resize', onWindowResize))
onUnmounted(() => { window.removeEventListener('resize', onWindowResize); document.documentElement.style.removeProperty('--status-bar-height') })
</script>

<style scoped>
.status-bar { position: relative; flex-shrink: 0; display: flex; flex-direction: column; min-height: 32px; background: var(--bg-secondary); border-top: 1px solid var(--border); color: var(--text-secondary); font-size: 12px; overflow: hidden; }
.status-resizer { position: absolute; top: -3px; left: 0; right: 0; height: 7px; cursor: ns-resize; z-index: 2; }
.status-resizer:hover, .status-resizer:focus-visible { background: rgba(var(--accent-rgb, 242, 154, 56), 0.35); outline: none; }
.status-row { flex-shrink: 0; display: flex; align-items: center; gap: 10px; height: 31px; padding: 0 12px; min-width: 0; }
.status-message { display: flex; align-items: center; gap: 6px; flex: 1; min-width: 0; }
.status-message.idle { color: var(--text-tertiary); }
.status-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.status-icon { flex-shrink: 0; color: var(--text-tertiary); }
.status-message.success .status-icon, .status-history li.success time { color: var(--success); }
.status-message.error, .status-history li.error .status-text { color: var(--record); }
.status-message.error .status-icon { color: var(--record); }
.status-icon.spinning { animation: status-spin 1s linear infinite; }
@keyframes status-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .status-icon.spinning { animation: none; } }
.status-action { flex-shrink: 0; padding: 2px 8px; background: transparent; border: 1px solid var(--border-hover); border-radius: 4px; color: var(--text-primary); font-size: 12px; cursor: pointer; white-space: nowrap; }
.status-action:hover { border-color: var(--accent); color: var(--accent); }
.status-toggle { flex-shrink: 0; display: flex; padding: 3px; margin-left: auto; background: transparent; border: 0; border-radius: 4px; color: var(--text-tertiary); cursor: pointer; }
.status-toggle:hover { color: var(--text-primary); background: var(--bg-elevated); }
.status-history { flex: 1; min-height: 0; margin: 0; padding: 2px 12px 8px; list-style: none; overflow-y: auto; border-top: 1px solid var(--border); }
.status-history li { display: flex; align-items: baseline; gap: 10px; padding: 4px 0; line-height: 1.5; }
.status-history li .status-text { white-space: normal; word-break: break-word; }
.status-history time { flex-shrink: 0; color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.status-history li.empty { color: var(--text-tertiary); }
</style>
