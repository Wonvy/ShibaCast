import { drawSculptedCap, drawSolidCursor, isSolidCursor, SCULPTED_CAPS, type CursorPress, type SculptedCaps } from './inputLooks'
import { KEY_SYMBOLS, splitShortcut } from './keyNames'
import { drawLayerClip, type LayerEnv } from './layers'
import { preparePointer, type SharpPointerSource } from './pointerImage'
import { clamp, computeVideoContentRect, defaultScene3D, makeId, normalizeMouseEvents, resolveCanvasDimensions, validateProject, defaultClickEffects, KEY_HINT_SCALE_MAX, KEY_HINT_SCALE_MIN } from './model'
import type { AnnotationClip, CameraClip, ClickClip, CursorSnapshot, Easing, EditorProject, FrameState, KeyEvent, MediaSource, MotionClip, Point, RawKeyEvent, RawMouseEvent, ShortcutStyle, CursorShape, KeyHintLayout } from './model'
import { createProjector3D, layerSurface, drawStageBackdrop, renderOutroCard3D, renderScene3DStage, resolvePose3D, smootherstep, stepCriticallyDampedSpring, type Projector3D, type ResolvedPose3D } from './scene3d'
export * from './model'
export * from './scene3d'
const pointerImages = new Map<string, CanvasImageSource>()
/** 把录下来的指针图都准备好（包括放大也清晰的版本）。sharpSource 用来向系统要高清的系统指针。 */
export async function prepareCursorImages(project: EditorProject, sharpSource?: SharpPointerSource): Promise<void> {
  // 同一张图可能对应好几条记录，取第一个认得出的指针类型
  const images = new Map<string, string | undefined>()
  for (const { cursorImage, cursorState } of project.originalEvents) if (cursorImage?.image_data) {
    const known = cursorState === 'unknown' ? undefined : cursorState
    images.set(cursorImage.image_data, images.get(cursorImage.image_data) ?? known)
  }
  await Promise.all([...images].filter(([data]) => !pointerImages.has(data)).map(async ([data, state]) => {
    try { pointerImages.set(data, await preparePointer(data, state, sharpSource)) }
    catch { throw new Error(translate('editor.cursorImageFailed', '无法解码录制的鼠标指针图像')) }
  }))
}
const cursorTimelineCache = new WeakMap<EditorProject['originalEvents'], { length: number; items: Array<{ time: number; state?: string; image?: CursorSnapshot }> }>()
function recordedCursor(p: EditorProject, time: number) {
  let cache = cursorTimelineCache.get(p.originalEvents)
  if (!cache || cache.length !== p.originalEvents.length) {
    let state: string | undefined, image: CursorSnapshot | undefined
    const items: Array<{ time: number; state?: string; image?: CursorSnapshot }> = []
    for (const event of p.originalEvents) if (event.cursorState || event.cursorImage) {
      state = event.cursorState ?? state; image = event.cursorImage ?? image
      items.push({ time: event.time, state, image })
    }
    cache = { length: p.originalEvents.length, items }; cursorTimelineCache.set(p.originalEvents, cache)
  }
  let lo = 0, hi = cache.items.length
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (cache.items[mid].time <= time) lo = mid + 1; else hi = mid }
  return lo ? cache.items[lo - 1] : { state: 'arrow', image: undefined }
}

export function ease(t: number, easing: Easing): number {
  t = clamp(t)
  switch (easing) {
    case 'linear': return t
    case 'easeOut': return 1 - Math.pow(1 - t, 3)
    case 'spring': return t === 0 || t === 1 ? t : 1 - Math.pow(1 - t, 3) * Math.cos(t * Math.PI * 3)
    default: return t * t * (3 - 2 * t)
  }
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const pointMix = (a: Point, b: Point, t: number): Point => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) })
const clickTypes = new Set(['click', 'double_click', 'right_click', 'middle_click', 'x_button1_click', 'x_button2_click'])
export const clickButton = (event: { button?: string; eventType?: string }) => event.button ?? ({ right_click: 'right', middle_click: 'middle', x_button1_click: 'x_button1', x_button2_click: 'x_button2' }[event.eventType || ''] ?? 'left')
export const clickLabel = (event: { button?: string; gesture?: string }) => {
  if (event.gesture === 'wheel-up') return translate('editor.click.wheelUp', '滚轮上翻')
  if (event.gesture === 'wheel-down') return translate('editor.click.wheelDown', '滚轮下翻')
  const id = clickButton(event)
  const names: Record<string, string> = { left: '左键', right: '右键', middle: '中键', x_button1: '侧键 1', x_button2: '侧键 2' }
  const button = id in names ? translate(`editor.click.${id}`, names[id]) : translate('editor.click.mouse', '鼠标')
  if (event.gesture === 'double') return translate('editor.click.double', '{button}双击', { button })
  if (event.gesture === 'hold') return translate('editor.click.hold', '{button}长按', { button })
  return translate('editor.click.single', '{button}单击', { button })
}
/** Presentation events preserve the original clicks used by capture and camera generation. */
export function mouseTrackEvents(project: EditorProject): ClickClip[] {
  const result: ClickClip[] = []
  for (const click of [...project.clicks].sort((a, b) => a.time - b.time)) {
    const button = clickButton(click)
    const next = project.originalEvents.find(e => e.time > click.time && clickButton(e) === button && (clickTypes.has(e.eventType) || e.eventType === 'drag_end'))
    const end = next?.eventType === 'drag_end' ? next.time : undefined
    const item: ClickClip = { ...click, end, gesture: end !== undefined && end - click.time >= .5 ? 'hold' : 'single' }
    const previous = result[result.length - 1]
    if (item.gesture === 'single' && previous?.gesture === 'single' && previous.end !== undefined && previous.end <= click.time && clickButton(previous) === button && click.time - previous.time <= .5 && Math.abs(click.x - previous.x) * project.source.width <= 4 && Math.abs(click.y - previous.y) * project.source.height <= 4) {
      previous.gesture = 'double'; previous.end = end ?? click.time
    } else result.push(item)
  }
  for (const event of project.originalEvents) {
    if (event.eventType !== 'wheel' || !event.delta || event.time > project.source.duration) continue
    result.push({ id: `wheel-${event.id}`, time: event.time, x: event.x, y: event.y, delta: event.delta, gesture: event.delta > 0 ? 'wheel-up' : 'wheel-down', enabled: true, origin: 'auto' })
  }
  return result.sort((a, b) => a.time - b.time)
}
export function mouseTrackColor(event: ClickClip): string {
  if (event.gesture?.startsWith('wheel')) return '#5ed9ba'
  const palette = event.button === 'right' ? ['#f59e0b', '#ffd08a', '#c76b18'] : ['#5f93ff', '#a8ceff', '#3560bb']
  return palette[event.gesture === 'double' ? 1 : event.gesture === 'hold' ? 2 : 0]
}

// 界面文字翻译函数。引擎不直接依赖界面的多语言模块（测试会单独加载引擎），
// 由界面在启动时注入；没有注入时使用下面写在代码里的中文。
let translate = (_key: string, fallback: string, params?: Record<string, string | number>): string =>
  params ? fallback.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match)) : fallback
export function setEngineTranslator(fn: (key: string, fallback: string, params?: Record<string, string | number>) => string): void { translate = fn }

// 快捷键提示按“录制所在的系统”显示修饰键：macOS 用键盘上印的符号（⌘ ⌥ ⌃ ⇧），其它系统用文字（Ctrl / Win / Alt）。
let macShortcutLabels = false
/** 打开一段录屏时调用：platform 取自录制元数据（capture.json 的 platform），例如 'macos'、'windows'。 */
export function setShortcutPlatform(platform?: string | null): void { macShortcutLabels = platform === 'macos' }

/** 画面上示例用的快捷键：macOS 是 ⌘ + C，其它系统是 Ctrl + C。 */
export const sampleShortcutKeys = (): string[] => [macShortcutLabels ? 'Meta+C' : 'Ctrl+C']
/** macOS 键盘上其它带符号的键 */
const MAC_KEY_SYMBOLS: Record<string, string> = {
  enter: '↩', return: '↩', backspace: '⌫', delete: '⌦', tab: '⇥', escape: '⎋', esc: '⎋', capslock: '⇪', space: '␣',
  arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', left: '←', right: '→', up: '↑', down: '↓',
}
export function formatShortcut(key: string): string {
  return splitShortcut(key).map(token => {
    const k = token.replace(/^(Key|Digit)(?=\w$)/, '')
    if (/^(Control|Ctrl)(Left|Right)?$/i.test(k)) return macShortcutLabels ? '⌃' : 'Ctrl'
    if (/^(Meta|Win|Cmd|Command)(Left|Right)?$/i.test(k)) return macShortcutLabels ? '⌘' : 'Win'
    if (/^(Alt|Option)(Left|Right)?$/i.test(k)) return macShortcutLabels ? '⌥' : 'Alt'
    if (/^Shift(Left|Right)?$/i.test(k)) return macShortcutLabels ? '⇧' : 'Shift'
    if (macShortcutLabels && MAC_KEY_SYMBOLS[k.toLowerCase()]) return MAC_KEY_SYMBOLS[k.toLowerCase()]
    return KEY_SYMBOLS[k] ?? (k.length === 1 ? k.toUpperCase() : k)
  }).join(' + ')
}

/** Pair physical key presses once. Repeats do not restart a held interval;
 * an unmatched press lasts until the recording ends. */
export function keyIntervals(events: KeyEvent[], duration: number): Array<KeyEvent & { end: number }> {
  const intervals: Array<KeyEvent & { end: number }> = []
  const held = new Map<string, typeof intervals[number]>()
  const physicalKey = (key: string) => (splitShortcut(key).pop() || key).replace(/^(Key|Digit)(?=\w$)/, '').toLowerCase()
  for (const event of events) {
    if (event.time > duration) break
    const identity = physicalKey(event.key)
    if (event.isDown) {
      if (held.has(identity)) continue
      const interval = { ...event, end: duration }
      intervals.push(interval); held.set(identity, interval)
    } else {
      const interval = held.get(identity)
      if (interval) interval.end = Math.max(interval.time, event.time)
      held.delete(identity)
    }
  }
  return intervals
}
type HeldInterval = { button: string; start: number; end: number; release: Point & { time: number; id: string } }
const heldCache = new WeakMap<EditorProject['originalEvents'], { length: number; duration: number; intervals: HeldInterval[] }>()
export function heldIntervals(p: EditorProject): HeldInterval[] {
  const cached = heldCache.get(p.originalEvents)
  if (cached?.length === p.originalEvents.length && cached.duration === p.source.duration) return cached.intervals
  const pressed = new Map<string, EditorProject['originalEvents'][number]>(), intervals: HeldInterval[] = []
  for (const e of p.originalEvents) {
    if (e.time > p.source.duration) break
    const button = clickButton(e)
    if (clickTypes.has(e.eventType) || e.eventType === 'drag_start') { if (!pressed.has(button)) pressed.set(button, e) }
    else if (e.eventType === 'drag_end' || e.eventType === 'button_up') {
      const down = pressed.get(button)
      if (down && e.time >= down.time) intervals.push({ button, start: down.time, end: e.time, release: e })
      pressed.delete(button)
    }
  }
  for (const down of pressed.values()) if (down.button || down.eventType === 'drag_start') {
    const last = p.originalEvents[p.originalEvents.length - 1]
    intervals.push({ button: clickButton(down), start: down.time, end: p.source.duration, release: { ...last, time: p.source.duration } })
  }
  intervals.sort((a, b) => a.start - b.start)
  heldCache.set(p.originalEvents, { length: p.originalEvents.length, duration: p.source.duration, intervals })
  return intervals
}

export function createProject(source: MediaSource, events: RawMouseEvent[] = [], keys: RawKeyEvent[] = []): EditorProject {
  const originalEvents = normalizeMouseEvents(events, source.width, source.height)
  const originalKeys = keys.filter(e => Number.isFinite(e.timestamp_ms) && e.timestamp_ms >= 0 && typeof e.key === 'string')
    .map((e, i) => ({ id: `source-key-${i}`, time: e.timestamp_ms / 1000, key: e.key,
      isDown: e.is_down ?? e.event_type !== 'key_up' })).sort((a, b) => a.time - b.time)
  const project: EditorProject = {
    schemaVersion: 1, id: makeId(), name: source.path.split(/[\\/]/).pop() ?? translate('editor.defaultProjectName', '录屏工程'), source: { ...source },
    settings: { style: 'natural', movementDuration: 0.4, movementSpeed: 0, easing: 'easeInOut', preserveOriginal: false,
      cameraMode: 'hold', zoom: 1.8, holdDuration: 1.5, transitionDuration: 0.45, cameraAdvance: 0, cameraSafeZone: 0.6 },
    cursor: { visible: !source.cursorBaked, size: 28, color: '#ffffff', shape: 'system', shadow: true,
      ripple: true, keyHints: true, keyHintStyle: 'dark', clickEffects: defaultClickEffects() },
    clicks: originalEvents.filter(e => clickTypes.has(e.eventType) && e.time <= source.duration)
      .map(e => ({ id: `click-${e.id}`, time: e.time, x: e.x, y: e.y, button: clickButton(e) as ClickClip['button'], enabled: true, origin: 'auto' })),
    motions: [], cameras: [], annotations: [], originalEvents, originalKeys,
  }
  return regenerate(validateProject(project))
}

/** Regeneration replaces only generated motion/camera clips. Source events and every manual edit remain intact. */
export function regenerate(project: EditorProject): EditorProject {
  const p = JSON.parse(JSON.stringify(project)) as EditorProject
  const clicks = p.clicks.filter(c => c.enabled).sort((a, b) => a.time - b.time)
  const manualMotions = p.motions.filter(c => c.origin === 'manual')
  const manualCameras = p.cameras.filter(c => c.origin === 'manual')
  const retainedMotionIds = new Set(manualMotions.map(c => c.id))
  const retainedCameraIds = new Set(manualCameras.map(c => c.id))
  const motions: MotionClip[] = []
  const cameras: CameraClip[] = []
  // The first movement starts at the first recorded point and arrives at the first click.
  const first = p.originalEvents[0]
  const held = heldIntervals(p)
  const points: Array<Point & { time: number; id: string }> = first && clicks[0] && first.time < clicks[0].time
    ? [{ ...first, id: 'initial' }, ...clicks] : [...clicks]
  points.push(...held.map(h => ({ ...h.release, id: `release-${h.release.id}` })))
  points.sort((a, b) => a.time - b.time)
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1], next = points[i]
    if (next.time <= previous.time) continue
    if (held.some(h => h.start <= previous.time && h.end >= next.time)) continue
    const distance = Math.hypot((next.x - previous.x) * p.source.width, (next.y - previous.y) * p.source.height)
    const duration = Math.min(next.time - previous.time, Math.max(0.01,
      (p.settings.movementSpeed > 0 ? distance / p.settings.movementSpeed : p.settings.movementDuration)))
    if (retainedMotionIds.has(`motion-${next.id}`)) continue
    motions.push({ id: `motion-${next.id}`, start: next.time - duration, end: next.time,
      from: { x: previous.x, y: previous.y }, to: { x: next.x, y: next.y }, easing: p.settings.easing, origin: 'auto', enabled: true })
  }
  for (let i = 0; i < clicks.length; i++) {
    const click = clicks[i], next = clicks[i + 1]
    if (click.time >= p.source.duration) continue
    const start = Math.max(0, click.time - (p.settings.cameraAdvance ?? 0))
    const nextStart = next ? Math.max(0, next.time - (p.settings.cameraAdvance ?? 0)) : p.source.duration
    const available = nextStart - start
    if (available <= 0) continue
    const transition = Math.min(p.settings.transitionDuration, available)
    // A new click interrupts the idle timer, not a compressed zoom-out/zoom-in cycle.
    // Leave a quiet full-frame interval before another click can start a new zoom.
    const cycleLength = transition * 2 + p.settings.holdDuration + (click.time - start)
    const wantsReturn = p.settings.cameraMode === 'auto-return' && available >= cycleLength + 0.75
    const length = wantsReturn ? cycleLength : available
    const returnDuration = wantsReturn ? transition : 0
    if (retainedCameraIds.has(`camera-${click.id}`)) continue
    const previous = cameras[cameras.length - 1]
    const safeZone = p.settings.cameraSafeZone ?? 0.6
    // Test against the held viewport, not the last click. Small repeated steps
    // must eventually leave the safe region instead of drifting off-screen.
    if (previous && safeZone > 0 && Math.abs(previous.end - start) < 1e-8 && previous.transitionOut === 0 &&
      !manualCameras.some(c => c.enabled && c.start < start + length && c.end > previous.start)) {
      const view = boundCamera(previous), half = safeZone / (2 * view.zoom)
      const target = boundCamera({ ...click, zoom: p.settings.zoom })
      const sameView = Math.abs(target.x - view.x) < 1e-9 && Math.abs(target.y - view.y) < 1e-9
      if (sameView || (Math.abs(click.x - view.x) <= half && Math.abs(click.y - view.y) <= half)) {
        previous.end = start + length
        previous.transitionOut = returnDuration
        previous.transitionIn = Math.min(p.settings.transitionDuration, previous.end - previous.start - returnDuration)
        continue
      }
    }
    cameras.push({ id: `camera-${click.id}`, start, end: start + length, advance: click.time - start, x: click.x, y: click.y,
      zoom: p.settings.zoom, transitionIn: Math.min(transition, length - returnDuration), transitionOut: returnDuration,
      easing: p.settings.easing, origin: 'auto', enabled: true })
  }
  p.motions = [...motions, ...manualMotions].sort((a, b) => a.start - b.start)
  p.cameras = [...cameras, ...manualCameras].sort((a, b) => a.start - b.start)
  return p
}

export type AnimationTarget = 'cameras' | 'motions'
export type AnimationPatch = Partial<EditorProject['settings']>
/** Undefined IDs explicitly means all automatic clips. An empty selection must
 * never fall through to a global operation. Selected edits preserve other clips. */
export function applyAnimationPatch(project: EditorProject, target: AnimationTarget, patch: AnimationPatch, selectedIds?: string[]): EditorProject {
  const allowed: Array<keyof AnimationPatch> = target === 'cameras'
    ? ['style', 'zoom', 'transitionDuration', 'cameraAdvance', 'easing', 'cameraSafeZone', 'cameraMode', 'holdDuration']
    : ['style', 'movementDuration', 'movementSpeed', 'easing', 'preserveOriginal']
  const filtered = Object.fromEntries(Object.entries(patch).filter(([key]) => allowed.includes(key as keyof AnimationPatch)))
  const checked = validateProject({ ...project, settings: { ...project.settings, ...filtered } })
  if (selectedIds === undefined) {
    const generated = regenerate(checked)
    if (target === 'cameras') generated.motions = checked.motions
    else generated.cameras = checked.cameras
    return generated
  }
  if (!selectedIds.length) throw new Error(translate('editor.selectClipsFirst', '请先选择要应用的动画片段'))
  const p = validateProject(project), ids = new Set(selectedIds), settings = checked.settings
  const has = (key: keyof AnimationPatch) => Object.prototype.hasOwnProperty.call(filtered, key)
  if (target === 'cameras') for (const clip of p.cameras) {
    if (!ids.has(clip.id)) continue
    if (has('cameraAdvance')) {
      const anchor = clip.start + (clip.advance ?? 0)
      clip.start = Math.min(clip.end - .001, Math.max(0, anchor - (settings.cameraAdvance ?? 0)))
      clip.advance = anchor - clip.start
      const total = clip.transitionIn + clip.transitionOut
      const factor = total > 0 ? Math.min(1, (clip.end - clip.start) / total) : 1
      clip.transitionIn *= factor; clip.transitionOut *= factor
    }
    if (has('zoom')) clip.zoom = settings.zoom
    if (has('easing')) clip.easing = settings.easing
    if (has('transitionDuration')) {
      const returning = clip.transitionOut > 0, maximum = (clip.end - clip.start) / (returning ? 2 : 1)
      clip.transitionIn = Math.min(settings.transitionDuration, maximum)
      clip.transitionOut = returning ? clip.transitionIn : 0
    }
    if (has('zoom') || has('easing') || has('transitionDuration') || has('cameraAdvance')) clip.origin = 'manual'
  }
  else for (const clip of p.motions) {
    if (!ids.has(clip.id)) continue
    if (has('easing')) clip.easing = settings.easing
    if (has('movementDuration') || has('movementSpeed')) {
      const distance = Math.hypot((clip.to.x - clip.from.x) * p.source.width, (clip.to.y - clip.from.y) * p.source.height)
      const seconds = Math.max(.01, settings.movementSpeed > 0 ? distance / settings.movementSpeed : settings.movementDuration)
      const priorClick = p.clicks.reduce((latest, c) => c.enabled && c.time < clip.end - 1e-8 ? Math.max(latest, c.time) : latest, 0)
      const priorRelease = heldIntervals(p).reduce((latest, held) => held.end < clip.end - 1e-8 ? Math.max(latest, held.end) : latest, 0)
      clip.start = Math.max(0, priorClick, priorRelease, clip.end - seconds)
    }
    if (has('easing') || has('movementDuration') || has('movementSpeed')) clip.origin = 'manual'
  }
  return validateProject(p)
}

/** A selection is expressed against the full source, regardless of current preview zoom. */
export function cameraForRect(rect: { x: number; y: number; width: number; height: number }, start: number,
  duration: number, _sourceAspect = 16 / 9): CameraClip {
  if (![rect.x, rect.y, rect.width, rect.height, start, duration].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0 || start < 0 || duration <= 0)
    throw new Error(translate('editor.invalidMarquee', '框选区域或时间无效'))
  const x1 = clamp(rect.x), y1 = clamp(rect.y), x2 = clamp(rect.x + rect.width), y2 = clamp(rect.y + rect.height)
  if (x2 <= x1 || y2 <= y1) throw new Error(translate('editor.marqueeOutside', '框选区域超出视频'))
  const zoom = clamp(Math.min(1 / (x2 - x1), 1 / (y2 - y1)), 1, 20)
  return { id: makeId(), start, end: start + duration, x: (x1 + x2) / 2, y: (y1 + y2) / 2,
    zoom, transitionIn: Math.min(0.45, duration / 3), transitionOut: Math.min(0.45, duration / 3),
    easing: 'easeInOut', origin: 'manual', enabled: true }
}

export type CropHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se'
export function cameraCropRect(camera: Point & { zoom: number }) {
  const view = boundCamera(camera), size = 1 / view.zoom
  return { x: view.x - size / 2, y: view.y - size / 2, width: size, height: size }
}

/** Normalized crop dimensions preserve the source aspect ratio. Resizing keeps
 * the opposite corner fixed and constrains the whole crop to the source. */
export function adjustCameraCrop(camera: Point & { zoom: number }, handle: CropHandle, delta: Point) {
  const rect = cameraCropRect(camera), size = rect.width
  if (handle === 'move') return { x: clamp(rect.x + delta.x, 0, 1 - size) + size / 2,
    y: clamp(rect.y + delta.y, 0, 1 - size) + size / 2, zoom: 1 / size }
  const east = handle.includes('e'), south = handle.includes('s')
  const anchorX = east ? rect.x : rect.x + size, anchorY = south ? rect.y : rect.y + size
  const dx = delta.x * (east ? 1 : -1), dy = delta.y * (south ? 1 : -1)
  const next = clamp(size + (Math.abs(dx) >= Math.abs(dy) ? dx : dy), .05,
    Math.min(east ? 1 - anchorX : anchorX, south ? 1 - anchorY : anchorY))
  return { x: anchorX + (east ? next / 2 : -next / 2), y: anchorY + (south ? next / 2 : -next / 2), zoom: clamp(1 / next, 1, 20) }
}

function originalPosition(p: EditorProject, time: number): Point {
  const events = p.originalEvents
  if (!events.length) return p.clicks[0] ?? { x: 0.5, y: 0.5 }
  let lo = 0, hi = events.length
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (events[mid].time <= time) lo = mid + 1; else hi = mid }
  if (!lo) return events[0]
  if (lo === events.length) return events[lo - 1]
  const a = events[lo - 1], b = events[lo]
  return pointMix(a, b, b.time > a.time ? clamp((time - a.time) / (b.time - a.time)) : 1)
}

function motionPosition(p: EditorProject, time: number): Point {
  if (p.settings.preserveOriginal) return originalPosition(p, time)
  const held = heldIntervals(p)
  if (held.some(h => time >= h.start && time <= h.end)) return originalPosition(p, time)
  let activeManual: MotionClip | undefined, latest: MotionClip | undefined, first: MotionClip | undefined
  const after = (a: MotionClip, b: MotionClip) => a.start > b.start || (a.start === b.start && (a.origin === 'manual' || b.origin !== 'manual'))
  for (const clip of p.motions) {
    if (!clip.enabled) continue
    if (!first || clip.start < first.start) first = clip
    if (clip.start > time) continue
    if (!latest || after(clip, latest)) latest = clip
    if (clip.origin === 'manual' && time < clip.end && (!activeManual || after(clip, activeManual))) activeManual = clip
  }
  const current = activeManual ?? latest
  const release = held.filter(h => h.end <= time).sort((a, b) => b.end - a.end)[0]
  if (release && (!current || current.start < release.end)) return release.release
  if (!current) {
    let firstClick: ClickClip | undefined
    for (const click of p.clicks) if (click.enabled && (!firstClick || click.time < firstClick.time)) firstClick = click
    return first?.from ?? firstClick ?? originalPosition(p, time)
  }
  // Clamp spring overshoot to preserve a strict A→B straight segment.
  return pointMix(current.from, current.to, clamp(ease((time - current.start) / Math.max(0.00001, current.end - current.start), current.easing)))
}

type Camera = Point & { zoom: number }
const fullCamera: Camera = { x: 0.5, y: 0.5, zoom: 1 }
const mixCamera = (a: Camera, b: Camera, t: number): Camera => ({ ...pointMix(a, b, t), zoom: mix(a.zoom, b.zoom, t) })
const boundCamera = (c: Camera): Camera => {
  const zoom = clamp(c.zoom, 1, 20), inset = 0.5 / zoom
  return { zoom, x: clamp(c.x, inset, 1 - inset), y: clamp(c.y, inset, 1 - inset) }
}

interface CameraSegment {
  start: number; from: Camera; target: Camera; enterEnd: number; outStart: number; end: number
  easing: Easing; returning: boolean
}
const cameraFields = ['start', 'end', 'x', 'y', 'zoom', 'transitionIn', 'transitionOut', 'easing', 'origin', 'enabled'] as const
const cameraCache = new WeakMap<CameraClip[], { inputs: CameraClip[]; duration: number; segments: CameraSegment[] }>()

function segmentValue(segment: CameraSegment, time: number): Camera {
  // Spring overshoot is useful for accents, but makes camera magnification pump.
  const cameraEasing = segment.easing === 'spring' ? 'easeOut' : segment.easing
  if (time < segment.enterEnd) return boundCamera(mixCamera(segment.from, segment.target,
    ease((time - segment.start) / Math.max(1e-9, segment.enterEnd - segment.start), cameraEasing)))
  if (segment.returning && time > segment.outStart) return boundCamera(mixCamera(segment.target, fullCamera,
    ease((time - segment.outStart) / Math.max(1e-9, segment.end - segment.outStart), cameraEasing)))
  return segment.target
}

/** Compile visible camera intervals once; every scalar is compared before reusing a plan after live edits. */
function cameraPlan(clips: CameraClip[], duration: number): CameraSegment[] {
  const cached = cameraCache.get(clips)
  if (cached && cached.duration === duration && cached.inputs.length === clips.length &&
    clips.every((clip, i) => cameraFields.every(field => clip[field] === cached.inputs[i][field]))) return cached.segments
  const inputs = clips.map(c => ({ ...c }))
  const enabled = inputs.map((clip, index) => ({ clip, index })).filter(({ clip }) => clip.enabled && clip.end > clip.start)
  const events = enabled.flatMap(({ clip, index }) => [{ time: clip.start, index, start: true }, { time: clip.end, index, start: false }])
    .sort((a, b) => a.time - b.time)
  const heap: number[] = []
  const wins = (a: number, b: number) => inputs[a].origin !== inputs[b].origin ? inputs[a].origin === 'manual'
    : inputs[a].start !== inputs[b].start ? inputs[a].start > inputs[b].start : a > b
  const push = (index: number) => {
    heap.push(index); let i = heap.length - 1
    while (i > 0) { const parent = (i - 1) >>> 1; if (!wins(heap[i], heap[parent])) break
      ;[heap[i], heap[parent]] = [heap[parent], heap[i]]; i = parent }
  }
  const pop = () => {
    const last = heap.pop()!; if (!heap.length) return
    heap[0] = last; let i = 0
    while (true) { let child = i * 2 + 1; if (child >= heap.length) break
      if (child + 1 < heap.length && wins(heap[child + 1], heap[child])) child++
      if (!wins(heap[child], heap[i])) break
      ;[heap[i], heap[child]] = [heap[child], heap[i]]; i = child }
  }
  const segments: CameraSegment[] = []
  let active = -1
  for (let e = 0; e < events.length;) {
    const boundary = events[e].time
    const outgoing = segments.length ? segmentValue(segments[segments.length - 1], boundary) : fullCamera
    while (e < events.length && events[e].time === boundary) { if (events[e].start) push(events[e].index); e++ }
    while (heap.length && inputs[heap[0]].end <= boundary) pop()
    const next = heap[0] ?? -1
    if (next === active) continue
    const previous = active >= 0 ? inputs[active] : undefined
    active = next
    if (next < 0) {
      // At the very last frame, a hold camera retains its final pose.
      const target = boundary === duration && previous?.transitionOut === 0 ? outgoing : fullCamera
      segments.push({ start: boundary, from: target, target, enterEnd: boundary, outStart: boundary, end: duration, easing: 'linear', returning: false })
      continue
    }
    const clip = inputs[next], target = boundCamera(clip), outStart = clip.end - clip.transitionOut
    if (boundary >= outStart && clip.transitionOut > 0) {
      // Resuming a covered camera during its return phase continues smoothly toward the full frame.
      segments.push({ start: boundary, from: outgoing, target: fullCamera, enterEnd: clip.end,
        outStart: clip.end, end: clip.end, easing: clip.easing, returning: false })
    } else {
      segments.push({ start: boundary, from: outgoing, target, enterEnd: Math.min(boundary + clip.transitionIn, outStart),
        outStart, end: clip.end, easing: clip.easing, returning: clip.transitionOut > 0 })
    }
  }
  cameraCache.set(clips, { inputs, duration, segments })
  return segments
}

function cameraPosition(clips: CameraClip[], time: number, duration: number): Camera {
  return cameraAt(cameraPlan(clips, duration), time)
}
function cameraAt(plan: CameraSegment[], time: number): Camera {
  let lo = 0, hi = plan.length
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (plan[mid].start <= time) lo = mid + 1; else hi = mid }
  return lo ? segmentValue(plan[lo - 1], time) : fullCamera
}

// ---------- 按键和鼠标键按下的深度（0 弹起，1 按到底） ----------
const PRESS_DOWN = 0.07, PRESS_UP = 0.16
/** 敲得再快也至少按住这么久，否则 30 帧的视频里只有一两帧，看不出按下过 */
const PRESS_MIN_HOLD = 0.12
/** 松开之后提示再停留一会儿，让键帽弹起来的过程看得见 */
const KEY_RELEASE_LINGER = 0.3
function pressDepth(time: number, down: number, up: number): number {
  if (time < down) return 0
  const release = Math.max(up, down + PRESS_MIN_HOLD)
  if (time > release) return 1 - ease((time - release) / PRESS_UP, 'easeInOut')
  return 1 - Math.pow(1 - clamp((time - down) / PRESS_DOWN), 2)
}
type PressSpan = { down: number; up: number }
const keySpanCache = new WeakMap<KeyEvent[], { length: number; mac: boolean; spans: Map<string, PressSpan[]> }>()
/** 每个键（按画面上显示的名字）的全部按下区间。长按产生的重复按下只算一次。 */
function keySpans(events: KeyEvent[]): Map<string, PressSpan[]> {
  const cached = keySpanCache.get(events)
  if (cached?.length === events.length && cached.mac === macShortcutLabels) return cached.spans
  const spans = new Map<string, PressSpan[]>(), implied = new Map<string, string[]>()
  const held = (token: string) => { const last = spans.get(token)?.slice(-1)[0]; return last && last.up === Infinity ? last : undefined }
  const press = (token: string, time: number) => { const list = spans.get(token); if (list) list.push({ down: time, up: Infinity }); else spans.set(token, [{ down: time, up: Infinity }]) }
  for (const event of events) {
    const tokens = formatShortcut(event.key).split(' + ').filter(Boolean), main = tokens.pop()
    if (!main) continue
    if (event.isDown) {
      if (!held(main)) press(main, event.time)
      // 有的录制只有 “Ctrl+C” 这一条记录，没有单独的 Ctrl：跟着 C 一起按下和松开
      for (const token of tokens) if (!held(token)) { press(token, event.time); implied.set(main, [...(implied.get(main) ?? []), token]) }
    } else {
      for (const token of [main, ...(implied.get(main) ?? [])]) { const span = held(token); if (span) span.up = event.time }
      implied.delete(main)
    }
  }
  keySpanCache.set(events, { length: events.length, mac: macShortcutLabels, spans })
  return spans
}
/** 画面上某个键在这一刻按下了多少。`token` 是显示的名字，例如 Ctrl、C。 */
export function keyPressDepth(project: EditorProject, time: number, token: string): number {
  const spans = keySpans(project.originalKeys).get(token)
  if (!spans) return 0
  let lo = 0, hi = spans.length
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (spans[mid].down <= time) lo = mid + 1; else hi = mid }
  return lo ? pressDepth(time, spans[lo - 1].down, spans[lo - 1].up) : 0
}
/** 鼠标左、右、中键在这一刻各按下了多少。停用的点击不算。 */
export function cursorPressDepth(project: EditorProject, time: number): CursorPress {
  const press: CursorPress = { left: 0, right: 0, middle: 0 }
  if (project.trackVisibility?.clicks === false) return press
  const add = (button: string, down: number, up: number) => {
    if (button === 'left' || button === 'right' || button === 'middle') press[button] = Math.max(press[button], pressDepth(time, down, up))
  }
  const over = (up: number, down: number) => time > Math.max(up, down + PRESS_MIN_HOLD) + PRESS_UP
  for (const held of heldIntervals(project)) {
    if (held.start > time) break
    if (over(held.end, held.start) || project.clicks.some(c => !c.enabled && c.time === held.start)) continue
    add(held.button, held.start, held.end)
  }
  // 没有松开记录的点击：按一下就弹起
  for (const click of project.clicks) if (click.enabled && click.time <= time && !over(click.time, click.time)) add(clickButton(click), click.time, click.time)
  return press
}

export function sampleFrame(project: EditorProject, time: number): FrameState {
  const t = clamp(Number.isFinite(time) ? time : 0, 0, project.source.duration)
  const pointer = project.trackVisibility?.motions === false ? originalPosition(project, t) : motionPosition(project, t)
  const recorded = recordedCursor(project, t)
  const pressed = new Set<string>()
  let lastDown = -Infinity
  // 最近一次快捷键：最后一个键新按下的那一刻，一起按着的全部按键
  let stroke: string[] = []
  // 当前提示属于哪一次按键：最近一次“新按下”的键（按住不放产生的重复按下不算）
  let keyOwner: string | undefined
  // 刚松开的键；再按下别的键时清空，免得 Ctrl+C 紧接着 Ctrl+V 显示成 Ctrl+C+V
  let released: { time: number; keys: string[] } | undefined
  for (const e of project.originalKeys) {
    if (e.time > t) break
    if (e.isDown) {
      if (!pressed.has(e.key)) { keyOwner = e.id; released = undefined; pressed.add(e.key); stroke = [...pressed] }
      lastDown = e.time
    } else {
      const before = [...pressed]
      pressed.delete(e.key)
      // Older hooks could label a keydown as a chord and its release as the physical key.
      for (const key of pressed) if (key.endsWith(`+${e.key}`)) pressed.delete(key)
      if (pressed.size < before.length) {
        // 按原来的顺序保留，所以 Ctrl 先松开时也还是显示 Ctrl + C
        const earlier = released && e.time - released.time < KEY_RELEASE_LINGER ? released.keys : []
        released = { time: e.time, keys: [...new Set([...earlier.filter(key => !before.includes(key)), ...before])] }
      }
    }
  }
  // 全部松开后提示再留到按下满 0.8 秒，只留最近这一次：紧接着按的 Ctrl+C、Ctrl+V 不会合成一条
  const keys = released && t - released.time < KEY_RELEASE_LINGER && (pressed.size || t - lastDown >= 0.8) ? released.keys
    : pressed.size ? [...pressed] : t - lastDown < 0.8 ? stroke : []
  return {
    cursor: { x: clamp(pointer.x), y: clamp(pointer.y), visible: project.cursor.visible && (project.cursor.shape !== 'system' || recorded.image?.visible !== false), state: recorded.state, image: recorded.image },
    camera: project.trackVisibility?.cameras === false ? fullCamera : cameraPosition(project.cameras, t, project.source.duration),
    clicks: project.trackVisibility?.clicks === false ? [] : project.clicks.filter(c => c.enabled && c.time <= t && t - c.time <= (project.cursor.clickEffects ?? defaultClickEffects())[c.button === 'right' ? 'right' : 'left'].duration),
    keys: project.cursor.keyHints ? keys : [], keyOwner: keys.length ? keyOwner : undefined, annotations: [
      ...(project.trackVisibility?.annotations === false ? [] : project.annotations),
      // 图层轨道从下到上依次叠加；隐藏的轨道不参与
      ...(project.overlayTracks ?? []).filter(track => track.visible).flatMap(track => track.clips),
    ].filter(a => a.enabled && a.start <= t && t < a.end),
  }
}

/**
 * 三维姿态用到的两条平滑轨迹：光标位置，以及镜头中心和特写回正强度。任意跳帧与逐帧导出完全一致。
 * 两条分开缓存：弹簧是线性的，分别平滑再相加与先相加再平滑等价；这样拖动放大框时不用重算较慢的光标轨迹。
 */
interface SmoothTrack { dt: number; steps: number; x: Float32Array; y: Float32Array; vx: Float32Array; vy: Float32Array; flatten?: Float32Array }
type TrackTarget = Point & { flatten?: number }

const FOCUS_OMEGA = 14 // ~110ms 丝滑临界阻尼响应，彻底消除盒式滤波分段折角

function smoothTrack(duration: number, targetAt: (time: number) => TrackTarget): SmoothTrack {
  const dt = Math.max(1 / 120, duration / 18000)
  const steps = Math.max(2, Math.ceil(duration / dt) + 1)
  const x = new Float32Array(steps), y = new Float32Array(steps), vx = new Float32Array(steps), vy = new Float32Array(steps)
  const init = targetAt(0)
  const flatten = init.flatten === undefined ? undefined : new Float32Array(steps)
  let curX = init.x, curY = init.y, velX = 0, velY = 0, curFlat = init.flatten ?? 0, velFlat = 0
  x[0] = curX; y[0] = curY
  if (flatten) flatten[0] = curFlat
  for (let i = 1; i < steps; i++) {
    const target = targetAt(Math.min(i * dt, duration))
    ;[curX, velX] = stepCriticallyDampedSpring(curX, velX, target.x, FOCUS_OMEGA, dt)
    ;[curY, velY] = stepCriticallyDampedSpring(curY, velY, target.y, FOCUS_OMEGA, dt)
    x[i] = curX; y[i] = curY; vx[i] = velX; vy[i] = velY
    if (flatten) {
      // 错峰缩放联动：放大进入特写时敏捷回正（ω=16），缩回全景时滞后柔顺恢复立体感（ω=7.2，约 150ms 余韵）
      const goal = target.flatten ?? 0
      ;[curFlat, velFlat] = stepCriticallyDampedSpring(curFlat, velFlat, goal, goal >= curFlat ? 16 : 7.2, dt)
      flatten[i] = clamp(curFlat, 0, 0.85)
    }
  }
  return { dt, steps, x, y, vx, vy, flatten }
}

const sameMotion = (a: MotionClip, b: MotionClip) => {
  if (a.start !== b.start || a.end !== b.end || a.easing !== b.easing || a.origin !== b.origin || a.enabled !== b.enabled) return false
  const from = b.from, to = b.to
  return a.from.x === from.x && a.from.y === from.y && a.to.x === to.x && a.to.y === to.y
}
interface PointerTrackCache {
  original: boolean; events: EditorProject['originalEvents']; eventCount: number; duration: number; start: Point
  motions: MotionClip[]; track: SmoothTrack
}
const pointerTracks = new WeakMap<MotionClip[], PointerTrackCache>()

function pointerTrack(p: EditorProject, duration: number): SmoothTrack {
  const original = p.trackVisibility?.motions === false || p.settings.preserveOriginal
  const start = original ? originalPosition(p, 0) : motionPosition(p, 0)
  const cached = pointerTracks.get(p.motions)
  if (cached && cached.original === original && cached.events === p.originalEvents && cached.eventCount === p.originalEvents.length &&
    cached.duration === duration && cached.start.x === start.x && cached.start.y === start.y &&
    (original || (cached.motions.length === p.motions.length && cached.motions.every((clip, i) => sameMotion(clip, p.motions[i]))))) return cached.track
  // 先复制成普通对象：整段要取样上万次，逐次读界面里的响应式数据会慢几十倍
  const motions = p.motions.map(clip => ({ ...clip, from: { ...clip.from }, to: { ...clip.to } }))
  const plain = { source: { duration: p.source.duration }, settings: { preserveOriginal: p.settings.preserveOriginal }, motions,
    clicks: p.clicks.map(click => ({ ...click })), originalEvents: p.originalEvents.map(event => ({ ...event })) } as unknown as EditorProject
  const track = smoothTrack(duration, original ? time => originalPosition(plain, time) : time => motionPosition(plain, time))
  pointerTracks.set(p.motions, { original, events: p.originalEvents, eventCount: p.originalEvents.length, duration, start: { x: start.x, y: start.y }, motions, track })
  return track
}

// 镜头计划没变时 cameraPlan 返回同一个数组，直接拿它当缓存的键
const cameraTracks = new WeakMap<CameraSegment[], SmoothTrack>()

function cameraTrack(p: EditorProject, duration: number): SmoothTrack | null {
  if (p.trackVisibility?.cameras === false || !p.cameras.length) return null
  const plan = cameraPlan(p.cameras, duration)
  let track = cameraTracks.get(plan)
  if (!track) {
    track = smoothTrack(duration, time => {
      const camera = cameraAt(plan, time)
      return { x: camera.x, y: camera.y, flatten: camera.zoom > 1.01 ? 0.72 * smootherstep((camera.zoom - 1) / 1.35) : 0 }
    })
    cameraTracks.set(plan, track)
  }
  return track
}

function sampleScene3DPhysics(project: EditorProject, time: number): { focus: Point; focusVelocity: Point; zoomFlatten: number } {
  const duration = Math.max(0.05, project.source.duration)
  const pointer = pointerTrack(project, duration), camera = cameraTrack(project, duration)
  const pos = clamp(time / pointer.dt, 0, pointer.steps - 1)
  const idx = Math.min(pointer.steps - 2, Math.floor(pos)), frac = pos - idx
  const lerp = (arr: Float32Array) => arr[idx] + (arr[idx + 1] - arr[idx]) * frac
  const blend = (a: Float32Array, b: Float32Array | undefined, rest: number) => lerp(a) * 0.65 + (b ? lerp(b) : rest) * 0.35
  return {
    focus: { x: blend(pointer.x, camera?.x, fullCamera.x), y: blend(pointer.y, camera?.y, fullCamera.y) },
    focusVelocity: { x: blend(pointer.vx, camera?.vx, 0), y: blend(pointer.vy, camera?.vy, 0) },
    zoomFlatten: camera?.flatten ? lerp(camera.flatten) : 0,
  }
}

export function frameProjector3D(
  project: EditorProject,
  time: number,
  width: number,
  height: number,
  sampled?: FrameState,
): Projector3D | null {
  const clipsActive = Boolean(project.scene3dClips?.length && project.trackVisibility?.scene3d !== false)
  if (!project.scene3d?.enabled && !clipsActive) return null
  const safeTime = clamp(Number.isFinite(time) ? time : 0, 0, project.source.duration)
  const frame = sampled ?? sampleFrame(project, safeTime)
  const physics = sampleScene3DPhysics(project, safeTime)
  const pose = resolvePose3D(project.scene3d, frame.camera, physics.focus, {
    time: safeTime,
    duration: project.source.duration,
    clicks: project.clicks,
    clips: project.scene3dClips,
    clipsEnabled: clipsActive,
    zoomFlatten: project.scene3d?.straightenOnZoom ? physics.zoomFlatten : 0,
    focusVelocity: physics.focusVelocity,
  })
  const sourceAspect = project.source.width / Math.max(1, project.source.height)
  const fit = project.canvas?.fit === 'cover' ? 'cover' : 'contain'
  return pose ? createProjector3D(pose, width, height, sourceAspect, fit, frame.camera) : null
}

/** 三维舞台上的取景框（画面归一化坐标）：放大之后，框里的内容正好铺满整个画面。`projector` 是未放大时的舞台。 */
export function stageCropRect(projector: Projector3D, camera: Point & { zoom: number }) {
  const view = boundCamera(camera), size = 1 / view.zoom, at = projector.projectPoint(view.x, view.y)
  return { x: (at.x - projector.centerX * size) / projector.width, y: (at.y - projector.centerY * size) / projector.height, width: size, height: size }
}

/** 反过来：在当前舞台画面上框出一块（左上角和边长占画面的比例），得到让它铺满画面的镜头。 */
export function cameraForStageRect(projector: Projector3D, x: number, y: number, size: number): Camera {
  const at = projector.unprojectPixel(x * projector.width + projector.centerX * size, y * projector.height + projector.centerY * size)
  return boundCamera({ ...at, zoom: projector.zoom / size })
}

/** 在三维舞台上拖动或缩放取景框，用法同 adjustCameraCrop。 */
export function adjustStageCrop(projector: Projector3D, camera: Point & { zoom: number }, handle: CropHandle, delta: Point) {
  const rect = stageCropRect(projector, camera), size = rect.width
  if (handle === 'move') return cameraForStageRect(projector, rect.x + delta.x, rect.y + delta.y, size)
  const east = handle.includes('e'), south = handle.includes('s')
  const dx = delta.x * (east ? 1 : -1), dy = delta.y * (south ? 1 : -1)
  const next = clamp(size + (Math.abs(dx) >= Math.abs(dy) ? dx : dy), .05, 1)
  return cameraForStageRect(projector, east ? rect.x : rect.x + size - next, south ? rect.y : rect.y + size - next, next)
}

/** 源视频归一化坐标 [0,1]² → 输出画面归一化坐标 [0,1]²（同时考虑画布比例、镜头缩放与三维透视）。 */
export function sourceToDisplayNormalized(project: EditorProject, time: number, point: Point): Point {
  const frame = sampleFrame(project, time), camera = frame.camera
  const dims = resolveCanvasDimensions(project)
  const w = dims.width, h = dims.height
  const projector = frameProjector3D(project, time, w, h, frame)
  if (projector) {
    const projected = projector.projectPoint(point.x, point.y)
    return { x: projected.x / w, y: projected.y / h }
  }
  const u = (point.x - camera.x) * camera.zoom + 0.5
  const v = (point.y - camera.y) * camera.zoom + 0.5
  const sourceAspect = project.source.width / Math.max(1, project.source.height)
  const rect = computeVideoContentRect(w, h, sourceAspect, dims.fit)
  return { x: (rect.x + u * rect.w) / w, y: (rect.y + v * rect.h) / h }
}

/** 输出画面归一化坐标 [0,1]² → 源视频归一化坐标 [0,1]²（含画布适配与三维射线-平面精确反解）。 */
export function displayToSourceNormalized(project: EditorProject, time: number, point: Point): Point {
  const frame = sampleFrame(project, time), camera = frame.camera
  const dims = resolveCanvasDimensions(project)
  const w = dims.width, h = dims.height
  const projector = frameProjector3D(project, time, w, h, frame)
  if (projector) return projector.unprojectPixel(point.x * w, point.y * h)
  const sourceAspect = project.source.width / Math.max(1, project.source.height)
  const rect = computeVideoContentRect(w, h, sourceAspect, dims.fit)
  const uv = { x: (point.x * w - rect.x) / Math.max(1, rect.w), y: (point.y * h - rect.y) / Math.max(1, rect.h) }
  return { x: camera.x + (uv.x - 0.5) / camera.zoom, y: camera.y + (uv.y - 0.5) / camera.zoom }
}

/** 画一个固定外观的指针，点击位置在原点。成片和外观卡片共用；'system' 没有录到图像时画成普通箭头。 */
export function drawCursorShape(ctx: CanvasRenderingContext2D, shape: CursorShape, size: number, color: string,
  press: CursorPress = { left: 0, right: 0, middle: 0 }, colors = { left: defaultClickEffects().left.color, right: defaultClickEffects().right.color }): void {
  if (isSolidCursor(shape)) { drawSolidCursor(ctx, shape, size, color, press, colors); return }
  ctx.fillStyle = color; ctx.strokeStyle = '#111827'; ctx.lineWidth = Math.max(1, size / 15); ctx.beginPath()
  if (shape === 'circle') { ctx.arc(0, 0, size / 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke() }
  else if (shape === 'crosshair') {
    ctx.moveTo(-size / 2, 0); ctx.lineTo(size / 2, 0); ctx.moveTo(0, -size / 2); ctx.lineTo(0, size / 2)
    ctx.strokeStyle = color; ctx.lineWidth = size / 8; ctx.stroke()
  } else {
    ctx.moveTo(0, 0); ctx.lineTo(size * 0.08, size); ctx.lineTo(size * 0.35, size * 0.73)
    ctx.lineTo(size * 0.55, size * 1.12); ctx.lineTo(size * 0.76, size); ctx.lineTo(size * 0.54, size * 0.63)
    ctx.lineTo(size * 0.94, size * 0.59); ctx.closePath(); ctx.fill(); ctx.stroke()
  }
}

/** One composition path is used by both live preview and frame-based MP4 export. */
export function renderFrame(ctx: CanvasRenderingContext2D, video: CanvasImageSource, project: EditorProject, time: number,
  width = ctx.canvas.width, height = ctx.canvas.height): void {
  const frame = sampleFrame(project, time), camera = frame.camera
  const sourceW = project.source.width / camera.zoom, sourceH = project.source.height / camera.zoom
  const crop = {
    sx: camera.x * project.source.width - sourceW / 2,
    sy: camera.y * project.source.height - sourceH / 2,
    sw: sourceW,
    sh: sourceH,
  }
  const sourceAspect = project.source.width / Math.max(1, project.source.height)
  const fit = project.canvas?.fit === 'cover' ? 'cover' : 'contain'
  const contentRect = computeVideoContentRect(width, height, sourceAspect, fit)
  const differentAspect = Math.abs(sourceAspect - width / Math.max(1, height)) > 1e-4
  const projector = frameProjector3D(project, time, width, height, frame)
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, width, height)
  if (projector) {
    renderScene3DStage(ctx, video, projector, project.source, layerImages)
  } else {
    if (differentAspect) {
      const s = project.scene3d ?? defaultScene3D()
      const flatBackdropPose: ResolvedPose3D = {
        rotateX: 0, rotateY: 0, rotateZ: 0, orthographic: false, perspective: 1100, scale: 1,
        offsetX: 0, offsetY: 0, cornerRadius: 0, shadow: 0, bezel: false, windowFrame: 'none',
        backdrop: s.backdrop,
        backgroundColor: s.backgroundColor || '#0c0d12',
        backgroundColorEnd: s.backgroundColorEnd || '#1e293b',
        backgroundAngle: clamp(s.backgroundAngle ?? 135, 0, 360),
        ...(s.backgroundImage ? { backgroundImage: s.backgroundImage } : {}),
        ...(s.wallpaper ? { wallpaper: s.wallpaper } : {}),
        backgroundBlur: clamp(s.backgroundBlur ?? 0, 0, 60),
        backgroundDim: clamp(s.backgroundDim ?? 0.2, 0, 0.9),
      }
      drawStageBackdrop(ctx, flatBackdropPose, width, height, layerImages)
    } else {
      ctx.fillStyle = '#121319'; ctx.fillRect(0, 0, width, height)
    }
    ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, contentRect.x, contentRect.y, contentRect.w, contentRect.h)
  }
  const display = (p: Point) => {
    if (projector) { const pt = projector.projectPoint(p.x, p.y); return { x: pt.x, y: pt.y } }
    return { x: contentRect.x + ((p.x - camera.x) * camera.zoom + 0.5) * contentRect.w, y: contentRect.y + ((p.y - camera.y) * camera.zoom + 0.5) * contentRect.h }
  }
  // Size scales with output resolution, independently of camera zoom, keeping the pointer easy to read.
  const scale = width / 1920
  if (project.cursor.ripple) for (const click of frame.clicks) {
    const effect = (project.cursor.clickEffects ?? defaultClickEffects())[click.button === 'right' ? 'right' : 'left']
    if (!effect.enabled) continue
    const progress = clamp((time - click.time) / effect.duration)
    const radius = effect.size * scale * (effect.style === 'pulse' ? 0.5 + Math.sin(progress * Math.PI) * 0.5 : 0.3 + progress)
    ctx.beginPath()
    if (projector && typeof ctx.lineTo === 'function') {
      const rx = radius / Math.max(1, projector.quadW)
      const ry = radius / Math.max(1, projector.quadH)
      const steps = 28
      for (let i = 0; i <= steps; i++) {
        const theta = (i / steps) * Math.PI * 2
        const pt = projector.projectPoint(click.x + Math.cos(theta) * rx, click.y + Math.sin(theta) * ry)
        if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y)
      }
      ctx.closePath()
    } else {
      const at = display({ x: click.x, y: click.y })
      ctx.arc(at.x, at.y, radius, 0, Math.PI * 2)
    }
    ctx.strokeStyle = effect.color; ctx.fillStyle = effect.color; ctx.lineWidth = Math.max(1.5, 3 * scale); ctx.globalAlpha = (1 - progress) * effect.opacity
    if (effect.style === 'filled') ctx.fill(); else ctx.stroke()
  }
  ctx.globalAlpha = 1
  if (frame.cursor.visible) {
    const projected = projector ? projector.projectPoint(frame.cursor.x, frame.cursor.y) : null
    const at = projected ?? display(frame.cursor)
    const depthScale = projected && projector ? clamp(projector.pose.scale / projected.w, 0.55, 1.45) : 1
    const size = project.cursor.size * scale * depthScale
    ctx.save(); ctx.translate(at.x, at.y)
    ctx.fillStyle = project.cursor.color; ctx.strokeStyle = '#111827'; ctx.lineWidth = Math.max(1, size / 15)
    if (project.cursor.shadow) { ctx.shadowColor = '#00000099'; ctx.shadowBlur = size / 3; ctx.shadowOffsetY = size / 8 }
    const recordedImage = frame.cursor.image && pointerImages.get(frame.cursor.image.image_data)
    ctx.beginPath()
    if (project.cursor.shape === 'system' && recordedImage && frame.cursor.image) {
      const image = frame.cursor.image, factor = size / 28
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(recordedImage, -image.hotspot_x * factor, -image.hotspot_y * factor, image.width * factor, image.height * factor)
    }
    else if (project.cursor.shape === 'system' && /^(i_?beam|text)$/.test(frame.cursor.state || '')) {
      ctx.strokeStyle = project.cursor.color; ctx.lineWidth = Math.max(1, size / 12)
      ctx.moveTo(0, -size / 2); ctx.lineTo(0, size / 2); ctx.moveTo(-size / 5, -size / 2); ctx.lineTo(size / 5, -size / 2); ctx.moveTo(-size / 5, size / 2); ctx.lineTo(size / 5, size / 2); ctx.stroke()
    }
    else {
      const effects = project.cursor.clickEffects ?? defaultClickEffects()
      drawCursorShape(ctx, project.cursor.shape, size, project.cursor.color,
        isSolidCursor(project.cursor.shape) ? cursorPressDepth(project, time) : undefined, { left: effects.left.color, right: effects.right.color })
    }
    ctx.restore()
  }
  const layerZoom = camera.zoom * (projector ? projector.pose.scale : 1)
  const layerEnv: LayerEnv = { width, height, zoom: layerZoom, time, display, images: layerImages, ...(projector ? { surface: layerSurface(projector) } : {}) }
  for (const note of frame.annotations) drawLayerClip(ctx, note, layerEnv)
  const hint = resolveKeyHint(project, frame.keyOwner)
  drawShortcutHint(ctx, frame.keys, hint.style, width, height, hint.layout, false, token => keyPressDepth(project, time, token))
  ctx.restore()
}

/** 渲染片尾品牌落版卡一帧（预览播放到片尾区间与导出成片结尾共用）。 */
export function renderOutroFrame(
  ctx: CanvasRenderingContext2D,
  project: EditorProject,
  outroProgress: number,
  width = ctx.canvas.width,
  height = ctx.canvas.height,
): void {
  if (!project.outroCard?.enabled) return
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  renderOutroCard3D(ctx, project.outroCard, project.scene3d, outroProgress, width, height, layerImages)
  ctx.restore()
}

/** 将前一段切出画面（outgoing）与新一段切入画面（current ctx.canvas）按剪切转场模式平滑合成。 */
export function applyCutTransitionComposite(
  ctx: CanvasRenderingContext2D,
  outgoing: CanvasImageSource,
  mode: EditorProject['cutTransition'],
  progress: number,
  width = ctx.canvas.width,
  height = ctx.canvas.height,
): void {
  if (!mode || mode === 'none' || progress <= 0 || progress >= 1) return
  const u = smootherstep(clamp(progress, 0, 1))
  if (typeof document === 'undefined' || !ctx.canvas) return
  const incoming = document.createElement('canvas')
  incoming.width = width
  incoming.height = height
  const inCtx = incoming.getContext('2d')
  if (!inCtx) return
  inCtx.drawImage(ctx.canvas, 0, 0)

  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)

  if (mode === 'slide') {
    ctx.drawImage(outgoing, 0, -u * height, width, height)
    ctx.drawImage(incoming, 0, (1 - u) * height, width, height)
  } else if (mode === 'zoom') {
    const outScale = 1 + 0.08 * u
    ctx.globalAlpha = 1 - u
    ctx.drawImage(outgoing, (width * (1 - outScale)) / 2, (height * (1 - outScale)) / 2, width * outScale, height * outScale)
    const inScale = 0.94 + 0.06 * u
    ctx.globalAlpha = u
    ctx.drawImage(incoming, (width * (1 - inScale)) / 2, (height * (1 - inScale)) / 2, width * inScale, height * inScale)
  } else {
    ctx.drawImage(outgoing, 0, 0, width, height)
    ctx.globalAlpha = u
    ctx.drawImage(incoming, 0, 0, width, height)
  }
  ctx.restore()
}

/** 某一次按键的快捷键提示实际用什么样式、放在哪里：它自己的单独设置优先，其余沿用全局设置。 */
export function resolveKeyHint(project: EditorProject, keyOwner?: string): { style: ShortcutStyle; layout?: KeyHintLayout } {
  const override = keyOwner ? project.keyHintOverrides?.[keyOwner] : undefined, base = project.cursor.keyHintLayout
  const style = override?.style ?? project.cursor.keyHintStyle ?? 'dark'
  if (!base && override?.x === undefined && override?.y === undefined && override?.scale === undefined) return { style }
  const fallback = base ?? DEFAULT_KEY_HINT_LAYOUT
  return { style, layout: { x: override?.x ?? fallback.x, y: override?.y ?? fallback.y, scale: override?.scale ?? fallback.scale } }
}
/** 默认位置：底部居中，离底边 24/1080。 */
export const DEFAULT_KEY_HINT_LAYOUT: KeyHintLayout = { x: 0.5, y: 1 - 24 / 1080, scale: 1 }

/** 各种快捷键提示样式的画法。caps 为 true 时每个键单独画一个键帽，否则整行画成一个胶囊。 */
interface HintLook {
  caps: boolean
  /** 底色；函数形式用来画渐变。null 表示不画底。 */
  fill: string | null | ((ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => CanvasGradient)
  stroke?: string; strokeWidth?: number; text: string
  /** 圆角：'pill' 为半圆两端，数字是相对 1920 宽画面的像素。 */
  radius: 'pill' | number
  /** 外发光 / 投影的颜色和大小 */
  glow?: string; glowBlur?: number; glowOffsetY?: number
  /** 键帽下方的“厚度”颜色，画出立体感；depthSize 是厚度（相对 1920 宽画面的像素，默认 6） */
  depth?: string; depthSize?: number
  /** 顶部高光的强度（0–1）：顶面上半部分叠一层由亮到透明的白色，像被光照到 */
  gloss?: number
  /** 文字自己的投影（没有底色时保证看得清） */
  textShadow?: boolean
  /** 键帽之间加号的颜色 */
  plus?: string
  /** 有斜边和顶面的立体键帽，整个键由 inputLooks.ts 来画 */
  sculpted?: SculptedCaps
  font?: string
}
const gradient = (stops: string[], vertical = false) => (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
  const fill = vertical ? ctx.createLinearGradient(0, y, 0, y + h) : ctx.createLinearGradient(x, 0, x + w, 0)
  stops.forEach((color, index) => fill.addColorStop(stops.length === 1 ? 0 : index / (stops.length - 1), color))
  return fill
}
const sculpted = (caps: SculptedCaps, depthSize: number, font?: string): HintLook =>
  ({ caps: true, fill: null, text: caps.base.text, radius: caps.radius, depth: caps.base.skirt[1], depthSize, sculpted: caps, font })
const HINT_LOOKS: Record<ShortcutStyle, HintLook> = {
  // 胶囊：上亮下暗的渐变，加一层厚度和高光，看起来是鼓起来的
  dark: { caps: false, fill: gradient(['#2c3446', '#111827'], true), stroke: '#4a556b', text: '#ffffff', radius: 'pill', depth: '#05070c', gloss: 0.16, glow: '#00000080', glowBlur: 14, glowOffsetY: 5 },
  minimal: { caps: false, fill: null, text: '#ffffff', radius: 'pill', textShadow: true },
  // 键帽：顶面有渐变和高光，下面是更深的侧面，像真的按键
  'keycaps-dark': { caps: true, fill: '#252b35', stroke: '#626e80', text: '#f5f7fb', radius: 7, depth: '#0c0f14', gloss: 0.14, glow: '#00000073', glowBlur: 10, glowOffsetY: 4 },
  'keycaps-light': { caps: true, fill: '#f4f6f9', stroke: '#b8c2cf', text: '#202936', radius: 7, depth: '#8f9aa9', gloss: 0.5, glow: '#00000059', glowBlur: 10, glowOffsetY: 4 },
  // 半透明玻璃：浅色描边和顶部高光，底下的画面隐约可见
  glass: { caps: false, fill: gradient(['#ffffff40', '#ffffff14'], true), stroke: '#ffffff99', strokeWidth: 1.5, text: '#ffffff', radius: 14, gloss: 0.22, glow: '#00000073', glowBlur: 18, glowOffsetY: 6, textShadow: true },
  // 紫到蓝的渐变胶囊
  gradient: { caps: false, fill: gradient(['#7c5cff', '#3aa0ff']), text: '#ffffff', radius: 'pill', depth: '#2a2f9e', gloss: 0.26, glow: '#3a5bff80', glowBlur: 22, glowOffsetY: 8 },
  // 深色底配青色发光描边
  neon: { caps: false, fill: gradient(['#141b2c', '#070a12'], true), stroke: '#35f0d0', strokeWidth: 2, text: '#d8fff7', radius: 12, depth: '#0b3d36', gloss: 0.1, glow: '#35f0d0b3', glowBlur: 18 },
  // 立体键帽：更厚的侧面和更强的高光
  'keycaps-3d': { caps: true, fill: gradient(['#ffffff', '#dfe4ea'], true), stroke: '#c3cad4', text: '#1f2733', radius: 9, depth: '#8792a2', depthSize: 9, gloss: 0.7, glow: '#00000066', glowBlur: 14, glowOffsetY: 6 },
  // 品牌橙色键帽
  'keycaps-accent': { caps: true, fill: gradient(['#ffbf6b', '#ee9028'], true), stroke: '#ffd9a3', text: '#2a1a05', radius: 9, depth: '#a85c0c', depthSize: 8, gloss: 0.45, glow: '#00000066', glowBlur: 12, glowOffsetY: 5 },
  // 白色描边的半透明键帽
  outline: { caps: true, fill: '#00000059', stroke: '#ffffff', strokeWidth: 2, text: '#ffffff', radius: 8, depth: '#ffffff59', depthSize: 4, textShadow: true },
  // 下面几种是有斜边和顶面的立体键帽
  'keycaps-pbt': sculpted(SCULPTED_CAPS.pbt, 12),
  'keycaps-mech': sculpted(SCULPTED_CAPS.mech, 12),
  'keycaps-rgb': sculpted(SCULPTED_CAPS.rgb, 11),
  'keycaps-crystal': sculpted(SCULPTED_CAPS.crystal, 11),
  'keycaps-candy': sculpted(SCULPTED_CAPS.candy, 13),
  'keycaps-metal': sculpted(SCULPTED_CAPS.metal, 8),
  'keycaps-pixel': sculpted(SCULPTED_CAPS.pixel, 9, '"Cascadia Mono", Consolas, Menlo, monospace'),
}

/**
 * Used by video preview, exported frames, and the style picker samples.
 * `layout` 省略时放在默认位置（底部居中）。返回提示占的矩形（画布像素），没有按键时返回 null；
 * `measureOnly` 为 true 时只计算位置不画。`press` 给出每个键按下的深度（0–1），省略时都是弹起的；
 * 按下只改变键帽的画法，不影响提示的位置和大小。
 */
export function drawShortcutHint(ctx: CanvasRenderingContext2D, keys: string[], style: ShortcutStyle, width: number, height: number,
  layout?: KeyHintLayout, measureOnly = false, press: (token: string) => number = () => 0): { x: number; y: number; width: number; height: number } | null {
  const tokens = [...new Set(keys.flatMap(key => formatShortcut(key).split(' + ')).filter(Boolean))]
  if (!tokens.length) return null
  const look = HINT_LOOKS[style] ?? HINT_LOOKS.dark, caps = look.caps
  ctx.save()
  const unit = width / 1920, scale = unit * clamp(layout?.scale ?? 1, KEY_HINT_SCALE_MIN, KEY_HINT_SCALE_MAX)
  const font = Math.max(12, 24 * scale), padding = Math.max(8, 18 * scale)
  const boxH = Math.max(28, 48 * scale), gap = Math.max(4, 8 * scale), margin = Math.max(8, 24 * unit)
  const depth = look.depth ? Math.max(2, (look.depthSize ?? 6) * scale) : 0
  const available = Math.max(20, width - margin * 2)
  ctx.font = look.font ? `700 ${font}px ${look.font}` : `600 ${font}px "Segoe UI", -apple-system, "SF Pro Text", "Segoe UI Symbol", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  const capWidth = (text: string) => Math.min(available, Math.max(boxH, ctx.measureText(text).width + padding * 2))
  const plusWidth = ctx.measureText('+').width + gap * 2
  const rowWidth = (row: string[]) => caps ? row.reduce((sum, token) => sum + capWidth(token), 0) + Math.max(0, row.length - 1) * plusWidth
    : Math.min(available, ctx.measureText(row.join(' + ')).width + padding * 2)
  const rows: string[][] = [[]]
  for (const token of tokens) {
    const row = rows[rows.length - 1], candidate = [...row, token]
    const natural = caps ? candidate.reduce((sum, key) => sum + capWidth(key), 0) + (candidate.length - 1) * plusWidth
      : ctx.measureText(candidate.join(' + ')).width + padding * 2
    if (row.length && natural > available) rows.push([token]); else row.push(token)
  }
  const blockW = Math.max(...rows.map(rowWidth)), blockH = rows.length * boxH + (rows.length - 1) * gap + depth
  // 位置：默认底部居中；自定义位置时保证整块留在画面里
  const edge = Math.max(2, 4 * unit)
  const centerX = layout ? clamp(layout.x * width, Math.min(width / 2, blockW / 2 + edge), Math.max(width / 2, width - blockW / 2 - edge)) : width / 2
  const top = layout ? clamp(layout.y * height - blockH, Math.min(edge, Math.max(0, height - blockH)), Math.max(0, height - blockH - edge))
    : Math.max(0, height - margin - blockH)
  const rect = { x: centerX - blockW / 2, y: top, width: blockW, height: blockH }
  if (measureOnly) { ctx.restore(); return rect }
  const radius = (h: number) => look.radius === 'pill' ? h / 2 : Math.min(h / 2, Math.max(3, look.radius * scale))
  // 按下时顶面往下沉，底部的“厚度”不动；没有厚度的样式稍微下移一点
  const sink = (level: number) => level * (depth ? depth * 0.75 : 3 * scale)
  const box = (x: number, baseY: number, w: number, level: number) => {
    const y = baseY + sink(level)
    if (look.depth) { ctx.beginPath(); ctx.roundRect(x, baseY + depth, w, boxH, radius(boxH)); ctx.fillStyle = look.depth; ctx.fill() }
    if (look.fill === null) return
    // 路径不属于 save / restore 保存的状态：填充（带投影）和描边共用同一条路径
    ctx.beginPath(); ctx.roundRect(x, y, w, boxH, radius(boxH))
    ctx.fillStyle = typeof look.fill === 'function' ? look.fill(ctx, x, y, w, boxH) : look.fill
    if (look.glow) {
      ctx.save(); ctx.shadowColor = look.glow; ctx.shadowBlur = (look.glowBlur ?? 12) * scale; ctx.shadowOffsetY = (look.glowOffsetY ?? 0) * scale * (1 - level * 0.6)
      ctx.fill(); ctx.restore()
    } else ctx.fill()
    // 顶部高光：只画在顶面的上半部分，范围用同一条路径裁出来
    if (look.gloss && typeof ctx.clip === 'function') {
      ctx.save(); ctx.clip()
      const shine = ctx.createLinearGradient(0, y, 0, y + boxH * 0.62)
      shine.addColorStop(0, `rgba(255,255,255,${look.gloss})`); shine.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = shine; ctx.fillRect(x, y, w, boxH * 0.62)
      ctx.restore()
      ctx.beginPath(); ctx.roundRect(x, y, w, boxH, radius(boxH))
    }
    if (level > 0) { ctx.fillStyle = `rgba(0,0,0,${level * 0.16})`; ctx.fill() }
    if (look.stroke) { ctx.strokeStyle = look.stroke; ctx.lineWidth = Math.max(1, (look.strokeWidth ?? 1) * scale); ctx.stroke() }
  }
  const label = (text: string, x: number, y: number, maxWidth: number) => {
    ctx.save(); ctx.fillStyle = look.text
    if (look.textShadow) { ctx.shadowColor = '#000000'; ctx.shadowBlur = Math.max(3, 5 * scale); ctx.shadowOffsetY = Math.max(1, scale) }
    ctx.fillText(text, x, y, Math.max(1, maxWidth)); ctx.restore()
  }
  // 胶囊是一整块：组合键以最后按下的主键为准，这样按住 Ctrl 连按 C 也能看到每一下
  const main = tokens.filter(token => !/^(Ctrl|Shift|Alt|Win|⌃|⇧|⌥|⌘)$/.test(token))
  const pillPress = caps ? 0 : Math.max(...(main.length ? main : tokens).map(press))
  rows.forEach((row, line) => {
    const y = top + line * (boxH + gap), total = rowWidth(row)
    if (!caps) {
      box(centerX - total / 2, y, total, pillPress)
      label(row.join(' + '), centerX, y + sink(pillPress) + boxH / 2, available - padding * 2)
    } else {
      let x = centerX - total / 2
      row.forEach((token, index) => {
        if (index) {
          ctx.save(); ctx.fillStyle = look.plus ?? '#ffffff'; ctx.shadowColor = '#000000bb'; ctx.shadowBlur = Math.max(2, 3 * scale)
          ctx.fillText('+', x + plusWidth / 2, y + boxH / 2); ctx.restore(); x += plusWidth
        }
        const w = capWidth(token), level = press(token)
        if (look.sculpted) drawSculptedCap(ctx, look.sculpted, { x, y, w, h: boxH, depth, scale, press: level, token, index: tokens.indexOf(token) })
        else { box(x, y, w, level); label(token, x + w / 2, y + sink(level) + boxH / 2, w - padding * 2) }
        x += w
      })
    }
  })
  ctx.restore()
  return rect
}

/** 已经加载好的图片素材（键是素材 id）。图片要异步加载，画一帧时只能用已经准备好的。 */
const layerImages = new Map<string, CanvasImageSource>()
/** 登记一张加载好的图片素材；传 null 表示移除。 */
export function setLayerImage(id: string, image: CanvasImageSource | null): void { if (image) layerImages.set(id, image); else layerImages.delete(id) }
export const hasLayerImage = (id: string) => layerImages.has(id)
