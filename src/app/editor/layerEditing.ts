// 图层片段在预览区里的编辑：从预设添加、点选、移动 / 缩放 / 旋转、拖出形状、钢笔画路径、导入图片。
// 从 RecordingEditor.vue 里分出来的：只通过传进来的状态和操作与编辑器打交道。
import { computed, ref, type ComputedRef, type Ref } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { displayToSourceNormalized, frameProjector3D, hasLayerImage, sampleFrame, setLayerImage, sourceToDisplayNormalized } from '@/shared/editor/engine'
import { drawLayerClip, textFont, type LayerBounds } from '@/shared/editor/layers'
import { allAnnotations, clamp, computeVideoContentRect, findAnnotation, makeId, type AnnotationClip, type EditorProject, type PathNode, type Point, type ProjectAsset, type ShapeType } from '@/shared/editor/model'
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
  const toSource = (point: Point): Point => project.value ? displayToSourceNormalized(project.value, context.presentedTime.value, point) : point
  const toDisplay = (point: Point): Point => project.value ? sourceToDisplayNormalized(project.value, context.presentedTime.value, point) : point
  const pointerPoint = (event: PointerEvent | MouseEvent): Point => {
    const rect = context.canvas.value!.getBoundingClientRect()
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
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
    const zoom = camera().zoom, point = space === 'screen' ? toDisplay(clip) : toSource(clip), factor = space === 'screen' ? zoom : 1 / zoom
    clip.x = clamp(point.x); clip.y = clamp(point.y); clip.space = space
    if (clip.width !== undefined) clip.width *= factor
    if (clip.height !== undefined) clip.height *= factor
    if (clip.kind === 'path') clip.scale = clamp((clip.scale ?? 1) * factor, 0.05, 20)
    context.paint()
  }

  // ---------- 选中时的变换框 ----------
  /** 选中片段在预览里的范围（百分比 + 旋转角度），用来摆放变换框；不在当前画面里时为 null。 */
  const layerBox = ref<{ left: string; top: string; width: string; height: string; transform: string } | null>(null)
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
      width, height, zoom, time: at,
      display: point => {
        const uv = { x: (point.x - c.x) * c.zoom + 0.5, y: (point.y - c.y) * c.zoom + 0.5 }
        if (!projector) return { x: contentRect.x + uv.x * contentRect.w, y: contentRect.y + uv.y * contentRect.h }
        const pt = projector.projectViewport(uv.x, uv.y)
        return { x: pt.x, y: pt.y }
      },
    }, true)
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
    const rect = context.canvas.value!.getBoundingClientRect(), start = { x: clip.x, y: clip.y }, k = clip.space === 'screen' ? 1 : camera().zoom
    context.startPointerOperation(event => {
      let x = start.x + (event.clientX - e.clientX) / rect.width / k, y = start.y + (event.clientY - e.clientY) / rect.height / k
      // 固定在画面上的片段靠近正中时对齐到中线
      if (clip.space === 'screen' && !event.altKey) { if (Math.abs(x - 0.5) < 0.012) x = 0.5; if (Math.abs(y - 0.5) < 0.012) y = 0.5 }
      clip.x = clamp(x); clip.y = clamp(y); context.paint()
    })
  }
  /** 拖四个角：文字和路径等比缩放，形状和图片改宽高（按住 Shift 保持比例；图片默认保持比例）。 */
  function resizeLayer(e: PointerEvent) {
    const clip = context.selected.value, bounds = lastBounds
    if (!clip || !bounds || !editable()) return
    context.pause(); context.remember()
    const rect = context.canvas.value!.getBoundingClientRect(), scaleX = rect.width / bounds.canvasWidth, scaleY = rect.height / bounds.canvasHeight
    const center = { x: rect.left + bounds.cx * scaleX, y: rect.top + bounds.cy * scaleY }, angle = -bounds.rotation * Math.PI / 180
    const local = (event: PointerEvent) => {
      const dx = event.clientX - center.x, dy = event.clientY - center.y
      return { x: dx * Math.cos(angle) - dy * Math.sin(angle), y: dx * Math.sin(angle) + dy * Math.cos(angle) }
    }
    const first = local(e), reach = Math.max(6, Math.hypot(first.x, first.y))
    const start = { fontSize: clip.fontSize, scale: clip.scale ?? 1, width: clip.width ?? 0.2, height: clip.height ?? 0.12 }
    const kind = clip.kind ?? 'text', k = clip.space === 'screen' ? 1 : camera().zoom
    context.startPointerOperation(event => {
      const now = local(event), ratio = Math.max(0.05, Math.hypot(now.x, now.y) / reach)
      if (kind === 'text') clip.fontSize = clamp(Math.round(start.fontSize * ratio), 8, 256)
      else if (kind === 'path') clip.scale = clamp(start.scale * ratio, 0.05, 20)
      else if (kind === 'image' ? !event.shiftKey : event.shiftKey || clip.shape === 'badge') { clip.width = clamp(start.width * ratio, -4, 4); clip.height = clamp(start.height * ratio, -4, 4) }
      else {
        // 以中心为基准：角拖到哪里，宽高就是到中心距离的两倍；直线和箭头保留原来的方向
        clip.width = (Math.sign(start.width) || 1) * clamp(2 * Math.abs(now.x) / rect.width / k, 0.005, 4)
        clip.height = (Math.sign(start.height) || 1) * clamp(2 * Math.abs(now.y) / rect.height / k, clip.shape === 'line' || clip.shape === 'arrow' ? 0 : 0.005, 4)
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
    const angleOf = (event: PointerEvent) => Math.atan2(event.clientY - center.y, event.clientX - center.x) * 180 / Math.PI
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
      const angle = -bounds.rotation * Math.PI / 180, dx = px - bounds.cx, dy = py - bounds.cy
      const x = dx * Math.cos(angle) - dy * Math.sin(angle), y = dx * Math.sin(angle) + dy * Math.cos(angle)
      const slack = 6 * canvas.width / Math.max(1, canvas.getBoundingClientRect().width)
      if (Math.abs(x) <= bounds.width / 2 + slack && Math.abs(y) <= bounds.height / 2 + slack) return clip.id
    }
    return null
  }

  // ---------- 对齐和分布 ----------
  /** 选中一个片段时对齐到画面；选中多个时互相对齐（以它们合起来的范围为准），三个以上可以等距分布。 */
  function alignSelected(mode: AlignMode) {
    const canvas = context.canvas.value, ctx = canvas?.getContext('2d'), clips = context.selectedClips.value
    if (!canvas || !ctx || !clips.length || exporting.value) return
    const W = canvas.width, H = canvas.height, zoom = camera().zoom
    const boxes = clips.flatMap(clip => {
      const bounds = measure(ctx, clip, W, H)
      if (!bounds) return []
      // 旋转过的片段按它转完之后占的范围算
      const angle = bounds.rotation * Math.PI / 180
      const w = Math.abs(bounds.width * Math.cos(angle)) + Math.abs(bounds.height * Math.sin(angle)), h = Math.abs(bounds.width * Math.sin(angle)) + Math.abs(bounds.height * Math.cos(angle))
      return [{ clip, cx: bounds.cx, cy: bounds.cy, left: bounds.cx - w / 2, right: bounds.cx + w / 2, top: bounds.cy - h / 2, bottom: bounds.cy + h / 2 }]
    })
    const spacing = mode === 'hspace' || mode === 'vspace'
    if (!boxes.length || (spacing && boxes.length < 3)) return
    context.pause(); context.remember()
    const move = (box: typeof boxes[number], dx: number, dy: number) => {
      const k = box.clip.space === 'screen' ? 1 : zoom
      box.clip.x = clamp(box.clip.x + dx / W / k); box.clip.y = clamp(box.clip.y + dy / H / k)
    }
    if (spacing) {
      const key = mode === 'hspace' ? 'cx' : 'cy'
      const sorted = [...boxes].sort((a, b) => a[key] - b[key]), first = sorted[0][key], step = (sorted[sorted.length - 1][key] - first) / (sorted.length - 1)
      sorted.forEach((box, index) => { const delta = first + step * index - box[key]; if (mode === 'hspace') move(box, delta, 0); else move(box, 0, delta) })
    } else {
      const frame = boxes.length === 1 ? { left: 0, right: W, top: 0, bottom: H } : {
        left: Math.min(...boxes.map(box => box.left)), right: Math.max(...boxes.map(box => box.right)),
        top: Math.min(...boxes.map(box => box.top)), bottom: Math.max(...boxes.map(box => box.bottom)),
      }
      for (const box of boxes) {
        if (mode === 'left') move(box, frame.left - box.left, 0)
        else if (mode === 'right') move(box, frame.right - box.right, 0)
        else if (mode === 'hcenter') move(box, (frame.left + frame.right) / 2 - box.cx, 0)
        else if (mode === 'top') move(box, 0, frame.top - box.top)
        else if (mode === 'bottom') move(box, 0, frame.bottom - box.bottom)
        else move(box, 0, (frame.top + frame.bottom) / 2 - box.cy)
      }
    }
    context.paint()
  }

  // ---------- 拖出形状 ----------
  /** 用形状工具从 a 拖到 b（都是画面上的位置 0–1）后，建一个对应的片段。太小的不建，返回 false。 */
  function createShape(tool: ShapeTool, a: Point, b: Point): boolean {
    const line = tool === 'line' || tool === 'arrow'
    if (line ? Math.hypot(a.x - b.x, a.y - b.y) < 0.02 : Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01) return false
    const zoom = camera().zoom, center = toSource({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
    // 直线和箭头保留方向（从起点指向终点），其它形状只要大小
    const width = (line ? b.x - a.x : Math.abs(b.x - a.x)) / zoom, height = (line ? b.y - a.y : Math.abs(b.y - a.y)) / zoom
    return !!addClip({ kind: 'shape', shape: tool as ShapeType, ...SHAPE_DEFAULTS[tool], x: clamp(center.x), y: clamp(center.y), width, height })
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
    const relative: PathNode[] = source.map(({ anchor, out, incoming }) => ({
      x: anchor.x - center.x, y: anchor.y - center.y,
      ...(out ? { outX: out.x - center.x, outY: out.y - center.y } : {}), ...(incoming ? { inX: incoming.x - center.x, inY: incoming.y - center.y } : {}),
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
  /** 选中的路径的各个锚点在画面上的位置（千分比），可以拖动；有旋转时不显示。 */
  const pathNodes = computed(() => {
    void context.presentedTime.value
    const clip = context.selected.value
    if (!clip || clip.kind !== 'path' || (clip.rotation ?? 0) !== 0 || !layerBox.value) return []
    const scale = clip.scale ?? 1, screen = clip.space === 'screen'
    return (clip.nodes ?? []).map(node => {
      const point = { x: clip.x + node.x * scale, y: clip.y + node.y * scale }
      return screen ? point : toDisplay(point)
    })
  })
  function dragPathNode(e: PointerEvent, index: number) {
    const clip = context.selected.value, node = clip?.nodes?.[index]
    if (!clip || !node || !editable()) return
    context.pause(); context.remember()
    const scale = clip.scale ?? 1, screen = clip.space === 'screen'
    if (e.altKey) {
      // 按住 Alt：从锚点拖出一对对称的曲线手柄；只点一下不拖，就去掉手柄变回尖角
      delete node.inX; delete node.inY; delete node.outX; delete node.outY; context.paint()
      context.startPointerOperation(event => {
        const display = pointerPoint(event), point = screen ? display : toSource(display)
        const x = (point.x - clip.x) / scale, y = (point.y - clip.y) / scale
        if (Math.hypot(x - node.x, y - node.y) * scale < 0.006) { delete node.inX; delete node.inY; delete node.outX; delete node.outY }
        else { node.outX = x; node.outY = y; node.inX = node.x * 2 - x; node.inY = node.y * 2 - y }
        context.paint()
      })
      return
    }
    context.startPointerOperation(event => {
      const display = pointerPoint(event), point = screen ? display : toSource(display)
      const x = (point.x - clip.x) / scale, y = (point.y - clip.y) / scale, dx = x - node.x, dy = y - node.y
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
    const scale = clip.scale ?? 1, screen = clip.space === 'screen'
    const place = (x: number, y: number) => { const point = { x: clip.x + x * scale, y: clip.y + y * scale }; return screen ? point : toDisplay(point) }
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
    const scale = clip.scale ?? 1, screen = clip.space === 'screen'
    const [thisX, thisY, otherX, otherY] = side === 'in' ? ['inX', 'inY', 'outX', 'outY'] as const : ['outX', 'outY', 'inX', 'inY'] as const
    const otherLength = node[otherX] === undefined ? 0 : Math.hypot(node[otherX]! - node.x, node[otherY]! - node.y)
    context.startPointerOperation(event => {
      const display = pointerPoint(event), point = screen ? display : toSource(display)
      const x = (point.x - clip.x) / scale, y = (point.y - clip.y) / scale, length = Math.hypot(x - node.x, y - node.y)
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
    if (!loaded.length) return []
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

  return { addClip, addPreset, setSpace, layerBox, textEditStyle, updateLayerBox, canRotate, dragLayer, resizeLayer, rotateLayer, hitTest, createShape,
    alignSelected, pathHandles, dragPathHandle, removePathNode,
    penDraft, penDown, penMove, penUp, cancelPen, finishPen, penPath, penPreview, pathNodes, dragPathNode, prepareImages, importImages, importSingleImageAsset, addAsset, removeAsset }
}

/** 时间轴上片段显示的名字：文字显示内容，其它显示类型。 */
export function layerLabel(clip: AnnotationClip, t: (key: string) => string): string {
  const kind = clip.kind ?? 'text'
  if (kind === 'text') return clip.text
  if (kind === 'shape') return clip.shape === 'badge' ? `${t('layer.shape.badge')} ${clip.text}` : t(`layer.shape.${clip.shape ?? 'rect'}`)
  if (kind === 'path') return t('layer.path')
  return clip.text || t('layer.image')
}
