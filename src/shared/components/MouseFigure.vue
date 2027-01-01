<template>
  <!-- 立体鼠标：左右键和滚轮各自是一块，按下时往下沉并亮起 -->
  <svg class="mouse-figure" viewBox="0 0 64 80" aria-hidden="true" :style="glowStyle">
    <defs>
      <linearGradient :id="`${uid}-body`" x1="0" y1="0" x2="0" y2="1"><stop offset="0" :stop-color="paint.body[0]" /><stop offset="1" :stop-color="paint.body[1]" /></linearGradient>
      <linearGradient :id="`${uid}-button`" x1="0" y1="0" x2="0" y2="1"><stop offset="0" :stop-color="(paint.buttons ?? paint.body)[0]" /><stop offset="1" :stop-color="(paint.buttons ?? paint.body)[1]" /></linearGradient>
      <linearGradient :id="`${uid}-shine`" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".28" /><stop offset=".45" stop-color="#fff" stop-opacity="0" /><stop offset="1" stop-color="#000" stop-opacity=".2" /></linearGradient>
      <clipPath :id="`${uid}-shape`"><path :d="BODY" /></clipPath>
      <clipPath :id="`${uid}-wheel`"><rect x="28" y="13" width="8" height="16" rx="4" /></clipPath>
    </defs>

    <!-- 侧键在机身左边，按下时缩进去 -->
    <rect v-for="key in SIDE_KEYS" :key="key.id" class="part" x="5" :y="key.y" width="7" height="9" rx="2.5"
      :fill="side === key.id ? paint.left : paint.side" :stroke="paint.edge" stroke-width=".8"
      :style="{ transform: side === key.id ? 'translateX(2px)' : 'none' }" />

    <!-- 机身的厚度 -->
    <path :d="BODY" :fill="paint.side" transform="translate(0 5)" />
    <path :d="BODY" :fill="`url(#${uid}-body)`" />
    <g :clip-path="`url(#${uid}-shape)`">
      <!-- 按键下沉后露出来的凹槽 -->
      <rect x="8" y="4" width="48" height="32" :fill="paint.side" />
      <g class="part" :class="{ down: left }">
        <rect x="8" y="2" width="23.4" height="33" :fill="`url(#${uid}-button)`" />
        <rect class="light" x="8" y="2" width="23.4" height="33" :fill="paint.left" :opacity="left ? .88 : 0" />
      </g>
      <g class="part" :class="{ down: right }">
        <rect x="32.6" y="2" width="23.4" height="33" :fill="`url(#${uid}-button)`" />
        <rect class="light" x="32.6" y="2" width="23.4" height="33" :fill="paint.right" :opacity="right ? .88 : 0" />
      </g>
      <path d="M8 36 H56" :stroke="paint.seam" stroke-width="1.2" />
      <path d="M32 2 V36" :stroke="paint.seam" stroke-width="1.2" />
      <rect x="8" y="2" width="48" height="74" :fill="`url(#${uid}-shine)`" />
    </g>
    <path :d="BODY" fill="none" :stroke="paint.edge" :stroke-width="paint.wire ? 2 : 1" :opacity="paint.wire ? 1 : .55" />

    <!-- 滚轮：滚动时上面的刻纹跟着走 -->
    <rect x="26.5" y="11.5" width="11" height="19" rx="5.5" :fill="paint.side" />
    <g class="part" :class="{ down: middle }">
      <rect class="light" x="28" y="13" width="8" height="16" rx="4" :fill="middle ? paint.middle : paint.wheel" />
      <g :clip-path="`url(#${uid}-wheel)`">
        <path class="ridges" :class="wheel" d="M28 9h8M28 13h8M28 17h8M28 21h8M28 25h8M28 29h8M28 33h8" stroke="#000" stroke-opacity=".38" stroke-width="1.3" />
      </g>
    </g>
    <path v-if="wheel" class="wheel-arrow" :d="wheel === 'up' ? 'M27 46 l5 -6 l5 6' : 'M27 41 l5 6 l5 -6'" fill="none" :stroke="paint.middle" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
</template>

<script lang="ts">
// 同一个页面里会有好几个鼠标：渐变的 id 要互不相同
let nextId = 0
</script>
<script setup lang="ts">
import { computed } from 'vue'
import type { MousePaint } from '@/shared/mouseStyles'

const props = withDefaults(defineProps<{
  paint: MousePaint
  left?: boolean; right?: boolean; middle?: boolean
  wheel?: 'up' | 'down' | null
  side?: 'x1' | 'x2' | null
}>(), { left: false, right: false, middle: false, wheel: null, side: null })

const uid = `mouse-figure-${++nextId}`
const BODY = 'M32 2 C47 2 56 12 56 27 V50 C56 66 46 75 32 75 C18 75 8 66 8 50 V27 C8 12 17 2 32 2 Z'
const SIDE_KEYS = [{ id: 'x2', y: 32 }, { id: 'x1', y: 43 }]
const glowStyle = computed(() => ({
  filter: props.paint.glow ? `drop-shadow(0 0 ${props.left || props.right || props.middle ? 7 : 4}px ${props.paint.glow})` : 'drop-shadow(0 4px 5px rgba(0, 0, 0, .35))',
}))
</script>

<style scoped>
.mouse-figure { display: block; overflow: visible; transition: filter .12s ease-out; }
.part { transition: transform .15s cubic-bezier(.3, 1.5, .6, 1); }
.part.down { transform: translateY(3px); transition-duration: .05s; transition-timing-function: ease-out; }
.light { transition: opacity .12s ease-out, fill .12s ease-out; }
.ridges.up { animation: ridges-up .18s linear infinite; }
.ridges.down { animation: ridges-down .18s linear infinite; }
@keyframes ridges-up { to { transform: translateY(-4px); } }
@keyframes ridges-down { to { transform: translateY(4px); } }
</style>
