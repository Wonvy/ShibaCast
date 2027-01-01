<template>
  <!-- 字幕：导入、逐条修改、统一样式、整体平移、导出 -->
  <div class="subtitle-panel">
    <div class="subtitle-actions">
      <button type="button" class="wide" :disabled="blocked" @click="emit('import', basis)"><FileInput :size="14" aria-hidden="true" /><span>{{ t(cues.length ? 'subtitle.importReplace' : 'subtitle.import') }}</span></button>
      <button type="button" :disabled="blocked" @click="emit('add')"><Plus :size="14" aria-hidden="true" /><span>{{ t('subtitle.add') }}</span></button>
      <button type="button" :disabled="!cues.length || disabled" @click="emit('export')"><FileOutput :size="14" aria-hidden="true" /><span>{{ t('subtitle.export') }}</span></button>
    </div>
    <label v-if="edited" class="row"><span>{{ t('subtitle.basis') }}</span>
      <select v-model="basis" :aria-label="t('subtitle.basis')"><option value="output">{{ t('subtitle.basisOutput') }}</option><option value="source">{{ t('subtitle.basisSource') }}</option></select>
    </label>
    <p v-if="locked" class="media-note">{{ t('subtitle.locked') }}</p>
    <p v-if="!cues.length" class="media-note">{{ t('subtitle.note') }}</p>

    <template v-else>
      <h4>{{ t('subtitle.look') }}</h4>
      <fieldset :disabled="blocked">
        <ParameterBar :label="t('subtitle.size')" :range-label="t('subtitle.sizeLabel')" unit="px" :model-value="first.fontSize" min="16" max="120" step="1" @focus="emit('remember')" @update:model-value="emit('look', { fontSize: $event })" />
        <ParameterBar :label="t('subtitle.position')" :range-label="t('subtitle.positionLabel')" unit="%" :model-value="Math.round(first.y * 100)" min="5" max="95" step="1" @focus="emit('remember')" @update:model-value="emit('look', { y: $event / 100 })" />
        <div class="row"><span>{{ t('subtitle.colour') }}</span><input type="color" :value="first.color" :aria-label="t('subtitle.colour')" @focus="emit('remember')" @input="emit('look', { color: value($event) })"></div>
        <label class="row"><span>{{ t('subtitle.background') }}</span><input type="checkbox" :checked="!!first.style?.background" @pointerdown="emit('remember')" @change="emit('look', {}, { background: ($event.target as HTMLInputElement).checked ? '#000000' : undefined, shadowColor: ($event.target as HTMLInputElement).checked ? undefined : '#000000' })"></label>
        <div class="row shift"><span>{{ t('subtitle.shift') }}</span>
          <span><button v-for="step in [-0.5, -0.1, 0.1, 0.5]" :key="step" type="button" :aria-label="t(step < 0 ? 'subtitle.earlier' : 'subtitle.later', { seconds: Math.abs(step) })" :title="t(step < 0 ? 'subtitle.earlier' : 'subtitle.later', { seconds: Math.abs(step) })" @click="emit('shift', step)">{{ step > 0 ? '+' : '−' }}{{ Math.abs(step) }}</button></span>
        </div>
      </fieldset>

      <div class="subtitle-head"><h4>{{ t('subtitle.list', { count: cues.length }) }}</h4><button type="button" class="link" :disabled="blocked" @click="emit('clear')">{{ t('subtitle.clear') }}</button></div>
      <div v-if="pages > 1" class="pager"><button type="button" :aria-label="t('subtitle.previousPage')" :disabled="page === 0" @click="page--"><ChevronLeft :size="14" /></button><output>{{ page + 1 }} / {{ pages }}</output><button type="button" :aria-label="t('subtitle.nextPage')" :disabled="page >= pages - 1" @click="page++"><ChevronRight :size="14" /></button></div>
      <ol ref="list" class="cue-list">
        <li v-for="(cue, index) in shown" :key="cue.id" :class="{ current: cue.id === current }" :data-cue="cue.id">
          <div class="cue-time">
            <button type="button" class="cue-go" :title="t('subtitle.goTo')" :aria-label="t('subtitle.goToNumber', { n: page * PAGE + index + 1 })" @click="emit('go', cue.id)">{{ page * PAGE + index + 1 }}</button>
            <input type="text" inputmode="decimal" :value="clock(cue.start)" :aria-label="t('subtitle.start')" :disabled="blocked" @change="setTime($event, cue.id, 'start', cue.start)">
            <span aria-hidden="true">–</span>
            <input type="text" inputmode="decimal" :value="clock(cue.end)" :aria-label="t('subtitle.end')" :disabled="blocked" @change="setTime($event, cue.id, 'end', cue.end)">
          </div>
          <textarea rows="2" maxlength="2000" :value="cue.text" :aria-label="t('subtitle.text')" :disabled="blocked" @focus="emit('remember'); emit('go', cue.id)" @input="emit('text', cue.id, value($event))"></textarea>
          <div class="cue-tools">
            <button type="button" :title="t('subtitle.split')" :aria-label="t('subtitle.split')" :disabled="blocked" @click="emit('split', cue.id)"><Scissors :size="12" /></button>
            <button type="button" :title="t('subtitle.merge')" :aria-label="t('subtitle.merge')" :disabled="blocked || page * PAGE + index >= cues.length - 1" @click="emit('merge', cue.id)"><Combine :size="12" /></button>
            <button type="button" class="danger" :title="t('subtitle.remove')" :aria-label="t('subtitle.remove')" :disabled="blocked" @click="emit('remove', cue.id)"><Trash2 :size="12" /></button>
          </div>
        </li>
      </ol>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, Combine, FileInput, FileOutput, Plus, Scissors, Trash2 } from '@lucide/vue'
import ParameterBar from '@/shared/components/ParameterBar.vue'
import { t } from '@/shared/i18n'
import type { AnnotationClip, TextStyle } from '@/shared/editor/model'
import type { SubtitleBasis } from './subtitleTrack'

const props = defineProps<{ cues: AnnotationClip[]; /** 正在显示的那一条 */ current: string | null; disabled: boolean; locked: boolean; /** 剪过或变过速：成片和原始录屏的时间对不上 */ edited: boolean }>()
const emit = defineEmits<{
  (event: 'import', basis: SubtitleBasis): void; (event: 'add'): void; (event: 'export'): void; (event: 'clear'): void; (event: 'remember'): void
  (event: 'look', patch: Partial<Pick<AnnotationClip, 'fontSize' | 'color' | 'y'>>, style?: Partial<TextStyle>): void
  (event: 'shift', seconds: number): void; (event: 'go', id: string): void; (event: 'text', id: string, text: string): void
  (event: 'time', id: string, edge: 'start' | 'end', seconds: number): void; (event: 'split', id: string): void; (event: 'merge', id: string): void; (event: 'remove', id: string): void
}>()
const basis = ref<SubtitleBasis>('output')
const blocked = computed(() => props.disabled || props.locked)
const first = computed(() => props.cues[0])
const value = (event: Event) => (event.target as HTMLInputElement | HTMLTextAreaElement).value

// 字幕可能有上千条：分页显示，播放时自动翻到正在显示的那一条
const PAGE = 50
const page = ref(0), list = ref<HTMLElement | null>(null)
const pages = computed(() => Math.max(1, Math.ceil(props.cues.length / PAGE)))
const shown = computed(() => props.cues.slice(page.value * PAGE, (page.value + 1) * PAGE))
watch(pages, count => { page.value = Math.min(page.value, count - 1) })
watch(() => props.current, async id => {
  // 正在打字时不要把列表滚走
  if (!id || list.value?.contains(document.activeElement)) return
  const index = props.cues.findIndex(cue => cue.id === id)
  if (index < 0) return
  page.value = Math.floor(index / PAGE)
  await nextTick()
  list.value?.querySelector(`[data-cue="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' })
})

const clock = (seconds: number) => { const ms = Math.round(seconds * 1000); return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}` }
/** 认 1:02.5、0:01:02,500 和直接写秒数；写错了就恢复原来的值 */
function setTime(event: Event, id: string, edge: 'start' | 'end', old: number) {
  const input = event.target as HTMLInputElement, parts = input.value.trim().replace(',', '.').split(':')
  const valid = parts.length <= 3 && parts.every(part => /^\d+(\.\d*)?$/.test(part))
  if (valid) emit('time', id, edge, parts.reduce((total, part) => total * 60 + Number(part), 0))
  nextTick(() => { const cue = props.cues.find(item => item.id === id); input.value = clock(cue ? cue[edge] : old) })
}
</script>

<style scoped>
.subtitle-panel { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
h4 { margin: 4px 2px 0; font-size: 12px; font-weight: 600; color: var(--ed-muted, #868999); }
fieldset { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; min-width: 0; margin: 0; padding: 0; border: 0; }
button { cursor: pointer; }
button:disabled { opacity: .45; cursor: default; }
.subtitle-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.subtitle-actions button { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; min-width: 0; padding: 0 4px; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065)); border-radius: 8px; background: var(--ed-surface, #17171f); color: var(--ed-text-soft, #b4b7c4); font-size: 12px; }
.subtitle-actions .wide { grid-column: 1 / -1; min-height: 40px; border: 1px dashed rgba(255, 255, 255, 0.16); background: rgba(255, 255, 255, 0.015); }
.subtitle-actions button:hover:not(:disabled) { border-color: rgba(242, 154, 56, 0.5); background: rgba(242, 154, 56, 0.06); color: #ffe2ba; }
.subtitle-actions span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 34px; padding: 0 10px; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065)); border-radius: 8px; color: var(--ed-text-soft, #a6a9b8); font-size: 12px; }
.row select { min-width: 0; max-width: 62%; }
.shift { flex-wrap: wrap; padding: 6px 10px; }
.shift > span:last-child { display: flex; gap: 4px; }
.shift button, .pager button { min-width: 30px; min-height: 24px; padding: 0 4px; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065)); border-radius: 6px; background: transparent; color: inherit; font-size: 12px; }
.shift button:hover:not(:disabled), .pager button:hover:not(:disabled) { border-color: rgba(242, 154, 56, 0.5); color: #ffd9a8; }
.subtitle-head, .pager { display: flex; align-items: center; justify-content: space-between; gap: 6px; color: var(--ed-text-soft, #a6a9b8); font-size: 12px; }
.pager button { display: grid; place-items: center; }
.link { padding: 2px 4px; border: 0; background: transparent; color: var(--ed-muted, #868999); font-size: 12px; }
.link:hover:not(:disabled) { color: #ff8a9c; }
.cue-list { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.cue-list li { position: relative; display: grid; gap: 4px; min-width: 0; padding: 7px 8px; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065)); border-radius: 8px; background: var(--ed-surface, #17171f); }
.cue-list li.current { border-color: rgba(242, 154, 56, 0.55); }
.cue-time { display: flex; align-items: center; gap: 3px; min-width: 0; color: var(--ed-muted, #868999); font-size: 12px; }
.cue-time input { flex: 1; width: 0; min-width: 0; height: 22px; min-height: 22px; padding: 0 2px; border: 1px solid transparent; border-radius: 5px; background: transparent; color: var(--ed-text-soft, #b4b7c4); font-size: 12px; font-variant-numeric: tabular-nums; text-align: center; }
.cue-time input:hover, .cue-time input:focus { border-color: var(--ed-border, rgba(255, 255, 255, 0.12)); background: var(--ed-well, #0d0d12); }
.cue-go { min-width: 20px; height: 20px; min-height: 20px; padding: 0 4px; border: 0; border-radius: 5px; background: rgba(255, 255, 255, 0.06); color: inherit; font-size: 12px; }
.cue-go:hover { background: rgba(242, 154, 56, 0.2); color: #ffd9a8; }
.cue-list textarea { width: 100%; min-width: 0; box-sizing: border-box; padding: 5px 6px; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065)); border-radius: 6px; background: var(--ed-well, #0d0d12); color: var(--ed-text, #e8e9f0); font: inherit; font-size: 12px; line-height: 1.45; resize: vertical; }
.cue-tools { display: flex; justify-content: flex-end; gap: 4px; }
.cue-tools button { display: grid; place-items: center; width: 22px; height: 20px; min-height: 20px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--ed-muted, #868999); }
.cue-tools button:hover:not(:disabled) { background: rgba(255, 255, 255, 0.08); color: #fff; }
.cue-tools .danger:hover:not(:disabled) { background: #d14358; }
.media-note { margin: 2px 2px 0; color: var(--ed-muted, #7d8090); font-size: 12px; line-height: 1.55; }
</style>
