// 主窗口底部状态栏里的消息：以前显示在窗口顶部的提示（正在分析、工程已生成、出错……）都记在这里。
// 状态栏平时只显示最新的一条；把它拖高之后可以看到之前的记录。
import { ref } from 'vue'

export type StatusKind = 'info' | 'success' | 'error' | 'progress'
export interface StatusAction { label: string; run: () => void }
export interface StatusEntry { id: number; kind: StatusKind; text: string; time: number; action?: StatusAction }

/** 最多保留这么多条记录。 */
const LIMIT = 50
/** 最新的在最前面。 */
export const statusEntries = ref<StatusEntry[]>([])
let nextId = 1

/** 在状态栏显示一条消息。`action` 是消息旁边的按钮（例如“打开编辑器”）。 */
export function setStatus(text: string, kind: StatusKind = 'info', action?: StatusAction): void {
  const latest = statusEntries.value[0]
  // “正在……”这类进行中的消息只是过渡：下一条消息来了就替换掉它，不留在记录里
  const rest = latest?.kind === 'progress' ? statusEntries.value.slice(1) : statusEntries.value
  // 连续两条一样的只留一条
  const kept = rest[0]?.text === text && rest[0]?.kind === kind ? rest.slice(1) : rest
  statusEntries.value = [{ id: nextId++, kind, text, time: Date.now(), action }, ...kept].slice(0, LIMIT)
}

export function clearStatus(): void { statusEntries.value = [] }
