<template>
  <!-- ShibaCast 标志：极简柴犬头像（Shiba 系列共用）+ 录制红点（录屏）。 -->
  <svg :width="size" :height="size" viewBox="0 0 64 64" role="img" aria-label="ShibaCast">
    <path d="M10 30 L13 10 Q14 6.5 17 8.5 L28 17 Q32 16 36 17 L47 8.5 Q50 6.5 51 10 L54 30 Q58 35 58 40 C58 51 47 58 32 58 C17 58 6 51 6 40 Q6 35 10 30 Z" fill="#F29A38" />
    <path d="M32 34 C37 34 40 37 45 37 C51 37 55.5 41 55.5 45.5 C53 53 44 58 32 58 C20 58 11 53 8.5 45.5 C8.5 41 13 37 19 37 C24 37 27 34 32 34 Z" fill="#FFF4E1" />
    <circle cx="21.5" cy="33" r="2.7" fill="#2A2230" />
    <circle cx="42.5" cy="33" r="2.7" fill="#2A2230" />
    <ellipse cx="32" cy="44" rx="3.8" ry="2.7" fill="#2A2230" />
    <circle v-if="dot" cx="56" cy="9" r="6" fill="#FF4D4F" />
  </svg>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ size?: number; dot?: boolean }>(), { size: 28, dot: true })
</script>
