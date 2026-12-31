// 录屏控制条摆在哪里：选区工具条和录制悬浮条共用这一套规则，目标是不挡住用户正在操作的界面。
// 坐标单位由调用方决定（物理像素或 CSS 像素），只要三者一致即可。

export interface Box { x: number; y: number; width: number; height: number }
export interface BarSize { width: number; height: number }
/** `work` 是去掉任务栏之后的可用区域，`bounds` 是整块屏幕。 */
export interface PlacementScreen { bounds: Box; work: Box }
/** `overlaps` 为 true 表示四周放不下，只能压在录制范围上：此时应该缩成小标签。 */
export interface BarPlacement { x: number; y: number; overlaps: boolean }

export type ResizeDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

const right = (box: Box) => box.x + box.width
const bottom = (box: Box) => box.y + box.height
const clampTo = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max))

export function intersects(a: Box, b: Box): boolean {
  return a.x < right(b) && right(a) > b.x && a.y < bottom(b) && bottom(a) > b.y
}

function overlapArea(a: Box, b: Box): number {
  return Math.max(0, Math.min(right(a), right(b)) - Math.max(a.x, b.x)) * Math.max(0, Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y))
}

/** 录制范围主要落在哪块屏幕上。 */
export function screenFor(capture: Box, screens: PlacementScreen[]): PlacementScreen | null {
  let best: PlacementScreen | null = null, bestArea = -1
  for (const screen of screens) {
    const area = overlapArea(capture, screen.bounds)
    if (area > bestArea) { best = screen; bestArea = area }
  }
  return best
}

export function clampBar(position: { x: number; y: number }, bar: BarSize, area: Box, margin: number): { x: number; y: number } {
  return {
    x: Math.round(clampTo(position.x, area.x + margin, right(area) - margin - bar.width)),
    y: Math.round(clampTo(position.y, area.y + margin, bottom(area) - margin - bar.height)),
  }
}

/**
 * 依次尝试：录制范围的上、下、右、左 → 没有被录制的另一块屏幕 → 屏幕底边（任务栏上方）。
 * 不用屏幕顶边兜底：最大化窗口的标签页、菜单和关闭按钮都在那里。
 */
export function placeBar(capture: Box, bar: BarSize, screens: PlacementScreen[], options: { gap?: number; margin?: number; otherScreens?: boolean } = {}): BarPlacement {
  const gap = options.gap ?? 12, margin = options.margin ?? 8
  const home = screenFor(capture, screens)
  if (!home) return { x: Math.round(capture.x), y: Math.round(capture.y), overlaps: true }
  const work = home.work
  const centered = capture.x + (capture.width - bar.width) / 2
  const sideY = bottom(capture) - bar.height
  const candidates = [
    { x: centered, y: capture.y - gap - bar.height, fits: capture.y - gap - bar.height >= work.y + margin },
    { x: centered, y: bottom(capture) + gap, fits: bottom(capture) + gap + bar.height <= bottom(work) - margin },
    { x: right(capture) + gap, y: sideY, fits: right(capture) + gap + bar.width <= right(work) - margin },
    { x: capture.x - gap - bar.width, y: sideY, fits: capture.x - gap - bar.width >= work.x + margin },
  ]
  for (const candidate of candidates) {
    if (!candidate.fits) continue
    const position = clampBar(candidate, bar, work, margin)
    if (!intersects({ ...position, ...bar }, capture)) return { ...position, overlaps: false }
  }
  if (options.otherScreens) {
    const free = screens.find(screen => screen !== home && !intersects(screen.bounds, capture))
    if (free) return { ...dockBottom(bar, free.work, margin), overlaps: false }
  }
  const docked = dockBottom(bar, work, margin)
  return { ...docked, overlaps: intersects({ ...docked, ...bar }, capture) }
}

function dockBottom(bar: BarSize, area: Box, margin: number) {
  return clampBar({ x: area.x + (area.width - bar.width) / 2, y: bottom(area) - margin - bar.height }, bar, area, margin)
}

const EDGE_LENGTH = 40, OUTSIDE = 8, INSIDE = 3, CORNER_OUTSIDE = 9, CORNER_INSIDE = 7

/**
 * 选区边框上可以拖动的 8 个小手柄（坐标相对选区左上角）。只有它们接收鼠标，边框其余部分全部穿透，
 * 这样贴着选区的滚动条、窗口边缘和按钮仍然点得到。
 * 选区贴住屏幕边缘时，外侧已经没有空间，手柄移到内侧；正好落在屏幕角上的手柄不显示（那里通常是关闭按钮）。
 */
export function resizeHandles(selection: Box, screen: Box | null): Array<Box & { dir: ResizeDir }> {
  const { width, height } = selection
  const flush = {
    n: !!screen && selection.y - screen.y < OUTSIDE, s: !!screen && bottom(screen) - bottom(selection) < OUTSIDE,
    w: !!screen && selection.x - screen.x < OUTSIDE, e: !!screen && right(screen) - right(selection) < OUTSIDE,
  }
  const span = (isFlush: boolean, outside: number, inside: number) => isFlush ? { out: 0, size: outside } : { out: outside, size: outside + inside }
  const handles: Array<Box & { dir: ResizeDir }> = []
  const lengthX = Math.min(EDGE_LENGTH, width / 3), lengthY = Math.min(EDGE_LENGTH, height / 3)
  const n = span(flush.n, OUTSIDE, INSIDE), s = span(flush.s, OUTSIDE, INSIDE), w = span(flush.w, OUTSIDE, INSIDE), e = span(flush.e, OUTSIDE, INSIDE)
  handles.push({ dir: 'n', x: (width - lengthX) / 2, y: -n.out, width: lengthX, height: n.size })
  handles.push({ dir: 's', x: (width - lengthX) / 2, y: height + s.out - s.size, width: lengthX, height: s.size })
  handles.push({ dir: 'w', x: -w.out, y: (height - lengthY) / 2, width: w.size, height: lengthY })
  handles.push({ dir: 'e', x: width + e.out - e.size, y: (height - lengthY) / 2, width: e.size, height: lengthY })
  for (const dir of ['nw', 'ne', 'sw', 'se'] as const) {
    const top = dir[0] === 'n', left = dir[1] === 'w'
    const flushY = top ? flush.n : flush.s, flushX = left ? flush.w : flush.e
    if (flushY && flushX) continue
    const cy = span(flushY, CORNER_OUTSIDE, CORNER_INSIDE), cx = span(flushX, CORNER_OUTSIDE, CORNER_INSIDE)
    handles.push({ dir, x: left ? -cx.out : width + cx.out - cx.size, y: top ? -cy.out : height + cy.out - cy.size, width: cx.size, height: cy.size })
  }
  return handles
}
