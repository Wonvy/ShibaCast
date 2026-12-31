// 图层片段的绘制：文字（花字）、形状和标注、钢笔路径、图片。
// 预览、导出和媒体栏里的样式示例都用这里的同一套画法。
import { clamp } from './model'
import type { AnnotationClip, PathNode, Point } from './model'

/** 画一帧时的环境。 */
export interface LayerEnv {
  /** 画面的像素尺寸 */
  width: number; height: number
  /** 当前镜头的放大倍数：跟着录屏内容走的片段（space 为 source）会一起放大 */
  zoom: number
  /** 当前时间（秒），用来算入场和出场动画 */
  time: number
  /** 把录屏里的位置（0–1）换算成画面上的像素位置 */
  display: (point: Point) => Point
  /** 已经加载好的图片素材，键是素材 id */
  images?: Map<string, CanvasImageSource>
}
/** 片段在画面上占的范围：中心、宽高（像素）和旋转角度（度）。用来摆放选中时的变换框。 */
export interface LayerBounds { cx: number; cy: number; width: number; height: number; rotation: number }

const FONT_FAMILIES: Record<string, string> = {
  sans: '"Segoe UI", -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
  serif: 'Georgia, "Songti SC", "SimSun", serif',
  mono: 'ui-monospace, Menlo, Consolas, monospace',
  rounded: '"Arial Rounded MT Bold", "Yuanti SC", "Segoe UI", "Microsoft YaHei", sans-serif',
}

const easeOut = (p: number) => 1 - (1 - p) ** 3
/** 带一点回弹的缓出，用在“弹出”动画上 */
const easeOutBack = (p: number) => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2

/** 入场 / 出场动画在某一时刻的效果：不透明度、缩放、竖直偏移（相对 1920 宽画面的像素）、以及“已经显示出多少”（打字机和描绘用）。 */
export function clipAnimationState(clip: AnnotationClip, time: number): { alpha: number; scale: number; offsetY: number; reveal: number } {
  const animation = clip.animation, length = Math.max(0, clip.end - clip.start)
  const duration = clamp(animation?.duration ?? 0.4, 0, length / 2)
  const state = { alpha: 1, scale: 1, offsetY: 0, reveal: 1 }
  if (!animation || duration <= 0) return state
  const enter = clamp((time - clip.start) / duration), leave = clamp((clip.end - time) / duration)
  if (animation.in === 'fade') state.alpha *= enter
  else if (animation.in === 'pop') { state.scale *= 0.6 + 0.4 * easeOutBack(enter); state.alpha *= Math.min(1, enter * 2) }
  else if (animation.in === 'slide') { state.offsetY += (1 - easeOut(enter)) * 48; state.alpha *= enter }
  else if (animation.in === 'typewriter' || animation.in === 'draw') state.reveal = enter
  if (animation.out === 'fade') state.alpha *= leave
  else if (animation.out === 'pop') { state.scale *= 0.6 + 0.4 * leave; state.alpha *= leave }
  else if (animation.out === 'slide') { state.offsetY -= (1 - easeOut(leave)) * 48; state.alpha *= leave }
  return state
}

const withAlpha = (hex: string, alpha: number) => {
  const value = Number.parseInt(hex.slice(1), 16)
  return `rgba(${value >> 16 & 255},${value >> 8 & 255},${value & 255},${clamp(alpha)})`
}

/** 文字片段用的字体（CSS 的 font 写法），预览里直接编辑文字时也用它，字形和画出来的一致。 */
export function textFont(clip: AnnotationClip, size: number): string {
  const style = clip.style
  return `${style?.italic ? 'italic ' : ''}${style?.weight ?? 600} ${size}px ${FONT_FAMILIES[style?.font ?? 'sans']}`
}

/** 钢笔路径的锚点换算成像素（相对片段中心）。 */
function pathPoints(clip: AnnotationClip, env: LayerEnv, k: number) {
  const s = (clip.scale ?? 1) * k
  const px = (value: number | undefined, fallback: number) => (value ?? fallback) * env.width * s
  const py = (value: number | undefined, fallback: number) => (value ?? fallback) * env.height * s
  return (clip.nodes ?? []).map((node: PathNode) => ({
    x: px(node.x, 0), y: py(node.y, 0), inX: px(node.inX, node.x), inY: py(node.inY, node.y), outX: px(node.outX, node.x), outY: py(node.outY, node.y),
  }))
}

/** 路径的大致长度（像素）：把每段曲线切成小段累加，够“描绘”动画用。 */
function pathLength(points: ReturnType<typeof pathPoints>, closed: boolean): number {
  let length = 0
  const segments = closed && points.length > 2 ? points.length : points.length - 1
  for (let i = 0; i < segments; i++) {
    const a = points[i], b = points[(i + 1) % points.length]
    let previous = { x: a.x, y: a.y }
    for (let step = 1; step <= 12; step++) {
      const t = step / 12, u = 1 - t
      const x = u ** 3 * a.x + 3 * u * u * t * a.outX + 3 * u * t * t * b.inX + t ** 3 * b.x
      const y = u ** 3 * a.y + 3 * u * u * t * a.outY + 3 * u * t * t * b.inY + t ** 3 * b.y
      length += Math.hypot(x - previous.x, y - previous.y); previous = { x, y }
    }
  }
  return length
}

let popupCardSnapshotCanvas: HTMLCanvasElement | null = null

/**
 * 把一块区域模糊或打上马赛克：先缩小再放大画回去。不依赖浏览器的滤镜功能，各系统的网页内核都能用。
 * 没有画布环境时（比如单元测试）什么都不做。
 */
function pixelate(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, mosaic: boolean, strength: number) {
  if (typeof document === 'undefined' || !ctx.canvas || w < 2 || h < 2) return
  const left = Math.max(0, Math.floor(x)), top = Math.max(0, Math.floor(y))
  const right = Math.min(ctx.canvas.width, Math.ceil(x + w)), bottom = Math.min(ctx.canvas.height, Math.ceil(y + h))
  if (right - left < 2 || bottom - top < 2) return
  const block = Math.max(2, strength)
  const small = document.createElement('canvas')
  small.width = Math.max(1, Math.round((right - left) / block)); small.height = Math.max(1, Math.round((bottom - top) / block))
  const smallCtx = small.getContext('2d')
  if (!smallCtx) return
  smallCtx.imageSmoothingEnabled = true
  smallCtx.drawImage(ctx.canvas, left, top, right - left, bottom - top, 0, 0, small.width, small.height)
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1
  ctx.imageSmoothingEnabled = !mosaic
  ctx.drawImage(small, 0, 0, small.width, small.height, left, top, right - left, bottom - top)
  ctx.restore()
}

/**
 * 画一个图层片段，返回它在画面上占的范围。`measureOnly` 为 true 时只计算范围不画。
 * 画不出来的（没有锚点的路径等）返回 null。
 */
export function drawLayerClip(ctx: CanvasRenderingContext2D, clip: AnnotationClip, env: LayerEnv, measureOnly = false): LayerBounds | null {
  const kind = clip.kind ?? 'text', unit = env.width / 1920
  const screen = clip.space === 'screen', k = screen ? 1 : env.zoom
  const center = screen ? { x: clip.x * env.width, y: clip.y * env.height } : env.display(clip)
  const state = clipAnimationState(clip, env.time)
  const alpha = clamp(clip.opacity ?? 1) * state.alpha
  const rotation = clip.rotation ?? 0
  const cy = center.y + state.offsetY * unit

  // ---------- 文字 ----------
  if (kind === 'text') {
    const style = clip.style, size = clip.fontSize * unit
    ctx.save(); ctx.font = textFont(clip, size); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    const lines = clip.text.split('\n'), lineHeight = size * 1.3
    const textWidth = Math.max(1, ...lines.map(line => ctx.measureText(line).width))
    const padding = style?.background ? (style.backgroundPadding ?? 14) * unit : 0
    const stroke = (style?.strokeWidth ?? 0) * unit
    const bounds = { cx: center.x, cy, width: textWidth + padding * 2 + stroke, height: lines.length * lineHeight + padding * 2 + stroke, rotation }
    if (measureOnly || alpha <= 0) { ctx.restore(); return bounds }
    ctx.globalAlpha *= alpha
    ctx.translate(center.x, cy); ctx.rotate(rotation * Math.PI / 180); ctx.scale(state.scale, state.scale)
    if (style?.background) {
      ctx.beginPath(); ctx.roundRect(-bounds.width / 2, -bounds.height / 2, bounds.width, bounds.height, Math.min(bounds.height / 2, (style.backgroundRadius ?? 10) * unit))
      ctx.fillStyle = withAlpha(style.background, style.backgroundOpacity ?? 1); ctx.fill()
    }
    // 打字机：按进度只显示前面的字
    const total = lines.reduce((sum, line) => sum + line.length, 0)
    let remaining = state.reveal >= 1 ? Infinity : Math.floor(total * state.reveal)
    let fill: string | CanvasGradient = clip.color
    if (style?.gradientTo && typeof ctx.createLinearGradient === 'function') {
      const gradient = ctx.createLinearGradient(0, -bounds.height / 2, 0, bounds.height / 2)
      gradient.addColorStop(0, clip.color); gradient.addColorStop(1, style.gradientTo); fill = gradient
    }
    lines.forEach((line, index) => {
      const shown = remaining === Infinity ? line : line.slice(0, Math.max(0, remaining))
      remaining -= line.length
      if (!shown) return
      const y = (index - (lines.length - 1) / 2) * lineHeight
      // 打字机显示一部分时仍按整行的位置左对齐排，字不会左右跳
      const x = shown === line ? 0 : -ctx.measureText(line).width / 2 + ctx.measureText(shown).width / 2
      ctx.save()
      // 没有任何样式的文字保留原来的黑色柔和投影，保证在浅色画面上也看得清
      const shadowColor = style ? style.shadowColor : '#000000'
      if (shadowColor) { ctx.shadowColor = shadowColor; ctx.shadowBlur = (style?.shadowBlur ?? 5) * unit; ctx.shadowOffsetY = (style?.shadowOffset ?? 0) * unit }
      if (stroke > 0 && style?.strokeColor) {
        ctx.lineJoin = 'round'; ctx.lineWidth = stroke * 2; ctx.strokeStyle = style.strokeColor; ctx.strokeText(shown, x, y)
        // 描边已经带了投影，字本身不再重复投影
        ctx.shadowColor = 'transparent'
      }
      ctx.fillStyle = fill; ctx.fillText(shown, x, y)
      ctx.restore()
    })
    ctx.restore()
    return bounds
  }

  // ---------- 钢笔路径 ----------
  if (kind === 'path') {
    const points = pathPoints(clip, env, k)
    if (points.length < 2) return null
    const xs = points.flatMap(p => [p.x, p.inX, p.outX]), ys = points.flatMap(p => [p.y, p.inY, p.outY])
    const strokeWidth = (clip.strokeWidth ?? 6) * unit
    const bounds = { cx: center.x + (Math.min(...xs) + Math.max(...xs)) / 2, cy: cy + (Math.min(...ys) + Math.max(...ys)) / 2,
      width: Math.max(...xs) - Math.min(...xs) + strokeWidth, height: Math.max(...ys) - Math.min(...ys) + strokeWidth, rotation }
    if (measureOnly || alpha <= 0) return bounds
    ctx.save(); ctx.globalAlpha *= alpha
    ctx.translate(center.x, cy); ctx.rotate(rotation * Math.PI / 180); ctx.scale(state.scale, state.scale)
    ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y)
    const closed = !!clip.closed && points.length > 2
    for (let i = 1; i <= (closed ? points.length : points.length - 1); i++) {
      const a = points[i - 1], b = points[i % points.length]
      ctx.bezierCurveTo(a.outX, a.outY, b.inX, b.inY, b.x, b.y)
    }
    if (closed) ctx.closePath()
    if (closed && clip.fill) { ctx.fillStyle = withAlpha(clip.fill, clip.fillOpacity ?? 1); ctx.fill() }
    if (clip.stroke !== '' && strokeWidth > 0) {
      ctx.strokeStyle = clip.stroke || clip.color; ctx.lineWidth = strokeWidth; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
      // 描绘动画：用虚线把还没画到的部分藏起来
      if (state.reveal < 1 && typeof ctx.setLineDash === 'function') { const length = pathLength(points, closed); ctx.setLineDash([length * state.reveal, length]) }
      ctx.stroke()
    }
    ctx.restore()
    return bounds
  }

  // ---------- 形状、标注和图片：都有宽高 ----------
  const rawWidth = (clip.width ?? 0.2) * env.width * k, rawHeight = (clip.height ?? 0.12) * env.height * k
  const width = Math.abs(rawWidth), height = Math.abs(rawHeight)
  const shape = clip.shape ?? 'rect'
  const line = kind === 'shape' && (shape === 'line' || shape === 'arrow')
  const flat = kind === 'shape' && (shape === 'spotlight' || shape === 'card' || shape === 'blur' || shape === 'mosaic')
  const strokeWidth = (clip.strokeWidth ?? 4) * unit
  const bounds = { cx: center.x, cy, width: Math.max(width, line ? strokeWidth * 4 : 1), height: Math.max(height, line ? strokeWidth * 4 : 1), rotation: flat ? 0 : rotation }
  if (measureOnly || alpha <= 0) return bounds
  const radius = Math.min(width, height) / 2 * clamp((clip.radius ?? 0) / 100)
  const left = center.x - width / 2, top = cy - height / 2

  if (kind === 'shape' && shape === 'card') {
    const mag = 1 + ((clip.zoom ?? 1.28) - 1) * state.alpha
    const cardW = width * mag
    const cardH = height * mag
    const cardRadius = Math.max(8 * unit, Math.min(cardW, cardH) / 2 * clamp((clip.radius ?? 26) / 100))
    const cardLeft = clamp(center.x - cardW / 2, 12 * unit, Math.max(12 * unit, env.width - cardW - 12 * unit))
    const cardTop = clamp(cy - cardH / 2, 12 * unit, Math.max(12 * unit, env.height - cardH - 12 * unit))

    if (typeof document !== 'undefined' && ctx.canvas && ctx.canvas.width > 2 && ctx.canvas.height > 2) {
      const cw = ctx.canvas.width, ch = ctx.canvas.height
      if (!popupCardSnapshotCanvas) popupCardSnapshotCanvas = document.createElement('canvas')
      if (popupCardSnapshotCanvas.width !== cw || popupCardSnapshotCanvas.height !== ch) {
        popupCardSnapshotCanvas.width = cw
        popupCardSnapshotCanvas.height = ch
      }
      const snapCtx = popupCardSnapshotCanvas.getContext('2d')
      if (snapCtx) {
        snapCtx.clearRect(0, 0, cw, ch)
        snapCtx.drawImage(ctx.canvas, 0, 0)

        // 1. 全画面背景高斯虚化（毛玻璃景深）+ 柔和雾面遮罩
        const blurPx = clamp(clip.blur ?? 18, 2, 60) * unit * alpha
        if (blurPx >= 0.6 && 'filter' in ctx) {
          const pad = Math.ceil(blurPx * 2)
          ctx.save()
          ctx.setTransform(1, 0, 0, 1, 0, 0)
          ctx.filter = `blur(${blurPx.toFixed(1)}px)`
          ctx.drawImage(popupCardSnapshotCanvas, -pad, -pad, cw + pad * 2, ch + pad * 2)
          ctx.restore()
        } else {
          pixelate(ctx, 0, 0, cw, ch, false, Math.max(3, blurPx * 0.8))
        }

        ctx.save()
        ctx.fillStyle = withAlpha(clip.fill || '#e2e8f0', (clip.fillOpacity ?? 0.14) * alpha)
        ctx.fillRect(0, 0, env.width, env.height)

        // 2. 悬浮立体投影 + 清晰抠出原画面选区放大浮起
        ctx.shadowColor = `rgba(15, 23, 42, ${(0.32 * alpha).toFixed(3)})`
        ctx.shadowBlur = 46 * unit
        ctx.shadowOffsetY = 16 * unit
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.roundRect(cardLeft, cardTop, cardW, cardH, cardRadius)
        ctx.fill()
        ctx.restore()

        const sx = clamp(left, 0, cw - 2)
        const sy = clamp(top, 0, ch - 2)
        const sw = clamp(width, 2, cw - sx)
        const sh = clamp(height, 2, ch - sy)

        ctx.save()
        ctx.beginPath()
        ctx.roundRect(cardLeft, cardTop, cardW, cardH, cardRadius)
        ctx.clip()
        ctx.drawImage(popupCardSnapshotCanvas, sx, sy, sw, sh, cardLeft, cardTop, cardW, cardH)
        ctx.restore()

        ctx.save()
        ctx.beginPath()
        ctx.roundRect(cardLeft, cardTop, cardW, cardH, cardRadius)
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.88 * alpha).toFixed(3)})`
        ctx.lineWidth = Math.max(1, 1.8 * unit)
        ctx.stroke()
        ctx.restore()
        return bounds
      }
    }

    // 无 DOM 单元测试桩回退路径
    ctx.save()
    ctx.globalAlpha *= alpha
    ctx.beginPath()
    ctx.roundRect(cardLeft, cardTop, cardW, cardH, cardRadius)
    ctx.fillStyle = withAlpha(clip.fill || '#ffffff', clip.fillOpacity ?? 0.2)
    ctx.fill()
    ctx.strokeStyle = clip.stroke || '#ffffff'
    ctx.lineWidth = Math.max(1, 2 * unit)
    ctx.stroke()
    ctx.restore()
    return bounds
  }

  if (kind === 'shape' && (shape === 'blur' || shape === 'mosaic')) {
    // 强度：相对 1920 宽画面的像素块大小
    pixelate(ctx, left, top, width, height, shape === 'mosaic', Math.max(2, (clip.strokeWidth ?? 14) * unit * (shape === 'mosaic' ? 1.4 : 0.9)))
    return bounds
  }
  if (kind === 'shape' && shape === 'spotlight') {
    // 聚光灯：整幅画面变暗，只留下这一块
    ctx.save(); ctx.globalAlpha *= alpha
    ctx.beginPath(); ctx.rect(0, 0, env.width, env.height)
    if (typeof ctx.ellipse === 'function' && (clip.radius ?? 0) >= 100) ctx.ellipse(center.x, cy, width / 2, height / 2, 0, 0, Math.PI * 2)
    else ctx.roundRect(left, top, width, height, radius)
    ctx.fillStyle = withAlpha(clip.fill || '#000000', clip.fillOpacity ?? 0.6); ctx.fill('evenodd')
    ctx.restore()
    return bounds
  }

  ctx.save(); ctx.globalAlpha *= alpha
  ctx.translate(center.x, cy); ctx.rotate(rotation * Math.PI / 180); ctx.scale(state.scale, state.scale)
  if (kind === 'image') {
    const image = clip.asset ? env.images?.get(clip.asset) : undefined
    if (image) ctx.drawImage(image, -width / 2, -height / 2, width, height)
    else { ctx.strokeStyle = '#ffffff80'; ctx.lineWidth = Math.max(1, unit * 2); ctx.strokeRect(-width / 2, -height / 2, width, height) }
  } else if (line) {
    const x1 = -rawWidth / 2, y1 = -rawHeight / 2, x2 = rawWidth / 2, y2 = rawHeight / 2
    const head = shape === 'arrow' ? Math.max(strokeWidth * 3.2, 10 * unit) : 0, angle = Math.atan2(y2 - y1, x2 - x1)
    ctx.strokeStyle = clip.stroke || clip.color; ctx.fillStyle = clip.stroke || clip.color; ctx.lineWidth = strokeWidth; ctx.lineCap = 'round'
    ctx.beginPath(); ctx.moveTo(x1, y1)
    // 箭头的线画到箭头根部为止，尖端才是尖的
    ctx.lineTo(x2 - Math.cos(angle) * head * 0.8, y2 - Math.sin(angle) * head * 0.8); ctx.stroke()
    if (head) {
      ctx.beginPath(); ctx.moveTo(x2, y2)
      ctx.lineTo(x2 - Math.cos(angle - 0.45) * head, y2 - Math.sin(angle - 0.45) * head)
      ctx.lineTo(x2 - Math.cos(angle + 0.45) * head, y2 - Math.sin(angle + 0.45) * head)
      ctx.closePath(); ctx.fill()
    }
  } else if (shape === 'badge') {
    // 序号圆标：圆里一个数字或短文字
    const size = Math.min(width, height)
    ctx.beginPath(); ctx.arc(0, 0, size / 2, 0, Math.PI * 2)
    ctx.fillStyle = withAlpha(clip.fill || '#f29a38', clip.fillOpacity ?? 1); ctx.fill()
    if (clip.stroke && strokeWidth > 0) { ctx.strokeStyle = clip.stroke; ctx.lineWidth = strokeWidth; ctx.stroke() }
    ctx.font = `700 ${size * 0.52}px ${FONT_FAMILIES.sans}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillStyle = clip.color; ctx.fillText(clip.text || '1', 0, size * 0.03, size * 0.8)
  } else {
    ctx.beginPath()
    if (shape === 'ellipse' && typeof ctx.ellipse === 'function') ctx.ellipse(0, 0, width / 2, height / 2, 0, 0, Math.PI * 2)
    else ctx.roundRect(-width / 2, -height / 2, width, height, shape === 'highlight' ? Math.max(radius, 6 * unit) : radius)
    const highlight = shape === 'highlight'
    const fill = clip.fill ?? (highlight ? clip.color : '')
    if (fill) { ctx.fillStyle = withAlpha(fill, clip.fillOpacity ?? (highlight ? 0.16 : 1)); ctx.fill() }
    const stroke = clip.stroke ?? (highlight || !fill ? clip.color : '')
    if (stroke && strokeWidth > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = strokeWidth; ctx.lineJoin = 'round'; ctx.stroke() }
  }
  ctx.restore()
  return bounds
}
