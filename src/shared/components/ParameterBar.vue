<template>
  <div class="parameter-bar" :style="{ '--parameter-fill': `${progress}%`, '--parameter-number-width': `${Math.max(3, String(modelValue).length + 1)}ch` }" @wheel.stop.prevent="wheel">
    <span class="parameter-name">{{ label }}</span>
    <input class="parameter-range" v-range-style type="range" :aria-label="rangeLabel || t('param.slider', { label })" :min="min" :max="max" :step="step" :value="modelValue" @focus="emit('focus')" @input="setValue(($event.target as HTMLInputElement).value)" @change="emit('change')">
    <div class="parameter-value"><input type="number" :aria-label="rangeLabel ? t('param.value', { label: rangeLabel }) : (inputLabel || label)" :min="min" :max="max" :step="step" :value="modelValue" @focus="emit('focus')" @input="setValue(($event.target as HTMLInputElement).value)" @change="emit('change')"><span v-if="unit">{{ unit }}</span></div>
  </div>
</template>
<script setup lang="ts">
import { t } from '@/shared/i18n'
import { computed } from 'vue'
import { vRangeStyle } from '@/shared/ui/range-style'
const props = withDefaults(defineProps<{ modelValue: number; label: string; rangeLabel?: string; inputLabel?: string; min?: number | string; max?: number | string; step?: number | string; unit?: string }>(), { min: 0, max: 100, step: 1, unit: '' })
const emit = defineEmits<{ 'update:modelValue': [value: number]; focus: []; input: []; change: [] }>()
const progress = computed(() => Math.max(0, Math.min(100, (props.modelValue - Number(props.min)) / (Number(props.max) - Number(props.min) || 1) * 100)))
function setValue(raw: string | number) { if (raw === '' || !Number.isFinite(Number(raw))) return; emit('update:modelValue', Number(Math.max(Number(props.min), Math.min(Number(props.max), Number(raw))).toFixed(6))); emit('input') }
function wheel(event: WheelEvent) { if (!event.deltaY) return; emit('focus'); setValue(props.modelValue + (event.deltaY < 0 ? 1 : -1) * Number(props.step) * (event.shiftKey ? 4 : 1)); emit('change') }
</script>
<style scoped>
.parameter-bar{position:relative;display:flex;align-items:center;min-width:0;height:36px;overflow:hidden;border-radius:7px;background:linear-gradient(to right,#2b2b2f 0 var(--parameter-fill),#19191c var(--parameter-fill) 100%);isolation:isolate}
.parameter-bar:hover{background:linear-gradient(to right,#35353a 0 var(--parameter-fill),#202024 var(--parameter-fill) 100%)}
.parameter-bar:focus-within{outline:1px solid #739dce;outline-offset:-1px}
.parameter-name{padding-left:11px;color:#a5a5ae;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px;flex:1}
.parameter-range{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;opacity:0;cursor:ew-resize!important;z-index:1}
.parameter-value{display:flex;align-items:center;gap:2px;padding-right:10px;z-index:2;color:#e9e9ed;font-size:12px;font-weight:600;max-width:55%}
.parameter-value input{width:var(--parameter-number-width)!important;max-width:68px!important;min-width:0!important;border:0!important;padding:0!important;height:28px!important;background:transparent!important;box-shadow:none!important;color:inherit!important;text-align:right;font-size:12px!important;appearance:textfield;-webkit-user-select:text;user-select:text}
.parameter-value input::-webkit-inner-spin-button{appearance:none}
.parameter-value span{color:#b0b0b9;font-weight:400}
</style>
