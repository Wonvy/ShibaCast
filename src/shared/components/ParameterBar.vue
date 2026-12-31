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
.parameter-bar{position:relative;display:flex;align-items:center;min-width:0;height:34px;overflow:hidden;border:1px solid var(--ed-border,rgba(255,255,255,0.065));border-radius:7px;background:linear-gradient(to right,var(--ed-control-fill,rgba(255,255,255,0.075)) 0 var(--parameter-fill),var(--ed-control,#17171f) var(--parameter-fill) 100%);isolation:isolate;transition:border-color .14s ease,background .14s ease}
.parameter-bar::after{content:'';position:absolute;left:0;bottom:0;height:2px;width:var(--parameter-fill);background:linear-gradient(90deg,rgba(242,154,56,0.35),rgba(242,154,56,0.72));pointer-events:none;transition:opacity .14s ease}
.parameter-bar:hover{border-color:var(--ed-border-strong,rgba(255,255,255,0.13));background:linear-gradient(to right,rgba(255,255,255,0.11) 0 var(--parameter-fill),var(--ed-control-hover,#1e1e28) var(--parameter-fill) 100%)}
.parameter-bar:hover::after,.parameter-bar:focus-within::after{background:linear-gradient(90deg,rgba(242,154,56,0.6),var(--ed-accent,#f29a38))}
.parameter-bar:focus-within{border-color:rgba(242,154,56,0.65);box-shadow:0 0 0 1px rgba(242,154,56,0.22)}
.parameter-name{padding-left:10px;color:var(--ed-text-soft,#a6a9b8);pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px;flex:1}
.parameter-range{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;opacity:0;cursor:ew-resize!important;z-index:1}
.parameter-value{display:flex;align-items:center;gap:2px;padding-right:10px;z-index:2;color:var(--ed-text,#eef0f6);font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;max-width:55%}
.parameter-value input{width:var(--parameter-number-width)!important;max-width:68px!important;min-width:0!important;border:0!important;padding:0!important;height:28px!important;background:transparent!important;box-shadow:none!important;color:inherit!important;text-align:right;font-size:12px!important;font-variant-numeric:tabular-nums;appearance:textfield;-webkit-user-select:text;user-select:text}
.parameter-value input::-webkit-inner-spin-button{appearance:none}
.parameter-value span{color:var(--ed-muted,#868999);font-weight:400}
</style>
