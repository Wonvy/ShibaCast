export interface Preset {
  preset_id: string
  name: string
  app_name?: string // 绑定程序的显示名称
  app_icon?: string // 应用图标，支持base64或svg代码（data:image/svg+xml;base64,xxx 或 data:image/svg+xml,<svg>...</svg>）
  exe_path?: string // 绑定的可执行文件路径
  platform?: string
  mappings: PresetMapping[]
  enabled?: boolean
}

export interface PresetMapping {
  keys: string
  label: string
  description?: string  // 具体描述
  action_id?: string
  tags?: string[]
  click_count?: number  // 点击次数，用于统计和排序
}

export interface TimelineEvent {
  type: 'keyDown' | 'keyUp' | 'chord'
  t: number
  keys: string[]
  app_id?: string
  label?: string
}

export interface OverlayLayout {
  x: number
  y: number
  width: number
  height: number
  camera_enabled: boolean
  camera_shape: CameraShape
  camera_crop?: CropRect
  camera_mirror: boolean
}

export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

export type CameraShape = 
  | { type: 'rectangle' }
  | { type: 'roundedRectangle'; radius: number }
  | { type: 'circle' }

export interface AppSettings {
  window_position?: [number, number]
  theme: string
  animation_duration_ms: number
  default_preset_id?: string
  output_path: string
  subtitle_duration_ms: number
}

export interface ActiveAppInfo {
  app_id: string
  app_name: string
}

export type KeyDisplayStyle =
  | 'default'
  | 'minimal'
  | '3d'
  | 'keycap-pbt'
  | 'apple'
  | 'glass'
  | 'cyber-neon'
  | 'aurora'
  | 'terminal'
  | 'editorial'
  | 'spotlight'
  | 'outline'
  | 'mech'
  | 'rgb'
  | 'crystal'
  | 'candy'
  | 'metal'
  | 'pixel'
  | 'keyboard-win'
  | 'keyboard-mac'
  | 'keyboard-mech'
  | 'keyboard-retro'
  | 'keyboard-rgb'
  | 'custom'
  | string

export interface CustomStyle {
  id: string
  name: string
  html: string
  css: string
  createdAt: number
  updatedAt: number
}

export interface KeyDisplaySettings {
  style: KeyDisplayStyle
  overlayLocked: boolean
  // 视觉参数
  displayDuration: number  // 按键显示时长（毫秒），默认 2500ms
  maxDisplayCount: number  // 最大同时显示按键数量，默认 4
  fadeOutDuration: number  // 淡出动画时长（毫秒），默认 300ms
  fontSize: number  // 字体大小（px），默认 16px
  opacity: number  // 透明度（0-1），默认 0.95
  // 自定义样式接口
  customHtml?: string
  customCss?: string
  customStyleId?: string  // 当前使用的自定义风格 ID
  showScreencastKeys?: boolean  // 显示 Screencast Keys（鼠标操作提示），默认 true
}

