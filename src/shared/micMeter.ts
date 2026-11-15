// 麦克风测试：录制前看一眼电平，确认麦克风真的有声音，避免录完才发现没录到讲解。
import { ref } from 'vue'

/** 测试最多持续这么久，之后自动停止，免得麦克风一直开着。 */
const MAX_TEST_MS = 20_000

export type MicMeterError = '' | 'denied' | 'missing' | 'failed'

/** 把一段波形的音量换算成 0–1 的电平：-60 dB 以下算 0，0 dB 算 1。 */
export function levelFromSamples(samples: Float32Array): number {
  if (!samples.length) return 0
  let sum = 0
  for (const sample of samples) sum += sample * sample
  const rms = Math.sqrt(sum / samples.length)
  if (rms <= 0) return 0
  return Math.min(1, Math.max(0, (20 * Math.log10(rms) + 60) / 60))
}

export function useMicMeter() {
  const active = ref(false)
  /** 当前电平，0–1。 */
  const level = ref(0)
  const error = ref<MicMeterError>('')
  let stream: MediaStream | null = null
  let context: AudioContext | null = null
  let frame = 0
  let timeout: ReturnType<typeof setTimeout> | null = null

  const stop = () => {
    if (frame) cancelAnimationFrame(frame)
    if (timeout) clearTimeout(timeout)
    frame = 0; timeout = null
    stream?.getTracks().forEach(track => track.stop())
    stream = null
    void context?.close().catch(() => {})
    context = null
    active.value = false
    level.value = 0
  }

  const start = async () => {
    stop()
    error.value = ''
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('getUserMedia unavailable', 'NotSupportedError')
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      context = new AudioContext()
      const analyser = context.createAnalyser()
      analyser.fftSize = 1024
      context.createMediaStreamSource(stream).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      active.value = true
      const tick = () => {
        analyser.getFloatTimeDomainData(samples)
        // 上升立即跟上，下降慢一点，条不会抖得看不清
        level.value = Math.max(levelFromSamples(samples), level.value * 0.85)
        frame = requestAnimationFrame(tick)
      }
      tick()
      timeout = setTimeout(stop, MAX_TEST_MS)
    } catch (cause) {
      stop()
      const name = (cause as DOMException)?.name || ''
      error.value = name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'failed'
    }
  }

  return { active, level, error, start, stop }
}
