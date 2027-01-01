// 桌面“鼠标窗口”的外观。设置页、悬浮窗和预览共用这份列表。
export type MouseStyle = 'dark' | 'light' | 'obsidian' | 'ceramic' | 'gaming' | 'retro' | 'candy' | 'neon'

/** 立体鼠标的配色；dark / light 是原来的线条图标，没有配色 */
export interface MousePaint {
  body: [string, string]; side: string; edge: string; seam: string
  /** 左右键的颜色；没有时和机身一样 */
  buttons?: [string, string]
  wheel: string
  /** 按下时左键、右键、中键亮起的颜色 */
  left: string; right: string; middle: string
  /** 机身周围的灯光 */
  glow?: string
  /** 只画发光的轮廓 */
  wire?: boolean
}
export interface MouseStyleInfo { id: MouseStyle; labelKey: string; light: boolean; paint?: MousePaint }

export const MOUSE_STYLES: MouseStyleInfo[] = [
  { id: 'dark', labelKey: 'keys.dark', light: false },
  { id: 'light', labelKey: 'keys.light', light: true },
  { id: 'obsidian', labelKey: 'keys.mouseObsidian', light: false, paint: { body: ['#565a66', '#24262d'], side: '#0c0d10', edge: '#8b909e', seam: '#0c0d10', wheel: '#f29a38', left: '#4a9eff', right: '#ff8a3d', middle: '#a855f7' } },
  { id: 'ceramic', labelKey: 'keys.mouseCeramic', light: true, paint: { body: ['#ffffff', '#d3d8e0'], side: '#9aa3b0', edge: '#ffffff', seam: '#a8b0bc', wheel: '#4b5563', left: '#3b82f6', right: '#f97316', middle: '#a855f7' } },
  { id: 'gaming', labelKey: 'keys.mouseGaming', light: false, paint: { body: ['#30323b', '#101116'], side: '#050507', edge: '#50535f', seam: '#00e5ff', wheel: '#ff2d8c', left: '#00e5ff', right: '#ff2d8c', middle: '#ffe14d', glow: '#7c4dff' } },
  { id: 'retro', labelKey: 'keys.mouseRetro', light: true, paint: { body: ['#efe7d5', '#cfc3aa'], side: '#8f8268', edge: '#fffaf0', seam: '#8f8268', buttons: ['#faf5e9', '#ddd2bb'], wheel: '#6d6450', left: '#e2653c', right: '#3f8f86', middle: '#d9a520' } },
  { id: 'candy', labelKey: 'keys.mouseCandy', light: true, paint: { body: ['#ffc6d6', '#ff8fb0'], side: '#c04a69', edge: '#ffffff', seam: '#d9607f', buttons: ['#ffe3eb', '#ffb3c7'], wheel: '#ffffff', left: '#55b9f7', right: '#ffc83d', middle: '#62d68b' } },
  { id: 'neon', labelKey: 'keys.mouseNeon', light: false, paint: { body: ['#0e1526', '#080c17'], side: '#0b3d36', edge: '#35f0d0', seam: '#35f0d0', wheel: '#35f0d0', left: '#35f0d0', right: '#ff4fd8', middle: '#ffe14d', glow: '#35f0d0', wire: true } },
]

const KEY = 'mouseDisplayStyle'
export const isMouseStyle = (value: unknown): value is MouseStyle => MOUSE_STYLES.some(style => style.id === value)
export const mouseStyleInfo = (id: MouseStyle): MouseStyleInfo => MOUSE_STYLES.find(style => style.id === id) ?? MOUSE_STYLES[0]
export function loadMouseStyle(): MouseStyle {
  const saved = localStorage.getItem(KEY)
  return isMouseStyle(saved) ? saved : 'dark'
}
export function saveMouseStyle(style: MouseStyle): void { localStorage.setItem(KEY, style) }
