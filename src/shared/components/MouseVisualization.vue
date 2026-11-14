<template>
  <span class="mouse-visualization" :style="{ color: light ? '#1d1d1f' : '#ffffff' }">
    <span class="button-fill left" :style="{ background: leftFill }" />
    <span class="button-fill right" :style="{ background: rightFill }" />
    <span class="button-fill wheel" :style="{ background: gradient(wheelFill) }" />
    <span class="button-fill wheel" :style="{ background: gradient(overlayFill), opacity: overlayOpacity }" />
    <Mouse class="lucide-mouse-body" :stroke-width="1.5" />
    <span v-if="sideButton" class="side-key" :style="{ top: sideButton === 'x1' ? '58%' : '36%', background: sideFill }" />
  </span>
</template>
<script setup lang="ts">
import { Mouse } from '@lucide/vue'
withDefaults(defineProps<{ light?: boolean; leftFill?: string; rightFill?: string; wheelFill?: string; overlayFill?: string; overlayOpacity?: number; sideButton?: string | null; sideFill?: string }>(), { light: false, leftFill: 'transparent', rightFill: 'transparent', wheelFill: 'transparent', overlayFill: 'transparent', overlayOpacity: 0, sideButton: null, sideFill: 'transparent' })
const gradient = (value: string) => value.includes('Gradient') ? `linear-gradient(${value.includes('Up') ? 'to bottom' : 'to top'}, ${value.includes('Dark') ? '#1d1d1f' : '#fff'}, transparent)` : value
</script>
<style scoped>
.mouse-visualization{position:relative;display:inline-block;width:48px;height:60px;vertical-align:middle}.lucide-mouse-body{position:absolute;width:100%;height:100%;inset:0;z-index:1;pointer-events:none}.button-fill{position:absolute;top:10%;height:30%;pointer-events:none}.left{left:22%;width:28%;border-radius:80% 0 0 0}.right{left:50%;width:28%;border-radius:0 80% 0 0}.wheel{left:46%;top:17%;width:8%;height:19%;border-radius:5px;z-index:2}.side-key{position:absolute;left:8%;width:13%;height:13%;border:1px solid currentColor;border-radius:3px}
</style>
