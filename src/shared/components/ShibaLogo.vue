<template>
  <!-- ShibaCast 标志：笑着的柴犬（Shiba 系列共用的符号），红色舌头呼应“录制”。 -->
  <svg :width="size" :height="size" viewBox="0 0 64 64" role="img" aria-label="ShibaCast">
    <path d="M8 33 L12.5 15.5 Q13.5 12 16.5 13.5 L26 20 Q32 18.5 38 20 L47.5 13.5 Q50.5 12 51.5 15.5 L56 33 Q61.5 37.5 61.5 43.5 C61.5 53 48 58.5 32 58.5 C16 58.5 2.5 53 2.5 43.5 Q2.5 37.5 8 33 Z" fill="#F5A03C" />
    <path d="M32 37.5 C37 37.5 40 40 45 40 C52.5 40 58.5 42.5 59 47 C56 54.5 45.5 58.5 32 58.5 C18.5 58.5 8 54.5 5 47 C5.5 42.5 11.5 40 19 40 C24 40 27 37.5 32 37.5 Z" fill="#FFFFFF" />
    <path d="M28.6 49.6 Q32 52 35.4 49.6 V52.2 Q35.4 56 32 56 Q28.6 56 28.6 52.2 Z" fill="#FF4D4F" />
    <g fill="none" stroke="#4A2A16" stroke-linecap="round" stroke-linejoin="round">
      <path d="M16.5 35.5 Q21.5 30 26.5 35.5" stroke-width="3" />
      <path d="M37.5 35.5 Q42.5 30 47.5 35.5" stroke-width="3" />
      <path d="M32 44.5 V47 M23.5 46 Q28 52.5 32 47 Q36 52.5 40.5 46" stroke-width="2.6" />
    </g>
    <ellipse cx="32" cy="42" rx="3.4" ry="2.4" fill="#4A2A16" />
  </svg>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ size?: number }>(), { size: 28 })
</script>
