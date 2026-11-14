/** Drive composition from the frame actually presented, rather than the audio/
 * playback clock, which can run ahead of the decoded video during playback. */
export function bindVideoFrameClock(video: HTMLVideoElement, onFrame: (mediaTime: number) => void, fps: number): () => void {
  let disposed = false, id = 0
  const native = typeof video.requestVideoFrameCallback === 'function'
  const schedule = () => {
    if (disposed) return
    if (native) id = video.requestVideoFrameCallback((_now, metadata) => {
      if (disposed) return
      if (!video.seeking) onFrame(metadata.mediaTime)
      schedule()
    })
    else id = requestAnimationFrame(() => {
      if (disposed) return
      if (!video.paused && !video.seeking && video.readyState >= 2) onFrame(sourceFrameTime(video.currentTime, fps))
      schedule()
    })
  }
  schedule()
  return () => { disposed = true; if (native) video.cancelVideoFrameCallback(id); else cancelAnimationFrame(id) }
}

export function sourceFrameTime(time: number, fps: number): number {
  return Math.floor(Math.max(0, time) * Math.max(1, fps) + 1e-6) / Math.max(1, fps)
}
