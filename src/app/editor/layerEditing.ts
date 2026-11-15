// 图层片段在预览区里的编辑：从预设添加、点选、移动 / 缩放 / 旋转、拖出形状、钢笔画路径、导入图片。
// 从 RecordingEditor.vue 里分出来的：只通过传进来的状态和操作与编辑器打交道。
import { computed, ref, type ComputedRef, type Ref } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { hasLayerImage, sampleFrame, setLayerImage } from '@/shared/editor/engine'
import { drawLayerClip, type LayerBounds } from '@/shared/editor/layers'
import { allAnnotations, clamp, findAnnotation, makeId, type AnnotationClip, type EditorProject, type PathNode, type Point, type ProjectAsset, type ShapeType } from '@/shared/editor/model'
import type { LayerPreset } from './presets'

/** 预览区里可以拖出来的形状工具。 */
export type ShapeTool = 'rect' | 'ellipse' | 'line' | 'arrow' | 'highlight' | 'spotlight' | 'blur' | 'mosaic'
export const SHAPE_TOOLS: ShapeTool[] = ['rect', 'ellipse', 'line', 'arrow', 'highlight', 'spotlight', 'blur', 'mosaic']
export const isShapeTool = (tool: string): tool is ShapeTool => (SHAPE_TOOLS as string[]).includes(tool)

/** 各种形状刚画出来时的样子（颜色、线宽等）。 */
const SHAPE_DEFAULTS: Record<ShapeTool, Partial<AnnotationClip>> = {
  rect: { color: '#f29a38', fill: '', stroke: '#f29a38', strokeWidth: 5, radius: 6 },
  ellipse: { color: '#ff5d5d', fill: '', stroke: '#ff5d5d', strokeWidth: 5 },
  line: { color: '#ffffff', stroke: '#ffffff', strokeWidth: 6 },
  arrow: { color: '#ff5d5d', stroke: '#ff5d5d', strokeWidth: 8 },
  highlight: { color: '#ffd43b', strokeWidth: 5, radius: 14 },
  spotlight: { color: '#000000', fill: '#000000', fillOpacity: 0.62, radius: 12 },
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
  /** 画面上的位置（0–1）换算成录屏里的位置，和反过来。 */
  const toSource = (point: Point): Point => { const c = camera(); return { x: c.x + (point.x - 0.5) / c.zoom, y: c.y + (point.y - 0.5) / c.zoom } }
  const toDisplay = (point: Point): Point => { const c = camera(); return { x: (point.x - c.x) * c.zoom + 0.5, y: (point.y - c.y) * c.zoom + 0.5 } }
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
  let lastBounds: (LayerBounds & { canvasWidth: number; canvasHeight: number }) | null = null
  const measure = (ctx: CanvasRenderingContext2D, clip: AnnotationClip, width: number, height: number) => {
    const c = camera()
    return drawLayerClip(ctx, clip, { width, height, zoom: c.zoom, time: context.presentedTime.value, display: point => ({ x: ((point.x - c.x) * c.zoom + 0.5) * width, y: ((point.y - c.y) * c.zoom + 0.5) * height }) }, true)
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
    context.startPointerOperation(event => {
      const display = pointerPoint(event), point = screen ? display : toSource(display)
      const x = (point.x - clip.x) / scale, y = (point.y - clip.y) / scale, dx = x - node.x, dy = y - node.y
      // 手柄跟着锚点一起移动，曲线的形状不变
      if (node.inX !== undefined) { node.inX += dx; node.inY! += dy }
      if (node.outX !== undefined) { node.outX += dx; node.outY! += dy }
      node.x = x; node.y = y; context.paint()
    })
  }

  // ---------- 图片素材 ----------
  const loadImage = (path: string) => new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image); image.onerror = () => reject(new Error(path))
    image.src = convertFileSrc(path)
  })
  /** 把工程里用到的图片都加载好。画一帧是同步的，只能用已经加载好的图片，所以打开工程和导出之前都要先调用。 */
  async function prepareImages(p: EditorProject | null = project.value) {
    const missing = (p?.assets ?? []).filter(asset => !hasLayerImage(asset.id))
    await Promise.all(missing.map(asset => loadImage(asset.path).then(image => setLayerImage(asset.id, image), () => {})))
    if (missing.length) context.paint()
  }
  async function importImages() {
    const p = project.value
    if (!p || exporting.value) return
    const picked = await open({ multiple: true, title: context.t('media.importImage'), filters: [{ name: context.t('media.imageFiles'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'] }] }).catch(() => null)
    const paths = (Array.isArray(picked) ? picked : picked ? [picked] : []).map(String)
    if (!paths.length) return
    const loaded: Array<{ asset: ProjectAsset; image: HTMLImageElement }> = []
    for (const path of paths) {
      try {
        const image = await loadImage(path)
        loaded.push({ image, asset: { id: makeId(), kind: 'image', name: path.split(/[\\/]/).pop() || path, path, width: image.naturalWidth || 1, height: image.naturalHeight || 1 } })
      } catch { context.notify(context.t('media.importFailed', { name: path.split(/[\\/]/).pop() || path }), true) }
    }
    if (!loaded.length) return
    context.remember()
    const assets = (p.assets ??= [])
    for (const { asset, image } of loaded) { assets.push(asset); setLayerImage(asset.id, image) }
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
    p.assets = p.assets.filter(item => item.id !== asset.id)
    if (!p.assets.length) delete p.assets
    setLayerImage(asset.id, null); context.paint()
  }

  return { addClip, addPreset, setSpace, layerBox, updateLayerBox, canRotate, dragLayer, resizeLayer, rotateLayer, hitTest, createShape,
    penDraft, penDown, penMove, penUp, cancelPen, finishPen, penPath, penPreview, pathNodes, dragPathNode, prepareImages, importImages, addAsset, removeAsset }
}

/** 时间轴上片段显示的名字：文字显示内容，其它显示类型。 */
export function layerLabel(clip: AnnotationClip, t: (key: string) => string): string {
  const kind = clip.kind ?? 'text'
  if (kind === 'text') return clip.text
  if (kind === 'shape') return clip.shape === 'badge' ? `${t('layer.shape.badge')} ${clip.text}` : t(`layer.shape.${clip.shape ?? 'rect'}`)
  if (kind === 'path') return t('layer.path')
  return clip.text || t('layer.image')
}
