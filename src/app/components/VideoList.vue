<template>
  <div class="video-list">
    <div class="header-section">
      <h2 class="section-title">录制视频</h2>
      <div class="header-actions">
        <div class="view-toggle">
          <button 
            @click="viewMode = 'grid'" 
            class="view-btn"
            :class="{ active: viewMode === 'grid' }"
            title="网格视图"
          >
            <Squares2X2Icon class="view-icon" />
          </button>
          <button 
            @click="viewMode = 'list'" 
            class="view-btn"
            :class="{ active: viewMode === 'list' }"
            title="列表视图"
          >
            <ListBulletIcon class="view-icon" />
          </button>
        </div>
        <button @click="refreshVideos" class="refresh-btn" title="刷新列表">
          <ArrowPathIcon class="refresh-icon" :class="{ spinning: isRefreshing }" />
        </button>
      </div>
    </div>

    <div v-if="isLoading" class="loading-state">
      <div class="spinner"></div>
      <p>加载中...</p>
    </div>

    <div v-else-if="videos.length === 0" class="empty-state">
      <VideoCameraIcon class="empty-icon" />
      <p>暂无录制视频</p>
      <p class="empty-hint">开始录制后，视频将显示在这里</p>
    </div>

    <!-- 网格视图 -->
    <div v-else-if="viewMode === 'grid'" class="video-grid">
      <div
        v-for="video in videos"
        :key="video.path"
        class="video-card"
        @click="playVideo(video)"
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
            MKV 通常无法在 WebView 内直接播放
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
            <span>包含鼠标轨迹</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 列表视图 -->
    <div v-else class="video-list-view">
      <div
        v-for="video in videos"
        :key="video.path"
        class="video-list-item"
        @click="playVideo(video)"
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
            MKV 通常无法在 WebView 内直接播放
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
              <span>鼠标轨迹</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import * as ipc from '@/shared/ipc'
import {
  VideoCameraIcon,
  ArrowPathIcon,
  PlayIcon,
  CursorArrowRaysIcon,
  Squares2X2Icon,
  ListBulletIcon,
  ClockIcon,
  DocumentIcon,
  CalendarIcon
} from '@heroicons/vue/24/outline'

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
const viewMode = ref<'grid' | 'list'>('list')
const unsupportedMp4Paths = ref(new Set<string>())

const loadVideos = async () => {
  try {
    isLoading.value = true
    // 从 localStorage 获取用户设置的录制文件夹
    const savedFolder = localStorage.getItem('recording_output_folder') || 'recordings'
    const videoList = await ipc.getVideoList(savedFolder)
    
    console.log('加载的视频列表:', videoList.length, '个视频')
    
    videos.value = videoList.map(v => ({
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
    alert('加载视频列表失败: ' + (error as Error).message)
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
    return '今天 ' + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  } else if (days === 1) {
    return '昨天 ' + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  } else if (days < 7) {
    return `${days}天前`
  } else {
    return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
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
    if (video.playable === false) {
      // MKV 文件，自动转换（不显示对话框）
      try {
        console.log('自动转换 MKV 文件:', video.name)
        
        // 调用转换命令
        const outputPath = await ipc.convertMkvToMp4(video.path)
        console.log('转换完成:', outputPath)
        
        // 等待文件完全写入（给文件系统一些时间）
        await new Promise(resolve => setTimeout(resolve, 1000))
        
        // 转换完成后，刷新列表并打开转换后的 MP4
        await refreshVideos()
        
        // 再次等待，确保列表已更新
        await new Promise(resolve => setTimeout(resolve, 500))
        
        // 找到转换后的视频（同目录，扩展名改为 .mp4）
        const convertedVideo = videos.value.find(v => v.path === outputPath)
        if (convertedVideo) {
          await ipc.openVideoPlayer(convertedVideo.path, convertedVideo.mouseDataPath || null)
        } else {
          // 如果列表还没刷新出来，直接使用输出路径
          await ipc.openVideoPlayer(outputPath, video.mouseDataPath || null)
        }
      } catch (error) {
        console.error('转换失败:', error)
        alert('自动转换失败: ' + (error as Error).message + '\n\n请确保已安装 FFmpeg')
      }
      return
    }

    // 如果该 MP4 已被判定为 WebView 不支持，自动转码为可播放版本再打开
    if (unsupportedMp4Paths.value.has(video.path)) {
      try {
        console.log('检测到不支持的 MP4，自动转码:', video.name)
        const outputPath = await ipc.transcodeToPlayableMp4(video.path)
        console.log('转码完成:', outputPath)
        await new Promise(resolve => setTimeout(resolve, 800))
        await refreshVideos()
        await new Promise(resolve => setTimeout(resolve, 300))
        await ipc.openVideoPlayer(outputPath, video.mouseDataPath || null)
      } catch (error) {
        console.error('自动转码失败:', error)
        alert('自动转码失败: ' + (error as Error).message)
      }
      return
    }

    console.log('播放视频:', video.path, '鼠标数据:', video.mouseDataPath)
    await ipc.openVideoPlayer(video.path, video.mouseDataPath || null)
  } catch (error) {
    console.error('Failed to open video player:', error)
    alert('打开视频播放器失败: ' + (error as Error).message)
  }
}

onMounted(() => {
  loadVideos()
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
  color: white;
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
</style>

