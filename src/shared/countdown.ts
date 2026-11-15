// 开始录制前的倒计时：主窗口和区域选择器的工具栏共用。
import { ref } from 'vue'
import { countdownWindowHide, countdownWindowShow } from './ipc'

/** 可选的倒计时秒数；0 表示不倒计时。 */
export const COUNTDOWN_CHOICES = [0, 3, 5, 10]

/** 用户设置的倒计时秒数（各窗口共用同一个本机设置），默认 3 秒。 */
export function storedCountdownSeconds(): number {
  const stored = Number(localStorage.getItem('recording_countdown') ?? 3)
  return COUNTDOWN_CHOICES.includes(stored) ? stored : 3
}

export function useCountdown() {
  /** 剩余秒数，0 表示没有在倒数。 */
  const remaining = ref(0)
  let stop: ((completed: boolean) => void) | null = null
  /** 倒数完返回 true，中途被取消返回 false。seconds 为 0 时立即返回 true。 */
  const run = (seconds: number) => new Promise<boolean>(resolve => {
    if (seconds <= 0) { resolve(true); return }
    stop?.(false)
    remaining.value = seconds
    // 屏幕中央的浮层：主窗口隐藏（比如用快捷键开始录制）时也能看到倒数。浮层出不来不影响倒数本身。
    const overlay = (value: number) => { void countdownWindowShow(value).catch(() => {}) }
    overlay(seconds)
    const timer = setInterval(() => { if (remaining.value <= 1) stop?.(true); else { remaining.value -= 1; overlay(remaining.value) } }, 1000)
    stop = completed => {
      clearInterval(timer); remaining.value = 0; stop = null
      // 先把浮层收起来再开始录制，并留一点时间让它从屏幕上消失，避免被录进第一帧。
      void countdownWindowHide().catch(() => {}).then(() => setTimeout(() => resolve(completed), completed ? 120 : 0))
    }
  })
  /** 正在倒数时取消并返回 true；没有在倒数时返回 false。 */
  const cancel = () => { if (!stop) return false; stop(false); return true }
  return { remaining, run, cancel }
}
