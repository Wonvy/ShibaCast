export type Easing = 'linear' | 'easeInOut' | 'easeOut' | 'spring'
export type Origin = 'auto' | 'manual'
export type ShortcutStyle = 'dark' | 'keycaps-dark' | 'keycaps-light' | 'minimal'
export interface Point { x: number; y: number }
export interface MediaSource {
  path: string; width: number; height: number; duration: number; fps: number; cursorBaked: boolean
  captureRect?: { x: number; y: number; width: number; height: number }
  audioTracks?: Array<{ index: number; label: string }>
}
export interface RawMouseEvent {
  event_type: string; x: number; y: number; timestamp: number
  delta?: number | null; button?: string | null; cursor_state?: string | null
  cursor_image?: CursorSnapshot | null
}
export interface CursorSnapshot { image_data: string; width: number; height: number; hotspot_x: number; hotspot_y: number; visible: boolean }
export interface RawKeyEvent {
  key: string; timestamp_ms: number; is_down?: boolean; event_type?: string
}
export interface MouseEvent extends Point {
  id: string; time: number; eventType: string; button?: string; cursorState?: string
  cursorImage?: CursorSnapshot; delta?: number
}
export interface KeyEvent { id: string; time: number; key: string; isDown: boolean }
export type ClickButton = 'left' | 'right' | 'middle' | 'x_button1' | 'x_button2'
export interface ClickEffect { enabled: boolean; color: string; style: 'ring' | 'filled' | 'pulse'; size: number; duration: number; opacity: number }
export const defaultClickEffects = (): Record<'left' | 'right', ClickEffect> => ({
  left: { enabled: true, color: '#5f93ff', style: 'ring', size: 44, duration: 0.5, opacity: 0.85 },
  right: { enabled: true, color: '#f59e0b', style: 'pulse', size: 44, duration: 0.6, opacity: 0.85 },
})
export interface ClickClip extends Point { id: string; time: number; enabled: boolean; origin: Origin; button?: ClickButton; gesture?: 'single' | 'double' | 'hold' | 'wheel-up' | 'wheel-down'; end?: number; delta?: number }
export interface MotionClip {
  id: string; start: number; end: number; from: Point; to: Point
  easing: Easing; origin: Origin; enabled: boolean
}
export interface CameraClip extends Point {
  id: string; start: number; end: number; zoom: number; transitionIn: number; transitionOut: number; advance?: number
  easing: Easing; origin: Origin; enabled: boolean
}
export interface AnnotationClip extends Point {
  id: string; start: number; end: number; text: string; color: string; fontSize: number
  origin: Origin; enabled: boolean
}
export interface EditorProject {
  schemaVersion: 1; id: string; name: string; source: MediaSource
  settings: {
    style: 'conservative' | 'natural' | 'lively'; movementDuration: number; movementSpeed: number
    easing: Easing; preserveOriginal: boolean; cameraMode: 'auto-return' | 'hold'
    zoom: number; holdDuration: number; transitionDuration: number; cameraSafeZone?: number; cameraAdvance?: number
  }
  cursor: {
    visible: boolean; size: number; color: string; shape: 'system' | 'arrow' | 'circle' | 'crosshair'
    shadow: boolean; ripple: boolean; keyHints: boolean
    clickEffects?: Record<'left' | 'right', ClickEffect>
    keyHintStyle?: ShortcutStyle
  }
  clicks: ClickClip[]; motions: MotionClip[]; cameras: CameraClip[]; annotations: AnnotationClip[]
  trackVisibility?: Partial<Record<'cameras' | 'clicks' | 'motions' | 'annotations', boolean>>
  originalEvents: MouseEvent[]; originalKeys: KeyEvent[]
}
export interface FrameState {
  cursor: Point & { visible: boolean; state?: string; image?: CursorSnapshot }; camera: Point & { zoom: number }
  clicks: ClickClip[]; keys: string[]; annotations: AnnotationClip[]
}

export const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n))
export const makeId = () => globalThis.crypto?.randomUUID?.() ?? `edit-${Date.now()}-${Math.random().toString(36).slice(2)}`

/** Raw recordings use pixel coordinates and milliseconds; projects use normalized coordinates and seconds. */
export function normalizeMouseEvents(raw: RawMouseEvent[], width: number, height: number): MouseEvent[] {
  if (!(width > 0 && height > 0)) throw new Error('视频尺寸无效')
  return raw.filter(e => Number.isFinite(e.timestamp) && e.timestamp >= 0 && Number.isFinite(e.x) && Number.isFinite(e.y))
    .map((e, i) => ({ id: `source-mouse-${i}`, time: e.timestamp / 1000,
      x: clamp(e.x / width), y: clamp(e.y / height), eventType: e.event_type,
      ...(Number.isFinite(e.delta) ? { delta: Number(e.delta) } : {}), ...(e.button ? { button: e.button } : {}), ...(e.cursor_state ? { cursorState: e.cursor_state } : {}), ...(e.cursor_image ? { cursorImage: e.cursor_image } : {}) }))
    .sort((a, b) => a.time - b.time)
}

/** Validate every value used by rendering; return a detached copy so imports cannot mutate the live project. */
export function validateProject(value: unknown): EditorProject {
  const p = value as EditorProject
  const fail = (label: string): never => { throw new Error(`工程文件无效：${label}`) }
  const finite = (v: unknown, min: number, max: number, label: string) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail(label)
  }
  const string = (v: unknown, label: string, max = 4096) => {
    if (typeof v !== 'string' || v.length > max) fail(label)
  }
  const boolean = (v: unknown, label: string) => { if (typeof v !== 'boolean') fail(label) }
  const oneOf = (v: unknown, values: unknown[], label: string) => { if (!values.includes(v)) fail(label) }
  const color = (v: unknown) => { if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) fail('颜色') }
  const point = (v: Point) => { if (!v) fail('坐标'); finite(v.x, 0, 1, 'X 坐标'); finite(v.y, 0, 1, 'Y 坐标') }
  const easing = (v: unknown) => oneOf(v, ['linear', 'easeInOut', 'easeOut', 'spring'], '缓动曲线')
  if (!p || p.schemaVersion !== 1) fail('不支持的工程版本')
  string(p.id, '工程 ID'); string(p.name, '工程名称')
  if (!p.source || !p.settings || !p.cursor) fail('缺少工程配置')
  string(p.source.path, '视频路径', 32768)
  finite(p.source.width, 1, 16384, '视频宽度'); finite(p.source.height, 1, 16384, '视频高度')
  finite(p.source.duration, 0.001, 86400, '视频时长'); finite(p.source.fps, 1, 240, '帧率')
  boolean(p.source.cursorBaked, '原始鼠标状态')
  if (p.source.audioTracks !== undefined) {
    if (!Array.isArray(p.source.audioTracks) || p.source.audioTracks.length > 32) fail('音频轨道')
    for (const track of p.source.audioTracks) {
      if (!track) fail('音频轨道'); finite(track.index, 0, 31, '音频轨道序号'); string(track.label, '音频轨道名称', 256)
      if (!Number.isInteger(track.index)) fail('音频轨道序号')
    }
  }
  if (p.trackVisibility !== undefined) {
    if (!p.trackVisibility || typeof p.trackVisibility !== 'object' || Array.isArray(p.trackVisibility)) fail('轨道显示状态')
    for (const name of ['cameras', 'clicks', 'motions', 'annotations'] as const) if (p.trackVisibility[name] !== undefined) boolean(p.trackVisibility[name], '轨道显示状态')
  }
  if (p.source.captureRect) {
    finite(p.source.captureRect.x, -100000, 100000, '录制区域 X'); finite(p.source.captureRect.y, -100000, 100000, '录制区域 Y')
    finite(p.source.captureRect.width, 1, 16384, '录制区域宽度'); finite(p.source.captureRect.height, 1, 16384, '录制区域高度')
  }
  oneOf(p.settings.style, ['conservative', 'natural', 'lively'], '动画风格')
  oneOf(p.settings.cameraMode, ['auto-return', 'hold'], '镜头模式'); easing(p.settings.easing)
  finite(p.settings.movementDuration, 0.01, 60, '鼠标移动时长'); finite(p.settings.movementSpeed, 0, 100000, '鼠标移动速度')
  finite(p.settings.zoom, 1, 20, '放大倍率'); finite(p.settings.holdDuration, 0, 3600, '停留时长')
  finite(p.settings.transitionDuration, 0, 60, '过渡时长'); boolean(p.settings.preserveOriginal, '保留原轨迹')
  if (p.settings.cameraSafeZone !== undefined) finite(p.settings.cameraSafeZone, 0, 0.9, '镜头安全区')
  if (p.settings.cameraAdvance !== undefined) finite(p.settings.cameraAdvance, 0, 5, '提前开始')
  finite(p.cursor.size, 4, 256, '鼠标大小'); color(p.cursor.color)
  oneOf(p.cursor.shape, ['system', 'arrow', 'circle', 'crosshair'], '鼠标外观')
  for (const key of ['visible', 'shadow', 'ripple', 'keyHints'] as const) boolean(p.cursor[key], key)
  if (p.cursor.keyHintStyle !== undefined) oneOf(p.cursor.keyHintStyle, ['dark', 'keycaps-dark', 'keycaps-light', 'minimal'], '快捷键风格')
  if (p.cursor.clickEffects) for (const side of ['left', 'right'] as const) {
    const e = p.cursor.clickEffects[side]; if (!e) fail('点击效果')
    boolean(e.enabled, '点击效果开关'); color(e.color); oneOf(e.style, ['ring', 'filled', 'pulse'], '点击效果样式')
    finite(e.size, 4, 256, '点击效果大小'); finite(e.duration, 0.05, 5, '点击效果时长'); finite(e.opacity, 0, 1, '点击效果透明度')
  }
  const seen = new Set<string>()
  const base = (c: { id: string; enabled: boolean; origin: Origin }) => {
    string(c.id, '动画 ID'); if (!c.id || seen.has(c.id)) fail('动画 ID 重复'); seen.add(c.id)
    boolean(c.enabled, '动画启用状态'); oneOf(c.origin, ['auto', 'manual'], '动画来源')
  }
  const interval = (c: { start: number; end: number }) => {
    finite(c.start, 0, p.source.duration, '动画开始时间'); finite(c.end, c.start, p.source.duration, '动画结束时间')
    if (c.end <= c.start) fail('动画结束时间须晚于开始时间')
  }
  for (const key of ['clicks', 'motions', 'cameras', 'annotations', 'originalEvents', 'originalKeys'] as const) {
    if (!Array.isArray(p[key]) || p[key].length > 2000000) fail(`轨道 ${key}`)
  }
  for (const c of p.clicks) { base(c); point(c); finite(c.time, 0, p.source.duration, '点击时间'); if (c.button !== undefined) oneOf(c.button, ['left', 'right', 'middle', 'x_button1', 'x_button2'], '点击按键') }
  for (const c of p.motions) { base(c); interval(c); point(c.from); point(c.to); easing(c.easing) }
  for (const c of p.cameras) {
    base(c); interval(c); point(c); easing(c.easing); finite(c.zoom, 1, 20, '镜头倍率')
    if (c.advance !== undefined) finite(c.advance, 0, 5, '片段提前开始')
    finite(c.transitionIn, 0, c.end - c.start, '进入时长'); finite(c.transitionOut, 0, c.end - c.start, '退出时长')
    if (c.transitionIn + c.transitionOut > c.end - c.start + 1e-8) fail('镜头过渡超过片段长度')
  }
  for (const c of p.annotations) { base(c); interval(c); point(c); string(c.text, '标注文字', 10000); color(c.color); finite(c.fontSize, 8, 256, '标注字号') }
  for (const e of p.originalEvents) {
    if (!e) fail('原始鼠标事件'); point(e); finite(e.time, 0, 86400, '原始鼠标时间'); string(e.id, '事件 ID'); string(e.eventType, '鼠标事件类型')
    if (e.cursorImage) {
      const c = e.cursorImage
      string(c.image_data, '指针图像', 2 * 1024 * 1024); if (!/^[A-Za-z0-9+/=]*$/.test(c.image_data)) fail('指针图像编码')
      finite(c.width, 1, 512, '指针宽度'); finite(c.height, 1, 512, '指针高度'); finite(c.hotspot_x, 0, c.width, '指针热点 X'); finite(c.hotspot_y, 0, c.height, '指针热点 Y'); boolean(c.visible, '指针状态')
    }
  }
  for (const e of p.originalKeys) {
    if (!e) fail('原始键盘事件'); finite(e.time, 0, 86400, '原始按键时间'); string(e.id, '事件 ID'); string(e.key, '按键'); boolean(e.isDown, '按键状态')
  }
  const result = JSON.parse(JSON.stringify(p)) as EditorProject
  result.cursor.clickEffects ??= defaultClickEffects()
  for (const c of result.clicks) if (!c.button) {
    const event = result.originalEvents.find(e => `click-${e.id}` === c.id)
    c.button = (event?.button as ClickButton) ?? (event?.eventType === 'right_click' ? 'right' : 'left')
  }
  result.originalEvents.sort((a, b) => a.time - b.time)
  result.originalKeys.sort((a, b) => a.time - b.time)
  return result
}
