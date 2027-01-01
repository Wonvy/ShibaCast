<template>
  <!-- 背景音乐：当前用的音乐、内置曲库（分类、试听）、导入自己的文件 -->
  <div class="music-panel">
    <div v-if="music" class="music-card">
      <div class="music-name"><Music :size="14" aria-hidden="true" /><span :title="music.path">{{ music.name }}</span><button :title="t('media.removeMusic')" :aria-label="t('media.removeMusic')" :disabled="disabled" @click="emit('remove-music')"><X :size="12" /></button></div>
      <button v-if="peaks" type="button" class="music-wave" :title="t('media.waveformTip')" :aria-label="t('media.waveformTip')" :disabled="disabled" @click="pickOffset">
        <WaveformCanvas :levels="musicLevels" /><i :style="{ left: `${Math.min(1, music.offset / music.duration) * 100}%` }" aria-hidden="true" />
      </button>
      <fieldset :disabled="disabled">
        <ParameterBar :label="t('media.musicVolume')" :range-label="t('media.musicVolumeLabel')" unit="%" :model-value="Math.round(music.volume * 100)" min="0" max="100" step="5" @focus="emit('remember')" @update:model-value="emit('music', { volume: $event / 100 })" />
        <ParameterBar :label="t('media.musicFadeIn')" :range-label="t('media.musicFadeInLabel')" unit="s" :model-value="music.fadeIn" min="0" max="10" step="0.5" @focus="emit('remember')" @update:model-value="emit('music', { fadeIn: $event })" />
        <ParameterBar :label="t('media.musicFadeOut')" :range-label="t('media.musicFadeOutLabel')" unit="s" :model-value="music.fadeOut" min="0" max="10" step="0.5" @focus="emit('remember')" @update:model-value="emit('music', { fadeOut: $event })" />
        <ParameterBar :label="t('media.musicOffset')" :range-label="t('media.musicOffsetLabel')" unit="s" :model-value="Math.round(music.offset)" min="0" :max="Math.max(0, Math.floor(music.duration) - 1)" step="1" @focus="emit('remember')" @update:model-value="emit('music', { offset: $event })" />
        <label class="music-loop"><span>{{ t('media.musicLoop') }}</span><input type="checkbox" :checked="music.loop" :aria-label="t('media.musicLoop')" @pointerdown="emit('remember')" @change="emit('music', { loop: ($event.target as HTMLInputElement).checked })"></label>
      </fieldset>
    </div>

    <h4>{{ t('media.library') }}</h4>
    <div class="music-categories" role="radiogroup" :aria-label="t('media.library')">
      <button v-for="item in MUSIC_CATEGORIES" :key="item" type="button" role="radio" :aria-checked="category === item" :class="{ active: category === item }" @click="category = item">{{ t(`media.category.${item}`) }}</button>
    </div>
    <ul class="music-list">
      <li v-for="track in tracks" :key="track.id" :class="{ current: music?.library === track.id }">
        <button type="button" class="track-play" :aria-label="t(playingId === track.id ? 'media.stopTrack' : 'media.playTrack', { name: trackName(track) })" :disabled="disabled" @click="toggle(track)">
          <LoaderCircle v-if="loadingId === track.id" :size="14" class="spin" /><Square v-else-if="playingId === track.id" :size="12" /><Play v-else :size="14" />
        </button>
        <div class="track-body">
          <div class="track-title" :title="trackName(track)">{{ trackName(track) }}</div>
          <div class="track-wave"><WaveformCanvas :levels="levelsOf(track)" :progress="playingId === track.id ? progress : 0" /><small>{{ clock(trackSeconds(track)) }}</small></div>
        </div>
        <button type="button" class="track-use" :aria-label="t('media.useTrack', { name: trackName(track) })" :disabled="disabled || adding || music?.library === track.id" @click="stop(); emit('use-track', track)">{{ t(music?.library === track.id ? 'media.trackInUse' : 'media.trackUse') }}</button>
      </li>
    </ul>
    <p class="media-note">{{ t('media.libraryNote') }}</p>
    <button type="button" class="music-import" :disabled="disabled" @click="stop(); emit('import-music')"><Plus :size="15" aria-hidden="true" /><span>{{ t('media.importMusic') }}</span></button>
    <p class="media-note">{{ t('media.musicNote') }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { LoaderCircle, Music, Play, Plus, Square, X } from '@lucide/vue'
import ParameterBar from '@/shared/components/ParameterBar.vue'
import { t } from '@/shared/i18n'
import type { ProjectMusic } from '@/shared/editor/model'
import { MUSIC_CATEGORIES, MUSIC_TRACKS, libraryTrack, trackSeconds, type LibraryTrack, type MusicCategory } from '@/shared/editor/musicLibrary'
import { TRACK_SHAPES } from '@/shared/editor/musicShapes'
import { musicPeaks, renderedTrack } from './musicFiles'
import WaveformCanvas from './WaveformCanvas.vue'

const props = defineProps<{ music?: ProjectMusic; disabled: boolean; /** 视频正在播放：试听要让开 */ playing: boolean; /** 正在生成要使用的曲子 */ adding: boolean }>()
const emit = defineEmits<{ (event: 'remember'): void; (event: 'music', patch: Partial<ProjectMusic>): void; (event: 'remove-music'): void; (event: 'import-music'): void; (event: 'use-track', track: LibraryTrack): void; (event: 'preview'): void; (event: 'failed', name: string): void }>()

const category = ref<MusicCategory>(libraryTrack(props.music?.library)?.category ?? 'lofi')
const tracks = computed(() => MUSIC_TRACKS.filter(track => track.category === category.value))
const trackName = (track: LibraryTrack) => t(`media.track.${track.id}`)
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`

/** 把已有的响度缩放到画布需要的格数 */
function resample(source: ArrayLike<number>, count: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    let top = 0
    for (let k = Math.floor(i * source.length / count), end = Math.max(k + 1, Math.floor((i + 1) * source.length / count)); k < end; k++) top = Math.max(top, source[k] ?? 0)
    return top
  })
}
const peaks = computed(() => musicPeaks(props.music?.path))
const musicLevels = computed(() => { const source = peaks.value; return (count: number) => source ? resample(source, count) : [] })
// 曲库的波形是提前算好的，不用等曲子生成就能看到
const shapes = new Map(MUSIC_TRACKS.map(track => { const shape = Array.from(TRACK_SHAPES[track.id] ?? '', digit => parseInt(digit, 36) / 35); return [track.id, (count: number) => resample(shape, count)] }))
const levelsOf = (track: LibraryTrack) => shapes.get(track.id)!

function pickOffset(event: MouseEvent) {
  const music = props.music
  if (!music) return
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  emit('remember'); emit('music', { offset: Math.round(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * music.duration * 10) / 10 })
}

// ---------- 试听 ----------
const playingId = ref(''), loadingId = ref(''), progress = ref(0)
let audio: AudioContext | null = null, source: AudioBufferSourceNode | null = null, frame = 0, request = 0
function stop() {
  request++; loadingId.value = ''; playingId.value = ''; progress.value = 0
  cancelAnimationFrame(frame); source?.stop(); source?.disconnect(); source = null
}
async function toggle(track: LibraryTrack) {
  const same = playingId.value === track.id || loadingId.value === track.id
  stop()
  if (same) return
  emit('preview')
  const mine = request
  loadingId.value = track.id
  // 要在点击的当下打开声音，等生成完再开会被网页内核拦下
  audio ??= new AudioContext()
  void audio.resume()
  try {
    const music = await renderedTrack(track)
    if (mine !== request || !audio) return
    const buffer = audio.createBuffer(2, music.left.length, music.sampleRate), volume = audio.createGain()
    buffer.getChannelData(0).set(music.left); buffer.getChannelData(1).set(music.right)
    volume.gain.value = 0.7
    source = audio.createBufferSource(); source.buffer = buffer; source.loop = true
    source.connect(volume).connect(audio.destination); source.start()
    const started = audio.currentTime
    loadingId.value = ''; playingId.value = track.id
    const tick = () => { if (mine !== request || !audio) return; progress.value = (audio.currentTime - started) % buffer.duration / buffer.duration; frame = requestAnimationFrame(tick) }
    tick()
  } catch { if (mine === request) { stop(); emit('failed', trackName(track)) } }
}
watch(() => props.playing, value => { if (value) stop() })
watch(() => props.disabled, value => { if (value) stop() })
watch(category, stop)
onBeforeUnmount(() => { stop(); void audio?.close(); audio = null })
</script>

<style scoped>
.music-panel { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
h4 { margin: 6px 2px 0; font-size: 12px; font-weight: 600; color: var(--ed-muted, #868999); }
h4:first-child { margin-top: 0; }
.music-categories { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; }
.music-categories button { min-height: 26px; padding: 0 4px; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065)); border-radius: 7px; background: var(--ed-surface, #17171f); color: var(--ed-text-soft, #a6a9b8); font-size: 12px; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.music-categories button:hover { color: #fff; }
.music-categories button.active { border-color: rgba(242, 154, 56, 0.5); background: rgba(242, 154, 56, 0.14); color: #ffd9a8; }
.music-list { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.music-list li { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 7px 8px; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065)); border-radius: 9px; background: var(--ed-surface, #17171f); }
.music-list li.current { border-color: rgba(138, 205, 187, 0.45); }
.track-play { display: grid; place-items: center; flex-shrink: 0; width: 28px; height: 28px; min-height: 28px; padding: 0; border: 0; border-radius: 50%; background: rgba(255, 255, 255, 0.08); color: #e6e8f0; cursor: pointer; }
.track-play:hover:not(:disabled) { background: var(--ed-accent, #f29a38); color: #1a1106; }
.track-body { flex: 1; min-width: 0; }
.track-title { color: var(--ed-text, #dfe1ea); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.track-wave small { flex-shrink: 0; color: var(--ed-muted, #868999); font-size: 12px; font-variant-numeric: tabular-nums; }
.track-wave { display: flex; align-items: center; gap: 6px; height: 20px; margin-top: 3px; }
.track-wave .waveform-canvas { flex: 1; width: 0; min-width: 0; }
.track-use { flex-shrink: 0; min-height: 26px; padding: 0 9px; border: 0; border-radius: 7px; background: rgba(242, 154, 56, 0.16); color: #ffcf96; font-size: 12px; cursor: pointer; }
.track-use:hover:not(:disabled) { background: var(--ed-accent, #f29a38); color: #1a1106; }
.track-use:disabled, .track-play:disabled, .music-import:disabled { opacity: .5; cursor: default; }
.music-import { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; border: 1px dashed rgba(255, 255, 255, 0.16); border-radius: 8px; background: rgba(255, 255, 255, 0.015); color: var(--ed-text-soft, #c4c7d4); font-size: 12px; cursor: pointer; }
.music-import:hover:not(:disabled) { border-color: rgba(242, 154, 56, 0.5); background: rgba(242, 154, 56, 0.06); color: #ffe2ba; }
.spin { animation: music-spin .9s linear infinite; }
@keyframes music-spin { to { transform: rotate(360deg); } }
.music-wave { position: relative; display: block; width: 100%; height: 40px; min-height: 40px; padding: 4px 0; overflow: hidden; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.06)); border-radius: 7px; background: var(--ed-well, #0e0e13); cursor: pointer; }
.music-wave i { position: absolute; top: 0; bottom: 0; width: 2px; background: #f29a38; pointer-events: none; }
.music-card { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; padding: 8px; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065)); border-radius: 9px; background: var(--ed-surface, #17171f); }
.music-card fieldset { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; min-width: 0; margin: 0; padding: 0; border: 0; }
.music-name, .music-loop { display: flex; align-items: center; gap: 6px; height: 34px; min-width: 0; padding: 0 10px; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.06)); border-radius: 7px; background: var(--ed-well, #0e0e13); color: var(--ed-text, #d8dae4); font-size: 12px; }
.music-name span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.music-name svg { flex-shrink: 0; color: #8acdbb; }
.music-name button { display: grid; place-items: center; width: 20px; height: 20px; min-height: 20px; flex-shrink: 0; padding: 0; border: 0; border-radius: 50%; background: rgba(255, 255, 255, 0.06); color: #d8dae4; cursor: pointer; }
.music-name button:hover:not(:disabled) { background: #d14358; color: #fff; }
.music-loop { justify-content: space-between; color: var(--ed-text-soft, #a6a9b8); }
.music-loop input { appearance: none; -webkit-appearance: none; position: relative; width: 28px; height: 16px; flex-shrink: 0; margin: 0; border-radius: 20px; background: #363642; cursor: pointer; transition: background .14s ease; }
.music-loop input::after { content: ''; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: #c2c4d0; transition: transform .14s ease, background .14s ease; }
.music-loop input:checked { background: var(--ed-accent, #f29a38); }
.music-loop input:checked::after { transform: translateX(12px); background: #1a1106; }
.music-card .parameter-bar { height: 34px; border-radius: 7px; }
.media-note { margin: 2px 2px 0; color: var(--ed-muted, #7d8090); font-size: 12px; line-height: 1.55; }
</style>
