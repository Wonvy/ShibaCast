// 应用内提示条：代替系统的 alert 弹窗。由 ToastHost.vue 显示在窗口底部。
import { ref } from 'vue'

export type ToastKind = 'error' | 'info' | 'success'
export interface Toast { id: number; kind: ToastKind; text: string }

export const toasts = ref<Toast[]>([])
let nextId = 1

export function dismissToast(id: number): void {
  toasts.value = toasts.value.filter(toast => toast.id !== id)
}

/** 显示一条提示。报错会多停留一会儿，方便看完；也可以点 × 关掉。 */
export function showToast(text: string, kind: ToastKind = 'error'): void {
  const id = nextId++
  // 同时最多显示 3 条，新的把最旧的顶掉
  toasts.value = [...toasts.value.slice(-2), { id, kind, text }]
  const duration = kind === 'error' ? Math.min(15000, 6000 + text.length * 40) : 4000
  setTimeout(() => dismissToast(id), duration)
}
