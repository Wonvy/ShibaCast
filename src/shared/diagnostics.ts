// 诊断：把界面里的报错写进后端日志文件，并收集导出诊断信息时需要的界面状态。
import { invoke } from '@tauri-apps/api/core'

type Level = 'error' | 'warn' | 'info'

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}${value.stack ? `\n${value.stack}` : ''}`
  if (typeof value === 'string') return value
  try { return JSON.stringify(value) } catch { return String(value) }
}

/** 写一条界面日志。后端不可用（例如在浏览器里预览）时静默忽略。 */
export function logToFile(level: Level, message: string): void {
  invoke('log_frontend', { level, message }).catch(() => {})
}

/** 在窗口启动时调用一次：之后这个窗口里未处理的报错都会进入日志文件。 */
export function installErrorLogging(): void {
  window.addEventListener('error', event => {
    logToFile('error', `${describe(event.error ?? event.message)} @ ${event.filename}:${event.lineno}:${event.colno}`)
  })
  window.addEventListener('unhandledrejection', event => {
    logToFile('error', `未处理的 Promise 错误: ${describe(event.reason)}`)
  })
  logToFile('info', `窗口已加载: ${location.pathname} · ${environmentSummary()}`)
  disableBrowserContextMenu()
}

/**
 * 不显示网页内核自带的右键菜单（返回、刷新、另存为、打印……）：这些对桌面软件没有意义，点“刷新”还会丢掉界面状态。
 * 各窗口自己的右键菜单不受影响；可以输入文字的地方保留系统菜单，方便复制和粘贴。
 */
export function disableBrowserContextMenu(): void {
  window.addEventListener('contextmenu', event => {
    const target = event.target as HTMLElement | null
    const editable = target?.closest?.('input, textarea, [contenteditable="true"], [contenteditable=""]') as HTMLInputElement | null
    const textField = !!editable && (editable.tagName !== 'INPUT' || ['text', 'search', 'url', 'email', 'password', 'number', 'tel', ''].includes(editable.type || ''))
    if (!textField) event.preventDefault()
  })
}

/** 当前窗口的显示环境，一行文字。 */
export function environmentSummary(): string {
  const scheme = typeof matchMedia === 'undefined' ? '?' : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  return [
    `视口 ${window.innerWidth}x${window.innerHeight}`,
    `缩放 ${window.devicePixelRatio}`,
    `屏幕 ${screen.width}x${screen.height}`,
    `系统外观 ${scheme}`,
    `语言 ${navigator.language}`,
  ].join(' · ')
}

/** 导出诊断信息时附带的界面状态。 */
export function collectFrontendInfo(extra: Record<string, string> = {}): string {
  const lines: Record<string, string> = {
    浏览器内核: navigator.userAgent,
    显示环境: environmentSummary(),
    主题属性: document.documentElement.dataset.theme || '(未设置)',
    ...extra,
  }
  return Object.entries(lines).map(([key, value]) => `${key}: ${value}`).join('\n')
}
