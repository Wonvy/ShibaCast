import { convertFileSrc } from '@tauri-apps/api/core'
import { t } from '../i18n'
import { outputToSourceTime, segmentsDuration, type TimeSegment } from './model'
import { cancelExport, finishExport, pushExportFrame, startExport, type ExportRequest } from './ipc'

export function bytesToBase64(bytes: Uint8ClampedArray): string {
  // Chunking avoids the JavaScript argument limit on 4K frames.
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += 32768) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)))
  return btoa(chunks.join(''))
}

function waitForVideo(video: HTMLVideoElement, event: 'loadeddata' | 'seeked', signal: AbortSignal, action: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (error?: unknown) => {
      clearTimeout(timer)
      video.removeEventListener(event, done)
      video.removeEventListener('error', failed)
      signal.removeEventListener('abort', aborted)
      error ? reject(error) : resolve()
    }
    const done = () => finish()
    const failed = () => finish(new Error(t('export.decodeFailed')))
    const aborted = () => finish(new DOMException(t('export.cancelled'), 'AbortError'))
    const timer = setTimeout(() => finish(new Error(t('export.decodeTimeout'))), 30000)
    video.addEventListener(event, done, { once: true })
    video.addEventListener('error', failed, { once: true })
    signal.addEventListener('abort', aborted, { once: true })
    if (signal.aborted) return aborted()
    try { action() } catch (error) { finish(error) }
  })
}

/** Frame-by-frame rendering deliberately uses the preview renderer: no CSS effects are lost. */
export async function exportCanvasVideo(
  request: Omit<ExportRequest, 'frameCount'>,
  /** 要导出的片段（源视频时间）：裁剪和剪掉中间片段之后保留下来的部分。 */
  segments: TimeSegment[],
  render: (ctx: CanvasRenderingContext2D, video: HTMLVideoElement, time: number) => void,
  progress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<string> {
  const duration = segmentsDuration(segments)
  const video = document.createElement('video')
  video.muted = true
  video.crossOrigin = 'anonymous'
  video.preload = 'auto'
  const canvas = document.createElement('canvas')
  canvas.width = request.width
  canvas.height = request.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error(t('export.noCanvas'))
  let exportId: string | undefined
  const cancelNow = () => { if (exportId) void cancelExport(exportId).catch(() => {}) }
  signal.addEventListener('abort', cancelNow)
  try {
    await waitForVideo(video, 'loadeddata', signal, () => { video.src = convertFileSrc(request.sourcePath); video.load() })
    const frameCount = Math.ceil(duration * request.fps)
    if (!Number.isFinite(frameCount) || frameCount < 1) throw new Error(t('export.invalidDuration'))
    exportId = await startExport({ ...request, frameCount })
    for (let frame = 0; frame < frameCount; frame++) {
      if (signal.aborted) throw new DOMException(t('export.cancelled'), 'AbortError')
      const time = Math.min(outputToSourceTime(segments, frame / request.fps), Math.max(0, video.duration - 0.0001))
      if (Math.abs(video.currentTime - time) > 0.00001 || video.readyState < 2) {
        await waitForVideo(video, 'seeked', signal, () => { video.currentTime = time })
      }
      render(ctx, video, time)
      const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      await pushExportFrame(exportId, frame, bytesToBase64(rgba))
      progress((frame + 1) / frameCount)
      // Let Vue paint progress and process cancellation between frames.
      if (frame % 4 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0))
    }
    if (signal.aborted) throw new DOMException(t('export.cancelled'), 'AbortError')
    const output = await finishExport(exportId)
    exportId = undefined
    return output
  } finally {
    signal.removeEventListener('abort', cancelNow)
    if (exportId) await cancelExport(exportId).catch(() => {})
    video.removeAttribute('src')
    video.load()
    canvas.width = canvas.height = 0
  }
}
