<template><canvas ref="canvas" class="waveform-canvas" aria-hidden="true" /></template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

/** 按画布的宽度取响度（0 ~ 1）来画；progress 之前的部分用亮色。 */
const props = withDefaults(defineProps<{ levels: (count: number) => ArrayLike<number>; progress?: number; color?: string; playedColor?: string; bar?: number; gap?: number }>(), { progress: 0, color: 'rgba(138, 205, 187, 0.55)', playedColor: '#f29a38', bar: 2, gap: 1 })
const canvas = ref<HTMLCanvasElement | null>(null)
let observer: ResizeObserver | undefined
/** 时间轴放得很大时波形会有几万像素宽，画布本身封顶 */
const MAX_PIXELS = 6000

function draw() {
  const element = canvas.value, ctx = element?.getContext('2d')
  if (!element || !ctx || !element.clientWidth) return
  const dpr = window.devicePixelRatio || 1, width = Math.min(MAX_PIXELS, Math.round(element.clientWidth * dpr)), height = Math.max(1, Math.round(element.clientHeight * dpr))
  if (element.width !== width) element.width = width
  if (element.height !== height) element.height = height
  ctx.clearRect(0, 0, width, height)
  const bar = Math.max(1, Math.round(props.bar * dpr)), step = bar + Math.max(0, Math.round(props.gap * dpr)), count = Math.max(1, Math.floor(width / step)), levels = props.levels(count)
  for (let i = 0; i < count; i++) {
    const size = Math.max(dpr, Math.min(1, levels[i] ?? 0) * height)
    ctx.fillStyle = i / count < props.progress ? props.playedColor : props.color
    ctx.fillRect(i * step, (height - size) / 2, bar, size)
  }
}
onMounted(() => { observer = new ResizeObserver(draw); observer.observe(canvas.value!); draw() })
onBeforeUnmount(() => observer?.disconnect())
watch(() => [props.levels, props.progress, props.color], draw, { flush: 'post' })
</script>

<style scoped>
.waveform-canvas { display: block; width: 100%; height: 100%; }
</style>
