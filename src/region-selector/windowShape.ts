// 把选区窗口裁剪成只剩“看得见的东西”（Windows），并把真实 DOM 交互热区实时同步给后端鼠标穿透控制器：
// 1. Windows 窗口裁剪：防止显卡透明合成偶尔失效时整屏发白盖住桌面。
// 2. 跨平台点击穿透精准命中：直接上报 .selection-toolbar、.app-dropdown-list、.move-icon 与选框边框的真实物理矩形，
//    彻底避免工具栏居中/缩放/文字变化后与后端命中区域错位导致“看得见点不到”。
import { setRegionSelectorShape } from '../shared/ipc'
import { isMac } from '../shared/platform'

type Box = { left: number; top: number; right: number; bottom: number }
export type ShapeRect = [number, number, number, number]

/** 边框向内、向外各留这么宽（CSS 像素）：盖住细线边框和它外面 8px 的拖拽感应区。 */
const RING = 10
/** 工具栏等元素四周多留的边距，给阴影和鼠标容差留一点位置。 */
const PAD = 6

function toPhysicalRects(boxes: Box[], scale: number, pad = PAD): ShapeRect[] {
  return boxes
    .map(({ left, top, right, bottom }): ShapeRect => {
      const x = Math.floor((left - pad) * scale)
      const y = Math.floor((top - pad) * scale)
      return [x, y, Math.ceil((right + pad) * scale) - x, Math.ceil((bottom + pad) * scale) - y]
    })
    .filter(([, , width, height]) => width > 0 && height > 0)
}

/**
 * 根据各元素的位置算出窗口应该保留的矩形（物理像素 [x, y, 宽, 高]）。
 * `selection` 是选区边框的位置，`boxes` 是其它要完整保留的元素。没有选区时返回空数组（不裁剪）。
 */
export function shapeRects(selection: Box | null, boxes: Box[], scale: number): ShapeRect[] {
  if (!selection) return []
  const rects: Box[] = []
  const outer = { left: selection.left - RING, top: selection.top - RING, right: selection.right + RING, bottom: selection.bottom + RING }
  const inner = { left: selection.left + RING, top: selection.top + RING, right: selection.right - RING, bottom: selection.bottom - RING }
  if (inner.right <= inner.left || inner.bottom <= inner.top) {
    // 选区太小，中间没有空洞：整块保留
    rects.push(outer)
  } else {
    rects.push(
      { left: outer.left, top: outer.top, right: outer.right, bottom: inner.top },
      { left: outer.left, top: inner.bottom, right: outer.right, bottom: outer.bottom },
      { left: outer.left, top: inner.top, right: inner.left, bottom: inner.bottom },
      { left: inner.right, top: inner.top, right: outer.right, bottom: inner.bottom },
    )
  }
  for (const box of boxes) rects.push({ left: box.left - PAD, top: box.top - PAD, right: box.right + PAD, bottom: box.bottom + PAD })
  return rects
    .map(({ left, top, right, bottom }): ShapeRect => {
      const x = Math.floor(left * scale), y = Math.floor(top * scale)
      return [x, y, Math.ceil(right * scale) - x, Math.ceil(bottom * scale) - y]
    })
    .filter(([, , width, height]) => width > 0 && height > 0)
}

/** 是否启用 Windows 窗口形状裁剪：默认只在非 macOS 上启用；本机设置 `region_selector_shaped` 为 0 可关掉，为 1 强制打开。 */
function shapeEnabled(): boolean {
  let stored: string | null = null
  try { stored = localStorage.getItem('region_selector_shaped') } catch { /* 读不到设置时按默认 */ }
  return stored === '1' || (stored !== '0' && !isMac)
}

/**
 * 持续把窗口形状与真实 DOM 交互热区同步给后端。`dragging` 返回 true 时（正在拖动或调整选区）恢复完整窗口，
 * 这样拖动过程中边框不会因为形状更新慢一拍而被裁掉。返回停止函数。
 */
export function startWindowShape(dragging: () => boolean): () => void {
  let frame = 0, last = ''
  const box = (selector: string): Box | null => {
    const element = document.querySelector(selector)
    if (!element) return null
    const { left, top, right, bottom, width, height } = element.getBoundingClientRect()
    return width > 0 && height > 0 ? { left, top, right, bottom } : null
  }
  const tick = () => {
    frame = requestAnimationFrame(tick)
    const scale = window.devicePixelRatio || 1
    const isDragging = dragging()
    const shaped = shapeEnabled()
    const selection = isDragging ? null : box('.selection-rect')
    const toolbarBoxes = ['.selection-toolbar', '.app-dropdown-list'].map(box).filter((item): item is Box => !!item)
    const allExtraBoxes = selection
      ? ['.move-icon', '.selection-toolbar', '.app-dropdown-list', '.magnifier'].map(box).filter((item): item is Box => !!item)
      : []

    const rects = shaped ? shapeRects(selection, allExtraBoxes, scale) : []
    // 只有存在可拖拽边框 (.selection-resize-border) 时才把四周选框边纳入鼠标点击热区；
    // 全屏模式下四周边缘完全穿透，避免挡住浏览器标签页或最大化窗口右上角关闭按钮。
    const hasInteractiveBorder = !isDragging && Boolean(document.querySelector('.selection-resize-border'))
    const interactiveExtra = ['.move-icon', '.selection-toolbar', '.app-dropdown-list'].map(box).filter((item): item is Box => !!item)
    const hitRects = isDragging
      ? []
      : hasInteractiveBorder && selection
        ? shapeRects(selection, interactiveExtra, scale)
        : toPhysicalRects(interactiveExtra, scale, PAD)
    const toolbarRects = isDragging ? [] : toPhysicalRects(toolbarBoxes, scale, PAD)

    const key = JSON.stringify([shaped, rects, toolbarRects, hitRects])
    if (key === last) return
    last = key
    void setRegionSelectorShape(rects, toolbarRects, hitRects, shaped).catch(() => { last = '' })
  }
  tick()
  return () => { cancelAnimationFrame(frame); void setRegionSelectorShape([], [], [], false).catch(() => {}) }
}
