<template>
  <!-- 声音片段：配音、提示音等。列表里点一个就能调它 -->
  <div class="sound-panel">
    <h4>{{ t('sound.title') }}</h4>
    <button type="button" class="sound-import" :disabled="disabled" @click="emit('import')"><Plus :size="15" aria-hidden="true" /><span>{{ t('sound.import') }}</span></button>
    <p v-if="!sounds.length" class="media-note">{{ t('sound.note') }}</p>
    <ul v-else class="sound-list">
      <li v-for="sound in sounds" :key="sound.id" :class="{ current: selected?.id === sound.id }">
        <button type="button" class="sound-pick" :title="sound.path" :aria-pressed="selected?.id === sound.id" @click="emit('select', sound.id)"><AudioLines :size="13" aria-hidden="true" /><span>{{ sound.name }}</span><small>{{ clock(sound.start) }}</small></button>
        <button type="button" :title="t(sound.muted ? 'sound.unmute' : 'sound.mute')" :aria-label="t(sound.muted ? 'sound.unmuteNamed' : 'sound.muteNamed', { name: sound.name })" :disabled="disabled" @click="emit('remember'); emit('update', sound.id, { muted: !sound.muted })"><VolumeX v-if="sound.muted" :size="13" /><Volume2 v-else :size="13" /></button>
        <button type="button" class="danger" :title="t('sound.remove')" :aria-label="t('sound.removeNamed', { name: sound.name })" :disabled="disabled" @click="emit('remove', sound.id)"><X :size="13" /></button>
      </li>
    </ul>
    <fieldset v-if="selected" :disabled="disabled" :aria-label="t('sound.settings', { name: selected.name })">
      <ParameterBar :label="t('sound.volume')" :range-label="t('sound.volumeLabel')" unit="%" :model-value="Math.round(selected.volume * 100)" min="0" max="200" step="5" @focus="emit('remember')" @update:model-value="emit('update', selected.id, { volume: $event / 100 })" />
      <ParameterBar :label="t('sound.start')" :range-label="t('sound.startLabel')" unit="s" :model-value="round(selected.start)" min="0" :max="round(total)" step="0.1" @focus="emit('remember')" @update:model-value="emit('update', selected.id, { start: $event })" />
      <ParameterBar :label="t('sound.offset')" :range-label="t('sound.offsetLabel')" unit="s" :model-value="round(selected.offset)" min="0" :max="Math.max(0.1, round(selected.duration - 0.1))" step="0.1" @focus="emit('remember')" @update:model-value="emit('update', selected.id, { offset: $event })" />
      <ParameterBar :label="t('sound.length')" :range-label="t('sound.lengthLabel')" unit="s" :model-value="round(selected.length)" min="0.1" :max="Math.max(0.1, round(selected.duration - selected.offset))" step="0.1" @focus="emit('remember')" @update:model-value="emit('update', selected.id, { length: $event })" />
      <ParameterBar :label="t('sound.fadeIn')" :range-label="t('sound.fadeInLabel')" unit="s" :model-value="round(selected.fadeIn)" min="0" max="10" step="0.1" @focus="emit('remember')" @update:model-value="emit('update', selected.id, { fadeIn: $event })" />
      <ParameterBar :label="t('sound.fadeOut')" :range-label="t('sound.fadeOutLabel')" unit="s" :model-value="round(selected.fadeOut)" min="0" max="10" step="0.1" @focus="emit('remember')" @update:model-value="emit('update', selected.id, { fadeOut: $event })" />
      <button type="button" class="sound-split" @click="emit('split', selected.id)"><Scissors :size="13" aria-hidden="true" /><span>{{ t('sound.split') }}</span></button>
      <p v-if="selected.volume > 1" class="media-note">{{ t('sound.loudNote') }}</p>
    </fieldset>
  </div>
</template>

<script setup lang="ts">
import { AudioLines, Plus, Scissors, Volume2, VolumeX, X } from '@lucide/vue'
import ParameterBar from '@/shared/components/ParameterBar.vue'
import { t } from '@/shared/i18n'
import type { SoundClip } from '@/shared/editor/model'

defineProps<{ sounds: SoundClip[]; selected?: SoundClip; disabled: boolean; /** 录屏总长（秒） */ total: number }>()
const emit = defineEmits<{ (event: 'import'): void; (event: 'select', id: string): void; (event: 'remember'): void; (event: 'update', id: string, patch: Partial<SoundClip>): void; (event: 'split', id: string): void; (event: 'remove', id: string): void }>()
const round = (value: number) => Math.round(value * 10) / 10
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds) % 60).padStart(2, '0')}`
</script>

<style scoped>
.sound-panel { display: flex; flex-direction: column; gap: 8px; min-width: 0; margin-bottom: 14px; padding-bottom: 14px; border-bottom: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065)); }
h4 { margin: 0 2px; font-size: 12px; font-weight: 600; color: var(--ed-muted, #868999); }
fieldset { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; min-width: 0; margin: 0; padding: 0; border: 0; }
button { cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
.sound-import { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; border: 1px dashed rgba(255, 255, 255, 0.16); border-radius: 8px; background: rgba(255, 255, 255, 0.015); color: var(--ed-text-soft, #b4b7c4); font-size: 12px; }
.sound-import:hover:not(:disabled), .sound-split:hover:not(:disabled) { border-color: rgba(242, 154, 56, 0.5); background: rgba(242, 154, 56, 0.06); color: #ffe2ba; }
.sound-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.sound-list li { display: flex; align-items: center; gap: 2px; min-width: 0; height: 32px; padding: 0 4px; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065)); border-radius: 8px; background: var(--ed-surface, #17171f); }
.sound-list li.current { border-color: rgba(122, 167, 255, 0.6); }
.sound-list button { display: grid; place-items: center; width: 22px; height: 22px; min-height: 22px; flex-shrink: 0; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--ed-muted, #868999); }
.sound-list button:hover:not(:disabled) { background: rgba(255, 255, 255, 0.08); color: #fff; }
.sound-list .danger:hover:not(:disabled) { background: #d14358; }
.sound-list .sound-pick { display: flex; flex: 1; justify-content: flex-start; gap: 6px; width: 0; min-width: 0; padding: 0 4px; color: var(--ed-text-soft, #b4b7c4); font-size: 12px; text-align: left; }
.sound-pick span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sound-pick svg { flex-shrink: 0; color: #7aa7ff; }
.sound-pick small { font-size: 12px; font-variant-numeric: tabular-nums; }
.sound-split { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 32px; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065)); border-radius: 8px; background: transparent; color: var(--ed-text-soft, #b4b7c4); font-size: 12px; }
.media-note { margin: 2px 2px 0; color: var(--ed-muted, #7d8090); font-size: 12px; line-height: 1.55; }
</style>
