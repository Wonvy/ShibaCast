import { convertFileSrc } from '@tauri-apps/api/core'
import { t } from '../i18n'
import {
  clamp,
  outputToSourceTime,
  playbackSpeedAt,
  segmentsDuration,
  sourceToOutputTime,
  type CutTransition,
  type OutroCardSettings,
  type SpeedClip,
  type TimeSegment,
} from './model'
import { applyCutTransitionComposite } from './engine'
import { cancelExport, finishExport, pushExportFrame, startExport, type ExportRequest } from './ipc'

export interface ExportExtraOptions {
  speedClips?: ReadonlyArray<SpeedClip>
  cutTransition?: CutTransition
  outroCard?: OutroCardSettings
  renderOutro?: (ctx: CanvasRenderingContext2D, progress: number) => void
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
  extra?: ExportExtraOptions,
): Promise<string> {
  const speedClips = extra?.speedClips
  const outroLen = extra?.outroCard?.enabled ? Math.max(0, extra.outroCard.duration) : 0
  const videoOutDuration = segmentsDuration(segments, speedClips, 0)
  const duration = videoOutDuration + outroLen
  const video = document.createElement('video')
  video.muted = true
  video.crossOrigin = 'anonymous'
  video.preload = 'auto'
  const canvas = document.createElement('canvas')
  canvas.width = request.width
  canvas.height = request.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error(t('export.noCanvas'))

  // 用于快进片段的时间帧混合动态模糊（窗口外框保持锐利，滚动文字自然纵向模糊）与剪切点双画面转场
  let trailCanvas: HTMLCanvasElement | null = null
  let trailReady = false
  let cutSnapshotCanvas: HTMLCanvasElement | null = null
  let cachedCutIndex = -1
  const cutBoundaries =
    extra?.cutTransition && extra.cutTransition !== 'none' && segments.length > 1
      ? segments.slice(1).map((seg, idx) => ({
          index: idx + 1,
          outTime: sourceToOutputTime(segments, seg.start, speedClips),
          prevSourceEnd: segments[idx].end,
        }))
      : []
  const CUT_TRANS_DURATION = 0.28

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
      const outTime = frame / request.fps

      if (outroLen > 0 && extra?.renderOutro && outTime >= videoOutDuration - 1e-6) {
        trailReady = false
        extra.renderOutro(ctx, clamp((outTime - videoOutDuration) / Math.max(0.01, outroLen), 0, 1))
      } else {
        const time = Math.min(outputToSourceTime(segments, outTime, speedClips), Math.max(0, video.duration - 0.0001))

        // 检查是否处在某一个剪除切口之后的平滑转场窗口内
        const activeCut = cutBoundaries.find(b => outTime >= b.outTime && outTime < b.outTime + CUT_TRANS_DURATION)
        if (activeCut && cachedCutIndex !== activeCut.index) {
          cachedCutIndex = activeCut.index
          cutSnapshotCanvas ??= document.createElement('canvas')
          cutSnapshotCanvas.width = canvas.width
          cutSnapshotCanvas.height = canvas.height
          const prevTime = clamp(activeCut.prevSourceEnd - 0.001, 0, Math.max(0, video.duration - 0.0001))
          if (Math.abs(video.currentTime - prevTime) > 0.00001 || video.readyState < 2) {
            await waitForVideo(video, 'seeked', signal, () => { video.currentTime = prevTime })
          }
          const snapCtx = cutSnapshotCanvas.getContext('2d')
          if (snapCtx) render(snapCtx, video, prevTime)
        }

        if (Math.abs(video.currentTime - time) > 0.00001 || video.readyState < 2) {
          await waitForVideo(video, 'seeked', signal, () => { video.currentTime = time })
        }
        render(ctx, video, time)

        if (activeCut && cutSnapshotCanvas && extra?.cutTransition) {
          applyCutTransitionComposite(
            ctx,
            cutSnapshotCanvas,
            extra.cutTransition,
            (outTime - activeCut.outTime) / CUT_TRANS_DURATION,
            canvas.width,
            canvas.height,
          )
        }

        // 快进区间动态模糊：指数帧间残影混合，固定窗口边缘 100% 锐利而快速滚动内容自动带出丝滑运动模糊
        const spd = playbackSpeedAt(time, speedClips)
        if (spd.speed > 1.35 && spd.motionBlur) {
          trailCanvas ??= document.createElement('canvas')
          if (trailCanvas.width !== canvas.width || trailCanvas.height !== canvas.height) {
            trailCanvas.width = canvas.width
            trailCanvas.height = canvas.height
            trailReady = false
          }
          const trailCtx = trailCanvas.getContext('2d')
          if (trailCtx) {
            if (trailReady) {
              const ghostAlpha = clamp((spd.speed - 1.2) * 0.12, 0.15, 0.42)
              ctx.save()
              ctx.globalAlpha = ghostAlpha
              ctx.drawImage(trailCanvas, 0, 0)
              ctx.restore()
            }
            trailCtx.clearRect(0, 0, canvas.width, canvas.height)
            trailCtx.drawImage(canvas, 0, 0)
            trailReady = true
          }
        } else {
          trailReady = false
        }
      }

      const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      // 直接传原始字节：以前先转成 Base64 文本，那一步比渲染一帧慢好几倍
      await pushExportFrame(exportId, frame, new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength))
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
