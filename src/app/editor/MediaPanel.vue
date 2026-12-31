<template>
  <!-- 媒体栏：花字、形状、标注的预设，以及项目里导入的图片素材。点一下就在播放头处添加到当前轨道。 -->
  <div class="media-panel">
    <template v-if="ownPresets.length">
      <h4>{{ t('media.groupCustom') }}</h4>
      <div class="media-grid">
        <div v-for="preset in ownPresets" :key="preset.id" class="media-card asset custom">
          <button class="asset-add" :title="t('media.addTip')" :disabled="disabled" @click="emit('add', preset)"><canvas :ref="el => drawSample(el, preset)" aria-hidden="true" /><span>{{ preset.name || t('media.customPreset') }}</span></button>
          <button class="asset-remove" :title="t('media.removePreset', { name: preset.name || t('media.customPreset') })" :aria-label="t('media.removePreset', { name: preset.name || t('media.customPreset') })" @click="removeCustomPreset(preset.id)"><X :size="12" /></button>
        </div>
      </div>
    </template>
    <template v-if="tab === 'text'">
      <h4>{{ t('media.groupTitle') }}</h4>
      <div class="media-grid"><button v-for="preset in titlePresets" :key="preset.id" class="media-card" :title="t('media.addTip')" :disabled="disabled" @click="emit('add', preset)"><canvas :ref="el => drawSample(el, preset)" aria-hidden="true" /><span>{{ t(preset.nameKey) }}</span></button></div>
      <h4>{{ t('media.groupSocial') }}</h4>
      <div class="media-grid"><button v-for="preset in socialPresets" :key="preset.id" class="media-card" :title="t('media.addTip')" :disabled="disabled" @click="emit('add', preset)"><canvas :ref="el => drawSample(el, preset)" aria-hidden="true" /><span>{{ t(preset.nameKey) }}</span></button></div>
    </template>
    <template v-else-if="tab === 'shape'">
      <h4>{{ t('media.groupShape') }}</h4>
      <div class="media-grid"><button v-for="preset in SHAPE_PRESETS" :key="preset.id" class="media-card" :title="t('media.addTip')" :disabled="disabled" @click="emit('add', preset)"><canvas :ref="el => drawSample(el, preset)" aria-hidden="true" /><span>{{ t(preset.nameKey) }}</span></button></div>
      <p class="media-note">{{ t('media.shapeNote') }}</p>
    </template>
    <template v-else-if="tab === 'mark'">
      <h4>{{ t('media.groupMark') }}</h4>
      <div class="media-grid"><button v-for="preset in MARK_PRESETS" :key="preset.id" class="media-card" :title="t('media.addTip')" :disabled="disabled" @click="emit('add', preset)"><canvas :ref="el => drawSample(el, preset)" aria-hidden="true" /><span>{{ t(preset.nameKey) }}</span></button></div>
      <p class="media-note">{{ t('media.markNote') }}</p>
    </template>
    <template v-else>
      <h4>{{ t('media.groupAssets') }}</h4>
      <div class="media-grid">
        <div class="media-card source" :title="sourceName"><Video :size="22" aria-hidden="true" /><span>{{ sourceName }}</span></div>
        <div v-for="asset in assets" :key="asset.id" class="media-card asset">
          <button class="asset-add" :title="t('media.addTip')" :aria-label="t('media.addAsset', { name: asset.name })" :disabled="disabled" @click="emit('add-asset', asset)"><img :src="assetUrl(asset)" alt="" draggable="false"><span>{{ asset.name }}</span></button>
          <button class="asset-remove" :title="t('media.removeAsset')" :aria-label="t('media.removeAssetNamed', { name: asset.name })" :disabled="disabled" @click="emit('remove-asset', asset)"><X :size="12" /></button>
        </div>
        <button class="media-card import" :disabled="disabled" @click="emit('import')"><Plus :size="20" aria-hidden="true" /><span>{{ t('media.importImage') }}</span></button>
      </div>
      <p class="media-note">{{ t('media.assetNote') }}</p>
      <h4>{{ t('media.groupMusic') }}</h4>
      <div v-if="music" class="music-card">
        <div class="music-name"><Music :size="14" aria-hidden="true" /><span :title="music.path">{{ music.name }}</span><button :title="t('media.removeMusic')" :aria-label="t('media.removeMusic')" :disabled="disabled" @click="emit('remove-music')"><X :size="12" /></button></div>
        <fieldset :disabled="disabled">
          <ParameterBar :label="t('media.musicVolume')" :range-label="t('media.musicVolumeLabel')" unit="%" :model-value="Math.round(music.volume * 100)" min="0" max="100" step="5" @focus="emit('remember')" @update:model-value="emit('music', { volume: $event / 100 })" />
          <ParameterBar :label="t('media.musicFadeIn')" :range-label="t('media.musicFadeInLabel')" unit="s" :model-value="music.fadeIn" min="0" max="10" step="0.5" @focus="emit('remember')" @update:model-value="emit('music', { fadeIn: $event })" />
          <ParameterBar :label="t('media.musicFadeOut')" :range-label="t('media.musicFadeOutLabel')" unit="s" :model-value="music.fadeOut" min="0" max="10" step="0.5" @focus="emit('remember')" @update:model-value="emit('music', { fadeOut: $event })" />
          <ParameterBar :label="t('media.musicOffset')" :range-label="t('media.musicOffsetLabel')" unit="s" :model-value="Math.round(music.offset)" min="0" :max="Math.max(0, Math.floor(music.duration) - 1)" step="1" @focus="emit('remember')" @update:model-value="emit('music', { offset: $event })" />
          <label class="music-loop"><span>{{ t('media.musicLoop') }}</span><input type="checkbox" :checked="music.loop" :aria-label="t('media.musicLoop')" @pointerdown="emit('remember')" @change="emit('music', { loop: ($event.target as HTMLInputElement).checked })"></label>
        </fieldset>
      </div>
      <button v-else class="media-card import music-import" :disabled="disabled" @click="emit('import-music')"><Music :size="20" aria-hidden="true" /><span>{{ t('media.addMusic') }}</span></button>
      <p class="media-note">{{ t('media.musicNote') }}</p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import { Music, Plus, Video, X } from '@lucide/vue'
import ParameterBar from '@/shared/components/ParameterBar.vue'
import { t } from '@/shared/i18n'
import { drawLayerClip } from '@/shared/editor/layers'
import type { AnnotationClip, ProjectAsset, ProjectMusic } from '@/shared/editor/model'
import { MARK_PRESETS, SHAPE_PRESETS, TEXT_PRESETS, customPresets, presetTab, removeCustomPreset, type LayerPreset } from './presets'

const props = defineProps<{ tab: 'text' | 'shape' | 'mark' | 'assets'; assets: ProjectAsset[]; sourceName: string; disabled: boolean; music?: ProjectMusic }>()
const emit = defineEmits<{ (event: 'add', preset: LayerPreset): void; (event: 'add-asset', asset: ProjectAsset): void; (event: 'remove-asset', asset: ProjectAsset): void; (event: 'import'): void
  (event: 'import-music'): void; (event: 'remove-music'): void; (event: 'remember'): void; (event: 'music', patch: Partial<ProjectMusic>): void }>()

const titlePresets = computed(() => TEXT_PRESETS.filter(preset => preset.group === 'title'))
const socialPresets = computed(() => TEXT_PRESETS.filter(preset => preset.group === 'social'))
const assetUrl = (asset: ProjectAsset) => convertFileSrc(asset.path)
/** 自己保存的预设里，属于当前这一页的 */
const ownPresets = computed(() => props.tab === 'assets' ? [] : customPresets.value.filter(preset => presetTab(preset) === props.tab))

/** 在卡片上画出预设的样子：用和预览、导出同一套画法，所见即所得。 */
function drawSample(element: unknown, preset: LayerPreset) {
  if (!(element instanceof HTMLCanvasElement)) return
  nextTick(() => {
    if (!element.isConnected) return
    const width = Math.max(60, element.clientWidth), height = 56, dpr = window.devicePixelRatio || 1
    element.width = Math.round(width * dpr); element.height = Math.round(height * dpr)
    const ctx = element.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, element.width, element.height)
    const text = preset.group === 'title' || preset.group === 'social' || (preset.group === 'custom' && (preset.clip.kind ?? 'text') === 'text')
    // 示例固定画在卡片中间：文字按卡片宽度缩小，形状按卡片大小摆放；不带动画、不旋转出界
    const sample: AnnotationClip = {
      id: 'sample', start: 0, end: 10, text: text ? t('media.sampleText') : '', color: '#ffffff', fontSize: 36, origin: 'manual', enabled: true,
      ...preset.clip, x: 0.5, y: 0.5, space: 'screen', animation: undefined,
    }
    if (text) { sample.text = sample.text.split('\n')[0].slice(0, 12) || t('media.sampleText'); sample.fontSize = Math.min(sample.fontSize, 46) * (1920 / element.width) * (width / 300) }
    else if (sample.kind === 'path') {
      // 路径按自己的大小缩到卡片里
      const reach = Math.max(0.001, ...(sample.nodes ?? []).flatMap(node => [Math.abs(node.x), Math.abs(node.y)]))
      sample.scale = 0.4 / reach; sample.strokeWidth = (sample.strokeWidth ?? 4) * (1920 / element.width) * 0.45
    }
    else if (sample.shape === 'badge') { sample.width = 0.5 * height / width; sample.height = 0.5 }
    else { sample.width = Math.sign(sample.width || 1) * 0.5; sample.height = sample.height === 0 ? 0 : Math.sign(sample.height || 1) * (sample.shape === 'ellipse' ? 0.62 : 0.5); sample.strokeWidth = (sample.strokeWidth ?? 4) * (1920 / element.width) * 0.45 }
    if (sample.shape === 'spotlight') { ctx.fillStyle = '#5a6478'; ctx.fillRect(0, 0, element.width, element.height) }
    if (sample.shape === 'card') {
      ctx.fillStyle = '#dbeafe'; ctx.fillRect(0, 0, element.width, element.height)
      ctx.fillStyle = '#ffffff'; ctx.fillRect(element.width * 0.1, element.height * 0.16, element.width * 0.8, element.height * 0.68)
      ctx.fillStyle = '#334155'
      for (let row = 0; row < 3; row++) ctx.fillRect(element.width * 0.16, element.height * (0.25 + row * 0.18), element.width * (0.64 - row * 0.12), element.height * 0.08)
    }
    if (sample.shape === 'blur' || sample.shape === 'mosaic') {
      // 打码的示例：先画几行“文字”，再把中间打上码
      ctx.fillStyle = '#c9ced8'
      for (let row = 0; row < 3; row++) ctx.fillRect(element.width * 0.12, element.height * (0.24 + row * 0.22), element.width * (0.76 - row * 0.12), element.height * 0.1)
    }
    drawLayerClip(ctx, sample, { width: element.width, height: element.height, zoom: 1, time: 5, display: point => ({ x: point.x * element.width, y: point.y * element.height }) })
  })
}
</script>

<style scoped>
.media-panel { display: flex; flex-direction: column; gap: 8px; padding: 10px; overflow-y: auto; overflow-x: hidden; min-height: 0; flex: 1; }
h4 { margin: 6px 2px 0; font-size: 12px; font-weight: 600; color: var(--ed-muted, #868999); }
h4:first-child { margin-top: 0; }
.media-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.media-card { position: relative; display: flex; flex-direction: column; align-items: stretch; gap: 3px; min-width: 0; padding: 5px; border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065)); border-radius: 8px; background: var(--ed-surface, #17171f); color: var(--ed-text-soft, #b4b7c4); font-size: 12px; cursor: pointer; text-align: left; transition: border-color .14s ease, background .14s ease, color .14s ease; }
button.media-card:hover:not(:disabled), .media-card .asset-add:hover:not(:disabled) { background: var(--ed-surface-hover, #1f1f29); border-color: rgba(242, 154, 56, 0.36); color: #fff; }
.media-card:disabled { opacity: .45; cursor: default; }
.media-card canvas { display: block; width: 100%; height: 56px; border-radius: 5px; background: var(--ed-well, #0d0d12); pointer-events: none; }
.media-card span { padding: 2px 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.media-card.source, .media-card.import { align-items: center; justify-content: center; min-height: 82px; text-align: center; }
.media-card.source { cursor: default; color: #8acdbb; background: rgba(138, 205, 187, 0.06); border-color: rgba(138, 205, 187, 0.2); }
.media-card.import { border: 1px dashed rgba(255, 255, 255, 0.16); background: rgba(255, 255, 255, 0.015); }
.media-card.import:hover:not(:disabled) { border-color: rgba(242, 154, 56, 0.5); background: rgba(242, 154, 56, 0.06); color: #ffe2ba; }
.media-card.asset { padding: 0; }
.media-card .asset-add { display: flex; flex-direction: column; gap: 3px; padding: 5px; border: 0; border-radius: 7px; background: transparent; color: inherit; font-size: 12px; cursor: pointer; text-align: left; min-width: 0; }
.media-card .asset-add img { display: block; width: 100%; height: 56px; object-fit: contain; border-radius: 5px; background: var(--ed-well, #0d0d12); }
.media-card .asset-remove { position: absolute; top: 6px; right: 6px; display: grid; place-items: center; width: 18px; height: 18px; padding: 0; border: 0; border-radius: 50%; background: rgba(10, 10, 14, 0.8); color: #e2e4ec; cursor: pointer; transition: background .12s ease; }
.media-card .asset-remove:hover { background: #d14358; color: #fff; }
.music-import { min-height: 56px; }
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
