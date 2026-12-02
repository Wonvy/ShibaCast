<template>
  <!-- ShibaCast 标志 -->
  <img :src="iconUrl" :width="size" :height="size" alt="ShibaCast" class="shiba-logo" draggable="false" />
</template>

<script setup lang="ts">
import iconUrl from '@/assets/shibacast-icon.png'

withDefaults(defineProps<{ size?: number }>(), { size: 28 })
</script>

<style scoped>
.shiba-logo {
  display: block;
  flex-shrink: 0;
  object-fit: contain;
}
</style>
