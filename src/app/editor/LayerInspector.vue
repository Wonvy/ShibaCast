<template>
  <!-- 选中的图层片段的属性：文字、形状和标注、钢笔路径、图片各有自己的一组。直接修改片段本身。 -->
  <fieldset class="layer-inspector" :disabled="locked">
    <template v-if="kind === 'text'">
      <h4>{{ t('layer.content') }}</h4>
      <textarea v-model="clip.text" rows="3" maxlength="2000" :aria-label="t('editor.textContent')" @focus="emit('remember')"></textarea>
      <label class="row"><span>{{ t('layer.font') }}</span><select :value="clip.style?.font ?? 'sans'" :aria-label="t('layer.font')" @focus="emit('remember')" @change="setStyle('font', ($event.target as HTMLSelectElement).value as TextFont)"><option value="sans">{{ t('layer.fontSans') }}</option><option value="rounded">{{ t('layer.fontRounded') }}</option><option value="serif">{{ t('layer.fontSerif') }}</option><option value="mono">{{ t('layer.fontMono') }}</option></select></label>
      <ParameterBar :label="t('editor.textSize')" :range-label="t('editor.textSizeLabel')" unit="px" v-model="clip.fontSize" min="8" max="256" step="1" @focus="emit('remember')" />
      <div class="pair">
        <label class="row"><span>{{ t('editor.colour') }}</span><input type="color" v-model="clip.color" @focus="emit('remember')"></label>
        <label class="row"><span>{{ t('layer.bold') }}</span><input type="checkbox" :checked="(clip.style?.weight ?? 600) >= 700" @pointerdown="emit('remember')" @change="setStyle('weight', ($event.target as HTMLInputElement).checked ? 800 : 500)"></label>
      </div>
      <label class="row"><span>{{ t('layer.gradient') }}</span><span class="inline"><input type="checkbox" :checked="!!clip.style?.gradientTo" :aria-label="t('layer.gradient')" @pointerdown="emit('remember')" @change="setStyle('gradientTo', ($event.target as HTMLInputElement).checked ? '#ff5e62' : undefined)"><input v-if="clip.style?.gradientTo" type="color" :value="clip.style.gradientTo" :aria-label="t('layer.gradientColour')" @focus="emit('remember')" @input="setStyle('gradientTo', ($event.target as HTMLInputElement).value)"></span></label>
      <h4>{{ t('layer.stroke') }}</h4>
      <ParameterBar :label="t('layer.strokeWidth')" :range-label="t('layer.textStrokeWidth')" unit="px" :model-value="clip.style?.strokeWidth ?? 0" min="0" max="30" step="1" @focus="emit('remember')" @update:model-value="setStroke" />
      <label v-if="(clip.style?.strokeWidth ?? 0) > 0" class="row"><span>{{ t('layer.strokeColour') }}</span><input type="color" :value="clip.style?.strokeColor ?? '#000000'" @focus="emit('remember')" @input="setStyle('strokeColor', ($event.target as HTMLInputElement).value)"></label>
      <h4>{{ t('layer.background') }}</h4>
      <label class="row"><span>{{ t('layer.backgroundOn') }}</span><span class="inline"><input type="checkbox" :checked="!!clip.style?.background" :aria-label="t('layer.backgroundOn')" @pointerdown="emit('remember')" @change="setStyle('background', ($event.target as HTMLInputElement).checked ? '#111827' : undefined)"><input v-if="clip.style?.background" type="color" :value="clip.style.background" :aria-label="t('layer.backgroundColour')" @focus="emit('remember')" @input="setStyle('background', ($event.target as HTMLInputElement).value)"></span></label>
      <template v-if="clip.style?.background">
        <ParameterBar :label="t('layer.opacity')" :range-label="t('layer.backgroundOpacity')" unit="%" :model-value="Math.round((clip.style.backgroundOpacity ?? 1) * 100)" min="0" max="100" step="5" @focus="emit('remember')" @update:model-value="setStyle('backgroundOpacity', $event / 100)" />
        <ParameterBar :label="t('layer.radius')" :range-label="t('layer.backgroundRadius')" unit="px" :model-value="clip.style.backgroundRadius ?? 10" min="0" max="80" step="1" @focus="emit('remember')" @update:model-value="setStyle('backgroundRadius', $event)" />
      </template>
      <label class="row"><span>{{ t('layer.shadow') }}</span><input type="checkbox" :checked="!!(clip.style ? clip.style.shadowColor : true)" @pointerdown="emit('remember')" @change="setStyle('shadowColor', ($event.target as HTMLInputElement).checked ? '#000000' : undefined)"></label>
    </template>

    <template v-else-if="kind === 'shape'">
      <h4>{{ t(`layer.shape.${clip.shape ?? 'rect'}`) }}</h4>
      <template v-if="clip.shape === 'blur' || clip.shape === 'mosaic'">
        <ParameterBar :label="t('layer.strength')" :range-label="t('layer.pixelStrength')" :model-value="clip.strokeWidth ?? 14" min="4" max="60" step="1" @focus="emit('remember')" @update:model-value="clip.strokeWidth = $event" />
      </template>
      <template v-else-if="clip.shape === 'spotlight'">
        <ParameterBar :label="t('layer.dim')" :range-label="t('layer.spotlightDim')" unit="%" :model-value="Math.round((clip.fillOpacity ?? 0.6) * 100)" min="10" max="95" step="5" @focus="emit('remember')" @update:model-value="clip.fillOpacity = $event / 100" />
        <label class="row"><span>{{ t('layer.round') }}</span><input type="checkbox" :checked="(clip.radius ?? 0) >= 100" @pointerdown="emit('remember')" @change="clip.radius = ($event.target as HTMLInputElement).checked ? 100 : 12"></label>
      </template>
      <template v-else-if="clip.shape === 'badge'">
        <label class="row"><span>{{ t('layer.badgeText') }}</span><input class="short" type="text" maxlength="3" v-model="clip.text" :aria-label="t('layer.badgeText')" @focus="emit('remember')"></label>
        <div class="pair">
          <label class="row"><span>{{ t('layer.fill') }}</span><input type="color" :value="clip.fill || '#f29a38'" @focus="emit('remember')" @input="clip.fill = ($event.target as HTMLInputElement).value"></label>
          <label class="row"><span>{{ t('layer.textColour') }}</span><input type="color" v-model="clip.color" @focus="emit('remember')"></label>
        </div>
      </template>
      <template v-else-if="clip.shape === 'line' || clip.shape === 'arrow'">
        <label class="row"><span>{{ t('editor.colour') }}</span><input type="color" :value="clip.stroke || clip.color" @focus="emit('remember')" @input="clip.stroke = clip.color = ($event.target as HTMLInputElement).value"></label>
        <ParameterBar :label="t('layer.strokeWidth')" :range-label="t('layer.lineWidth')" unit="px" :model-value="clip.strokeWidth ?? 4" min="1" max="40" step="1" @focus="emit('remember')" @update:model-value="clip.strokeWidth = $event" />
      </template>
      <template v-else>
        <label class="row"><span>{{ t('layer.strokeColour') }}</span><span class="inline"><input type="checkbox" :checked="strokeOn" :aria-label="t('layer.strokeOn')" @pointerdown="emit('remember')" @change="clip.stroke = ($event.target as HTMLInputElement).checked ? clip.color : ''"><input v-if="strokeOn" type="color" :value="clip.stroke || clip.color" :aria-label="t('layer.strokeColour')" @focus="emit('remember')" @input="clip.stroke = clip.color = ($event.target as HTMLInputElement).value"></span></label>
        <ParameterBar v-if="strokeOn" :label="t('layer.strokeWidth')" :range-label="t('layer.lineWidth')" unit="px" :model-value="clip.strokeWidth ?? 4" min="1" max="40" step="1" @focus="emit('remember')" @update:model-value="clip.strokeWidth = $event" />
        <label class="row"><span>{{ t('layer.fill') }}</span><span class="inline"><input type="checkbox" :checked="fillOn" :aria-label="t('layer.fillOn')" @pointerdown="emit('remember')" @change="clip.fill = ($event.target as HTMLInputElement).checked ? clip.color : ''"><input v-if="fillOn" type="color" :value="clip.fill || clip.color" :aria-label="t('layer.fill')" @focus="emit('remember')" @input="clip.fill = ($event.target as HTMLInputElement).value"></span></label>
        <ParameterBar v-if="fillOn" :label="t('layer.fillOpacity')" :range-label="t('layer.fillOpacityLabel')" unit="%" :model-value="Math.round((clip.fillOpacity ?? (clip.shape === 'highlight' ? 0.16 : 1)) * 100)" min="0" max="100" step="5" @focus="emit('remember')" @update:model-value="clip.fillOpacity = $event / 100" />
        <ParameterBar v-if="clip.shape !== 'ellipse'" :label="t('layer.radius')" :range-label="t('layer.cornerRadius')" unit="%" :model-value="clip.radius ?? 0" min="0" max="100" step="1" @focus="emit('remember')" @update:model-value="clip.radius = $event" />
      </template>
    </template>

    <template v-else-if="kind === 'path'">
      <h4>{{ t('layer.path') }}</h4>
      <label class="row"><span>{{ t('editor.colour') }}</span><input type="color" :value="clip.stroke || clip.color" @focus="emit('remember')" @input="clip.stroke = clip.color = ($event.target as HTMLInputElement).value"></label>
      <ParameterBar :label="t('layer.strokeWidth')" :range-label="t('layer.lineWidth')" unit="px" :model-value="clip.strokeWidth ?? 6" min="1" max="60" step="1" @focus="emit('remember')" @update:model-value="clip.strokeWidth = $event" />
      <label class="row"><span>{{ t('layer.closed') }}</span><input type="checkbox" :checked="!!clip.closed" @pointerdown="emit('remember')" @change="clip.closed = ($event.target as HTMLInputElement).checked"></label>
      <label v-if="clip.closed" class="row"><span>{{ t('layer.fill') }}</span><span class="inline"><input type="checkbox" :checked="!!clip.fill" :aria-label="t('layer.fillOn')" @pointerdown="emit('remember')" @change="clip.fill = ($event.target as HTMLInputElement).checked ? clip.color : ''"><input v-if="clip.fill" type="color" :value="clip.fill" :aria-label="t('layer.fill')" @focus="emit('remember')" @input="clip.fill = ($event.target as HTMLInputElement).value"></span></label>
      <p class="note">{{ t('layer.pathEditNote') }}</p>
    </template>

    <template v-else>
      <h4>{{ t('layer.image') }}</h4>
    </template>

    <h4>{{ t('layer.layout') }}</h4>
    <div class="align-row" role="group" :aria-label="t('layer.align')" :title="t('layer.alignNoteOne')">
      <button v-for="item in alignButtons" :key="item.mode" type="button" :title="t(item.label)" :aria-label="t(item.label)" :disabled="item.spacing && selectedCount < 3" @click="emit('align', item.mode)"><component :is="item.icon" :size="15" /></button>
    </div>
    <template v-if="kind === 'shape' || kind === 'image'">
      <ParameterBar :label="t('layer.width')" :range-label="t('layer.widthLabel')" unit="%" :model-value="Math.round(Math.abs(clip.width ?? 0.2) * 100)" min="1" max="100" step="1" @focus="emit('remember')" @update:model-value="clip.width = Math.sign(clip.width || 1) * $event / 100" />
      <ParameterBar v-if="clip.shape !== 'badge'" :label="t('layer.height')" :range-label="t('layer.heightLabel')" unit="%" :model-value="Math.round(Math.abs(clip.height ?? 0.12) * 100)" min="0" max="100" step="1" @focus="emit('remember')" @update:model-value="clip.height = Math.sign(clip.height || 1) * $event / 100" />
    </template>
    <ParameterBar v-if="kind === 'path'" :label="t('layer.scale')" :range-label="t('layer.scaleLabel')" unit="%" :model-value="Math.round((clip.scale ?? 1) * 100)" min="10" max="500" step="5" @focus="emit('remember')" @update:model-value="clip.scale = $event / 100" />
    <ParameterBar :label="t('editor.textX')" :range-label="t('editor.textXLabel')" unit="%" :model-value="Math.round(clip.x * 100)" min="0" max="100" step="1" @focus="emit('remember')" @update:model-value="clip.x = $event / 100" />
    <ParameterBar :label="t('editor.textY')" :range-label="t('editor.textYLabel')" unit="%" :model-value="Math.round(clip.y * 100)" min="0" max="100" step="1" @focus="emit('remember')" @update:model-value="clip.y = $event / 100" />
    <ParameterBar v-if="!flat" :label="t('layer.rotation')" :range-label="t('layer.rotationLabel')" unit="°" :model-value="Math.round(clip.rotation ?? 0)" min="-180" max="180" step="1" @focus="emit('remember')" @update:model-value="clip.rotation = $event" />
    <ParameterBar v-if="clip.shape !== 'blur' && clip.shape !== 'mosaic'" :label="t('layer.opacity')" :range-label="t('layer.opacityLabel')" unit="%" :model-value="Math.round((clip.opacity ?? 1) * 100)" min="0" max="100" step="5" @focus="emit('remember')" @update:model-value="clip.opacity = $event / 100" />
    <label class="row"><span>{{ t('layer.space') }}</span><select :value="clip.space ?? 'source'" :aria-label="t('layer.space')" @focus="emit('remember')" @change="emit('space', ($event.target as HTMLSelectElement).value as 'source' | 'screen')"><option value="source">{{ t('layer.spaceSource') }}</option><option value="screen">{{ t('layer.spaceScreen') }}</option></select></label>

    <template v-if="clip.shape !== 'blur' && clip.shape !== 'mosaic'">
      <h4>{{ t('layer.animation') }}</h4>
      <label class="row"><span>{{ t('layer.animationIn') }}</span><select :value="clip.animation?.in ?? 'none'" :aria-label="t('layer.animationIn')" @focus="emit('remember')" @change="setAnimation('in', ($event.target as HTMLSelectElement).value as ClipAnimationName)"><option v-for="name in inChoices" :key="name" :value="name">{{ t(`layer.anim.${name}`) }}</option></select></label>
      <label class="row"><span>{{ t('layer.animationOut') }}</span><select :value="clip.animation?.out ?? 'none'" :aria-label="t('layer.animationOut')" @focus="emit('remember')" @change="setAnimation('out', ($event.target as HTMLSelectElement).value as ClipAnimationName)"><option v-for="name in outChoices" :key="name" :value="name">{{ t(`layer.anim.${name}`) }}</option></select></label>
      <ParameterBar v-if="clip.animation?.in && clip.animation.in !== 'none' || clip.animation?.out && clip.animation.out !== 'none'" :label="t('layer.animationDuration')" :range-label="t('layer.animationDurationLabel')" unit="s" :model-value="clip.animation?.duration ?? 0.4" min="0.1" max="3" step="0.05" @focus="emit('remember')" @update:model-value="setAnimation('duration', $event)" />
    </template>
    <button v-if="kind !== 'image'" type="button" class="save-preset" :title="t('layer.savePresetTip')" @click="emit('save-preset')"><BookmarkPlus :size="14" />{{ t('layer.savePreset') }}</button>
    <p class="note">{{ t('editor.textOnTrack', { name: trackName }) }}<template v-if="locked"> · {{ t('editor.trackLockedTip') }}</template></p>
  </fieldset>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/shared/i18n'
import ParameterBar from '@/shared/components/ParameterBar.vue'
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, BookmarkPlus } from '@lucide/vue'
import type { AnnotationClip, ClipAnimationName, TextStyle } from '@/shared/editor/model'
import type { AlignMode } from './layerEditing'

type TextFont = NonNullable<TextStyle['font']>
const props = defineProps<{ clip: AnnotationClip; locked: boolean; trackName: string; /** 一共选中了几个图层片段 */ selectedCount: number }>()
/** remember：修改之前记一步撤销；space：切换“跟随内容 / 固定在画面上”，位置换算由编辑器来做。 */
const emit = defineEmits<{ (event: 'remember'): void; (event: 'space', value: 'source' | 'screen'): void; (event: 'align', mode: AlignMode): void; (event: 'save-preset'): void }>()
const alignButtons: Array<{ mode: AlignMode; label: string; icon: unknown; spacing?: boolean }> = [
  { mode: 'left', label: 'layer.alignLeft', icon: AlignStartVertical }, { mode: 'hcenter', label: 'layer.alignHCenter', icon: AlignCenterVertical }, { mode: 'right', label: 'layer.alignRight', icon: AlignEndVertical },
  { mode: 'top', label: 'layer.alignTop', icon: AlignStartHorizontal }, { mode: 'vcenter', label: 'layer.alignVCenter', icon: AlignCenterHorizontal }, { mode: 'bottom', label: 'layer.alignBottom', icon: AlignEndHorizontal },
  { mode: 'hspace', label: 'layer.distributeH', icon: AlignHorizontalSpaceAround, spacing: true }, { mode: 'vspace', label: 'layer.distributeV', icon: AlignVerticalSpaceAround, spacing: true },
]

const kind = computed(() => props.clip.kind ?? 'text')
/** 不能旋转的类型：聚光灯、模糊、马赛克 */
const flat = computed(() => kind.value === 'shape' && ['spotlight', 'blur', 'mosaic'].includes(props.clip.shape ?? ''))
const highlight = computed(() => props.clip.shape === 'highlight')
const fillOn = computed(() => props.clip.fill === undefined ? highlight.value : props.clip.fill !== '')
const strokeOn = computed(() => props.clip.stroke === undefined ? highlight.value || !fillOn.value : props.clip.stroke !== '')
const inChoices = computed<ClipAnimationName[]>(() => kind.value === 'text' ? ['none', 'fade', 'pop', 'slide', 'typewriter'] : kind.value === 'path' ? ['none', 'fade', 'pop', 'draw'] : ['none', 'fade', 'pop', 'slide'])
const outChoices: ClipAnimationName[] = ['none', 'fade', 'pop', 'slide']

function setStyle<K extends keyof TextStyle>(key: K, value: TextStyle[K]) {
  const style = { ...(props.clip.style ?? {}) }
  if (value === undefined) delete style[key]; else style[key] = value
  // eslint-disable-next-line vue/no-mutating-props -- 片段是工程里的响应式对象，属性面板就是用来改它的
  props.clip.style = style
}
function setStroke(width: number) {
  setStyle('strokeWidth', width)
  if (width > 0 && !props.clip.style?.strokeColor) setStyle('strokeColor', '#000000')
}
function setAnimation(key: 'in' | 'out' | 'duration', value: ClipAnimationName | number) {
  // eslint-disable-next-line vue/no-mutating-props
  props.clip.animation = { ...(props.clip.animation ?? {}), [key]: value }
}
</script>

<style scoped>
.layer-inspector { display: grid; grid-auto-rows: max-content; align-content: start; gap: 4px; min-width: 0; margin: 0; padding: 12px 10px 14px; border: 0; }
h4 { margin: 12px 2px 2px; font-size: 12px; font-weight: 600; color: #7d7d87; letter-spacing: .02em; }
h4:first-child { margin-top: 0; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 8px; height: 32px; min-width: 0; margin: 0; padding: 0 10px; border-radius: 6px; background: #1b1a1f; color: #a5a5ae; font-size: 12px; box-sizing: border-box; }
.row > span:first-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; }
.inline { display: flex; align-items: center; gap: 8px; }
.parameter-bar { height: 32px; border-radius: 6px; }
select { min-width: 0; max-width: 62%; height: 28px; padding: 0 22px 0 6px; border: 0; background-color: transparent; color: #e9e9ed; font-size: 12px; text-align: right; }
input[type=color] { width: 28px; height: 20px; flex-shrink: 0; padding: 0; border: 0; border-radius: 4px; background: transparent; }
input[type=color]::-webkit-color-swatch-wrapper { padding: 0; }
input[type=color]::-webkit-color-swatch { border: 0; border-radius: 4px; }
input[type=checkbox] { appearance: none; -webkit-appearance: none; position: relative; width: 28px; height: 16px; flex-shrink: 0; margin: 0; border-radius: 20px; background: #444; cursor: pointer; }
input[type=checkbox]::after { content: ''; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: #b7b7bd; transition: transform .12s; }
input[type=checkbox]:checked { background: #f29a38; }
input[type=checkbox]:checked::after { transform: translateX(12px); background: #fff; }
input.short { width: 64px; height: 24px; padding: 0 6px; border: 0; border-radius: 4px; background: #2b2a30; color: #e9e9ed; font-size: 12px; text-align: center; }
textarea { width: 100%; min-height: 64px; box-sizing: border-box; padding: 8px 10px; border: 0; border-radius: 6px; background: #1b1a1f; color: #e9e9ed; font: inherit; font-size: 12px; line-height: 1.5; resize: vertical; }
textarea:focus-visible, select:focus-visible, input:focus-visible { outline: 1px solid #739dce; outline-offset: -1px; }
.note { margin: 0; padding: 3px 10px 5px; color: #7d7d87; font-size: 12px; line-height: 1.5; }
.layer-inspector:disabled { opacity: .6; }
.align-row { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 2px; padding: 2px; border-radius: 6px; background: #1b1a1f; }
.align-row button { display: grid; place-items: center; height: 28px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: #a5a5ae; cursor: pointer; }
.align-row button:hover:not(:disabled) { background: #2b2a30; color: #fff; }
.align-row button:disabled { opacity: .35; cursor: default; }
.save-preset { display: flex; align-items: center; justify-content: center; gap: 6px; height: 32px; margin-top: 8px; border: 1px dashed #4a4950; border-radius: 6px; background: transparent; color: #b4b4bc; font-size: 12px; cursor: pointer; }
.save-preset:hover:not(:disabled) { border-color: #f29a38; color: #fff; }
</style>
