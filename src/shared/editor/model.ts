export type Easing = 'linear' | 'easeInOut' | 'easeOut' | 'spring'
export type Origin = 'auto' | 'manual'
import { SOLID_CURSOR_SHAPES, type SolidCursorShape } from './inputLooks'
export type ShortcutStyle = 'dark' | 'keycaps-dark' | 'keycaps-light' | 'minimal' | 'glass' | 'gradient' | 'neon' | 'keycaps-3d' | 'keycaps-accent' | 'outline'
  | 'keycaps-pbt' | 'keycaps-mech' | 'keycaps-rgb' | 'keycaps-crystal' | 'keycaps-candy' | 'keycaps-metal' | 'keycaps-pixel'
export const SHORTCUT_STYLES: ShortcutStyle[] = ['dark', 'keycaps-dark', 'keycaps-light', 'minimal', 'glass', 'gradient', 'neon', 'keycaps-3d', 'keycaps-accent', 'outline',
  'keycaps-pbt', 'keycaps-mech', 'keycaps-rgb', 'keycaps-crystal', 'keycaps-candy', 'keycaps-metal', 'keycaps-pixel']
export type CursorShape = 'system' | 'arrow' | 'circle' | 'crosshair' | SolidCursorShape
export const CURSOR_SHAPES: CursorShape[] = ['system', 'arrow', 'circle', 'crosshair', ...SOLID_CURSOR_SHAPES]

export type Scene3DBackdrop =
  | 'obsidian'
  | 'midnight'
  | 'aurora'
  | 'slate'
  | 'warm'
  | 'ice'
  | 'cloud'
  | 'sand'
  | 'solid'
  | 'gradient'
  | 'image'
  | 'wallpaper'
export const SCENE3D_BACKDROPS: Scene3DBackdrop[] = [
  'obsidian',
  'midnight',
  'aurora',
  'slate',
  'warm',
  'ice',
  'cloud',
  'sand',
  'solid',
  'gradient',
  'image',
  'wallpaper',
]
export type Scene3DWindowFrame = 'none' | 'macos-light' | 'macos-dark' | 'minimal'
export const SCENE3D_WINDOW_FRAMES: Scene3DWindowFrame[] = ['none', 'macos-light', 'macos-dark', 'minimal']
export type Scene3DPresetId =
  | 'off'
  | 'cinema'
  | 'orbit'
  | 'intro'
  | 'swing'
  | 'left'
  | 'right'
  | 'isometric'
  | 'float'
  | 'follow'
  | 'custom'
export const SCENE3D_PRESET_IDS: Scene3DPresetId[] = [
  'off',
  'cinema',
  'orbit',
  'intro',
  'swing',
  'left',
  'right',
  'isometric',
  'float',
  'follow',
  'custom',
]
export type Scene3DMotionMode = 'none' | 'cinema' | 'orbit' | 'swing' | 'intro' | 'rise'
export const SCENE3D_MOTION_MODES: Scene3DMotionMode[] = ['none', 'cinema', 'orbit', 'swing', 'intro', 'rise']
export type Scene3DClipPreset = 'left' | 'right' | 'isometric' | 'float' | 'flat' | 'custom'
export const SCENE3D_CLIP_PRESETS: Scene3DClipPreset[] = ['left', 'right', 'isometric', 'float', 'flat', 'custom']

export type CanvasPresetId = 'source' | '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '21:9' | 'custom'
export const CANVAS_PRESET_IDS: CanvasPresetId[] = ['source', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'custom']
export type CanvasFitMode = 'contain' | 'cover'
export const CANVAS_FIT_MODES: CanvasFitMode[] = ['contain', 'cover']

export const CANVAS_PRESET_DIMENSIONS: Record<Exclude<CanvasPresetId, 'source' | 'custom'>, { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  '4:3': { width: 1440, height: 1080 },
  '3:4': { width: 1080, height: 1440 },
  '21:9': { width: 2560, height: 1080 },
}

/** 编辑器输出画布尺寸与适配模式（支持横屏 16:9、竖屏 9:16、方形 1:1、4:3、3:4、21:9 与自定义尺寸）。 */
export interface CanvasSettings {
  preset: CanvasPresetId
  /** 目标画布宽（像素，256 ~ 7680）。preset === 'source' 时跟随源视频宽度。 */
  width: number
  /** 目标画布高（像素，256 ~ 7680）。preset === 'source' 时跟随源视频高度。 */
  height: number
  /** 源画面在画布中的适配方式：contain 完整显示并呈现舞台背景，cover 铺满裁切。默认 contain。 */
  fit?: CanvasFitMode
}

export const defaultCanvas = (source?: Pick<MediaSource, 'width' | 'height'>): CanvasSettings => ({
  preset: 'source',
  width: Math.max(256, Math.round((source?.width ?? 1920) / 2) * 2),
  height: Math.max(256, Math.round((source?.height ?? 1080) / 2) * 2),
  fit: 'contain',
})

/** 解析当前工程生效的输出画布尺寸与宽高比。 */
export function resolveCanvasDimensions(project: Pick<EditorProject, 'source' | 'canvas'>): {
  width: number
  height: number
  aspect: number
  isCustomAspect: boolean
  fit: CanvasFitMode
} {
  const srcW = Math.max(2, Math.round(project.source.width || 1920))
  const srcH = Math.max(2, Math.round(project.source.height || 1080))
  const c = project.canvas
  const fit: CanvasFitMode = c?.fit === 'cover' ? 'cover' : 'contain'
  if (!c || c.preset === 'source') {
    return { width: srcW, height: srcH, aspect: srcW / srcH, isCustomAspect: false, fit }
  }
  const width = Math.max(256, Math.min(7680, Math.round(c.width / 2) * 2))
  const height = Math.max(256, Math.min(7680, Math.round(c.height / 2) * 2))
  const aspect = width / height
  return {
    width,
    height,
    aspect,
    isCustomAspect: Math.abs(aspect - srcW / srcH) > 1e-3,
    fit,
  }
}

/** 计算源视频按指定适配模式（contain / cover）等比放置在目标画布中的像素矩形，杜绝画面拉伸变形。 */
export function computeVideoContentRect(
  canvasWidth: number,
  canvasHeight: number,
  sourceAspect: number,
  fit: CanvasFitMode = 'contain',
): { x: number; y: number; w: number; h: number } {
  const cw = Math.max(1, canvasWidth)
  const ch = Math.max(1, canvasHeight)
  const srcAspect = Number.isFinite(sourceAspect) && sourceAspect > 0 ? sourceAspect : cw / ch
  const canvasAspect = cw / ch
  if (Math.abs(srcAspect - canvasAspect) < 1e-4) {
    return { x: 0, y: 0, w: cw, h: ch }
  }
  const fitWidth = fit === 'cover' ? srcAspect < canvasAspect : srcAspect > canvasAspect
  const w = fitWidth ? cw : ch * srcAspect
  const h = fitWidth ? cw / srcAspect : ch
  return { x: (cw - w) * 0.5, y: (ch - h) * 0.5, w, h }
}

/** 录屏三维舞台与透视展示设置。预览与导出共用同一套三维投影。 */
export interface Scene3DSettings {
  enabled: boolean
  preset?: Scene3DPresetId
  /** 三维自动运镜动画模式（无需手调关键帧即可自动运镜） */
  motion?: Scene3DMotionMode
  /** 自动运镜动画幅度（0 ~ 1，默认 0.65） */
  motionStrength?: number
  /** 自动运镜动画速度倍率（0.2 ~ 3，默认 1） */
  motionSpeed?: number
  /** 俯仰角 X（度，-45 ~ 45，正值为上沿后倾俯视） */
  rotateX: number
  /** 偏航角 Y（度，-45 ~ 45，正值为左近右远朝右展示） */
  rotateY: number
  /** 滚转角 Z（度，-30 ~ 30） */
  rotateZ: number
  /** 是否使用正交等轴测投影（平行边不收敛，点击三维立方体顶点时自动启用） */
  orthographic?: boolean
  /** 透视景深（400 ~ 3000，越小透视感越强） */
  perspective: number
  /** 画面在舞台中的缩放比例（0.4 ~ 1.05） */
  scale: number
  /** 录屏画面在舞台中的水平偏移（相对画面宽度，-0.75 ~ 0.75，0 为居中） */
  offsetX?: number
  /** 录屏画面在舞台中的垂直偏移（相对画面高度，-0.75 ~ 0.75，0 为居中） */
  offsetY?: number
  /** 跟随光标与镜头焦点的动态摆动强度（0 ~ 1） */
  followIntensity: number
  /** 镜头放大特写时自动回正减缓倾角（默认关闭：整块三维屏幕保持角度一起放大） */
  straightenOnZoom?: boolean
  /** 画面圆角（相对 1920 宽画面的像素，0 ~ 80） */
  cornerRadius: number
  /** 立体悬浮投影强度（0 ~ 1） */
  shadow: number
  /** 屏幕边缘玻璃高光边框 */
  bezel: boolean
  /** 极简或 macOS 红黄绿窗口顶栏装饰套壳 */
  windowFrame?: Scene3DWindowFrame
  /** 舞台背景预设或自定义模式 */
  backdrop: Scene3DBackdrop
  /** 纯色背景或自定义渐变起始颜色 */
  backgroundColor: string
  /** 自定义渐变终止颜色（backdrop === 'gradient' 时生效） */
  backgroundColorEnd?: string
  /** 自定义渐变角度（度，0 ~ 360，默认 135） */
  backgroundAngle?: number
  /** 内置背景的编号（backdrop === 'wallpaper' 时生效，见 wallpapers.ts） */
  wallpaper?: string
  /** 自定义背景图片素材 ID（对应 EditorProject.assets 中的 id） */
  backgroundImage?: string
  /** 自定义背景图片模糊度（相对 1920 宽画面的像素，0 ~ 60） */
  backgroundBlur?: number
  /** 自定义背景图片暗化遮罩强度（0 ~ 0.9） */
  backgroundDim?: number
}

/** 时间轴三维动画片段：在指定时间区间内平滑过渡到目标三维姿态，结束后平滑回归。 */
export interface Scene3DClip {
  id: string
  start: number
  end: number
  preset?: Scene3DClipPreset
  orthographic?: boolean
  rotateX: number
  rotateY: number
  rotateZ: number
  scale: number
  offsetX?: number
  offsetY?: number
  transitionIn: number
  transitionOut: number
  easing: Easing
  origin: Origin
  enabled: boolean
}

export const defaultScene3D = (): Scene3DSettings => ({
  enabled: false,
  preset: 'off',
  motion: 'none',
  motionStrength: 0.65,
  motionSpeed: 1,
  orthographic: false,
  rotateX: 8,
  rotateY: 16,
  rotateZ: 0,
  perspective: 1100,
  scale: 0.84,
  offsetX: 0,
  offsetY: 0,
  followIntensity: 0.15,
  cornerRadius: 18,
  shadow: 0.65,
  bezel: true,
  windowFrame: 'none',
  backdrop: 'obsidian',
  backgroundColor: '#0c0d12',
  backgroundColorEnd: '#1e293b',
  backgroundAngle: 135,
  backgroundBlur: 0,
  backgroundDim: 0.2,
})
/** 快捷键提示在画面里的位置和大小：x 是水平中心、y 是底边（都是 0–1 的比例），scale 是相对默认大小的倍数。 */
export interface KeyHintLayout { x: number; y: number; scale: number }
export const KEY_HINT_SCALE_MIN = 0.4, KEY_HINT_SCALE_MAX = 3
/** 单个快捷键的单独设置；没有填的项沿用全局设置。 */
export interface KeyHintOverride { x?: number; y?: number; scale?: number; style?: ShortcutStyle }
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
/** 图层片段的类型。没有写 kind 的是文字（旧工程里的文字片段都没有这个字段）。 */
export type LayerKind = 'text' | 'shape' | 'path' | 'image'
export const LAYER_KINDS: LayerKind[] = ['text', 'shape', 'path', 'image']
/** 形状和标注：矩形、椭圆、直线、箭头、高亮框、聚光灯（框外变暗）、毛玻璃景深浮卡（card）、模糊、马赛克、序号圆标。 */
export type ShapeType = 'rect' | 'ellipse' | 'line' | 'arrow' | 'highlight' | 'spotlight' | 'card' | 'blur' | 'mosaic' | 'badge'
export const SHAPE_TYPES: ShapeType[] = ['rect', 'ellipse', 'line', 'arrow', 'highlight', 'spotlight', 'card', 'blur', 'mosaic', 'badge']
export const TEXT_FONTS = ['sans', 'serif', 'mono', 'rounded'] as const
/** 花字的样式：都是可选的，没填的就是普通白字。 */
export interface TextStyle {
  font?: typeof TEXT_FONTS[number]; weight?: number; italic?: boolean
  /** 描边 */
  strokeColor?: string; strokeWidth?: number
  /** 投影 */
  shadowColor?: string; shadowBlur?: number; shadowOffset?: number
  /** 底板 */
  background?: string; backgroundOpacity?: number; backgroundRadius?: number; backgroundPadding?: number
  /** 渐变填充的第二个颜色（第一个是片段的 color） */
  gradientTo?: string
}
export const CLIP_ANIMATIONS = ['none', 'fade', 'pop', 'slide', 'typewriter', 'draw'] as const
export type ClipAnimationName = typeof CLIP_ANIMATIONS[number]
/** 入场和出场动画；duration 是各自占用的时长（秒）。 */
export interface ClipAnimation { in?: ClipAnimationName; out?: ClipAnimationName; duration?: number }
/** 钢笔路径上的一个锚点。坐标和两个曲线手柄都是相对片段中心的偏移（画面宽高的比例）。 */
export interface PathNode { x: number; y: number; inX?: number; inY?: number; outX?: number; outY?: number }
/** 项目里导入的素材。 */
export interface ProjectAsset { id: string; kind: 'image'; name: string; path: string; width: number; height: number }
/**
 * 背景音乐。铺在整个成片上（按成片的时间，不跟着画面一起被剪）：从音乐文件的 offset 秒开始放，
 * 比成片短时可以循环；开头淡入、结尾淡出。
 */
export interface ProjectMusic { path: string; name: string; duration: number; volume: number; offset: number; fadeIn: number; fadeOut: number; loop: boolean
  /** 内置曲目的编号：文件不在时可以重新生成 */
  library?: string }

/**
 * 声音片段：配音、提示音等。start 是开始播放的时刻（源视频的时间，跟着画面走）；
 * 开始之后按成片的时间连续播放 length 秒，从文件的第 offset 秒放起。
 */
export interface SoundClip { id: string; path: string; name: string; duration: number; start: number; offset: number; length: number; volume: number; fadeIn: number; fadeOut: number; muted?: boolean }
export const MAX_SOUND_CLIPS = 64

/**
 * 图层片段。历史原因叫 AnnotationClip：最早只有文字标注，现在还包括形状、钢笔路径和图片。
 * x / y 是片段中心的位置。
 */
export interface AnnotationClip extends Point {
  id: string; start: number; end: number; text: string; color: string; fontSize: number
  origin: Origin; enabled: boolean
  kind?: LayerKind
  /** 位置相对什么：source 跟着录屏内容走（镜头放大时一起放大、移动），screen 固定在成片画面上。默认 source。 */
  space?: 'source' | 'screen'
  /** 旋转角度（度，顺时针） */
  rotation?: number
  opacity?: number
  style?: TextStyle
  animation?: ClipAnimation
  // ---- 形状和图片 ----
  shape?: ShapeType
  /** 宽和高，占画面宽高的比例。直线和箭头用它表示方向，可以是负数。 */
  width?: number; height?: number
  /** 填充色；空字符串表示不填充 */
  fill?: string; fillOpacity?: number
  /** 描边色；空字符串表示不描边 */
  stroke?: string; strokeWidth?: number
  radius?: number
  /** 毛玻璃景深浮卡（shape === 'card'）的前景放大倍率（1.0 ~ 2.5，默认 1.28） */
  zoom?: number
  /** 毛玻璃景深浮卡（shape === 'card'）的背景高斯虚化强度（0 ~ 60，默认 18） */
  blur?: number
  // ---- 钢笔路径 ----
  nodes?: PathNode[]; closed?: boolean
  /** 路径整体的缩放倍数 */
  scale?: number
  // ---- 图片 ----
  /** 素材 id，见 EditorProject.assets */
  asset?: string
  // ---- 字幕 ----
  /** 文字最宽占画面宽度的多少（0 ~ 1），超过就自动换行；没有时不换行 */
  maxWidth?: number
}
/**
 * 用户添加的图层轨道。轨道里的片段叠加在画面上；`overlayTracks` 里越靠后的轨道越在上层，
 * 都画在内置“文字”轨道（`annotations`）的上面。目前片段只有文字，之后会加入形状、路径、图片等类型。
 */
export interface OverlayTrack {
  id: string; name: string
  /** 隐藏的轨道不出现在预览和导出里 */
  visible: boolean
  /** 锁定的轨道不能移动、修改或删除其中的片段 */
  locked: boolean
  /** 字幕轨：内容由“字幕”面板管理，普通图层不会自动放进来 */
  subtitle?: boolean
  clips: AnnotationClip[]
}
export const MAX_OVERLAY_TRACKS = 32

/** 时间轴区间变速快进片段：将该源视频区间的播放速度调整为 speed 倍，成片时长自动压缩并可选动态模糊。 */
export interface SpeedClip {
  id: string
  start: number
  end: number
  /** 倍速（0.25 ~ 16，如 2 / 3 / 4 / 8） */
  speed: number
  /** 快进时开启帧混合滚动动态模糊（默认 true） */
  motionBlur?: boolean
  origin: Origin
  enabled: boolean
}

export type CutTransition = 'none' | 'fade' | 'slide' | 'zoom'
export const CUT_TRANSITIONS: CutTransition[] = ['none', 'fade', 'slide', 'zoom']

/** 键鼠操作与镜头运镜自动合成音效设置。 */
export interface AutoSfxSettings {
  enabled: boolean
  /** 键盘打字敲击音 */
  typing: boolean
  /** 鼠标点击微动音 */
  clicks: boolean
  /** 镜头推拉 / 3D 切镜 / 快进风声 */
  whoosh: boolean
  /** 音效总音量（0 ~ 1.5） */
  volume: number
  /** 运镜风声相对其它音效的音量（0 ~ 1）；旧工程没有这一项，按默认值算 */
  whooshVolume?: number
}
/** 风声只做衬托：默认比打字、点击轻得多，镜头多的时候也不吵 */
export const DEFAULT_WHOOSH_VOLUME = 0.3

export const defaultAutoSfx = (): AutoSfxSettings => ({
  enabled: false,
  typing: true,
  clicks: true,
  whoosh: true,
  volume: 0.55,
  whooshVolume: DEFAULT_WHOOSH_VOLUME,
})

export type OutroCardStyle = 'clean' | 'stack'
export const OUTRO_CARD_STYLES: OutroCardStyle[] = ['clean', 'stack']

/** 片尾 3D 品牌落版卡（支持极简 3D 翻卡与多卡片 3D 散落汇聚堆叠）。 */
export interface OutroCardSettings {
  enabled: boolean
  style?: OutroCardStyle
  /** 片尾持续时长（秒，1.2 ~ 8，默认 3.0） */
  duration: number
  /** 顶部胶囊徽章（如 "Skill" / "Demo"，可留空） */
  badge: string
  /** 主标题 */
  title: string
  /** 副标题标语 */
  subtitle: string
}

export const defaultOutroCard = (fallbackTitle = 'ShibaCast'): OutroCardSettings => ({
  enabled: false,
  style: 'stack',
  duration: 3.0,
  badge: 'Skill',
  title: fallbackTitle.replace(/\.[^.]+$/, '') || 'ShibaCast',
  subtitle: '',
})

export interface EditorProject {
  schemaVersion: 1; id: string; name: string; source: MediaSource
  settings: {
    style: 'conservative' | 'natural' | 'lively'; movementDuration: number; movementSpeed: number
    easing: Easing; preserveOriginal: boolean; cameraMode: 'auto-return' | 'hold'
    zoom: number; holdDuration: number; transitionDuration: number; cameraSafeZone?: number; cameraAdvance?: number
  }
  cursor: {
    visible: boolean; size: number; color: string; shape: CursorShape
    shadow: boolean; ripple: boolean; keyHints: boolean
    clickEffects?: Record<'left' | 'right', ClickEffect>
    keyHintStyle?: ShortcutStyle
    /** 快捷键提示的位置和大小；没有时用默认位置（底部居中）。 */
    keyHintLayout?: KeyHintLayout
  }
  clicks: ClickClip[]; motions: MotionClip[]; cameras: CameraClip[]; annotations: AnnotationClip[]
  trackVisibility?: Partial<Record<'cameras' | 'clicks' | 'motions' | 'annotations' | 'scene3d' | 'speed', boolean>>
  /** 时间轴上的三维姿态动画片段（可选）。 */
  scene3dClips?: Scene3DClip[]
  /** 时间轴上的区间变速快进片段（可选）。 */
  speedClips?: SpeedClip[]
  /** 剪除区间（cuts）衔接处的平滑转场效果（默认 'none'）。 */
  cutTransition?: CutTransition
  /** 键鼠操作与镜头运镜自动音效配置（可选）。 */
  sfx?: AutoSfxSettings
  /** 片尾 3D 品牌展示卡配置（可选）。 */
  outroCard?: OutroCardSettings
  /** 项目里导入的素材（图片）。 */
  assets?: ProjectAsset[]
  music?: ProjectMusic
  /** 放在时间轴上的声音片段 */
  sounds?: SoundClip[]
  /** 用户添加的图层轨道（从下到上）。没有这个字段表示只有内置轨道。 */
  overlayTracks?: OverlayTrack[]
  /** 个别快捷键的单独位置、大小和样式（键是这次按键的按下事件 id）。 */
  keyHintOverrides?: Record<string, KeyHintOverride>
  /** 裁剪开头和结尾：只保留源视频里 [start, end] 这一段（秒）。没有这个字段表示保留整段。 */
  trim?: { start: number; end: number }
  /** 从中间剪掉的片段（源视频时间，秒）。时间轴仍按源视频的时间排布，被剪掉的部分在预览和导出时跳过。 */
  cuts?: CutRange[]
  /** 各音轨的音量与静音（键是音轨序号）。没有记录的音轨按原始音量、不静音处理。 */
  audio?: Record<string, { volume: number; muted: boolean }>
  /** 三维舞台与透视展示设置（可选，旧工程没有此字段时按平面渲染）。 */
  scene3d?: Scene3DSettings
  /** 输出画布尺寸与比例设置（可选，默认跟随源视频原始尺寸）。 */
  canvas?: CanvasSettings
  originalEvents: MouseEvent[]; originalKeys: KeyEvent[]
}
export interface FrameState {
  cursor: Point & { visible: boolean; state?: string; image?: CursorSnapshot }; camera: Point & { zoom: number }
  clicks: ClickClip[]; keys: string[]; annotations: AnnotationClip[]
  /** 当前显示的快捷键提示属于哪一次按键（按下事件的 id），用来查它的单独设置。 */
  keyOwner?: string
}

export const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n))

/** 工程里所有的文字片段：内置“文字”轨道的在前，然后是各图层轨道的（从下到上）。 */
export function allAnnotations(project: EditorProject): AnnotationClip[] {
  return [...project.annotations, ...(project.overlayTracks ?? []).flatMap(track => track.clips)]
}
/** 某个文字片段在哪个列表里；`track` 为空表示在内置“文字”轨道。找不到返回 null。 */
export function findAnnotation(project: EditorProject, id: string): { clip: AnnotationClip; list: AnnotationClip[]; track?: OverlayTrack } | null {
  const builtin = project.annotations.find(clip => clip.id === id)
  if (builtin) return { clip: builtin, list: project.annotations }
  for (const track of project.overlayTracks ?? []) {
    const clip = track.clips.find(item => item.id === id)
    if (clip) return { clip, list: track.clips, track }
  }
  return null
}

export interface CutRange { id: string; start: number; end: number }
/** 源视频里的一段时间（秒）。 */
export interface TimeSegment { start: number; end: number }
/** 叠加区间倍速后的分段源视频时间（秒）。 */
export interface TimedSegment { start: number; end: number; speed: number; motionBlur: boolean }

/**
 * 导出和预览时实际保留的片段：裁剪范围减去中间剪掉的部分，按时间顺序、互不重叠。
 * 剪掉的片段互相重叠或超出范围都没关系；全部剪光时退回整个裁剪范围，保证至少有内容可看。
 */
export function keptSegments(duration: number, trim?: { start: number; end: number }, cuts: Array<{ start: number; end: number }> = []): TimeSegment[] {
  const start = clamp(trim?.start ?? 0, 0, duration), end = clamp(trim?.end ?? duration, 0, duration)
  const range = end > start ? { start, end } : { start: 0, end: duration }
  const segments: TimeSegment[] = []
  let cursor = range.start
  for (const cut of [...cuts].sort((a, b) => a.start - b.start)) {
    const from = clamp(cut.start, range.start, range.end), to = clamp(cut.end, range.start, range.end)
    if (to <= cursor) continue
    if (from - cursor > 1e-6) segments.push({ start: cursor, end: from })
    cursor = Math.max(cursor, to)
  }
  if (range.end - cursor > 1e-6) segments.push({ start: cursor, end: range.end })
  return segments.length ? segments : [range]
}

/** 查询源视频某一时刻生效的区间倍速（未覆盖处为 1×）。 */
export function playbackSpeedAt(sourceTime: number, speedClips?: ReadonlyArray<SpeedClip>): { speed: number; motionBlur: boolean } {
  if (!speedClips?.length) return { speed: 1, motionBlur: false }
  let chosen: SpeedClip | null = null
  for (const clip of speedClips) {
    if (!clip.enabled || clip.end <= clip.start + 1e-6) continue
    if (sourceTime < clip.start || sourceTime >= clip.end) continue
    if (!chosen || clip.start >= chosen.start) chosen = clip
  }
  return chosen
    ? { speed: clamp(chosen.speed, 0.25, 16), motionBlur: chosen.motionBlur !== false }
    : { speed: 1, motionBlur: false }
}

/** 将保留的源视频片段按变速片段边界进一步拆分为匀速小段，供成片时长计算、帧采样与音轨变速共用。 */
export function expandTimedSegments(segments: TimeSegment[], speedClips?: ReadonlyArray<SpeedClip>): TimedSegment[] {
  const active = (speedClips ?? []).filter(c => c.enabled && c.end > c.start + 1e-6)
  if (!active.length) return segments.map(s => ({ start: s.start, end: s.end, speed: 1, motionBlur: false }))
  const result: TimedSegment[] = []
  for (const seg of segments) {
    const cuts = new Set<number>([seg.start, seg.end])
    for (const c of active) {
      if (c.start > seg.start + 1e-6 && c.start < seg.end - 1e-6) cuts.add(c.start)
      if (c.end > seg.start + 1e-6 && c.end < seg.end - 1e-6) cuts.add(c.end)
    }
    const pts = [...cuts].sort((a, b) => a - b)
    for (let i = 0; i < pts.length - 1; i++) {
      const s = pts[i], e = pts[i + 1]
      if (e - s <= 1e-6) continue
      const { speed, motionBlur } = playbackSpeedAt((s + e) * 0.5, active)
      const prev = result[result.length - 1]
      if (prev && Math.abs(prev.end - s) <= 1e-6 && Math.abs(prev.speed - speed) <= 1e-6 && prev.motionBlur === motionBlur) {
        prev.end = e
      } else {
        result.push({ start: s, end: e, speed, motionBlur })
      }
    }
  }
  return result.length ? result : segments.map(s => ({ start: s.start, end: s.end, speed: 1, motionBlur: false }))
}

export const segmentsDuration = (
  segments: TimeSegment[],
  speedClips?: ReadonlyArray<SpeedClip>,
  outroDuration = 0,
): number =>
  expandTimedSegments(segments, speedClips).reduce((sum, seg) => sum + (seg.end - seg.start) / seg.speed, 0) +
  Math.max(0, outroDuration)

/** 成片里的时间点对应源视频的哪个时间点（已计入裁剪、剪除与区间倍速）。 */
export function outputToSourceTime(
  segments: TimeSegment[],
  time: number,
  speedClips?: ReadonlyArray<SpeedClip>,
): number {
  const timed = expandTimedSegments(segments, speedClips)
  let remaining = Math.max(0, time)
  for (const segment of timed) {
    const outLength = (segment.end - segment.start) / segment.speed
    if (remaining < outLength) return segment.start + remaining * segment.speed
    remaining -= outLength
  }
  return timed.length ? timed[timed.length - 1].end : 0
}

/** 源视频的时间点对应成片里的哪个时间点（落在被剪掉的部分时，算到它前面那一段的结尾）。 */
export function sourceToOutputTime(
  segments: TimeSegment[],
  time: number,
  speedClips?: ReadonlyArray<SpeedClip>,
): number {
  const timed = expandTimedSegments(segments, speedClips)
  let output = 0
  for (const segment of timed) {
    if (time < segment.start) break
    output += (Math.min(time, segment.end) - segment.start) / segment.speed
  }
  return output
}
/** 背景音乐在成片里一共放多长：循环时铺满成片，不循环时放到音乐结束。 */
export function musicPlayLength(music: ProjectMusic, outputDuration: number): number {
  return Math.max(0, music.loop ? outputDuration : Math.min(outputDuration, music.duration - music.offset))
}
/** 成片的某个时间点上，背景音乐的音量（已经算上淡入淡出；不在播放范围内为 0）。 */
export function musicGain(music: ProjectMusic, outputTime: number, outputDuration: number): number {
  const length = musicPlayLength(music, outputDuration)
  if (outputTime < 0 || outputTime >= length) return 0
  const fadeIn = Math.min(music.fadeIn, length), fadeOut = Math.min(music.fadeOut, length)
  const rise = fadeIn > 0 ? Math.min(1, outputTime / fadeIn) : 1, fall = fadeOut > 0 ? Math.min(1, (length - outputTime) / fadeOut) : 1
  return music.volume * rise * fall
}

/** 声音片段放到第 at 秒（从它自己的开头算）时的音量，已经算上淡入淡出。 */
export function soundGain(sound: Pick<SoundClip, 'length' | 'volume' | 'fadeIn' | 'fadeOut'>, at: number): number {
  if (at < 0 || at >= sound.length) return 0
  const rise = sound.fadeIn > 0 ? Math.min(1, at / sound.fadeIn) : 1, fall = sound.fadeOut > 0 ? Math.min(1, (sound.length - at) / sound.fadeOut) : 1
  return sound.volume * rise * fall
}

/** 各音轨导出时的音量：静音为 0，没有记录的为 1。 */
export function audioVolumes(trackCount: number, audio?: Record<string, { volume: number; muted: boolean }>): number[] {
  return Array.from({ length: trackCount }, (_, index) => { const setting = audio?.[index]; return !setting ? 1 : setting.muted ? 0 : clamp(setting.volume, 0, 2) })
}
export const makeId = () => globalThis.crypto?.randomUUID?.() ?? `edit-${Date.now()}-${Math.random().toString(36).slice(2)}`

/** Raw recordings use pixel coordinates and milliseconds; projects use normalized coordinates and seconds. */
export function normalizeMouseEvents(raw: RawMouseEvent[], width: number, height: number): MouseEvent[] {
  if (!(width > 0 && height > 0)) throw new Error(validationEnglish ? 'Invalid video size' : '视频尺寸无效')
  return raw.filter(e => Number.isFinite(e.timestamp) && e.timestamp >= 0 && Number.isFinite(e.x) && Number.isFinite(e.y))
    .map((e, i) => ({ id: `source-mouse-${i}`, time: e.timestamp / 1000,
      x: clamp(e.x / width), y: clamp(e.y / height), eventType: e.event_type,
      ...(Number.isFinite(e.delta) ? { delta: Number(e.delta) } : {}), ...(e.button ? { button: e.button } : {}), ...(e.cursor_state ? { cursorState: e.cursor_state } : {}), ...(e.cursor_image ? { cursorImage: e.cursor_image } : {}) }))
    .sort((a, b) => a.time - b.time)
}

// 工程校验提示的英文说法。校验代码里用中文写明是哪一项，英文界面下按这张表换成英文。
const VALIDATION_LABELS_EN: Record<string, string> = {
  '裁剪范围': 'trim range',
  '图层轨道': 'layer track', '声音片段': 'sound clip',
  '图层类型': 'layer type', '图层位置': 'layer position', '图层旋转': 'layer rotation', '图层不透明度': 'layer opacity',
  '形状类型': 'shape type', '图层大小': 'layer size', '描边粗细': 'stroke width', '圆角': 'corner radius',
  '文字样式': 'text style', '图层动画': 'layer animation', '路径': 'path', '素材': 'asset',
  '图层轨道名称': 'layer track name',
  '快捷键位置': 'shortcut hint position',
  '剪掉的片段': 'removed section',
  '音量设置': 'volume setting',
  '三维效果': '3D presentation settings',
  '三维角度': '3D rotation angle',
  '透视景深': '3D perspective depth',
  '画面缩放': '3D stage scale',
  '三维跟随': '3D dynamic follow',
  '画面圆角': '3D corner radius',
  '立体投影': '3D drop shadow',
  '舞台背景': '3D stage backdrop',
  '背景渐变': 'backdrop gradient',
  '背景图片': 'backdrop image',
  '三维动画': '3D motion',
  '画面位置': 'stage position',
  '三维片段': '3D clip',
  '三维过渡超过片段长度': '3D transitions are longer than the clip',
  '窗口套壳': 'window frame',
  '变速片段': 'speed clip',
  '倍速': 'playback speed',
  '剪切转场': 'cut transition',
  '自动音效': 'auto sound effects',
  '片尾品牌卡': 'outro brand card',
  '画布尺寸': 'canvas size',
  '画布适配': 'canvas fit mode',
  '颜色': 'color',
  '坐标': 'position',
  'X 坐标': 'X position',
  'Y 坐标': 'Y position',
  '缓动曲线': 'easing curve',
  '不支持的工程版本': 'unsupported project version',
  '工程 ID': 'project ID',
  '工程名称': 'project name',
  '缺少工程配置': 'missing project settings',
  '视频路径': 'video path',
  '视频宽度': 'video width',
  '视频高度': 'video height',
  '视频时长': 'video duration',
  '帧率': 'frame rate',
  '原始鼠标状态': 'baked cursor flag',
  '音频轨道': 'audio tracks',
  '音频轨道序号': 'audio track index',
  '音频轨道名称': 'audio track name',
  '轨道显示状态': 'track visibility',
  '录制区域 X': 'capture area X',
  '录制区域 Y': 'capture area Y',
  '录制区域宽度': 'capture area width',
  '录制区域高度': 'capture area height',
  '动画风格': 'animation style',
  '镜头模式': 'camera mode',
  '鼠标移动时长': 'cursor move duration',
  '鼠标移动速度': 'cursor move speed',
  '放大倍率': 'zoom level',
  '停留时长': 'hold duration',
  '过渡时长': 'transition duration',
  '保留原轨迹': 'keep original path',
  '镜头安全区': 'camera safe area',
  '提前开始': 'lead time',
  '鼠标大小': 'cursor size',
  '鼠标外观': 'cursor appearance',
  '快捷键风格': 'shortcut style',
  '点击效果': 'click effect',
  '点击效果开关': 'click effect switch',
  '点击效果样式': 'click effect style',
  '点击效果大小': 'click effect size',
  '点击效果时长': 'click effect duration',
  '点击效果透明度': 'click effect opacity',
  '动画 ID': 'clip ID',
  '动画 ID 重复': 'duplicate clip ID',
  '动画启用状态': 'clip enabled flag',
  '动画来源': 'clip origin',
  '动画开始时间': 'clip start time',
  '动画结束时间': 'clip end time',
  '动画结束时间须晚于开始时间': 'a clip must end after it starts',
  '点击时间': 'click time',
  '点击按键': 'click button',
  '镜头倍率': 'camera zoom',
  '片段提前开始': 'clip lead time',
  '进入时长': 'ease-in duration',
  '退出时长': 'ease-out duration',
  '镜头过渡超过片段长度': 'camera transitions are longer than the clip',
  '标注文字': 'annotation text',
  '标注字号': 'annotation font size',
  '原始鼠标事件': 'recorded mouse events',
  '原始鼠标时间': 'recorded mouse time',
  '事件 ID': 'event ID',
  '鼠标事件类型': 'mouse event type',
  '指针图像': 'cursor image',
  '指针图像编码': 'cursor image encoding',
  '指针宽度': 'cursor width',
  '指针高度': 'cursor height',
  '指针热点 X': 'cursor hotspot X',
  '指针热点 Y': 'cursor hotspot Y',
  '指针状态': 'cursor state',
  '原始键盘事件': 'recorded keyboard events',
  '原始按键时间': 'recorded key time',
  '按键': 'key',
  '按键状态': 'key state',
}
let validationEnglish = false
/** 界面是英文时，工程校验的报错也用英文。 */
export function setValidationLanguage(english: boolean): void { validationEnglish = english }
function englishLabel(label: string): string {
  if (label.startsWith('轨道 ')) return `track ${label.slice(3)}`
  return VALIDATION_LABELS_EN[label] ?? label
}

/** Validate every value used by rendering; return a detached copy so imports cannot mutate the live project. */
export function validateProject(value: unknown): EditorProject {
  const p = value as EditorProject
  const fail = (label: string): never => { throw new Error(validationEnglish ? `Invalid project file: ${englishLabel(label)}` : `工程文件无效：${label}`) }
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
    for (const name of ['cameras', 'clicks', 'motions', 'annotations', 'scene3d', 'speed'] as const) if (p.trackVisibility[name] !== undefined) boolean(p.trackVisibility[name], '轨道显示状态')
  }
  if (p.trim !== undefined) {
    if (!p.trim || typeof p.trim !== 'object') fail('裁剪范围')
    finite(p.trim.start, 0, p.source.duration, '裁剪范围'); finite(p.trim.end, 0, p.source.duration, '裁剪范围')
    if (p.trim.end <= p.trim.start) fail('裁剪范围')
  }
  if (p.cuts !== undefined) {
    if (!Array.isArray(p.cuts) || p.cuts.length > 1000) fail('剪掉的片段')
    for (const cut of p.cuts) {
      if (!cut) fail('剪掉的片段'); string(cut.id, '剪掉的片段', 128)
      finite(cut.start, 0, p.source.duration, '剪掉的片段'); finite(cut.end, 0, p.source.duration, '剪掉的片段')
      if (cut.end <= cut.start) fail('剪掉的片段')
    }
  }
  if (p.audio !== undefined) {
    if (!p.audio || typeof p.audio !== 'object' || Array.isArray(p.audio)) fail('音量设置')
    for (const [index, setting] of Object.entries(p.audio)) {
      if (!/^\d{1,2}$/.test(index) || !setting) fail('音量设置')
      finite(setting.volume, 0, 2, '音量设置'); boolean(setting.muted, '音量设置')
    }
  }
  if (p.canvas !== undefined) {
    const c = p.canvas
    if (!c || typeof c !== 'object' || Array.isArray(c)) fail('画布尺寸')
    oneOf(c.preset, CANVAS_PRESET_IDS, '画布尺寸')
    finite(c.width, 256, 7680, '画布尺寸')
    finite(c.height, 256, 7680, '画布尺寸')
    if (c.fit !== undefined) oneOf(c.fit, CANVAS_FIT_MODES, '画布适配')
  }
  if (p.scene3d !== undefined) {
    const s = p.scene3d
    if (!s || typeof s !== 'object' || Array.isArray(s)) fail('三维效果')
    boolean(s.enabled, '三维效果')
    if (s.preset !== undefined) oneOf(s.preset, SCENE3D_PRESET_IDS, '三维效果')
    if (s.motion !== undefined) oneOf(s.motion, SCENE3D_MOTION_MODES, '三维动画')
    if (s.motionStrength !== undefined) finite(s.motionStrength, 0, 1, '三维动画')
    if (s.motionSpeed !== undefined) finite(s.motionSpeed, 0.2, 3, '三维动画')
    if (s.orthographic !== undefined) boolean(s.orthographic, '三维效果')
    finite(s.rotateX, -45, 45, '三维角度')
    finite(s.rotateY, -45, 45, '三维角度')
    finite(s.rotateZ, -30, 30, '三维角度')
    finite(s.perspective, 400, 3000, '透视景深')
    finite(s.scale, 0.4, 1.1, '画面缩放')
    if (s.offsetX !== undefined) finite(s.offsetX, -0.8, 0.8, '画面位置')
    if (s.offsetY !== undefined) finite(s.offsetY, -0.8, 0.8, '画面位置')
    finite(s.followIntensity, 0, 1, '三维跟随')
    if (s.straightenOnZoom !== undefined) boolean(s.straightenOnZoom, '三维效果')
    finite(s.cornerRadius, 0, 80, '画面圆角')
    finite(s.shadow, 0, 1, '立体投影')
    boolean(s.bezel, '三维效果')
    if (s.windowFrame !== undefined) oneOf(s.windowFrame, SCENE3D_WINDOW_FRAMES, '窗口套壳')
    oneOf(s.backdrop, SCENE3D_BACKDROPS, '舞台背景')
    color(s.backgroundColor)
    if (s.backgroundColorEnd !== undefined) color(s.backgroundColorEnd)
    if (s.backgroundAngle !== undefined) finite(s.backgroundAngle, 0, 360, '背景渐变')
    if (s.wallpaper !== undefined) string(s.wallpaper, '舞台背景', 64)
    if (s.backgroundImage !== undefined) string(s.backgroundImage, '背景图片', 1024)
    if (s.backgroundBlur !== undefined) finite(s.backgroundBlur, 0, 60, '背景图片')
    if (s.backgroundDim !== undefined) finite(s.backgroundDim, 0, 0.9, '背景图片')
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
  oneOf(p.cursor.shape, CURSOR_SHAPES, '鼠标外观')
  for (const key of ['visible', 'shadow', 'ripple', 'keyHints'] as const) boolean(p.cursor[key], key)
  if (p.cursor.keyHintStyle !== undefined) oneOf(p.cursor.keyHintStyle, SHORTCUT_STYLES, '快捷键风格')
  if (p.cursor.keyHintLayout !== undefined) {
    if (!p.cursor.keyHintLayout) fail('快捷键位置')
    finite(p.cursor.keyHintLayout.x, 0, 1, '快捷键位置'); finite(p.cursor.keyHintLayout.y, 0, 1, '快捷键位置')
    finite(p.cursor.keyHintLayout.scale, KEY_HINT_SCALE_MIN, KEY_HINT_SCALE_MAX, '快捷键位置')
  }
  if (p.keyHintOverrides !== undefined) {
    if (!p.keyHintOverrides || typeof p.keyHintOverrides !== 'object' || Array.isArray(p.keyHintOverrides) || Object.keys(p.keyHintOverrides).length > 100000) fail('快捷键位置')
    for (const override of Object.values(p.keyHintOverrides)) {
      if (!override) fail('快捷键位置')
      if (override.x !== undefined) finite(override.x, 0, 1, '快捷键位置')
      if (override.y !== undefined) finite(override.y, 0, 1, '快捷键位置')
      if (override.scale !== undefined) finite(override.scale, KEY_HINT_SCALE_MIN, KEY_HINT_SCALE_MAX, '快捷键位置')
      if (override.style !== undefined) oneOf(override.style, SHORTCUT_STYLES, '快捷键风格')
    }
  }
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
  if (p.scene3dClips !== undefined) {
    if (!Array.isArray(p.scene3dClips) || p.scene3dClips.length > 10000) fail('三维片段')
    for (const c of p.scene3dClips) {
      if (!c) fail('三维片段')
      base(c); interval(c); easing(c.easing)
      if (c.preset !== undefined) oneOf(c.preset, SCENE3D_CLIP_PRESETS, '三维片段')
      if (c.orthographic !== undefined) boolean(c.orthographic, '三维片段')
      finite(c.rotateX, -45, 45, '三维角度')
      finite(c.rotateY, -45, 45, '三维角度')
      finite(c.rotateZ, -30, 30, '三维角度')
      finite(c.scale, 0.4, 1.1, '画面缩放')
      if (c.offsetX !== undefined) finite(c.offsetX, -0.8, 0.8, '画面位置')
      if (c.offsetY !== undefined) finite(c.offsetY, -0.8, 0.8, '画面位置')
      finite(c.transitionIn, 0, c.end - c.start, '进入时长')
      finite(c.transitionOut, 0, c.end - c.start, '退出时长')
      if (c.transitionIn + c.transitionOut > c.end - c.start + 1e-8) fail('三维过渡超过片段长度')
    }
  }
  if (p.speedClips !== undefined) {
    if (!Array.isArray(p.speedClips) || p.speedClips.length > 10000) fail('变速片段')
    for (const c of p.speedClips) {
      if (!c) fail('变速片段')
      base(c); interval(c)
      finite(c.speed, 0.25, 16, '倍速')
      if (c.motionBlur !== undefined) boolean(c.motionBlur, '变速片段')
    }
  }
  if (p.cutTransition !== undefined) oneOf(p.cutTransition, CUT_TRANSITIONS, '剪切转场')
  if (p.sfx !== undefined) {
    const sfx = p.sfx
    if (!sfx || typeof sfx !== 'object' || Array.isArray(sfx)) fail('自动音效')
    boolean(sfx.enabled, '自动音效'); boolean(sfx.typing, '自动音效'); boolean(sfx.clicks, '自动音效'); boolean(sfx.whoosh, '自动音效')
    finite(sfx.volume, 0, 1.5, '自动音效')
    if (sfx.whooshVolume !== undefined) finite(sfx.whooshVolume, 0, 1, '自动音效')
  }
  if (p.outroCard !== undefined) {
    const o = p.outroCard
    if (!o || typeof o !== 'object' || Array.isArray(o)) fail('片尾品牌卡')
    boolean(o.enabled, '片尾品牌卡')
    if (o.style !== undefined) oneOf(o.style, OUTRO_CARD_STYLES, '片尾品牌卡')
    finite(o.duration, 1, 12, '片尾品牌卡')
    string(o.badge, '片尾品牌卡', 64)
    string(o.title, '片尾品牌卡', 256)
    string(o.subtitle, '片尾品牌卡', 512)
  }
  const optional = <T>(value: T | undefined, check: (value: T) => void) => { if (value !== undefined) check(value) }
  const colorOrNone = (v: unknown) => { if (v !== '') color(v) }
  const annotation = (c: AnnotationClip) => {
    base(c); interval(c); point(c); string(c.text, '标注文字', 10000); color(c.color); finite(c.fontSize, 8, 256, '标注字号')
    optional(c.kind, v => oneOf(v, LAYER_KINDS, '图层类型')); optional(c.space, v => oneOf(v, ['source', 'screen'], '图层位置'))
    optional(c.rotation, v => finite(v, -3600, 3600, '图层旋转')); optional(c.opacity, v => finite(v, 0, 1, '图层不透明度'))
    optional(c.shape, v => oneOf(v, SHAPE_TYPES, '形状类型'))
    optional(c.width, v => finite(v, -4, 4, '图层大小')); optional(c.height, v => finite(v, -4, 4, '图层大小'))
    optional(c.fill, colorOrNone); optional(c.stroke, colorOrNone); optional(c.fillOpacity, v => finite(v, 0, 1, '图层不透明度'))
    optional(c.strokeWidth, v => finite(v, 0, 200, '描边粗细')); optional(c.radius, v => finite(v, 0, 1000, '圆角'))
    optional(c.zoom, v => finite(v, 1, 3, '镜头倍率')); optional(c.blur, v => finite(v, 0, 80, '背景图片'))
    optional(c.scale, v => finite(v, 0.05, 20, '图层大小')); optional(c.closed, v => boolean(v, '路径'))
    optional(c.asset, v => string(v, '素材', 128)); optional(c.maxWidth, v => finite(v, 0.05, 1, '图层大小'))
    if (c.style !== undefined) {
      const s = c.style
      if (!s || typeof s !== 'object') fail('文字样式')
      optional(s.font, v => oneOf(v, [...TEXT_FONTS], '文字样式')); optional(s.weight, v => finite(v, 100, 900, '文字样式')); optional(s.italic, v => boolean(v, '文字样式'))
      optional(s.strokeColor, color); optional(s.strokeWidth, v => finite(v, 0, 60, '文字样式'))
      optional(s.shadowColor, color); optional(s.shadowBlur, v => finite(v, 0, 100, '文字样式')); optional(s.shadowOffset, v => finite(v, 0, 100, '文字样式'))
      optional(s.background, color); optional(s.backgroundOpacity, v => finite(v, 0, 1, '文字样式'))
      optional(s.backgroundRadius, v => finite(v, 0, 200, '文字样式')); optional(s.backgroundPadding, v => finite(v, 0, 200, '文字样式'))
      optional(s.gradientTo, color)
    }
    if (c.animation !== undefined) {
      if (!c.animation || typeof c.animation !== 'object') fail('图层动画')
      optional(c.animation.in, v => oneOf(v, [...CLIP_ANIMATIONS], '图层动画')); optional(c.animation.out, v => oneOf(v, [...CLIP_ANIMATIONS], '图层动画'))
      optional(c.animation.duration, v => finite(v, 0, 10, '图层动画'))
    }
    if (c.nodes !== undefined) {
      if (!Array.isArray(c.nodes) || c.nodes.length > 2000) fail('路径')
      for (const node of c.nodes) {
        if (!node) fail('路径')
        for (const value of [node.x, node.y]) finite(value, -4, 4, '路径')
        for (const value of [node.inX, node.inY, node.outX, node.outY]) optional(value, v => finite(v, -4, 4, '路径'))
      }
    }
  }
  for (const c of p.annotations) annotation(c)
  if (p.assets !== undefined) {
    if (!Array.isArray(p.assets) || p.assets.length > 2000) fail('素材')
    for (const asset of p.assets) {
      if (!asset) fail('素材')
      string(asset.id, '素材', 128); string(asset.name, '素材', 512); string(asset.path, '素材', 4 * 1024 * 1024); oneOf(asset.kind, ['image'], '素材')
      finite(asset.width, 1, 32768, '素材'); finite(asset.height, 1, 32768, '素材')
    }
  }
  if (p.music !== undefined) {
    const music = p.music
    if (!music || typeof music.loop !== 'boolean') fail('背景音乐')
    if (music.library !== undefined) string(music.library, '背景音乐', 64)
    string(music.path, '背景音乐', 32768); string(music.name, '背景音乐', 512)
    finite(music.duration, 0.05, 86400, '背景音乐'); finite(music.volume, 0, 2, '背景音乐'); finite(music.offset, 0, 86400, '背景音乐')
    finite(music.fadeIn, 0, 60, '背景音乐'); finite(music.fadeOut, 0, 60, '背景音乐')
  }
  if (p.sounds !== undefined) {
    if (!Array.isArray(p.sounds) || p.sounds.length > MAX_SOUND_CLIPS) fail('声音片段')
    const ids = new Set<string>()
    for (const sound of p.sounds) {
      if (!sound) fail('声音片段')
      string(sound.id, '声音片段', 128); string(sound.path, '声音片段', 32768); string(sound.name, '声音片段', 512)
      for (const value of [sound.duration, sound.start, sound.offset, sound.length]) finite(value, 0, 86400, '声音片段')
      finite(sound.volume, 0, 2, '声音片段'); finite(sound.fadeIn, 0, 86400, '声音片段'); finite(sound.fadeOut, 0, 86400, '声音片段')
      optional(sound.muted, v => boolean(v, '声音片段'))
      if (ids.has(sound.id)) fail('声音片段')
      ids.add(sound.id)
    }
  }
  if (p.overlayTracks !== undefined) {
    if (!Array.isArray(p.overlayTracks) || p.overlayTracks.length > MAX_OVERLAY_TRACKS) fail('图层轨道')
    const ids = new Set<string>()
    for (const track of p.overlayTracks) {
      if (!track) fail('图层轨道')
      string(track.id, '图层轨道', 128); string(track.name, '图层轨道名称', 64); boolean(track.visible, '图层轨道'); boolean(track.locked, '图层轨道'); optional(track.subtitle, v => boolean(v, '图层轨道'))
      if (ids.has(track.id)) fail('图层轨道')
      ids.add(track.id)
      if (!Array.isArray(track.clips) || track.clips.length > 100000) fail('图层轨道')
      for (const c of track.clips) annotation(c)
    }
  }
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
