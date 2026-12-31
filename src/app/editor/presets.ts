// 媒体栏里的预设：花字、形状、标注。点一下就按预设在播放头处添加一个图层片段。
import { ref } from 'vue'
import type { AnnotationClip } from '@/shared/editor/model'

/** 预设只描述“和默认片段不一样的地方”；位置、时间由编辑器在添加时决定。 */
export interface LayerPreset {
  id: string; nameKey: string; group: 'title' | 'social' | 'shape' | 'mark' | 'custom'; clip: Partial<AnnotationClip>
  /** 自己保存的预设用这个名字（内置预设的名字在语言文件里，用 nameKey 找） */
  name?: string
}

/** 花字：教程风格（标题条、步骤、字幕）和短视频风格（大字、描边、弹出）。 */
export const TEXT_PRESETS: LayerPreset[] = [
  { id: 'title-bar', nameKey: 'media.textTitleBar', group: 'title', clip: { fontSize: 64, space: 'screen', y: 0.14, style: { weight: 700, background: '#111827', backgroundOpacity: 0.86, backgroundRadius: 14, backgroundPadding: 22 }, animation: { in: 'slide', out: 'fade', duration: 0.35 } } },
  { id: 'step', nameKey: 'media.textStep', group: 'title', clip: { fontSize: 44, space: 'screen', x: 0.2, y: 0.14, color: '#1a1205', style: { weight: 700, background: '#f29a38', backgroundRadius: 40, backgroundPadding: 18 }, animation: { in: 'pop', out: 'fade', duration: 0.3 } } },
  { id: 'subtitle', nameKey: 'media.textSubtitle', group: 'title', clip: { fontSize: 40, space: 'screen', y: 0.88, style: { weight: 600, background: '#000000', backgroundOpacity: 0.6, backgroundRadius: 8, backgroundPadding: 12 }, animation: { in: 'fade', out: 'fade', duration: 0.2 } } },
  { id: 'note', nameKey: 'media.textNote', group: 'title', clip: { fontSize: 34, color: '#1f2733', style: { weight: 600, background: '#fff3bf', backgroundRadius: 10, backgroundPadding: 14 }, animation: { in: 'fade', out: 'fade', duration: 0.25 } } },
  { id: 'typing', nameKey: 'media.textTyping', group: 'title', clip: { fontSize: 46, space: 'screen', y: 0.5, style: { font: 'mono', weight: 600, shadowColor: '#000000', shadowBlur: 10 }, animation: { in: 'typewriter', out: 'fade', duration: 0.8 } } },
  { id: 'outline', nameKey: 'media.textOutline', group: 'social', clip: { fontSize: 84, space: 'screen', style: { font: 'rounded', weight: 800, strokeColor: '#111111', strokeWidth: 7, shadowColor: '#000000', shadowBlur: 0, shadowOffset: 6 }, animation: { in: 'pop', out: 'pop', duration: 0.3 } } },
  { id: 'sunset', nameKey: 'media.textSunset', group: 'social', clip: { fontSize: 88, space: 'screen', color: '#ffe259', style: { font: 'rounded', weight: 800, gradientTo: '#ff5e62', strokeColor: '#3b0a0a', strokeWidth: 6 }, animation: { in: 'pop', out: 'fade', duration: 0.35 } } },
  { id: 'neon', nameKey: 'media.textNeon', group: 'social', clip: { fontSize: 76, space: 'screen', color: '#d8fff7', style: { weight: 700, shadowColor: '#35f0d0', shadowBlur: 26 }, animation: { in: 'fade', out: 'fade', duration: 0.4 } } },
  { id: 'sticker', nameKey: 'media.textSticker', group: 'social', clip: { fontSize: 66, space: 'screen', color: '#ffffff', rotation: -6, style: { font: 'rounded', weight: 800, background: '#ff3b6b', backgroundRadius: 18, backgroundPadding: 20, strokeColor: '#ffffff', strokeWidth: 0 }, animation: { in: 'pop', out: 'pop', duration: 0.3 } } },
  { id: 'serif', nameKey: 'media.textSerif', group: 'social', clip: { fontSize: 72, space: 'screen', color: '#fff8e7', style: { font: 'serif', weight: 700, italic: true, shadowColor: '#000000', shadowBlur: 14, shadowOffset: 3 }, animation: { in: 'slide', out: 'fade', duration: 0.45 } } },
]

export const SHAPE_PRESETS: LayerPreset[] = [
  { id: 'rect', nameKey: 'media.shapeRect', group: 'shape', clip: { kind: 'shape', shape: 'rect', width: 0.22, height: 0.16, color: '#f29a38', fill: '', stroke: '#f29a38', strokeWidth: 5, radius: 8 } },
  { id: 'rect-fill', nameKey: 'media.shapeRectFill', group: 'shape', clip: { kind: 'shape', shape: 'rect', width: 0.22, height: 0.16, color: '#5f93ff', fill: '#5f93ff', stroke: '', radius: 12 } },
  { id: 'ellipse', nameKey: 'media.shapeEllipse', group: 'shape', clip: { kind: 'shape', shape: 'ellipse', width: 0.18, height: 0.2, color: '#ff5d5d', fill: '', stroke: '#ff5d5d', strokeWidth: 5 } },
  { id: 'line', nameKey: 'media.shapeLine', group: 'shape', clip: { kind: 'shape', shape: 'line', width: 0.2, height: 0, color: '#ffffff', stroke: '#ffffff', strokeWidth: 6 } },
  { id: 'arrow', nameKey: 'media.shapeArrow', group: 'shape', clip: { kind: 'shape', shape: 'arrow', width: 0.18, height: 0.12, color: '#ff5d5d', stroke: '#ff5d5d', strokeWidth: 8 } },
  { id: 'arrow-up', nameKey: 'media.shapeArrowUp', group: 'shape', clip: { kind: 'shape', shape: 'arrow', width: 0.14, height: -0.14, color: '#f29a38', stroke: '#f29a38', strokeWidth: 8 } },
]

export const MARK_PRESETS: LayerPreset[] = [
  { id: 'card', nameKey: 'media.markCard', group: 'mark', clip: { kind: 'shape', shape: 'card', space: 'source', width: 0.56, height: 0.16, radius: 26, zoom: 1.28, blur: 18, fill: '#e2e8f0', fillOpacity: 0.14, animation: { in: 'fade', out: 'fade', duration: 0.28 } } },
  { id: 'highlight', nameKey: 'media.markHighlight', group: 'mark', clip: { kind: 'shape', shape: 'highlight', width: 0.2, height: 0.1, color: '#ffd43b', strokeWidth: 5, radius: 14, animation: { in: 'fade', out: 'fade', duration: 0.2 } } },
  { id: 'spotlight', nameKey: 'media.markSpotlight', group: 'mark', clip: { kind: 'shape', shape: 'spotlight', width: 0.3, height: 0.24, color: '#000000', fill: '#000000', fillOpacity: 0.62, radius: 12, animation: { in: 'fade', out: 'fade', duration: 0.3 } } },
  { id: 'spotlight-round', nameKey: 'media.markSpotlightRound', group: 'mark', clip: { kind: 'shape', shape: 'spotlight', width: 0.22, height: 0.39, color: '#000000', fill: '#000000', fillOpacity: 0.62, radius: 100, animation: { in: 'fade', out: 'fade', duration: 0.3 } } },
  { id: 'blur', nameKey: 'media.markBlur', group: 'mark', clip: { kind: 'shape', shape: 'blur', width: 0.2, height: 0.08, strokeWidth: 16 } },
  { id: 'mosaic', nameKey: 'media.markMosaic', group: 'mark', clip: { kind: 'shape', shape: 'mosaic', width: 0.2, height: 0.08, strokeWidth: 16 } },
  { id: 'badge', nameKey: 'media.markBadge', group: 'mark', clip: { kind: 'shape', shape: 'badge', width: 0.05, height: 0.09, color: '#ffffff', fill: '#f29a38', text: '1', animation: { in: 'pop', out: 'fade', duration: 0.25 } } },
]

// ---------- 自己保存的预设 ----------
// 存在本机（浏览器存储），所有工程共用。
const CUSTOM_KEY = 'shibacast.layerPresets'
const CUSTOM_LIMIT = 60
function readCustomPresets(): LayerPreset[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]')
    if (!Array.isArray(list)) return []
    return list.filter(item => item && typeof item.id === 'string' && item.clip && typeof item.clip === 'object')
      .map(item => ({ id: item.id, nameKey: '', name: String(item.name ?? ''), group: 'custom' as const, clip: item.clip }))
  } catch { return [] }
}
export const customPresets = ref<LayerPreset[]>(readCustomPresets())
function persistCustomPresets() {
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(customPresets.value.map(({ id, name, clip }) => ({ id, name, clip })))) } catch { /* 存不进去时只在这次运行里有效 */ }
}
/** 预设放在媒体栏的哪一页：文字、形状（含钢笔路径）、标注。 */
export function presetTab(preset: LayerPreset): 'text' | 'shape' | 'mark' {
  const kind = preset.clip.kind ?? 'text'
  if (kind === 'text') return 'text'
  return kind === 'shape' && ['card', 'highlight', 'spotlight', 'blur', 'mosaic', 'badge'].includes(preset.clip.shape ?? '') ? 'mark' : 'shape'
}
/** 把一个片段的样子存成预设。图片依赖工程里的素材，不能存；返回 null。 */
export function saveCustomPreset(name: string, source: AnnotationClip): LayerPreset | null {
  if ((source.kind ?? 'text') === 'image') return null
  const clip: Partial<AnnotationClip> = JSON.parse(JSON.stringify(source))
  for (const key of ['id', 'start', 'end', 'origin', 'enabled', 'asset'] as const) delete clip[key]
  // 跟着录屏内容走的片段，位置只对当时那段画面有意义：不存，添加时放在画面中间
  if (clip.space !== 'screen') { delete clip.x; delete clip.y }
  const preset: LayerPreset = { id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, nameKey: '', name, group: 'custom', clip }
  customPresets.value = [preset, ...customPresets.value].slice(0, CUSTOM_LIMIT)
  persistCustomPresets()
  return preset
}
export function removeCustomPreset(id: string) {
  customPresets.value = customPresets.value.filter(preset => preset.id !== id)
  persistCustomPresets()
}
