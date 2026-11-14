<template>
  <div class="video-list">
    <div class="header-section">
      <h2 class="section-title">{{ t('library.title') }}<span v-if="videos.length" class="section-count">{{ t('library.count', { count: videos.length }) }}</span></h2>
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
        <button @click="openEditorWindow" class="editor-btn" :title="t('library.openEditorTip')">
          <ScissorsIcon :size="15" /><span>{{ t('library.openEditor') }}</span>
        </button>
        <button @click="refreshVideos" class="refresh-btn" :title="t('library.refreshList')">
          <ArrowPathIcon class="refresh-icon" :class="{ spinning: isRefreshing }" />
        </button>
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
      <div
        v-for="video in visibleVideos"
        :key="video.path"
        class="video-card"
        @click="playVideo(video)"
        @contextmenu.prevent="showContextMenu($event, video)"
      >
        <div class="video-thumbnail">
          <video
            v-if="video.url"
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
    </div>

    <!-- 列表视图 -->
    <div v-else class="video-list-view">
      <div
        v-for="video in visibleVideos"
        :key="video.path"
        class="video-list-item"
        @click="playVideo(video)"
        @contextmenu.prevent="showContextMenu($event, video)"
      >
        <div class="list-thumbnail">
          <video
            v-if="video.url"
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
          {{ t('library.deleteQuestion') }}<br>
          <strong>{{ videoToDelete?.name }}</strong><br><br>
          {{ t('library.deleteNote') }}
        </p>
        <div class="modal-actions">
          <button class="modal-btn cancel" @click="showDeleteDialog = false">{{ t('common.cancel') }}</button>
          <button class="modal-btn confirm" @click="confirmDelete">{{ t('library.deleteConfirm') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { showToast } from '@/shared/toast'
import { t, locale } from '@/shared/i18n'
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import * as ipc from '@/shared/ipc'
import { Scissors as ScissorsIcon, Search as MagnifyingGlassIcon, Video as VideoCameraIcon, RefreshCw as ArrowPathIcon, Play as PlayIcon, MousePointerClick as CursorArrowRaysIcon, LayoutGrid as Squares2X2Icon, List as ListBulletIcon, Clock as ClockIcon, File as DocumentIcon, Calendar as CalendarIcon, Folder as FolderIcon, Trash2 as TrashIcon } from '@lucide/vue'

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

const videos = ref<VideoInfo[]>([])
const isLoading = ref(false)
const isRefreshing = ref(false)
// 默认用缩略图网格；记住用户上次选的视图和排序
const viewMode = ref<'grid' | 'list'>(localStorage.getItem('library_view_mode') === 'list' ? 'list' : 'grid')
watch(viewMode, mode => localStorage.setItem('library_view_mode', mode))
type SortMode = 'newest' | 'oldest' | 'name' | 'size'
const sortMode = ref<SortMode>((['newest', 'oldest', 'name', 'size'] as const).find(mode => mode === localStorage.getItem('library_sort')) || 'newest')
watch(sortMode, mode => localStorage.setItem('library_sort', mode))
const searchQuery = ref('')
// 不带视频打开编辑器窗口：用户可以在里面打开其它视频或工程文件
const openEditorWindow = async () => {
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
const unsupportedMp4Paths = ref(new Set<string>())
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
      hasMouseData: v.hasMouseData || false,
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
    await ipc.openVideoPlayer(video.path, video.mouseDataPath || null)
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

const handleContextMenuDelete = () => {
  if (contextMenu.value.video) {
    videoToDelete.value = contextMenu.value.video
    showDeleteDialog.value = true
  }
  hideContextMenu()
}

const confirmDelete = async () => {
  if (!videoToDelete.value) return
  
  try {
    await ipc.deleteVideo(videoToDelete.value.path, videoToDelete.value.mouseDataPath || null)
    showDeleteDialog.value = false
    videoToDelete.value = null
    await refreshVideos()
  } catch (error) {
    console.error('删除失败:', error)
    showToast(t('library.deleteFailed', { error: (error as Error).message }))
  }
}

onMounted(() => {
  loadVideos()
  // 点击其他地方时隐藏右键菜单
  document.addEventListener('click', hideContextMenu)
})

onUnmounted(() => {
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
  transform: translateY(-4px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
  border-color: var(--accent);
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
  border-color: var(--accent);
  transform: translateX(4px);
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
  font-size: 0.7rem;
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

/* ---------- 布局调整：紧凑的标题栏（搜索 + 排序），缩略图网格更密 ---------- */
.video-list { padding: 1.25rem; }
.header-section { gap: 0.75rem; margin-bottom: 1rem; flex-wrap: wrap; }
.section-title { display: flex; align-items: baseline; gap: 0.5rem; font-size: 1.05rem; white-space: nowrap; }
.section-count { font-size: 0.75rem; font-weight: 500; color: var(--text-tertiary); }
.header-actions { gap: 0.5rem; flex: 1; justify-content: flex-end; min-width: 0; }
.search-box { display: flex; align-items: center; gap: 0.4rem; flex: 1; min-width: 110px; max-width: 220px; height: 34px; padding: 0 0.6rem; background: var(--bg-tertiary); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-tertiary); }
.search-box:focus-within { border-color: var(--accent); }
.search-box input { flex: 1; min-width: 0; background: transparent; border: 0; outline: 0; color: var(--text-primary); font-size: 0.8125rem; }
.search-box input::placeholder { color: var(--text-tertiary); }
.sort-select { height: 34px; max-width: 130px; flex-shrink: 0; }
.video-grid { grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 1rem; }
.editor-btn { display: inline-flex; align-items: center; gap: 0.35rem; height: 34px; padding: 0 0.7rem; flex-shrink: 0; background: var(--bg-tertiary); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.8125rem; font-weight: 600; cursor: pointer; white-space: nowrap; }
.editor-btn:hover { border-color: var(--accent); color: var(--accent); }
</style>
