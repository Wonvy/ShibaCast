<template>
  <div class="video-list">
    <div class="header-section">
      <div class="header-top-row">
        <h2 class="section-title">{{ t('library.title') }}<span v-if="videos.length" class="section-count">{{ t('library.count', { count: videos.length }) }}</span></h2>
        <div class="header-top-actions">
          <button @click="openEditorWindow" class="editor-btn" :title="t('library.openEditorTip')">
            <ScissorsIcon :size="14" /><span>{{ t('library.openEditor') }}</span>
          </button>
          <button @click="refreshVideos" class="refresh-btn" :title="t('library.refreshList')">
            <ArrowPathIcon class="refresh-icon" :class="{ spinning: isRefreshing }" />
          </button>
        </div>
      </div>
      <div class="header-actions">
        <label class="search-box">
          <MagnifyingGlassIcon :size="14" />
          <input v-model="searchQuery" type="search" :placeholder="t('library.search')" :aria-label="t('library.search')" />
        </label>
        <select v-model="sortMode" class="sort-select" :aria-label="t('library.sort')" :title="t('library.sort')">
          <option value="newest">{{ t('library.sortNewest') }}</option>
          <option value="oldest">{{ t('library.sortOldest') }}</option>
          <option value="name">{{ t('library.sortName') }}</option>
          <option value="size">{{ t('library.sortSize') }}</option>
        </select>
        <div class="view-toggle">
          <button 
            @click="viewMode = 'grid'" 
            class="view-btn"
            :class="{ active: viewMode === 'grid' }"
            :title="t('library.gridView')"
          >
            <Squares2X2Icon class="view-icon" />
          </button>
          <button 
            @click="viewMode = 'list'" 
            class="view-btn"
            :class="{ active: viewMode === 'list' }"
            :title="t('library.listView')"
          >
            <ListBulletIcon class="view-icon" />
          </button>
        </div>
      </div>
    </div>

    <div v-if="isLoading" class="loading-state">
      <div class="spinner"></div>
      <p>{{ t('common.loading') }}</p>
    </div>

    <div v-else-if="videos.length === 0" class="empty-state">
      <VideoCameraIcon class="empty-icon" />
      <p>{{ t('library.empty') }}</p>
      <p class="empty-hint">{{ t('library.emptyHint') }}</p>
    </div>

    <div v-else-if="visibleVideos.length === 0" class="empty-state">
      <MagnifyingGlassIcon class="empty-icon" />
      <p>{{ t('library.noMatch', { query: searchQuery.trim() }) }}</p>
    </div>

    <!-- 网格视图 -->
    <div v-else-if="viewMode === 'grid'" class="video-grid">
      <template v-for="group in groupedVideos" :key="group.key">
      <h4 v-if="group.label" class="group-heading">{{ group.label }}</h4>
      <div
        v-for="video in group.videos"
        :key="video.path"
        :data-video-path="video.path"
        tabindex="-1"
        class="video-card"
        @click="activate(video)"
        @dblclick.stop="playVideo(video)"
        @contextmenu.prevent="showContextMenu($event, video)"
        :class="{ selected: selectedPaths.has(video.path) }"
        :aria-selected="selectedPaths.has(video.path)"
      >
        <label class="select-box" :title="t('library.select')" @click.stop><input type="checkbox" :aria-label="t('library.select')" :checked="selectedPaths.has(video.path)" @change="toggleSelected(video)" /></label>
        <div class="video-thumbnail" v-observe-card="video.path">
          <video
            v-if="video.url && visibleCardPaths.has(video.path)"
            :src="video.url"
            preload="metadata"
            muted
            playsinline
            @loadedmetadata="onVideoLoaded(video, $event)"
            @loadeddata="onVideoDataLoaded($event)"
            @seeked="onVideoSeeked"
            @canplay="onVideoDataLoaded($event)"
            @error="(e) => onVideoError(e, video)"
          ></video>
          <div v-else class="unplayable-hint">
            {{ t('library.mkvUnplayable') }}
          </div>
          <div class="video-overlay">
            <PlayIcon class="play-icon" />
          </div>
          <div class="video-duration" v-if="video.duration">
            {{ formatDuration(video.duration) }}
          </div>
        </div>
        <div class="video-info">
          <h3 class="video-title" :title="video.name">{{ video.name }}</h3>
          <div class="video-meta">
            <span class="video-duration-meta" v-if="video.duration">
              <ClockIcon class="meta-icon-small" />
              {{ formatDuration(video.duration) }}
            </span>
            <span class="video-size">
              <DocumentIcon class="meta-icon-small" />
              {{ formatSize(video.size) }}
            </span>
            <span class="video-date">
              <CalendarIcon class="meta-icon-small" />
              {{ formatDate(video.modified) }}
            </span>
          </div>
          <div v-if="video.hasMouseData" class="mouse-indicator">
            <CursorArrowRaysIcon class="mouse-icon" />
            <span>{{ t('library.hasMouseData') }}</span>
          </div>
        </div>
      </div>
      </template>
    </div>

    <!-- 列表视图 -->
    <div v-else class="video-list-view">
      <template v-for="group in groupedVideos" :key="group.key">
      <h4 v-if="group.label" class="group-heading">{{ group.label }}</h4>
      <div
        v-for="video in group.videos"
        :key="video.path"
        :data-video-path="video.path"
        tabindex="-1"
        class="video-list-item"
        @click="activate(video)"
        @dblclick.stop="playVideo(video)"
        @contextmenu.prevent="showContextMenu($event, video)"
        :class="{ selected: selectedPaths.has(video.path) }"
        :aria-selected="selectedPaths.has(video.path)"
      >
        <label class="select-box" :title="t('library.select')" @click.stop><input type="checkbox" :aria-label="t('library.select')" :checked="selectedPaths.has(video.path)" @change="toggleSelected(video)" /></label>
        <div class="list-thumbnail" v-observe-card="video.path">
          <video
            v-if="video.url && visibleCardPaths.has(video.path)"
            :src="video.url"
            preload="metadata"
            muted
            playsinline
            @loadedmetadata="onVideoLoaded(video, $event)"
            @loadeddata="onVideoDataLoaded($event)"
            @seeked="onVideoSeeked"
            @canplay="onVideoDataLoaded($event)"
            @error="(e) => onVideoError(e, video)"
          ></video>
          <div v-else class="unplayable-hint">
            {{ t('library.mkvUnplayable') }}
          </div>
          <div class="list-overlay">
            <PlayIcon class="list-play-icon" />
          </div>
          <div class="list-duration" v-if="video.duration">
            {{ formatDuration(video.duration) }}
          </div>
        </div>
        <div class="list-info">
          <div class="list-info-main">
            <h3 class="list-title" :title="video.name">{{ video.name }}</h3>
            <div class="list-meta-row">
              <span class="list-duration-label" v-if="video.duration">
                <ClockIcon class="meta-icon" />
                {{ formatDuration(video.duration) }}
              </span>
              <span class="list-size">
                <DocumentIcon class="meta-icon" />
                {{ formatSize(video.size) }}
              </span>
              <span class="list-date">
                <CalendarIcon class="meta-icon" />
                {{ formatDate(video.modified) }}
              </span>
            </div>
          </div>
          <div class="list-info-extra">
            <div v-if="video.hasMouseData" class="list-mouse-indicator">
              <CursorArrowRaysIcon class="mouse-icon" />
              <span>{{ t('library.mouseData') }}</span>
            </div>
          </div>
        </div>
      </div>
      </template>
    </div>

    <!-- 已选择若干个时底部出现的操作条 -->
    <div v-if="selectedPaths.size" class="selection-bar" role="toolbar">
      <span>{{ t('library.selectedCount', { count: selectedPaths.size }) }}</span>
      <button v-if="singleSelectedVideo" type="button" class="primary" @click="playVideo(singleSelectedVideo)">
        <PlayIcon :size="14" />{{ t('library.editPlay') }}
      </button>
      <button type="button" @click="selectAllVisible">{{ t('library.selectAll') }}</button>
      <button type="button" @click="clearSelection">{{ t('library.clearSelection') }}</button>
      <button type="button" class="danger" @click="askDeleteSelected"><TrashIcon :size="14" />{{ t('library.deleteSelected') }}</button>
    </div>

    <!-- 右键菜单 -->
    <div 
      v-if="contextMenu.show" 
      class="context-menu"
      :style="{ left: contextMenu.x + 'px', top: contextMenu.y + 'px' }"
      @click.stop
    >
      <div class="context-menu-item" @click="handleContextMenuPlay">
        <PlayIcon class="context-menu-icon" />
        <span>{{ t('library.editPlay') }}</span>
      </div>
      <div class="context-menu-item" @click="handleContextMenuOpenFolder">
        <FolderIcon class="context-menu-icon" />
        <span>{{ t('common.openFolder') }}</span>
      </div>
      <div class="context-menu-item" @click="handleContextMenuRename">
        <PencilIcon class="context-menu-icon" />
        <span>{{ t('library.rename') }}</span>
      </div>
      <div class="context-menu-item" @click="handleContextMenuSelect">
        <CheckSquareIcon class="context-menu-icon" />
        <span>{{ t('library.select') }}</span>
      </div>
      <div class="context-menu-divider"></div>
      <div class="context-menu-item danger" @click="handleContextMenuDelete">
        <TrashIcon class="context-menu-icon" />
        <span>{{ t('common.delete') }}</span>
      </div>
    </div>

    <!-- 删除确认对话框 -->
    <div v-if="showDeleteDialog" class="modal-overlay" @click.self="showDeleteDialog = false">
      <div class="modal-dialog">
        <h3 class="modal-title">{{ t('library.deleteTitle') }}</h3>
        <p class="modal-message">
          <template v-if="pathsToDelete.length > 1">{{ t('library.deleteManyQuestion', { count: pathsToDelete.length }) }}</template>
          <template v-else>{{ t('library.deleteQuestion') }}<br><strong>{{ videoToDelete?.name }}</strong></template><br><br>
          {{ t('library.deleteAllNote') }}
        </p>
        <div class="modal-actions">
          <button class="modal-btn cancel" @click="showDeleteDialog = false">{{ t('common.cancel') }}</button>
          <button class="modal-btn confirm" :disabled="isDeleting" @click="confirmDelete">{{ t('library.deleteConfirm') }}</button>
        </div>
      </div>
    </div>

    <!-- 重命名对话框 -->
    <div v-if="videoToRename" class="modal-overlay" @click.self="videoToRename = null">
      <form class="modal-dialog" @submit.prevent="confirmRename">
        <h3 class="modal-title">{{ t('library.renameTitle') }}</h3>
        <div class="rename-field"><input ref="renameInput" v-model="renameValue" type="text" spellcheck="false" :aria-label="t('library.renameTitle')" @keydown.esc="videoToRename = null" /><span>{{ renameExtension }}</span></div>
        <div class="modal-actions">
          <button type="button" class="modal-btn cancel" @click="videoToRename = null">{{ t('common.cancel') }}</button>
          <button type="submit" class="modal-btn confirm rename" :disabled="!renameValue.trim() || isRenaming">{{ t('library.rename') }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { showToast } from '@/shared/toast'
import { t, locale } from '@/shared/i18n'
import { ref, computed, watch, nextTick, onMounted, onUnmounted, type Directive } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import * as ipc from '@/shared/ipc'
import { listen } from '@tauri-apps/api/event'
import { setStatus } from '@/shared/statusBar'
import { Scissors as ScissorsIcon, Search as MagnifyingGlassIcon, Video as VideoCameraIcon, RefreshCw as ArrowPathIcon, Play as PlayIcon, MousePointerClick as CursorArrowRaysIcon, LayoutGrid as Squares2X2Icon, List as ListBulletIcon, Clock as ClockIcon, File as DocumentIcon, Calendar as CalendarIcon, Folder as FolderIcon, Trash2 as TrashIcon, Pencil as PencilIcon, SquareCheck as CheckSquareIcon } from '@lucide/vue'

export interface VideoInfo {
  path: string
  name: string
  size: number
  modified: number
  duration?: number
  url: string
  ext?: string
  playable?: boolean
  hasMouseData: boolean
  mouseDataPath?: string
}

const props = withDefaults(defineProps<{
  focusVideoPath?: string | null
  focusVideoSeq?: number
}>(), {
  focusVideoPath: null,
  focusVideoSeq: 0,
})

const emit = defineEmits<{
  'focus-handled': [seq: number]
}>()

const videos = ref<VideoInfo[]>([])
const isLoading = ref(false)
const isRefreshing = ref(false)
const isMounted = ref(false)
// 默认用缩略图网格；记住用户上次选的视图和排序
const viewMode = ref<'grid' | 'list'>(localStorage.getItem('library_view_mode') === 'list' ? 'list' : 'grid')
watch(viewMode, mode => localStorage.setItem('library_view_mode', mode))
type SortMode = 'newest' | 'oldest' | 'name' | 'size'
const sortMode = ref<SortMode>((['newest', 'oldest', 'name', 'size'] as const).find(mode => mode === localStorage.getItem('library_sort')) || 'newest')
watch(sortMode, mode => localStorage.setItem('library_sort', mode))
const searchQuery = ref('')
// 若当前正好选中了单个视频，直接打开该视频编辑；否则打开空编辑器窗口
const openEditorWindow = async () => {
  if (singleSelectedVideo.value) {
    await playVideo(singleSelectedVideo.value)
    return
  }
  try { await ipc.openVideoPlayer('', null) } catch (error) { showToast(t('library.openEditorFailed', { error: String(error) })) }
}
const visibleVideos = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  const list = query ? videos.value.filter(video => video.name.toLowerCase().includes(query)) : [...videos.value]
  switch (sortMode.value) {
    case 'oldest': return list.sort((a, b) => a.modified - b.modified)
    case 'name': return list.sort((a, b) => a.name.localeCompare(b.name, locale.value, { numeric: true }))
    case 'size': return list.sort((a, b) => b.size - a.size)
    default: return list.sort((a, b) => b.modified - a.modified)
  }
})
// 按时间排序时分组显示：今天、昨天、过去 7 天，再早的按月份。按名称或大小排序时不分组。
const groupedVideos = computed(() => {
  if (sortMode.value !== 'newest' && sortMode.value !== 'oldest') return [{ key: 'all', label: '', videos: visibleVideos.value }]
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0)
  const groups: { key: string; label: string; videos: VideoInfo[] }[] = []
  for (const video of visibleVideos.value) {
    const date = new Date(video.modified)
    const days = Math.floor((startOfToday.getTime() - new Date(date).setHours(0, 0, 0, 0)) / 86400000)
    const [key, label] = days <= 0 ? ['today', t('library.groupToday')] : days === 1 ? ['yesterday', t('library.groupYesterday')] : days < 7 ? ['week', t('library.groupWeek')]
      : [`${date.getFullYear()}-${date.getMonth()}`, date.toLocaleDateString(locale.value, { year: 'numeric', month: 'long' })]
    const last = groups[groups.length - 1]
    if (last?.key === key) last.videos.push(video); else groups.push({ key, label, videos: [video] })
  }
  // 只有一组时标题是多余的
  return groups.length === 1 ? [{ ...groups[0], label: '' }] : groups
})

// 多选：勾选后点击卡片变成切换选择，底部出现操作条
const selectedPaths = ref(new Set<string>())
const singleSelectedVideo = computed(() => {
  if (selectedPaths.value.size !== 1) return null
  const [onlyPath] = selectedPaths.value
  return videos.value.find(video => video.path === onlyPath) || null
})
const toggleSelected = (video: VideoInfo) => {
  const next = new Set(selectedPaths.value)
  if (!next.delete(video.path)) next.add(video.path)
  selectedPaths.value = next
}
const clearSelection = () => { selectedPaths.value = new Set() }
const selectAllVisible = () => { selectedPaths.value = new Set(visibleVideos.value.map(video => video.path)) }
const activate = (video: VideoInfo) => { if (selectedPaths.value.size) toggleSelected(video); else playVideo(video) }
// 列表刷新后，已经不存在的录屏从选择里去掉
watch(videos, list => {
  const existing = new Set(list.map(video => video.path))
  if ([...selectedPaths.value].some(path => !existing.has(path))) selectedPaths.value = new Set([...selectedPaths.value].filter(path => existing.has(path)))
})

// 录制结束后自动定位并选中新录制的视频
const normalizeVideoPath = (value: string) =>
  value.trim().replace(/^\\\\\?\\/, '').replace(/\\/g, '/').toLowerCase()
const pathBasename = (value: string) => {
  const normalized = normalizeVideoPath(value)
  const idx = normalized.lastIndexOf('/')
  return idx >= 0 ? normalized.slice(idx + 1) : normalized
}
const pathStem = (value: string) => {
  const base = pathBasename(value)
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(0, dot) : base
}
function findMatchingVideo(list: VideoInfo[], targetPath: string): VideoInfo | undefined {
  const targetNorm = normalizeVideoPath(targetPath)
  if (!targetNorm) return undefined
  const exact = list.find(v => normalizeVideoPath(v.path) === targetNorm)
  if (exact) return exact
  const targetBase = pathBasename(targetPath)
  const byName = list.find(v => pathBasename(v.path) === targetBase || pathBasename(v.name) === targetBase)
  if (byName) return byName
  const targetStem = pathStem(targetPath)
  return list.find(v => pathStem(v.path) === targetStem || pathStem(v.name) === targetStem)
}

let lastAppliedFocusSeq = 0
let focusRetryTimer: ReturnType<typeof setTimeout> | null = null

async function applyPendingFocus(allowRetry = true) {
  const target = props.focusVideoPath
  const seq = props.focusVideoSeq
  if (!target || !seq || seq <= lastAppliedFocusSeq) return
  const matched = findMatchingVideo(videos.value, target)
  if (!matched) {
    if (allowRetry) {
      if (focusRetryTimer) clearTimeout(focusRetryTimer)
      focusRetryTimer = setTimeout(async () => {
        focusRetryTimer = null
        await loadVideos()
        await applyPendingFocus(false)
      }, 300)
      return
    }
    lastAppliedFocusSeq = seq
    emit('focus-handled', seq)
    return
  }
  lastAppliedFocusSeq = seq
  // 若当前搜索词过滤掉了新视频，清空搜索确保新视频立即可见
  const query = searchQuery.value.trim().toLowerCase()
  if (query && !matched.name.toLowerCase().includes(query)) {
    searchQuery.value = ''
  }
  selectedPaths.value = new Set([matched.path])
  if (!visibleCardPaths.value.has(matched.path)) {
    visibleCardPaths.value = new Set([...visibleCardPaths.value, matched.path])
  }
  emit('focus-handled', seq)
  await nextTick()
  const card = Array.from(document.querySelectorAll<HTMLElement>('[data-video-path]'))
    .find(el => el.dataset.videoPath === matched.path)
  card?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  card?.focus?.({ preventScroll: true })
}

watch(
  () => [props.focusVideoPath, props.focusVideoSeq] as const,
  async ([path, seq]) => {
    if (!path || !seq || seq <= lastAppliedFocusSeq || !isMounted.value) return
    await loadVideos()
    await applyPendingFocus(true)
  },
)

// 重命名
const videoToRename = ref<VideoInfo | null>(null)
const renameValue = ref(''), renameExtension = ref(''), isRenaming = ref(false)
const renameInput = ref<HTMLInputElement | null>(null)
const startRename = async (video: VideoInfo) => {
  const dot = video.name.lastIndexOf('.')
  renameValue.value = dot > 0 ? video.name.slice(0, dot) : video.name
  renameExtension.value = dot > 0 ? video.name.slice(dot) : ''
  videoToRename.value = video
  await nextTick()
  renameInput.value?.focus(); renameInput.value?.select()
}
const confirmRename = async () => {
  const video = videoToRename.value
  if (!video || isRenaming.value || !renameValue.value.trim()) return
  isRenaming.value = true
  try {
    await ipc.renameVideo(video.path, renameValue.value)
    videoToRename.value = null
    await refreshVideos()
  } catch (error) { showToast(t('library.renameFailed', { error: String(error) })) }
  finally { isRenaming.value = false }
}

const unsupportedMp4Paths = ref(new Set<string>())
// 仅当视频卡片滚动进入可视区附近时才挂载 <video> 解码缩略图，避免几十个视频同时解码卡死界面
const visibleCardPaths = ref(new Set<string>())
let cardObserver: IntersectionObserver | null = null
const observedPaths = new WeakMap<Element, string>()
function ensureCardObserver(): IntersectionObserver | null {
  if (cardObserver || typeof IntersectionObserver === 'undefined') return cardObserver
  cardObserver = new IntersectionObserver((entries) => {
    let changed = false
    const next = new Set(visibleCardPaths.value)
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      const path = observedPaths.get(entry.target)
      if (path && !next.has(path)) {
        next.add(path)
        changed = true
      }
      cardObserver?.unobserve(entry.target)
    }
    if (changed) visibleCardPaths.value = next
  }, { rootMargin: '240px 0px' })
  return cardObserver
}
const vObserveCard: Directive<HTMLElement, string> = {
  mounted(el, binding) {
    observedPaths.set(el, binding.value)
    const obs = ensureCardObserver()
    if (obs) obs.observe(el)
    else visibleCardPaths.value = new Set([...visibleCardPaths.value, binding.value])
  },
  updated(el, binding) {
    if (binding.value !== binding.oldValue) {
      observedPaths.set(el, binding.value)
      ensureCardObserver()?.observe(el)
    }
  },
  unmounted(el) {
    cardObserver?.unobserve(el)
  },
}
const contextMenu = ref<{ show: boolean; x: number; y: number; video: VideoInfo | null }>({
  show: false,
  x: 0,
  y: 0,
  video: null
})
const showDeleteDialog = ref(false)
const videoToDelete = ref<VideoInfo | null>(null)

const loadVideos = async () => {
  try {
    isLoading.value = true
    // 从 localStorage 获取用户设置的录制文件夹
    const savedFolder = localStorage.getItem('recording_output_folder') || 'recordings'
    const videoList = await ipc.getVideoList(savedFolder)
    
    console.log('加载的视频列表:', videoList.length, '个视频')
    
    // 过滤已转换的 MKV 文件：如果存在对应的 MP4 文件，则排除 MKV
    const filteredVideos = videoList.filter(v => {
      const lowerPath = v.path.toLowerCase()
      const lowerName = (v.name || v.path).toLowerCase()
      const idx = lowerName.lastIndexOf('.')
      const ext = idx >= 0 ? lowerName.slice(idx + 1) : ''
      
      // 如果是 MKV 文件，检查是否存在对应的 MP4 文件
      if (ext === 'mkv') {
        // 获取文件路径（不含扩展名）
        const pathIdx = lowerPath.lastIndexOf('.')
        const basePath = pathIdx >= 0 ? v.path.substring(0, pathIdx) : v.path
        const mp4Path = basePath + '.mp4'
        
        // 检查是否存在对应的 MP4 文件（不区分大小写）
        const hasMp4 = videoList.some(v2 => {
          const v2Lower = v2.path.toLowerCase()
          return v2Lower === mp4Path.toLowerCase() && v2Lower.endsWith('.mp4')
        })
        
        // 如果存在对应的 MP4，则排除这个 MKV
        if (hasMp4) {
          console.log(`过滤已转换的 MKV 文件: ${v.name} (存在对应的 MP4 文件)`)
          return false
        }
      }
      
      return true
    })
    
    videos.value = filteredVideos.map(v => ({
      ...v,
      // Tauri v2：本地路径必须转换为 asset URL（不要直接喂给 <video>）
      ext: (() => {
        const lower = (v.name || v.path).toLowerCase()
        const idx = lower.lastIndexOf('.')
        return idx >= 0 ? lower.slice(idx + 1) : ''
      })(),
      playable: (() => {
        const lower = (v.name || v.path).toLowerCase()
        const idx = lower.lastIndexOf('.')
        const ext = idx >= 0 ? lower.slice(idx + 1) : ''
        return ext !== 'mkv'
      })(),
      url: (() => {
        const lower = (v.name || v.path).toLowerCase()
        const idx = lower.lastIndexOf('.')
        const ext = idx >= 0 ? lower.slice(idx + 1) : ''
        // 先简单拦截 MKV（WebView 内通常不可直接播）
        if (ext === 'mkv') return ''
        return convertFileSrc(v.path)
      })(),
      hasMouseData: v.hasMouseData || (v as any).has_mouse_data || false,
      mouseDataPath: v.mouseDataPath || (v as any).mouse_data_path || null
    }))
  } catch (error) {
    console.error('Failed to load videos:', error)
    // 显示错误提示
    showToast(t('library.loadFailed', { error: (error as Error).message }))
  } finally {
    isLoading.value = false
    isRefreshing.value = false
  }
}

const refreshVideos = async () => {
  isRefreshing.value = true
  await loadVideos()
}

const onVideoLoaded = (video: VideoInfo, event: Event) => {
  const videoElement = event.target as HTMLVideoElement
  video.duration = videoElement.duration
  
  // 设置视频到第一帧以显示缩略图
  if (videoElement.duration > 0) {
    // 确保视频暂停
    videoElement.pause()
    // 设置 currentTime 到第一帧（0.1秒或1%的位置，取较小值）
    const targetTime = Math.min(0.1, videoElement.duration * 0.01)
    if (videoElement.readyState >= 2) {
      // 如果元数据已加载，直接设置
      videoElement.currentTime = targetTime
    } else {
      // 否则等待 canplay 事件
      videoElement.addEventListener('canplay', () => {
        videoElement.currentTime = targetTime
      }, { once: true })
    }
  }
}

const onVideoDataLoaded = (event: Event) => {
  const videoElement = event.target as HTMLVideoElement
  // 确保视频暂停
  videoElement.pause()
  // 如果还没有设置 currentTime，现在设置
  if (videoElement.duration > 0 && videoElement.currentTime === 0) {
    const targetTime = Math.min(0.1, videoElement.duration * 0.01)
    videoElement.currentTime = targetTime
  }
}

const onVideoSeeked = (event: Event) => {
  const videoElement = event.target as HTMLVideoElement
  // 确保视频暂停，避免播放
  if (!videoElement.paused) {
    videoElement.pause()
  }
}

const onVideoError = (event: Event, video: VideoInfo) => {
  const videoElement = event.target as HTMLVideoElement
  const error = videoElement.error
  if (error) {
    let errorMsg = `视频加载错误: ${video.name}\n`
    switch (error.code) {
      case error.MEDIA_ERR_ABORTED:
        errorMsg += '错误: 加载被中止'
        break
      case error.MEDIA_ERR_NETWORK:
        errorMsg += '错误: 网络错误'
        break
      case error.MEDIA_ERR_DECODE:
        errorMsg += '错误: 解码失败（可能是编码格式不支持）'
        break
      case error.MEDIA_ERR_SRC_NOT_SUPPORTED:
        errorMsg += '错误: 格式不支持或文件损坏'
        break
      default:
        errorMsg += `错误代码: ${error.code}`
    }
    console.error(errorMsg, error)
    // 不显示 alert，只在控制台输出（避免频繁弹窗）

    // 记录不支持的 MP4（后续点击播放时自动转码修复）
    if (error.code === error.MEDIA_ERR_SRC_NOT_SUPPORTED) {
      const lower = (video.name || video.path).toLowerCase()
      const idx = lower.lastIndexOf('.')
      const ext = idx >= 0 ? lower.slice(idx + 1) : ''
      if (ext === 'mp4') {
        unsupportedMp4Paths.value.add(video.path)
      }
    }
  }
}

const formatDuration = (seconds: number): string => {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  }
  return `${m}:${s.toString().padStart(2, '0')}`
}

const formatDate = (timestamp: number): string => {
  // timestamp 是毫秒时间戳
  const date = new Date(timestamp)
  const now = new Date()
  const diff = now.getTime() - date.getTime()
  const days = Math.floor(diff / (1000 * 60 * 60 * 24))
  
  if (days === 0) {
    return t('library.today', { time: date.toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' }) })
  } else if (days === 1) {
    return t('library.yesterday', { time: date.toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' }) })
  } else if (days < 7) {
    return t('library.daysAgo', { count: days })
  } else {
    return date.toLocaleDateString(locale.value, { year: 'numeric', month: '2-digit', day: '2-digit' })
  }
}

const formatSize = (bytes: number): string => {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB'
}

const playVideo = async (video: VideoInfo) => {
  try {
    let targetPath = video.path
    if (unsupportedMp4Paths.value.has(video.path)) {
      setStatus(t('common.loading'), 'progress')
      targetPath = await ipc.transcodeToPlayableMp4(video.path)
      unsupportedMp4Paths.value.delete(video.path)
    }
    await ipc.openVideoPlayer(targetPath, video.mouseDataPath || null)
  } catch (error) {
    showToast(t('library.openEditorFailed', { error: String(error) }))
  }
}
const showContextMenu = (event: MouseEvent, video: VideoInfo) => {
  contextMenu.value = {
    show: true,
    x: event.clientX,
    y: event.clientY,
    video
  }
}

const hideContextMenu = () => {
  contextMenu.value.show = false
}

const handleContextMenuPlay = () => {
  if (contextMenu.value.video) {
    playVideo(contextMenu.value.video)
  }
  hideContextMenu()
}

const handleContextMenuOpenFolder = async () => {
  if (contextMenu.value.video) {
    try {
      await ipc.openFolderAndSelectFile(contextMenu.value.video.path)
    } catch (error) {
      console.error('打开文件夹失败:', error)
      showToast(t('library.openFolderFailed', { error: (error as Error).message }))
    }
  }
  hideContextMenu()
}

const handleContextMenuRename = () => { const video = contextMenu.value.video; hideContextMenu(); if (video) startRename(video) }
const handleContextMenuSelect = () => { const video = contextMenu.value.video; hideContextMenu(); if (video && !selectedPaths.value.has(video.path)) toggleSelected(video) }

// 要删除的录屏：右键删除是一个，批量删除是所选的全部
const pathsToDelete = ref<string[]>([])
const isDeleting = ref(false)
const handleContextMenuDelete = () => {
  if (contextMenu.value.video) {
    videoToDelete.value = contextMenu.value.video
    pathsToDelete.value = [contextMenu.value.video.path]
    showDeleteDialog.value = true
  }
  hideContextMenu()
}
const askDeleteSelected = () => {
  pathsToDelete.value = [...selectedPaths.value]
  videoToDelete.value = videos.value.find(video => video.path === pathsToDelete.value[0]) || null
  showDeleteDialog.value = pathsToDelete.value.length > 0
}

const confirmDelete = async () => {
  if (!pathsToDelete.value.length || isDeleting.value) return
  isDeleting.value = true
  const failures: string[] = []
  for (const path of pathsToDelete.value) {
    const video = videos.value.find(item => item.path === path)
    try { await ipc.deleteVideo(path, video?.mouseDataPath || null) } catch (error) { failures.push(String(error)) }
  }
  isDeleting.value = false
  showDeleteDialog.value = false
  videoToDelete.value = null
  pathsToDelete.value = []
  clearSelection()
  if (failures.length) showToast(t('library.deletePartlyFailed', { count: failures.length, error: failures[0] }))
  await refreshVideos()
}

let stopRecoveredListener: (() => void) | undefined
onMounted(async () => {
  isMounted.value = true
  // 上次崩溃或断电时没录完的录像，在列出视频时会自动补上收尾工作
  listen<string[]>('recordings-recovered', event => setStatus(t('library.recovered', { count: event.payload.length }), 'success'))
    .then(stop => { stopRecoveredListener = stop }).catch(() => {})
  // 点击其他地方时隐藏右键菜单
  document.addEventListener('click', hideContextMenu)
  await loadVideos()
  await applyPendingFocus(true)
})

onUnmounted(() => {
  isMounted.value = false
  if (focusRetryTimer) {
    clearTimeout(focusRetryTimer)
    focusRetryTimer = null
  }
  stopRecoveredListener?.()
  cardObserver?.disconnect()
  cardObserver = null
  document.removeEventListener('click', hideContextMenu)
})
</script>

<style scoped>
.video-list {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 1.5rem;
  background: var(--bg-primary);
}

.header-section {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 1.5rem;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.view-toggle {
  display: flex;
  gap: 0.25rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 0.25rem;
}

.view-btn {
  padding: 0.375rem;
  background: transparent;
  border: none;
  border-radius: 4px;
  color: var(--text-secondary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
}

.view-btn:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
}

.view-btn.active {
  background: var(--accent);
  color: var(--accent-contrast);
}

.view-icon {
  width: 16px;
  height: 16px;
}

.section-title {
  font-size: 1.5rem;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}

.refresh-btn {
  padding: 0.5rem;
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-secondary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
}

.refresh-btn:hover {
  background: var(--bg-elevated);
  border-color: var(--accent);
  color: var(--accent);
}

.refresh-icon {
  width: 18px;
  height: 18px;
  transition: transform 0.3s ease;
}

.refresh-icon.spinning {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.loading-state,
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex: 1;
  color: var(--text-secondary);
}

.spinner {
  width: 40px;
  height: 40px;
  border: 3px solid var(--border);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 1s linear infinite;
  margin-bottom: 1rem;
}

.empty-icon {
  width: 64px;
  height: 64px;
  color: var(--text-secondary);
  opacity: 0.5;
  margin-bottom: 1rem;
}

.empty-hint {
  font-size: 0.875rem;
  margin-top: 0.5rem;
  opacity: 0.7;
}

.video-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 1.5rem;
  overflow-y: auto;
  padding-bottom: 1rem;
}

.video-card {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.video-card:hover {
  transform: translateY(-1px);
  box-shadow: var(--shadow-md);
  border-color: var(--border-hover);
}

.video-thumbnail {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  background: #000;
  overflow: hidden;
}

.unplayable-hint {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.75rem;
  text-align: center;
  color: rgba(255, 255, 255, 0.75);
  font-size: 0.75rem;
  line-height: 1.2;
  background: #000;
}

.video-thumbnail video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
  background: #000;
}

.video-thumbnail video[src] {
  opacity: 1;
}

.video-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.3);
  opacity: 0;
  transition: opacity 0.2s;
}

.video-card:hover .video-overlay {
  opacity: 1;
}

.play-icon {
  width: 48px;
  height: 48px;
  color: white;
  filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.5));
}

.video-duration {
  position: absolute;
  bottom: 8px;
  right: 8px;
  background: rgba(0, 0, 0, 0.8);
  color: white;
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 0.75rem;
  font-weight: 600;
}

.video-info {
  padding: 1rem;
}

.video-title {
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 0.5rem 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.video-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  font-size: 0.8125rem;
  color: var(--text-secondary);
  margin-bottom: 0.5rem;
}

.video-meta span {
  display: flex;
  align-items: center;
  gap: 0.375rem;
}

.video-duration-meta {
  color: var(--accent);
  font-weight: 500;
}

.meta-icon-small {
  width: 14px;
  height: 14px;
}

.mouse-indicator {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.75rem;
  color: var(--accent);
  margin-top: 0.5rem;
}

.mouse-icon {
  width: 14px;
  height: 14px;
}

/* 列表视图样式 */
.video-list-view {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  overflow-y: auto;
  padding-bottom: 1rem;
}

.video-list-item {
  display: flex;
  gap: 1rem;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 0.75rem;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.video-list-item:hover {
  background: var(--bg-elevated);
  border-color: var(--border-hover);
}

.list-thumbnail {
  position: relative;
  width: 160px;
  min-width: 160px;
  aspect-ratio: 16 / 9;
  background: #000;
  border-radius: 6px;
  overflow: hidden;
}

.list-thumbnail video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
  background: #000;
}

.list-thumbnail video[src] {
  opacity: 1;
}

.list-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.3);
  opacity: 0;
  transition: opacity 0.2s;
}

.video-list-item:hover .list-overlay {
  opacity: 1;
}

.list-play-icon {
  width: 32px;
  height: 32px;
  color: white;
  filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.5));
}

.list-duration {
  position: absolute;
  bottom: 6px;
  right: 6px;
  background: rgba(0, 0, 0, 0.8);
  color: white;
  padding: 3px 6px;
  border-radius: 4px;
  font-size: 0.75rem;
  font-weight: 600;
}

.list-info {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-width: 0;
}

.list-info-main {
  flex: 1;
}

.list-title {
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 0.5rem 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.list-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  font-size: 0.8125rem;
  color: var(--text-secondary);
  margin-bottom: 0.5rem;
}

.list-meta-row span {
  display: flex;
  align-items: center;
  gap: 0.375rem;
}

.meta-icon {
  width: 14px;
  height: 14px;
}

.list-duration-label {
  color: var(--accent);
  font-weight: 500;
}

.list-info-extra {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.list-mouse-indicator {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.75rem;
  color: var(--accent);
}

.list-mouse-indicator .mouse-icon {
  width: 14px;
  height: 14px;
}

/* 右键菜单样式 */
.context-menu {
  position: fixed;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  padding: 0.25rem;
  z-index: 1000;
  min-width: 160px;
}

.context-menu-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  cursor: pointer;
  color: var(--text-primary);
  font-size: 0.875rem;
  border-radius: 4px;
  transition: background 0.15s;
}

.context-menu-item:hover {
  background: var(--bg-elevated);
}

.context-menu-item.danger {
  color: #f44336;
}

.context-menu-item.danger:hover {
  background: rgba(244, 67, 54, 0.1);
}

.context-menu-icon {
  width: 16px;
  height: 16px;
}

.context-menu-divider {
  height: 1px;
  background: var(--border);
  margin: 0.25rem 0;
}

/* 模态对话框样式 */
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2000;
}

.modal-dialog {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 1.5rem;
  min-width: 400px;
  max-width: 500px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
}

.modal-title {
  font-size: 1.25rem;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 1rem 0;
}

.modal-message {
  color: var(--text-secondary);
  line-height: 1.6;
  margin: 0 0 1.5rem 0;
}

.modal-message strong {
  color: var(--text-primary);
}

.modal-actions {
  display: flex;
  gap: 0.75rem;
  justify-content: flex-end;
}

.modal-btn {
  padding: 0.5rem 1.25rem;
  border-radius: 6px;
  border: 1px solid var(--border);
  cursor: pointer;
  font-size: 0.875rem;
  transition: all 0.2s;
}

.modal-btn.cancel {
  background: var(--bg-tertiary);
  color: var(--text-secondary);
}

.modal-btn.cancel:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
}

.modal-btn.confirm {
  background: #f44336;
  color: white;
  border-color: #f44336;
}

.modal-btn.confirm:hover {
  background: #d32f2f;
  border-color: #d32f2f;
}

/* ---------- 布局调整：双行规整工具栏（上：标题与核心操作；下：通栏搜索 + 排序 + 视图切换），左右对称无重叠 ---------- */
.video-list, .video-list * { box-sizing: border-box; }
.video-list { padding: 14px 16px; max-width: 1080px; width: 100%; margin: 0 auto; }
.header-section { display: flex; flex-direction: column; align-items: stretch; gap: 10px; margin-bottom: 12px; }
.header-top-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0; }
.header-top-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
.section-title { display: flex; align-items: baseline; gap: 8px; font-size: 0.95rem; font-weight: 600; white-space: nowrap; margin: 0; }
.section-count { font-size: 0.75rem; font-weight: 500; color: var(--text-tertiary); }
.header-actions { display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; }
.search-box { display: flex; align-items: center; gap: 6px; flex: 1; min-width: 120px; max-width: none; height: 32px; padding: 0 10px; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-tertiary); }
.search-box:focus-within { border-color: var(--accent); }
.search-box input { flex: 1; min-width: 0; background: transparent; border: 0; outline: 0; color: var(--text-primary); font-size: 0.8125rem; }
.search-box input::placeholder { color: var(--text-tertiary); }
.sort-select { height: 32px; min-height: 32px; width: 122px; flex-shrink: 0; }
.view-toggle { height: 32px; align-items: center; padding: 2px; gap: 2px; background: var(--bg-secondary); flex-shrink: 0; }
.view-btn { width: 28px; height: 26px; padding: 0; }
.view-icon { width: 15px; height: 15px; }
.refresh-btn { width: 32px; height: 32px; padding: 0; flex-shrink: 0; background: var(--bg-secondary); }
.refresh-icon { width: 15px; height: 15px; }
.video-grid { grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; grid-auto-rows: max-content; align-content: start; }
.editor-btn { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 11px; flex-shrink: 0; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.78rem; font-weight: 600; cursor: pointer; white-space: nowrap; }
.editor-btn:hover { border-color: var(--accent); color: var(--accent); }
/* 日期分组标题：在网格里独占一行 */
.group-heading { grid-column: 1 / -1; margin: 0.5rem 0 -0.25rem; font-size: 0.8125rem; font-weight: 600; color: var(--text-secondary); }
.group-heading:first-child { margin-top: 0; }
.video-list-view .group-heading { margin: 0.75rem 0 0.4rem; }
/* 多选 */
.video-card, .video-list-item { position: relative; }
.select-box { position: absolute; top: 8px; left: 8px; z-index: 3; display: flex; padding: 4px; border-radius: 6px; background: rgba(0, 0, 0, 0.55); opacity: 0; transition: opacity 0.12s; cursor: pointer; }
.select-box input { width: 16px; height: 16px; margin: 0; accent-color: var(--accent); cursor: pointer; }
.video-card:hover .select-box, .video-list-item:hover .select-box, .selected .select-box, .select-box:focus-within { opacity: 1; }
.video-card.selected, .video-list-item.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent), 0 4px 16px rgba(var(--accent-rgb), 0.16); background: var(--bg-elevated); }
.video-card:focus-visible, .video-list-item:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.selection-bar { position: sticky; bottom: 0; z-index: 5; display: flex; align-items: center; gap: 0.5rem; margin-top: 1rem; padding: 0.6rem 0.9rem; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-md, 10px); box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25); font-size: 0.8125rem; color: var(--text-primary); }
.selection-bar > span { flex: 1; font-weight: 600; }
.selection-bar button { display: inline-flex; align-items: center; gap: 0.35rem; height: 30px; padding: 0 0.7rem; background: var(--bg-tertiary); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.8125rem; cursor: pointer; }
.selection-bar button:hover { border-color: var(--accent); }
.selection-bar button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-contrast); font-weight: 600; }
.selection-bar button.primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
.selection-bar button.danger { background: var(--record); border-color: var(--record); color: #fff; }
/* 重命名 */
.rename-field { display: flex; align-items: center; gap: 0.4rem; margin: 0.25rem 0 1.25rem; }
.rename-field input { flex: 1; min-width: 0; height: 36px; padding: 0 0.6rem; background: var(--bg-primary); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.875rem; }
.rename-field input:focus { outline: none; border-color: var(--accent); }
.rename-field span { color: var(--text-tertiary); font-size: 0.875rem; }
.modal-btn.confirm.rename { background: var(--accent); color: var(--accent-contrast); }
.modal-btn:disabled { opacity: 0.5; cursor: default; }
</style>
