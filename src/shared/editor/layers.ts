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
  /** 录屏画面在三维舞台上倾斜时才有：形状、标注、钢笔路径、图片和打码按它跟着画面一起倾斜 */
  surface?: LayerSurface
}
/** 倾斜的录屏画面：整块屏幕的宽高（像素，未计透视），以及打码四周要多盖出去的一圈（占录屏画面的比例）。 */
export interface LayerSurface {
  width: number; height: number; bleedX: number; bleedY: number
  /** 把一张图按透视贴到倾斜的画面上：`corners` 是左上、右上、右下、左下四个角在录屏里的位置（0–1） */
  drawImage: (ctx: CanvasRenderingContext2D, image: CanvasImageSource, corners: Point[]) => void
}
/** 片段在画面上占的范围：中心、宽高（像素）和旋转角度（度）。用来摆放选中时的变换框。 */
export interface LayerBounds {
  cx: number; cy: number; width: number; height: number; rotation: number
  /** 跟着三维画面倾斜时的四个角（左上、右上、右下、左下，像素）；这时上面的范围是它的外接矩形，不再另外旋转 */
  quad?: Point[]
}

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

/** 把路径的每段曲线切成小段，连成折线。 */
function flattenPath(points: ReturnType<typeof pathPoints>, closed: boolean, steps: number): Point[] {
  const line: Point[] = [{ x: points[0].x, y: points[0].y }]
  const segments = closed && points.length > 2 ? points.length : points.length - 1
  for (let i = 0; i < segments; i++) {
    const a = points[i], b = points[(i + 1) % points.length]
    for (let step = 1; step <= steps; step++) {
      const t = step / steps, u = 1 - t
      line.push({
        x: u ** 3 * a.x + 3 * u * u * t * a.outX + 3 * u * t * t * b.inX + t ** 3 * b.x,
        y: u ** 3 * a.y + 3 * u * u * t * a.outY + 3 * u * t * t * b.inY + t ** 3 * b.y,
      })
    }
  }
  return line
}
/** 折线的长度（像素），“描绘”动画用。 */
const lineLength = (line: Point[]) => line.reduce((sum, point, i) => i ? sum + Math.hypot(point.x - line[i - 1].x, point.y - line[i - 1].y) : 0, 0)

/** 是不是打码（模糊或马赛克）。 */
export const isMask = (clip: Pick<AnnotationClip, 'kind' | 'shape'>) => clip.kind === 'shape' && (clip.shape === 'blur' || clip.shape === 'mosaic')
/** 三维舞台上会不会跟着录屏画面一起倾斜。文字、序号和弹出卡片始终正对观众，看得清楚。 */
export const tiltsWithStage = (clip: Pick<AnnotationClip, 'kind' | 'shape' | 'space'>) =>
  clip.space !== 'screen' && (clip.kind === 'path' || clip.kind === 'image' || (clip.kind === 'shape' && clip.shape !== 'badge' && clip.shape !== 'card'))
/** 打码强度：相对 1920 宽画面的像素块大小 */
const maskStrength = (clip: AnnotationClip, unit: number) => Math.max(2, (clip.strokeWidth ?? 14) * unit * (clip.shape === 'mosaic' ? 1.4 : 0.9))

let popupCardSnapshotCanvas: HTMLCanvasElement | null = null

/** 把一串点连成路径（接在当前路径后面）。 */
function trace(ctx: CanvasRenderingContext2D, points: Point[], closed: boolean) {
  points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y))
  if (closed) ctx.closePath()
}

/**
 * 把一块区域模糊或打上马赛克：先缩小再放大画回去。不依赖浏览器的滤镜功能，各系统的网页内核都能用。
 * 给了 `outline` 时只画这个多边形里面的部分。没有画布环境时（比如单元测试）什么都不做。
 */
function pixelate(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, mosaic: boolean, strength: number, outline?: Point[]) {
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
  if (outline) { ctx.beginPath(); trace(ctx, outline, true); ctx.clip() }
  ctx.imageSmoothingEnabled = !mosaic
  ctx.drawImage(small, 0, 0, small.width, small.height, left, top, right - left, bottom - top)
  ctx.restore()
}

/** 打码区域在倾斜画面上的四个角：直线投影后仍是直线，连起来正好盖住录屏里的那一块。 */
function maskQuad(clip: AnnotationClip, env: LayerEnv, surface: LayerSurface, width: number, height: number, bleed: boolean): Point[] {
  const halfW = width / 2 / Math.max(1, surface.width) + (bleed ? surface.bleedX : 0)
  const halfH = height / 2 / Math.max(1, surface.height) + (bleed ? surface.bleedY : 0)
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => env.display({ x: clip.x + x * halfW, y: clip.y + y * halfH }))
}
const boxOf = (points: Point[]) => {
  const xs = points.map(point => point.x), ys = points.map(point => point.y), x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}
const quadBounds = (quad: Point[]): LayerBounds => {
  const box = boxOf(quad)
  return { cx: box.x + box.width / 2, cy: box.y + box.height / 2, width: box.width, height: box.height, rotation: 0, quad }
}

const SPOTLIGHT_ROUND = 100
/** 圆角矩形或椭圆的轮廓点，中心在原点。 */
function shapeOutline(width: number, height: number, radius: number, ellipse: boolean): Point[] {
  const arc = (cx: number, cy: number, rx: number, ry: number, from: number, sweep: number, steps: number) =>
    Array.from({ length: steps + 1 }, (_, i) => { const a = from + sweep * i / steps; return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry } })
  const w = width / 2, h = height / 2, r = Math.min(radius, w, h)
  if (ellipse) return arc(0, 0, w, h, 0, Math.PI * 2, 96).slice(0, -1)
  if (r < 0.01) return [{ x: -w, y: -h }, { x: w, y: -h }, { x: w, y: h }, { x: -w, y: h }]
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([x, y], i) => arc(x * (w - r), y * (h - r), r, r, Math.PI + i * Math.PI / 2, Math.PI / 2, 12))
}
/** 直线 / 箭头的各个点，相对中心：线画到箭头根部为止，尖端才是尖的。 */
function lineParts(width: number, height: number, head: number) {
  const tip = { x: width / 2, y: height / 2 }, angle = Math.atan2(height, width)
  const back = (length: number, turn = 0) => ({ x: tip.x - Math.cos(angle + turn) * length, y: tip.y - Math.sin(angle + turn) * length })
  return { shaft: [{ x: -width / 2, y: -height / 2 }, back(head * 0.8)], head: head ? [tip, back(head, -0.45), back(head, 0.45)] : null }
}
/** 给当前路径填色和描边：矩形、椭圆、高亮框共用。 */
function paintShape(ctx: CanvasRenderingContext2D, clip: AnnotationClip, strokeWidth: number) {
  const highlight = clip.shape === 'highlight'
  const fill = clip.fill ?? (highlight ? clip.color : '')
  if (fill) { ctx.fillStyle = withAlpha(fill, clip.fillOpacity ?? (highlight ? 0.16 : 1)); ctx.fill() }
  const stroke = clip.stroke ?? (highlight || !fill ? clip.color : '')
  if (stroke && strokeWidth > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = strokeWidth; ctx.lineJoin = 'round'; ctx.stroke() }
}

/**
 * 三维舞台上跟着画面倾斜的形状、标注、路径和图片：先按平面画面的尺寸算出轮廓，再逐点投影到倾斜的录屏上。
 * 线条粗细不随远近变化，看起来始终清楚。
 */
function drawTilted(ctx: CanvasRenderingContext2D, clip: AnnotationClip, env: LayerEnv, surface: LayerSurface, measureOnly: boolean): LayerBounds | null {
  const unit = env.width / 1920, shape = clip.shape ?? 'rect', spotlight = clip.kind === 'shape' && shape === 'spotlight'
  const state = clipAnimationState(clip, env.time), alpha = clamp(clip.opacity ?? 1) * state.alpha
  const grow = spotlight ? 1 : state.scale, turn = spotlight ? 0 : (clip.rotation ?? 0) * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn)
  const locate = (points: Point[], scale = grow) => points.map(({ x, y }) => ({
    x: clip.x + (x * cos - y * sin) * scale / Math.max(1, surface.width),
    y: clip.y + ((x * sin + y * cos) * scale + state.offsetY * unit) / Math.max(1, surface.height),
  }))
  const project = (points: Point[], scale = grow) => locate(points, scale).map(env.display)
  // 变换框不跟着“弹出”动画忽大忽小，和平面画面一样
  const boundsOf = (left: number, top: number, right: number, bottom: number) =>
    quadBounds(project([{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }], 1))

  if (clip.kind === 'path') {
    const points = pathPoints(clip, env, env.zoom), strokeWidth = (clip.strokeWidth ?? 6) * unit, closed = !!clip.closed && points.length > 2
    if (points.length < 2) return null
    const xs = points.flatMap(p => [p.x, p.inX, p.outX]), ys = points.flatMap(p => [p.y, p.inY, p.outY]), pad = strokeWidth / 2
    const bounds = boundsOf(Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad)
    if (measureOnly || alpha <= 0) return bounds
    const line = project(flattenPath(points, closed, 24))
    ctx.save(); ctx.globalAlpha *= alpha; ctx.beginPath(); trace(ctx, line, closed)
    if (closed && clip.fill) { ctx.fillStyle = withAlpha(clip.fill, clip.fillOpacity ?? 1); ctx.fill() }
    if (clip.stroke !== '' && strokeWidth > 0) {
      ctx.strokeStyle = clip.stroke || clip.color; ctx.lineWidth = strokeWidth * grow; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
      if (state.reveal < 1 && typeof ctx.setLineDash === 'function') { const length = lineLength(line); ctx.setLineDash([length * state.reveal, length]) }
      ctx.stroke()
    }
    ctx.restore()
    return bounds
  }

  const rawWidth = (clip.width ?? 0.2) * env.width * env.zoom, rawHeight = (clip.height ?? 0.12) * env.height * env.zoom
  const width = Math.abs(rawWidth), height = Math.abs(rawHeight), strokeWidth = (clip.strokeWidth ?? 4) * unit
  if (isMask(clip)) {
    if (!measureOnly && alpha > 0) {
      const outline = maskQuad(clip, env, surface, width, height, true), area = boxOf(outline)
      pixelate(ctx, area.x, area.y, area.width, area.height, shape === 'mosaic', maskStrength(clip, unit), outline)
    }
    return quadBounds(maskQuad(clip, env, surface, width, height, false))
  }
  const line = clip.kind === 'shape' && (shape === 'line' || shape === 'arrow'), least = line ? strokeWidth * 4 : 1
  const halfW = Math.max(width, least) / 2, halfH = Math.max(height, least) / 2, bounds = boundsOf(-halfW, -halfH, halfW, halfH)
  if (measureOnly || alpha <= 0) return bounds
  const radius = Math.min(width, height) / 2 * clamp((clip.radius ?? 0) / 100)
  ctx.save(); ctx.globalAlpha *= alpha
  if (clip.kind === 'image') {
    const image = clip.asset ? env.images?.get(clip.asset) : undefined, corners = shapeOutline(width, height, 0, false)
    if (image) surface.drawImage(ctx, image, locate(corners))
    else { ctx.beginPath(); trace(ctx, project(corners), true); ctx.strokeStyle = '#ffffff80'; ctx.lineWidth = Math.max(1, unit * 2); ctx.stroke() }
  } else if (line) {
    const parts = lineParts(rawWidth, rawHeight, shape === 'arrow' ? Math.max(strokeWidth * 3.2, 10 * unit) : 0)
    ctx.strokeStyle = ctx.fillStyle = clip.stroke || clip.color; ctx.lineWidth = strokeWidth * grow; ctx.lineCap = 'round'
    ctx.beginPath(); trace(ctx, project(parts.shaft), false); ctx.stroke()
    if (parts.head) { ctx.beginPath(); trace(ctx, project(parts.head), true); ctx.fill() }
  } else {
    const round = shape === 'ellipse' || (spotlight && (clip.radius ?? 0) >= SPOTLIGHT_ROUND)
    ctx.beginPath()
    if (spotlight) ctx.rect(0, 0, env.width, env.height)
    trace(ctx, project(shapeOutline(width, height, shape === 'highlight' ? Math.max(radius, 6 * unit) : radius, round)), true)
    if (spotlight) { ctx.fillStyle = withAlpha(clip.fill || '#000000', clip.fillOpacity ?? 0.6); ctx.fill('evenodd') }
    else paintShape(ctx, clip, strokeWidth * grow)
  }
  ctx.restore()
  return bounds
}

/** 按宽度自动换行：英文等在空格处断开，中文可以在任意字之间断开；句末标点不会单独跑到下一行开头。 */
export function wrapText(ctx: Pick<CanvasRenderingContext2D, 'measureText'>, text: string, maxWidth: number): string[] {
  return text.split('\n').flatMap(paragraph => {
    if (ctx.measureText(paragraph).width <= maxWidth) return [paragraph]
    const pieces = paragraph.match(/\s+|[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef][、。，．！？：；）」』】》〉”’…!?,.:;)]*|[^\s\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]+/g) ?? [paragraph]
    const lines: string[] = []
    let line = ''
    const fits = (value: string) => ctx.measureText(value).width <= maxWidth
    for (const piece of pieces) {
      if (!line.trim() || fits((line + piece).trimEnd())) line += piece
      else { lines.push(line.trim()); line = piece.trimStart() }
      // 一个词本身就比一行还宽（比如很长的网址）：只能从中间断开
      while (!fits(line.trimEnd()) && [...line].length > 1) {
        const chars = [...line]
        let count = chars.length - 1
        while (count > 1 && !fits(chars.slice(0, count).join(''))) count--
        lines.push(chars.slice(0, count).join('').trim()); line = chars.slice(count).join('')
      }
    }
    if (line.trim()) lines.push(line.trim())
    return lines.length ? lines : ['']
  })
}

/**
 * 画一个图层片段，返回它在画面上占的范围。`measureOnly` 为 true 时只计算范围不画。
 * 画不出来的（没有锚点的路径等）返回 null。
 */
export function drawLayerClip(ctx: CanvasRenderingContext2D, clip: AnnotationClip, env: LayerEnv, measureOnly = false): LayerBounds | null {
  if (env.surface && tiltsWithStage(clip)) return drawTilted(ctx, clip, env, env.surface, measureOnly)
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
    const lines = clip.maxWidth ? wrapText(ctx, clip.text, clip.maxWidth * env.width) : clip.text.split('\n'), lineHeight = size * 1.3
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
      if (state.reveal < 1 && typeof ctx.setLineDash === 'function') { const length = lineLength(flattenPath(points, closed, 12)); ctx.setLineDash([length * state.reveal, length]) }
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

  if (isMask(clip)) {
    pixelate(ctx, left, top, width, height, shape === 'mosaic', maskStrength(clip, unit))
    return bounds
  }
  if (kind === 'shape' && shape === 'spotlight') {
    // 聚光灯：整幅画面变暗，只留下这一块
    ctx.save(); ctx.globalAlpha *= alpha
    ctx.beginPath(); ctx.rect(0, 0, env.width, env.height)
    if (typeof ctx.ellipse === 'function' && (clip.radius ?? 0) >= SPOTLIGHT_ROUND) ctx.ellipse(center.x, cy, width / 2, height / 2, 0, 0, Math.PI * 2)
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
    const parts = lineParts(rawWidth, rawHeight, shape === 'arrow' ? Math.max(strokeWidth * 3.2, 10 * unit) : 0)
    ctx.strokeStyle = clip.stroke || clip.color; ctx.fillStyle = clip.stroke || clip.color; ctx.lineWidth = strokeWidth; ctx.lineCap = 'round'
    ctx.beginPath(); trace(ctx, parts.shaft, false); ctx.stroke()
    if (parts.head) { ctx.beginPath(); trace(ctx, parts.head, true); ctx.fill() }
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
    paintShape(ctx, clip, strokeWidth)
  }
  ctx.restore()
  return bounds
}
