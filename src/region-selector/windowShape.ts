// Windows 上把选区窗口裁剪成只剩“看得见的东西”：选区边框一圈、移动图标、工具栏、下拉列表、放大镜。
//
// 选区窗口是一块铺满桌面的透明窗口，透明靠显卡合成。显卡合成偶尔失效（驱动重置、远程连接、切换显示模式）时，
// 整块窗口会变成不透明的白色，把整个桌面盖住。裁剪之后，窗口只占这些小块地方：
// 即使透明失效，发白的也只是边框一圈和工具栏周围，桌面其余部分照常可见、可点。
import { setRegionSelectorShape } from '../shared/ipc'
import { isMac } from '../shared/platform'

type Box = { left: number; top: number; right: number; bottom: number }
export type ShapeRect = [number, number, number, number]

/** 边框向内、向外各留这么宽（CSS 像素）：盖住虚线边框和它外面 8px 的拖拽感应区。 */
const RING = 10
/** 工具栏等元素四周多留的边距，给阴影留一点位置。 */
const PAD = 6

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

/** 是否启用：默认只在非 macOS 上启用；本机设置 `region_selector_shaped` 为 0 可以关掉，为 1 强制打开。 */
function enabled(): boolean {
  let stored: string | null = null
  try { stored = localStorage.getItem('region_selector_shaped') } catch { /* 读不到设置时按默认 */ }
  return stored === '1' || (stored !== '0' && !isMac)
}

/**
 * 持续把窗口形状同步给后端。`dragging` 返回 true 时（正在拖动或调整选区）恢复完整窗口，
 * 这样拖动过程中边框不会因为形状更新慢一拍而被裁掉。返回停止函数。
 */
export function startWindowShape(dragging: () => boolean): () => void {
  if (!enabled()) return () => {}
  let frame = 0, last = ''
  const box = (selector: string): Box | null => {
    const element = document.querySelector(selector)
    if (!element) return null
    const { left, top, right, bottom, width, height } = element.getBoundingClientRect()
    return width > 0 && height > 0 ? { left, top, right, bottom } : null
  }
  const tick = () => {
    frame = requestAnimationFrame(tick)
    const selection = dragging() ? null : box('.selection-rect')
    const others = selection ? ['.move-icon', '.selection-toolbar', '.app-dropdown-list', '.magnifier'].map(box).filter((item): item is Box => !!item) : []
    const rects = shapeRects(selection, others, window.devicePixelRatio || 1)
    const key = JSON.stringify(rects)
    if (key === last) return
    last = key
    // 失败时下次变化再试；后端出错会自己恢复成完整窗口
    void setRegionSelectorShape(rects).catch(() => { last = '' })
  }
  tick()
  return () => { cancelAnimationFrame(frame); void setRegionSelectorShape([]).catch(() => {}) }
}
