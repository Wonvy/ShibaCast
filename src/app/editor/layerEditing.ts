// 图层片段在预览区里的编辑：从预设添加、点选、移动 / 缩放 / 旋转、拖出形状、钢笔画路径、导入图片。
// 从 RecordingEditor.vue 里分出来的：只通过传进来的状态和操作与编辑器打交道。
import { computed, ref, type ComputedRef, type Ref } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { displayToSourceNormalized, frameProjector3D, hasLayerImage, layerSurface, sampleFrame, setLayerImage, sourceBoxOfStageRect, sourceToDisplayNormalized } from '@/shared/editor/engine'
import { drawLayerClip, isMask, textFont, tiltsWithStage, type LayerBounds } from '@/shared/editor/layers'
import { allAnnotations, clamp, computeVideoContentRect, findAnnotation, makeId, resolveCanvasDimensions, type AnnotationClip, type EditorProject, type PathNode, type Point, type ProjectAsset, type ShapeType } from '@/shared/editor/model'
import type { LayerPreset } from './presets'

/** 预览区里可以拖出来的形状工具。 */
export type ShapeTool = 'rect' | 'ellipse' | 'line' | 'arrow' | 'highlight' | 'spotlight' | 'card' | 'blur' | 'mosaic'
export const SHAPE_TOOLS: ShapeTool[] = ['rect', 'ellipse', 'line', 'arrow', 'highlight', 'spotlight', 'card', 'blur', 'mosaic']
export const isShapeTool = (tool: string): tool is ShapeTool => (SHAPE_TOOLS as string[]).includes(tool)
/** 对齐方式：前六个是对齐，后两个是等距分布。 */
export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'hspace' | 'vspace'

/** 各种形状刚画出来时的样子（颜色、线宽等）。 */
const SHAPE_DEFAULTS: Record<ShapeTool, Partial<AnnotationClip>> = {
  rect: { color: '#f29a38', fill: '', stroke: '#f29a38', strokeWidth: 5, radius: 6 },
  ellipse: { color: '#ff5d5d', fill: '', stroke: '#ff5d5d', strokeWidth: 5 },
  line: { color: '#ffffff', stroke: '#ffffff', strokeWidth: 6 },
  arrow: { color: '#ff5d5d', stroke: '#ff5d5d', strokeWidth: 8 },
  highlight: { color: '#ffd43b', strokeWidth: 5, radius: 14 },
  spotlight: { color: '#000000', fill: '#000000', fillOpacity: 0.62, radius: 12 },
  card: { radius: 26, zoom: 1.28, blur: 18, fill: '#e2e8f0', fillOpacity: 0.14, animation: { in: 'fade', out: 'fade', duration: 0.28 } },
  blur: { strokeWidth: 16 },
  mosaic: { strokeWidth: 16 },
}

export interface LayerEditingContext {
  project: Ref<EditorProject | null>
  time: Ref<number>
  /** 预览里实际显示的那一帧的时间 */
  presentedTime: Ref<number>
  duration: ComputedRef<number>
  exporting: Ref<boolean>
  canvas: Ref<HTMLCanvasElement | null>
  /** 当前选中的片段（主选中项），以及它所在的轨道是否锁定 */
  selected: ComputedRef<AnnotationClip | undefined>
  selectedLocked: ComputedRef<boolean>
  /** 所有选中的图层片段（不含锁定轨道上的），对齐和分布用 */
  selectedClips: ComputedRef<AnnotationClip[]>
  /** 新片段放进哪个列表：优先当前轨道；那段时间已经有别的片段时换一条空着的轨道，没有就新建 */
  target: (start: number, end: number) => AnnotationClip[]
  seek: (time: number) => void
  /** 选中一个片段，不移动播放头 */
  select: (id: string) => void
  pause: () => void
  remember: () => void
  paint: () => void
  notify: (text: string, error?: boolean) => void
  t: (key: string, params?: Record<string, string | number>) => string
  startPointerOperation: (move: (event: PointerEvent) => void, onFinish?: () => void) => void
}

export function useLayerEditing(context: LayerEditingContext) {
  const { project, exporting } = context
  const camera = () => project.value ? sampleFrame(project.value, context.presentedTime.value).camera : { x: 0.5, y: 0.5, zoom: 1 }
  /** 画面上的位置（0–1）换算成录屏里的位置，和反过来（含镜头缩放与三维透视）。 */
  const toSource = (point: Point, at = context.presentedTime.value): Point => project.value ? displayToSourceNormalized(project.value, at, point) : point
  const toDisplay = (point: Point): Point => project.value ? sourceToDisplayNormalized(project.value, context.presentedTime.value, point) : point
  /** 当前这一帧的三维舞台；平面画面时为 null。 */
  const stage = () => { const p = project.value, canvas = context.canvas.value; return p && canvas ? frameProjector3D(p, context.presentedTime.value, canvas.width, canvas.height) : null }
  /** 跟着录屏走的片段画出来的放大倍数：镜头放大，再乘三维舞台上整块屏幕的大小。 */
  const layerZoom = () => camera().zoom * (stage()?.pose.scale ?? 1)
  /** 片段的宽高和路径锚点按画布算，位置按录屏算：画布和录屏比例不同时，用这个倍数换算（画布 ÷ 录屏所占的范围）。 */
  const canvasPerSource = (): Point => {
    const p = project.value
    if (!p) return { x: 1, y: 1 }
    const dims = resolveCanvasDimensions(p), rect = computeVideoContentRect(dims.width, dims.height, p.source.width / Math.max(1, p.source.height), dims.fit)
    return { x: dims.width / Math.max(1, rect.w), y: dims.height / Math.max(1, rect.h) }
  }
  const pointerPoint = (event: PointerEvent | MouseEvent): Point => {
    const rect = context.canvas.value!.getBoundingClientRect()
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
  }

  /** 三维舞台上，把画面里框出的矩形（0–1）换算成打码片段的位置和大小，框住的内容全部盖住。平面画面时返回 null。 */
  function stageMask(left: number, top: number, right: number, bottom: number): Required<Pick<AnnotationClip, 'x' | 'y' | 'width' | 'height'>> | null {
    const projector = stage()
    if (!projector) return null
    const { width: W, height: H, contentRect } = projector
    const box = sourceBoxOfStageRect(projector, left * W, top * H, right * W, bottom * H)
    // 片段的宽高按画布算，画布和录屏比例不同时要换算
    return box && { x: box.x, y: box.y, width: box.width * contentRect.w / W, height: box.height * contentRect.h / H }
  }

  // ---------- 添加 ----------
  /** 在播放头处添加一个片段，默认放在当前画面的正中间，并选中它。 */
  function addClip(partial: Partial<AnnotationClip>): AnnotationClip | null {
    const p = project.value
    if (!p || exporting.value) return null
    context.pause(); context.remember()
    // 起点对齐到预览里实际显示的那一帧（它可能比播放头的时间早几毫秒），否则刚加上的片段在当前这一帧里还没开始、看不到
    const shown = context.presentedTime.value
    const playhead = Math.abs(shown - context.time.value) < 0.1 ? Math.min(shown, context.time.value) : context.time.value
    const start = Math.max(0, Math.min(playhead, context.duration.value - 0.01))
    const center = partial.space === 'screen' ? { x: 0.5, y: 0.5 } : toSource({ x: 0.5, y: 0.5 })
    const clip: AnnotationClip = {
      id: makeId(), start, end: Math.min(context.duration.value, start + 3), x: clamp(center.x), y: clamp(center.y),
      text: '', color: '#ffffff', fontSize: 36, origin: 'manual', enabled: true,
      // 预设是共用的对象：复制一份，免得之后的修改改到预设本身
      ...JSON.parse(JSON.stringify(partial)),
    }
    if ((clip.kind ?? 'text') === 'text' && !clip.text) clip.text = context.t('editor.typeYourCaptionHere')
    context.target(clip.start, clip.end).push(clip); context.select(clip.id)
    // 带入场动画的片段在起点那一刻还是透明的：把播放头挪到动画结束之后，添加完马上能看到它的样子
    const animated = clip.animation?.in && clip.animation.in !== 'none'
    const lead = animated ? Math.min(clip.animation?.duration ?? 0.4, (clip.end - clip.start) / 2) : 0
    if (lead > 0) context.seek(Math.min(clip.start + lead + 0.02, clip.end - 0.01)); else context.paint()
    return clip
  }
  function addPreset(preset: LayerPreset) {
    const clip = { ...preset.clip }
    // 序号圆标：自动接着已有的数字往下排
    if (clip.shape === 'badge' && project.value) {
      const used = allAnnotations(project.value).filter(item => item.shape === 'badge').map(item => Number(item.text)).filter(Number.isFinite)
      clip.text = String(used.length ? Math.max(...used) + 1 : 1)
    }
    addClip(clip)
  }
  /** 切换“跟着录屏内容 / 固定在画面上”时，换算位置和大小，让它在当前画面里看起来不动。 */
  function setSpace(clip: AnnotationClip, space: 'source' | 'screen') {
    const current = clip.space ?? 'source'
    if (current === space) return
    if (isMask(clip)) {
      // 打码在三维舞台上是斜的：两边都取能盖住原来那一块的范围，切换时不会漏
      const w = (clip.width ?? 0.2) / 2, h = (clip.height ?? 0.12) / 2, b = lastBounds
      const inside = space === 'source' ? stageMask(clip.x - w, clip.y - h, clip.x + w, clip.y + h) : null
      const tilted = space === 'screen' && b && frameProjector3D(project.value!, context.presentedTime.value, b.canvasWidth, b.canvasHeight)
      const next = inside ?? (tilted ? { x: b.cx / b.canvasWidth, y: b.cy / b.canvasHeight, width: b.width / b.canvasWidth, height: b.height / b.canvasHeight } : null)
      if (next) { Object.assign(clip, next, { space }); context.paint(); return }
    }
    const zoom = layerZoom(), point = space === 'screen' ? toDisplay(clip) : toSource(clip), factor = space === 'screen' ? zoom : 1 / zoom
    clip.x = clamp(point.x); clip.y = clamp(point.y); clip.space = space
    if (clip.width !== undefined) clip.width *= factor
    if (clip.height !== undefined) clip.height *= factor
    if (clip.kind === 'path') clip.scale = clamp((clip.scale ?? 1) * factor, 0.05, 20)
    context.paint()
  }

  // ---------- 选中时的变换框 ----------
  /** 选中片段在预览里的范围（百分比 + 旋转角度），用来摆放变换框；不在当前画面里时为 null。 */
  const layerBox = ref<{ left: string; top: string; width: string; height: string; transform: string } | null>(null)
  /** 跟着三维画面倾斜的片段：斜的选中框和各个把手在变换框里的位置（百分比）；其它片段为 null。 */
  const layerQuad = ref<{ points: string; corners: Record<'nw' | 'ne' | 'se' | 'sw', { left: string; top: string }>; rotate: { left: string; top: string; transform: string } } | null>(null)
  /** 在预览里直接改文字时，输入框用的字体：和画出来的文字一样大、一样的字形。不是文字片段时为 null。 */
  const textEditStyle = ref<{ font: string; lineHeight: string } | null>(null)
  let lastBounds: (LayerBounds & { canvasWidth: number; canvasHeight: number }) | null = null
  const measure = (ctx: CanvasRenderingContext2D, clip: AnnotationClip, width: number, height: number) => {
    const p = project.value, at = context.presentedTime.value, c = camera()
    const projector = p ? frameProjector3D(p, at, width, height) : null
    const sourceAspect = p ? p.source.width / Math.max(1, p.source.height) : width / Math.max(1, height)
    const contentRect = computeVideoContentRect(width, height, sourceAspect, p?.canvas?.fit === 'cover' ? 'cover' : 'contain')
    const zoom = c.zoom * (projector ? projector.pose.scale : 1)
    return drawLayerClip(ctx, clip, {
      width, height, zoom, time: at, ...(projector ? { surface: layerSurface(projector) } : {}),
      display: point => {
        if (projector) { const pt = projector.projectPoint(point.x, point.y); return { x: pt.x, y: pt.y } }
        return { x: contentRect.x + ((point.x - c.x) * c.zoom + 0.5) * contentRect.w, y: contentRect.y + ((point.y - c.y) * c.zoom + 0.5) * contentRect.h }
      },
    }, true)
  }
  const quadStyle = (bounds: LayerBounds, quad: Point[]) => {
    const spots = quad.map(point => ({ x: ((point.x - bounds.cx) / Math.max(1, bounds.width) + 0.5) * 100, y: ((point.y - bounds.cy) / Math.max(1, bounds.height) + 0.5) * 100 }))
    const at = (x: number, y: number) => ({ left: `${x}%`, top: `${y}%` }), [nw, ne, se, sw] = spots.map(spot => at(spot.x, spot.y))
    const angle = Math.atan2(quad[1].y - quad[0].y, quad[1].x - quad[0].x)
    return { points: spots.map(spot => `${spot.x},${spot.y}`).join(' '), corners: { nw, ne, se, sw },
      rotate: { ...at((spots[0].x + spots[1].x) / 2, (spots[0].y + spots[1].y) / 2), transform: `rotate(${angle}rad) translateY(-22px)` } }
  }
  /** 每画完一帧后调用：更新变换框的位置。 */
  function updateLayerBox(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const clip = context.selected.value, at = context.presentedTime.value
    const bounds = clip && clip.enabled && clip.start <= at && at < clip.end ? measure(ctx, clip, width, height) : null
    lastBounds = bounds ? { ...bounds, canvasWidth: width, canvasHeight: height } : null
    layerBox.value = bounds ? {
      left: `${(bounds.cx - bounds.width / 2) / width * 100}%`, top: `${(bounds.cy - bounds.height / 2) / height * 100}%`,
      width: `${bounds.width / width * 100}%`, height: `${bounds.height / height * 100}%`, transform: `rotate(${bounds.rotation}deg)`,
    } : null
    layerQuad.value = bounds?.quad ? quadStyle(bounds, bounds.quad) : null
    const shownWidth = context.canvas.value?.getBoundingClientRect().width ?? 0
    const font = bounds && clip && (clip.kind ?? 'text') === 'text' && shownWidth > 0 ? textFont(clip, clip.fontSize * shownWidth / 1920) : ''
    if (font !== (textEditStyle.value?.font ?? '')) textEditStyle.value = font ? { font, lineHeight: '1.3' } : null
  }
  /** 能不能旋转：聚光灯、模糊、马赛克不能 */
  const canRotate = computed(() => { const clip = context.selected.value; return !!clip && !(clip.kind === 'shape' && ['spotlight', 'blur', 'mosaic'].includes(clip.shape ?? '')) })
  const editable = () => !!context.selected.value && !context.selectedLocked.value && !exporting.value

  function dragLayer(e: PointerEvent) {
    const clip = context.selected.value
    if (!clip || !editable()) return
    context.pause(); context.remember()
    const start = { x: clip.x, y: clip.y }, at = context.presentedTime.value, grabbed = pointerPoint(e), place = (point: Point) => clip.space === 'screen' ? point : toSource(point, at)
    // 倾斜的片段：按住的那一点始终跟着指针；正对观众的片段：中心和指针走同样的距离
    const anchor = clip.space === 'screen' || tiltsWithStage(clip) ? grabbed : toDisplay(clip), from = place(anchor)
    context.startPointerOperation(event => {
      const now = pointerPoint(event), to = place({ x: anchor.x + now.x - grabbed.x, y: anchor.y + now.y - grabbed.y })
      let x = start.x + to.x - from.x, y = start.y + to.y - from.y
      // 固定在画面上的片段靠近正中时对齐到中线
      if (clip.space === 'screen' && !event.altKey) { if (Math.abs(x - 0.5) < 0.012) x = 0.5; if (Math.abs(y - 0.5) < 0.012) y = 0.5 }
      clip.x = clamp(x); clip.y = clamp(y); context.paint()
    })
  }
  /** 指针相对片段中心的位置（像素，沿着倾斜的画面量，并转回片段自己的方向）；不倾斜的片段返回 null。 */
  function tiltedReach(clip: AnnotationClip, turned: boolean): ((event: PointerEvent) => Point) | null {
    const projector = tiltsWithStage(clip) ? stage() : null
    if (!projector) return null
    const center = { x: clip.x, y: clip.y }, angle = turned && canRotate.value ? -(clip.rotation ?? 0) * Math.PI / 180 : 0
    return event => {
      const point = pointerPoint(event), at = projector.unprojectPixel(point.x * projector.width, point.y * projector.height)
      const dx = (at.x - center.x) * projector.contentRect.w, dy = (at.y - center.y) * projector.contentRect.h
      return { x: dx * Math.cos(angle) - dy * Math.sin(angle), y: dx * Math.sin(angle) + dy * Math.cos(angle) }
    }
  }
  /** 拖四个角：文字和路径等比缩放，形状和图片改宽高（按住 Shift 保持比例；图片默认保持比例）。 */
  function resizeLayer(e: PointerEvent) {
    const clip = context.selected.value, bounds = lastBounds
    if (!clip || !bounds || !editable()) return
    context.pause(); context.remember()
    const rect = context.canvas.value!.getBoundingClientRect(), scaleX = rect.width / bounds.canvasWidth, scaleY = rect.height / bounds.canvasHeight
    const center = { x: rect.left + bounds.cx * scaleX, y: rect.top + bounds.cy * scaleY }, angle = -bounds.rotation * Math.PI / 180
    const tilted = tiltedReach(clip, true), line = clip.shape === 'line' || clip.shape === 'arrow'
    const local = tilted ?? ((event: PointerEvent) => {
      const dx = event.clientX - center.x, dy = event.clientY - center.y
      return { x: dx * Math.cos(angle) - dy * Math.sin(angle), y: dx * Math.sin(angle) + dy * Math.cos(angle) }
    })
    const first = local(e), reach = Math.max(6, Math.hypot(first.x, first.y))
    const start = { fontSize: clip.fontSize, scale: clip.scale ?? 1, width: clip.width ?? 0.2, height: clip.height ?? 0.12 }
    const kind = clip.kind ?? 'text', k = clip.space === 'screen' ? 1 : layerZoom()
    context.startPointerOperation(event => {
      const now = local(event), ratio = Math.max(0.05, Math.hypot(now.x, now.y) / reach)
      if (kind === 'text') clip.fontSize = clamp(Math.round(start.fontSize * ratio), 8, 256)
      else if (kind === 'path') clip.scale = clamp(start.scale * ratio, 0.05, 20)
      else if (kind === 'image' ? !event.shiftKey : event.shiftKey || clip.shape === 'badge') { clip.width = clamp(start.width * ratio, -4, 4); clip.height = clamp(start.height * ratio, -4, 4) }
      else if (tilted) {
        // 倾斜的画面上按指针走过的距离改宽高，刚按下时大小不变
        const grow = (size: number, from: number, to: number, canvas: number, least: number) => (Math.sign(size) || 1) * clamp(Math.abs(size) + 2 * (Math.abs(to) - Math.abs(from)) / canvas, least, 4)
        clip.width = grow(start.width, first.x, now.x, bounds.canvasWidth, line ? 0 : 0.005); clip.height = grow(start.height, first.y, now.y, bounds.canvasHeight, line ? 0 : 0.005)
      } else {
        // 以中心为基准：角拖到哪里，宽高就是到中心距离的两倍；直线和箭头保留原来的方向
        clip.width = (Math.sign(start.width) || 1) * clamp(2 * Math.abs(now.x) / rect.width / k, 0.005, 4)
        clip.height = (Math.sign(start.height) || 1) * clamp(2 * Math.abs(now.y) / rect.height / k, line ? 0 : 0.005, 4)
      }
      context.paint()
    })
  }
  function rotateLayer(e: PointerEvent) {
    const clip = context.selected.value, bounds = lastBounds
    if (!clip || !bounds || !editable() || !canRotate.value) return
    context.pause(); context.remember()
    const rect = context.canvas.value!.getBoundingClientRect()
    const center = { x: rect.left + bounds.cx * rect.width / bounds.canvasWidth, y: rect.top + bounds.cy * rect.height / bounds.canvasHeight }
    const reach = tiltedReach(clip, false) ?? ((event: PointerEvent) => ({ x: event.clientX - center.x, y: event.clientY - center.y }))
    const angleOf = (event: PointerEvent) => { const at = reach(event); return Math.atan2(at.y, at.x) * 180 / Math.PI }
    const startAngle = angleOf(e), startRotation = clip.rotation ?? 0
    context.startPointerOperation(event => {
      let rotation = startRotation + angleOf(event) - startAngle
      rotation = ((rotation + 180) % 360 + 360) % 360 - 180
      // 按住 Shift 以 15° 为一档；接近水平时自动摆正
      if (event.shiftKey) rotation = Math.round(rotation / 15) * 15
      else if (Math.abs(rotation) < 3) rotation = 0
      clip.rotation = Math.round(rotation); context.paint()
    })
  }
  /** 预览里点了一下：点中的是哪个片段（最上面的优先）；没点中返回 null。 */
  function hitTest(event: PointerEvent): string | null {
    const p = project.value, canvas = context.canvas.value, ctx = canvas?.getContext('2d')
    if (!p || !canvas || !ctx) return null
    const point = pointerPoint(event), px = point.x * canvas.width, py = point.y * canvas.height
    const visible = sampleFrame(p, context.presentedTime.value).annotations
    for (const clip of [...visible].reverse()) {
      // 聚光灯盖住整个画面，点它的“洞”才算点中；模糊和马赛克按区域算
      const bounds = measure(ctx, clip, canvas.width, canvas.height)
      if (!bounds) continue
      const slack = 6 * canvas.width / Math.max(1, canvas.getBoundingClientRect().width)
      if (bounds.quad) {
        // 倾斜的片段：点到四条边的距离都在里侧（容许差一点）才算点中
        const inside = bounds.quad.every((a, i, quad) => { const b = quad[(i + 1) % 4]; return ((b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x)) / Math.max(1e-6, Math.hypot(b.x - a.x, b.y - a.y)) >= -slack })
        if (inside) return clip.id
        continue
      }
      const angle = -bounds.rotation * Math.PI / 180, dx = px - bounds.cx, dy = py - bounds.cy
      const x = dx * Math.cos(angle) - dy * Math.sin(angle), y = dx * Math.sin(angle) + dy * Math.cos(angle)
      if (Math.abs(x) <= bounds.width / 2 + slack && Math.abs(y) <= bounds.height / 2 + slack) return clip.id
    }
    return null
  }

  // ---------- 对齐和分布 ----------
  /** 选中一个片段时对齐到画面；选中多个时互相对齐（以它们合起来的范围为准），三个以上可以等距分布。 */
  function alignSelected(mode: AlignMode) {
    const canvas = context.canvas.value, ctx = canvas?.getContext('2d'), clips = context.selectedClips.value
    if (!canvas || !ctx || !clips.length || exporting.value) return
    const W = canvas.width, H = canvas.height, tilted = !!stage()
    const boxOf = (clip: AnnotationClip) => {
      const bounds = measure(ctx, clip, W, H)
      if (!bounds) return null
      // 旋转过的片段按它转完之后占的范围算
      const angle = bounds.rotation * Math.PI / 180
      const w = Math.abs(bounds.width * Math.cos(angle)) + Math.abs(bounds.height * Math.sin(angle)), h = Math.abs(bounds.width * Math.sin(angle)) + Math.abs(bounds.height * Math.cos(angle))
      return { clip, hcenter: bounds.cx, vcenter: bounds.cy, left: bounds.cx - w / 2, right: bounds.cx + w / 2, top: bounds.cy - h / 2, bottom: bounds.cy + h / 2 }
    }
    const boxes = clips.flatMap(clip => boxOf(clip) ?? [])
    const spacing = mode === 'hspace' || mode === 'vspace'
    if (!boxes.length || (spacing && boxes.length < 3)) return
    context.pause(); context.remember()
    type Edge = Exclude<AlignMode, 'hspace' | 'vspace'>
    /** 把片段的某条边（或中线）移到画面上的指定位置。三维画面里移动后大小会跟着远近变，多试几次直到对准。 */
    const move = (clip: AnnotationClip, edge: Edge, target: number) => {
      const across = edge === 'left' || edge === 'right' || edge === 'hcenter'
      for (let i = 0; i < (tilted && clip.space !== 'screen' ? 6 : 1); i++) {
        const box = boxOf(clip), delta = box ? target - box[edge] : 0
        if (Math.abs(delta) < 0.1) return
        const shift = { x: across ? delta / W : 0, y: across ? 0 : delta / H }
        if (clip.space === 'screen') { clip.x = clamp(clip.x + shift.x); clip.y = clamp(clip.y + shift.y); continue }
        const at = toDisplay(clip), next = toSource({ x: at.x + shift.x, y: at.y + shift.y })
        // 片段中心不能离开录屏：对齐的方向已经到边时停下，不再往旁边滑
        const from = across ? clip.x : clip.y, to = across ? next.x : next.y, part = to === from ? 1 : (clamp(to) - from) / (to - from)
        clip.x = clamp(clip.x + (next.x - clip.x) * part); clip.y = clamp(clip.y + (next.y - clip.y) * part)
        if (part < 1) return
      }
    }
    if (spacing) {
      const key = mode === 'hspace' ? 'hcenter' : 'vcenter'
      const sorted = [...boxes].sort((a, b) => a[key] - b[key]), first = sorted[0][key], step = (sorted[sorted.length - 1][key] - first) / (sorted.length - 1)
      sorted.forEach((box, index) => move(box.clip, key, first + step * index))
    } else {
      const frame = boxes.length === 1 ? { left: 0, right: W, top: 0, bottom: H } : {
        left: Math.min(...boxes.map(box => box.left)), right: Math.max(...boxes.map(box => box.right)),
        top: Math.min(...boxes.map(box => box.top)), bottom: Math.max(...boxes.map(box => box.bottom)),
      }
      const target = mode === 'hcenter' ? (frame.left + frame.right) / 2 : mode === 'vcenter' ? (frame.top + frame.bottom) / 2 : frame[mode]
      for (const box of boxes) move(box.clip, mode, target)
    }
    context.paint()
  }

  // ---------- 拖出形状 ----------
  /** 用形状工具从 a 拖到 b（都是画面上的位置 0–1）后，建一个对应的片段。太小的不建，返回 false。 */
  function createShape(tool: ShapeTool, a: Point, b: Point): boolean {
    const line = tool === 'line' || tool === 'arrow'
    if (line ? Math.hypot(a.x - b.x, a.y - b.y) < 0.02 : Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01) return false
    if (tool === 'blur' || tool === 'mosaic') {
      const box = stageMask(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y))
      if (box) return !!addClip({ kind: 'shape', shape: tool, ...SHAPE_DEFAULTS[tool], ...box })
    }
    const add = (center: Point, width: number, height: number) => !!addClip({ kind: 'shape', shape: tool as ShapeType, ...SHAPE_DEFAULTS[tool], x: clamp(center.x), y: clamp(center.y), width, height })
    const middle = (from: Point, to: Point) => ({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 })
    // 弹出卡片在三维画面里也正对观众：只按放大倍数换算大小
    if (tool === 'card') { const zoom = layerZoom(); return add(toSource(middle(a, b)), Math.abs(b.x - a.x) / zoom, Math.abs(b.y - a.y) / zoom) }
    const per = canvasPerSource()
    // 直线和箭头：两端就落在画的起点和终点，保留方向
    if (line) { const from = toSource(a), to = toSource(b); return add(middle(from, to), (to.x - from.x) / per.x, (to.y - from.y) / per.y) }
    // 其它形状：四条边各自穿过框选范围对应那条边的中点；平面画面里正好就是框选的矩形
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y), mid = middle(a, b)
    const left = toSource({ x: x0, y: mid.y }).x, right = toSource({ x: x1, y: mid.y }).x, top = toSource({ x: mid.x, y: y0 }).y, bottom = toSource({ x: mid.x, y: y1 }).y
    return add({ x: (left + right) / 2, y: (top + bottom) / 2 }, Math.abs(right - left) / per.x, Math.abs(bottom - top) / per.y)
  }

  // ---------- 钢笔 ----------
  /** 正在画的路径：锚点和手柄都是画面上的位置（0–1）。 */
  const penDraft = ref<{ nodes: PathNode[]; dragging: boolean; hover: Point | null } | null>(null)
  const CLOSE_DISTANCE = 0.02
  function penDown(event: PointerEvent) {
    const point = pointerPoint(event)
    const draft = penDraft.value ?? (penDraft.value = { nodes: [], dragging: false, hover: null })
    const first = draft.nodes[0]
    // 点回第一个锚点：闭合并完成
    if (first && draft.nodes.length >= 3 && Math.hypot(point.x - first.x, point.y - first.y) < CLOSE_DISTANCE) { finishPen(true); return }
    draft.nodes.push({ x: point.x, y: point.y }); draft.dragging = true
  }
  function penMove(event: PointerEvent) {
    const draft = penDraft.value
    if (!draft) return
    const point = pointerPoint(event)
    draft.hover = point
    if (!draft.dragging) return
    // 按住拖动：拉出一对对称的曲线手柄
    const node = draft.nodes[draft.nodes.length - 1]
    if (Math.hypot(point.x - node.x, point.y - node.y) < 0.006) { delete node.outX; delete node.outY; delete node.inX; delete node.inY; return }
    node.outX = point.x; node.outY = point.y; node.inX = node.x * 2 - point.x; node.inY = node.y * 2 - point.y
  }
  function penUp() { if (penDraft.value) penDraft.value.dragging = false }
  function cancelPen() { penDraft.value = null }
  /** 完成路径：至少两个锚点。`closed` 为 true 时首尾相连。 */
  function finishPen(closed = false) {
    const draft = penDraft.value
    penDraft.value = null
    if (!draft) return false
    // 双击结束时，第二下会在同一位置多加一个锚点：去掉
    const nodes = draft.nodes.filter((node, index) => index === 0 || Math.hypot(node.x - draft.nodes[index - 1].x, node.y - draft.nodes[index - 1].y) > 0.004)
    if (nodes.length < 2) return false
    const source = nodes.map(node => {
      const anchor = toSource(node), out = node.outX === undefined ? undefined : toSource({ x: node.outX, y: node.outY! }), incoming = node.inX === undefined ? undefined : toSource({ x: node.inX, y: node.inY! })
      return { anchor, out, incoming }
    })
    const xs = source.map(item => item.anchor.x), ys = source.map(item => item.anchor.y)
    const center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
    const per = canvasPerSource(), rx = (x: number) => (x - center.x) / per.x, ry = (y: number) => (y - center.y) / per.y
    const relative: PathNode[] = source.map(({ anchor, out, incoming }) => ({
      x: rx(anchor.x), y: ry(anchor.y),
      ...(out ? { outX: rx(out.x), outY: ry(out.y) } : {}), ...(incoming ? { inX: rx(incoming.x), inY: ry(incoming.y) } : {}),
    }))
    return !!addClip({ kind: 'path', x: clamp(center.x), y: clamp(center.y), nodes: relative, closed: closed && relative.length > 2, color: '#ff5d5d', stroke: '#ff5d5d', strokeWidth: 6 })
  }
  const curve = (nodes: PathNode[], closed: boolean) => {
    if (!nodes.length) return ''
    const f = (value: number) => (value * 1000).toFixed(1)
    let d = `M${f(nodes[0].x)} ${f(nodes[0].y)}`
    for (let i = 1; i <= (closed ? nodes.length : nodes.length - 1); i++) {
      const a = nodes[i - 1], b = nodes[i % nodes.length]
      d += ` C${f(a.outX ?? a.x)} ${f(a.outY ?? a.y)} ${f(b.inX ?? b.x)} ${f(b.inY ?? b.y)} ${f(b.x)} ${f(b.y)}`
    }
    return d + (closed ? ' Z' : '')
  }
  /** 画到一半的路径（SVG 路径，坐标 0–1000），以及从最后一个锚点到鼠标的预览线。 */
  const penPath = computed(() => penDraft.value ? curve(penDraft.value.nodes, false) : '')
  const penPreview = computed(() => {
    const draft = penDraft.value, last = draft?.nodes[draft.nodes.length - 1]
    if (!draft || !last || !draft.hover || draft.dragging) return ''
    return curve([last, { x: draft.hover.x, y: draft.hover.y }], false)
  })
  /** 路径锚点（相对片段中心）和画面位置之间的换算。 */
  function pathSpace(clip: AnnotationClip) {
    const scale = clip.scale ?? 1, screen = clip.space === 'screen', per = screen ? { x: 1, y: 1 } : canvasPerSource()
    return {
      scale,
      place: (x: number, y: number): Point => { const point = { x: clip.x + x * scale * per.x, y: clip.y + y * scale * per.y }; return screen ? point : toDisplay(point) },
      pick: (event: PointerEvent): Point => { const display = pointerPoint(event), point = screen ? display : toSource(display); return { x: (point.x - clip.x) / scale / per.x, y: (point.y - clip.y) / scale / per.y } },
    }
  }
  /** 选中的路径的各个锚点在画面上的位置（千分比），可以拖动；有旋转时不显示。 */
  const pathNodes = computed(() => {
    void context.presentedTime.value
    const clip = context.selected.value
    if (!clip || clip.kind !== 'path' || (clip.rotation ?? 0) !== 0 || !layerBox.value) return []
    const { place } = pathSpace(clip)
    return (clip.nodes ?? []).map(node => place(node.x, node.y))
  })
  function dragPathNode(e: PointerEvent, index: number) {
    const clip = context.selected.value, node = clip?.nodes?.[index]
    if (!clip || !node || !editable()) return
    context.pause(); context.remember()
    const { scale, pick } = pathSpace(clip)
    if (e.altKey) {
      // 按住 Alt：从锚点拖出一对对称的曲线手柄；只点一下不拖，就去掉手柄变回尖角
      delete node.inX; delete node.inY; delete node.outX; delete node.outY; context.paint()
      context.startPointerOperation(event => {
        const { x, y } = pick(event)
        if (Math.hypot(x - node.x, y - node.y) * scale < 0.006) { delete node.inX; delete node.inY; delete node.outX; delete node.outY }
        else { node.outX = x; node.outY = y; node.inX = node.x * 2 - x; node.inY = node.y * 2 - y }
        context.paint()
      })
      return
    }
    context.startPointerOperation(event => {
      const { x, y } = pick(event), dx = x - node.x, dy = y - node.y
      // 手柄跟着锚点一起移动，曲线的形状不变
      if (node.inX !== undefined) { node.inX += dx; node.inY! += dy }
      if (node.outX !== undefined) { node.outX += dx; node.outY! += dy }
      node.x = x; node.y = y; context.paint()
    })
  }

  /** 选中路径的曲线手柄在画面上的位置（0–1），连同它所属锚点的位置；有旋转时不显示。 */
  const pathHandles = computed(() => {
    void context.presentedTime.value
    const clip = context.selected.value
    if (!clip || clip.kind !== 'path' || (clip.rotation ?? 0) !== 0 || !layerBox.value) return []
    const { place } = pathSpace(clip)
    return (clip.nodes ?? []).flatMap((node, index) => {
      const anchor = place(node.x, node.y), handles: Array<{ index: number; side: 'in' | 'out'; anchor: Point; x: number; y: number }> = []
      if (node.inX !== undefined) handles.push({ index, side: 'in', anchor, ...place(node.inX, node.inY!) })
      if (node.outX !== undefined) handles.push({ index, side: 'out', anchor, ...place(node.outX, node.outY!) })
      return handles
    })
  })
  function dragPathHandle(e: PointerEvent, index: number, side: 'in' | 'out') {
    const clip = context.selected.value, node = clip?.nodes?.[index]
    if (!clip || !node || !editable()) return
    context.pause(); context.remember()
    const { pick } = pathSpace(clip)
    const [thisX, thisY, otherX, otherY] = side === 'in' ? ['inX', 'inY', 'outX', 'outY'] as const : ['outX', 'outY', 'inX', 'inY'] as const
    const otherLength = node[otherX] === undefined ? 0 : Math.hypot(node[otherX]! - node.x, node[otherY]! - node.y)
    context.startPointerOperation(event => {
      const { x, y } = pick(event), length = Math.hypot(x - node.x, y - node.y)
      node[thisX] = x; node[thisY] = y
      // 另一侧的手柄跟着转到正对面（长度不变），曲线在锚点处保持平滑；按住 Alt 只动这一侧
      if (!event.altKey && otherLength > 0 && length > 0) { node[otherX] = node.x - (x - node.x) / length * otherLength; node[otherY] = node.y - (y - node.y) / length * otherLength }
      context.paint()
    })
  }
  /** 删除一个锚点；路径至少保留两个。 */
  function removePathNode(index: number) {
    const clip = context.selected.value
    if (!clip?.nodes || clip.nodes.length <= 2 || !clip.nodes[index] || !editable()) return
    context.pause(); context.remember()
    clip.nodes.splice(index, 1)
    if (clip.nodes.length < 3) clip.closed = false
    context.paint()
  }

  // ---------- 图片素材 ----------
  const loadImage = (path: string) => new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image); image.onerror = () => reject(new Error(path))
    image.src = /^(data:|blob:|https?:)/i.test(path) ? path : convertFileSrc(path)
  })
  const isBrowserMockEnv = () =>
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__SHIBACAST_BROWSER_MOCK__ || !('__TAURI_INTERNALS__' in window))

  function pickBrowserImageFiles(multiple: boolean): Promise<File[]> {
    return new Promise(resolve => {
      if (typeof document === 'undefined') { resolve([]); return }
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml'
      input.multiple = multiple
      input.style.display = 'none'
      document.body.appendChild(input)
      let settled = false
      const finish = (files: File[]) => {
        if (settled) return
        settled = true
        window.removeEventListener('focus', onWindowFocus)
        input.remove()
        resolve(files)
      }
      const onWindowFocus = () => setTimeout(() => { if (!settled && !input.files?.length) finish([]) }, 400)
      input.addEventListener('change', () => finish(Array.from(input.files ?? [])), { once: true })
      input.addEventListener('cancel', () => finish([]), { once: true })
      window.addEventListener('focus', onWindowFocus, { once: true })
      input.click()
    })
  }

  /** 把工程里用到的图片都加载好。画一帧是同步的，只能用已经加载好的图片，所以打开工程和导出之前都要先调用。 */
  async function prepareImages(p: EditorProject | null = project.value) {
    const missing = (p?.assets ?? []).filter(asset => !hasLayerImage(asset.id))
    await Promise.all(missing.map(asset => loadImage(asset.path).then(image => setLayerImage(asset.id, image), () => {})))
    if (missing.length) context.paint()
  }
  async function pickAndLoadImageAssets(multiple: boolean): Promise<ProjectAsset[]> {
    const p = project.value
    if (!p || exporting.value) return []
    const picked = await open({
      multiple,
      title: context.t('media.importImage'),
      filters: [{ name: context.t('media.imageFiles'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'] }],
    }).catch(() => null)
    let entries: Array<{ name: string; path: string }> = (Array.isArray(picked) ? picked : picked ? [picked] : [])
      .map(String)
      .map(path => ({
        name: /^data:/i.test(path) ? context.t('editor.scene3dBackdropImage') : (path.split(/[\\/]/).pop() || path),
        path,
      }))

    if (!entries.length && isBrowserMockEnv()) {
      const files = await pickBrowserImageFiles(multiple)
      entries = files.map(file => ({ name: file.name, path: URL.createObjectURL(file) }))
    }
    return addImageEntries(p, entries)
  }
  /** 把已知位置的图片加入素材；已经有同一张就直接用它。 */
  async function addImageAssetFromPath(path: string): Promise<ProjectAsset | null> {
    const p = project.value
    if (!p || exporting.value) return null
    const existing = p.assets?.find(asset => asset.path === path)
    if (existing && hasLayerImage(existing.id)) { context.remember(); return existing }
    return (await addImageEntries(p, [{ name: path.split(/[\\/]/).pop() || path, path }]))[0] ?? null
  }
  async function addImageEntries(p: EditorProject, entries: Array<{ name: string; path: string }>): Promise<ProjectAsset[]> {
    if (!entries.length) return []
    const loaded: Array<{ asset: ProjectAsset; image: HTMLImageElement }> = []
    for (const entry of entries) {
      try {
        const image = await loadImage(entry.path)
        loaded.push({
          image,
          asset: {
            id: makeId(),
            kind: 'image',
            name: entry.name,
            path: entry.path,
            width: image.naturalWidth || 1,
            height: image.naturalHeight || 1,
          },
        })
      } catch {
        context.notify(context.t('media.importFailed', { name: entry.name }), true)
      }
    }
    if (!loaded.length || project.value !== p) return []
    context.remember()
    const assets = (p.assets ??= [])
    for (const { asset, image } of loaded) {
      assets.push(asset)
      setLayerImage(asset.id, image)
    }
    return loaded.map(item => item.asset)
  }
  async function importImages() {
    await pickAndLoadImageAssets(true)
  }
  async function importSingleImageAsset(): Promise<ProjectAsset | null> {
    const list = await pickAndLoadImageAssets(false)
    return list[0] ?? null
  }
  /** 把一张图片素材放到画面上：宽度占画面的 30%，高度按图片比例。 */
  function addAsset(asset: ProjectAsset) {
    const p = project.value
    if (!p) return
    const width = 0.3, height = width * (asset.height / asset.width) * (p.source.width / p.source.height)
    addClip({ kind: 'image', asset: asset.id, space: 'screen', width, height: Math.min(height, 0.9), text: asset.name })
  }
  /** 从项目里移除一张素材，连同时间轴上用到它的片段。 */
  function removeAsset(asset: ProjectAsset) {
    const p = project.value
    if (!p?.assets || exporting.value) return
    context.remember()
    for (const clip of allAnnotations(p).filter(item => item.asset === asset.id)) { const home = findAnnotation(p, clip.id); if (home) home.list.splice(home.list.indexOf(clip), 1) }
    if (p.scene3d?.backgroundImage === asset.id) {
      delete p.scene3d.backgroundImage
      if (p.scene3d.backdrop === 'image') p.scene3d.backdrop = 'obsidian'
    }
    p.assets = p.assets.filter(item => item.id !== asset.id)
    if (!p.assets.length) delete p.assets
    setLayerImage(asset.id, null); context.paint()
  }

  return { addClip, addPreset, setSpace, layerBox, layerQuad, textEditStyle, updateLayerBox, canRotate, dragLayer, resizeLayer, rotateLayer, hitTest, createShape,
    alignSelected, pathHandles, dragPathHandle, removePathNode,
    penDraft, penDown, penMove, penUp, cancelPen, finishPen, penPath, penPreview, pathNodes, dragPathNode, prepareImages, importImages, importSingleImageAsset, addImageAssetFromPath, addAsset, removeAsset }
}

/** 时间轴上片段显示的名字：文字显示内容，其它显示类型。 */
export function layerLabel(clip: AnnotationClip, t: (key: string) => string): string {
  const kind = clip.kind ?? 'text'
  if (kind === 'text') return clip.text
  if (kind === 'shape') return clip.shape === 'badge' ? `${t('layer.shape.badge')} ${clip.text}` : t(`layer.shape.${clip.shape ?? 'rect'}`)
  if (kind === 'path') return t('layer.path')
  return clip.text || t('layer.image')
}
