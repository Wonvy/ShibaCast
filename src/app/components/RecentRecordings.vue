<template>
  <!-- 录制页底部的“最近录制”：录完马上能找到刚才那段，点一下进编辑器 -->
  <section v-if="recordings.length" class="recent">
    <header class="recent-header">
      <h3><Clock :size="15" /> {{ t('recent.title') }}</h3>
      <button type="button" class="link" @click="emit('view-all')">{{ t('recent.viewAll') }} ›</button>
    </header>
    <ul class="recent-list">
      <li v-for="video in recordings" :key="video.path">
        <button type="button" class="recent-item" :title="t('recent.openTip')" @click="open(video)">
          <span class="thumb">
            <video v-if="playable(video)" :src="convertFileSrc(video.path)" muted playsinline preload="metadata" tabindex="-1" @loadedmetadata="showFirstFrame" />
            <Film v-else :size="18" />
          </span>
          <span class="info">
            <span class="name">{{ video.name }}</span>
            <span class="meta">{{ formatRelativeTime(video.modified) }} · {{ formatFileSize(video.size) }}</span>
          </span>
          <span class="edit"><Scissors :size="14" /> {{ t('recent.edit') }}</span>
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import { Clock, Film, Scissors } from '@lucide/vue'
import * as ipc from '@/shared/ipc'
import { t } from '@/shared/i18n'
import { showToast } from '@/shared/toast'
import { formatFileSize, formatRelativeTime } from '@/shared/format'

const props = defineProps<{ folder: string }>()
const emit = defineEmits<{ (event: 'view-all'): void }>()

// 后端返回的字段是下划线命名
type Recording = ipc.VideoInfo & { mouse_data_path?: string | null }
const recordings = ref<Recording[]>([])
let unlistenStopped: (() => void) | null = null

const playable = (video: Recording) => !/\.mkv$/i.test(video.name)

async function refresh() {
  try {
    const all = (await ipc.getVideoList(props.folder || undefined)) as Recording[]
    recordings.value = [...(all || [])].sort((a, b) => b.modified - a.modified).slice(0, 3)
  } catch { recordings.value = [] }
}

async function open(video: Recording) {
  try { await ipc.openVideoPlayer(video.path, video.mouse_data_path ?? video.mouseDataPath ?? null) }
  catch (error) { showToast(t('recent.openFailed', { error: String(error) })) }
}

watch(() => props.folder, refresh)
onMounted(async () => {
  await refresh()
  // 录制结束后稍等片刻再刷新：这时视频和事件文件都已经写完
  unlistenStopped = await ipc.onRecordingStopped(() => { setTimeout(refresh, 600) })
  window.addEventListener('focus', refresh)
})
onUnmounted(() => { unlistenStopped?.(); window.removeEventListener('focus', refresh) })
// 只加载元数据时 <video> 不会画出画面，跳到开头附近才显示第一帧
const showFirstFrame = (event: Event) => {
  const element = event.target as HTMLVideoElement
  if (element.duration > 0) element.currentTime = Math.min(0.1, element.duration / 2)
}
</script>

<style scoped>
.recent { padding: 1rem 1.25rem 1.125rem; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-lg); flex-shrink: 0; }
.recent-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.625rem; }
.recent-header h3 { display: flex; align-items: center; gap: 0.4rem; margin: 0; font-size: 0.8125rem; font-weight: 600; color: var(--text-secondary); }
.recent-header h3 :deep(svg) { color: var(--text-tertiary); }
.link { background: none; border: 0; padding: 2px 0; color: var(--text-secondary); font-size: 0.75rem; cursor: pointer; }
.link:hover { color: var(--accent); }
.recent-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.375rem; }
.recent-item { display: flex; align-items: center; gap: 0.75rem; width: 100%; padding: 0.5rem; background: transparent; border: 1px solid transparent; border-radius: var(--radius-md); color: inherit; text-align: left; cursor: pointer; }
.recent-item:hover { background: var(--bg-tertiary); border-color: var(--border); }
.thumb { flex-shrink: 0; display: flex; align-items: center; justify-content: center; width: 80px; height: 45px; overflow: hidden; background: #0c0b0e; border-radius: 6px; color: var(--text-tertiary); }
.thumb video { width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
.info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.8125rem; font-weight: 600; color: var(--text-primary); }
.meta { font-size: 0.75rem; color: var(--text-tertiary); }
.edit { flex-shrink: 0; display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.3rem 0.6rem; border-radius: var(--radius-sm); font-size: 0.75rem; font-weight: 600; color: var(--text-secondary); }
.recent-item:hover .edit { background: var(--accent-light); color: var(--accent); }
</style>
