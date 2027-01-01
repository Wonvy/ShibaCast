// 内置的舞台背景：手机壁纸风格的柔和渐变、层叠波浪和丝绸光带。
// 全部按公式逐像素画出来，没有图片文件，也就没有图片版权的问题；任何尺寸都清晰，预览和导出画的是同一张。

type Rgb = [number, number, number]
/** 弥散渐变：几团颜色互相融合。每团是 [横, 纵, 范围, 颜色] */
interface MeshLook { kind: 'mesh'; blobs: Array<[number, number, number, string]>; warp: number; phase: number }
/** 层叠波浪：从后往前一层层盖上来，每层是 [上沿颜色, 下沿颜色] */
interface WavesLook { kind: 'waves'; sky: [string, string]; layers: Array<[string, string]>; seed: number }
/** 丝绸：光沿着褶皱流动，颜色依次过渡 */
interface SilkLook { kind: 'silk'; ramp: string[]; folds: number; angle: number; shine: number }
type WallpaperLook = MeshLook | WavesLook | SilkLook

export interface WallpaperInfo { id: string; group: 'gradient' | 'waves' | 'silk'; light: boolean; look: WallpaperLook }

const mesh = (id: string, light: boolean, phase: number, blobs: MeshLook['blobs'], warp = 0.1): WallpaperInfo => ({ id, group: 'gradient', light, look: { kind: 'mesh', blobs, warp, phase } })
const waves = (id: string, light: boolean, seed: number, sky: [string, string], layers: Array<[string, string]>): WallpaperInfo => ({ id, group: 'waves', light, look: { kind: 'waves', seed, sky, layers } })
const silk = (id: string, light: boolean, ramp: string[], folds: number, angle: number, shine: number): WallpaperInfo => ({ id, group: 'silk', light, look: { kind: 'silk', ramp, folds, angle, shine } })

export const WALLPAPERS: WallpaperInfo[] = [
  mesh('dawn', true, 0.4, [[0.05, 0.05, 0.5, '#ffd1a8'], [0.95, 0.1, 0.55, '#ff9eb5'], [0.5, 0.5, 0.35, '#ffb7a0'], [0.1, 0.95, 0.5, '#c9b2ff'], [0.95, 0.95, 0.55, '#8fb7ff']]),
  mesh('lagoon', false, 2.2, [[0.05, 0.1, 0.5, '#21d4c3'], [0.9, 0.05, 0.5, '#2f80ff'], [0.55, 0.55, 0.35, '#3fb6ff'], [0.05, 0.95, 0.5, '#0b4fd6'], [0.95, 0.95, 0.5, '#5b3df5']]),
  mesh('sorbet', false, 3.6, [[0.1, 0.05, 0.5, '#ff6a88'], [0.9, 0.1, 0.5, '#ff9a5a'], [0.45, 0.55, 0.3, '#ff5fa2'], [0.05, 0.95, 0.5, '#8a4dff'], [0.95, 0.9, 0.5, '#ffb347']]),
  mesh('iris', false, 5.1, [[0.08, 0.1, 0.5, '#5a5cff'], [0.92, 0.08, 0.5, '#c44dff'], [0.5, 0.5, 0.32, '#8b5bff'], [0.1, 0.95, 0.5, '#18b7ff'], [0.95, 0.95, 0.5, '#ff5fb0']]),
  mesh('mint', true, 1.3, [[0.05, 0.05, 0.5, '#d8ffe9'], [0.95, 0.1, 0.5, '#a6f0e0'], [0.5, 0.5, 0.35, '#c7f5d2'], [0.05, 0.95, 0.5, '#9fd8ff'], [0.95, 0.95, 0.5, '#e7f7b8']]),
  mesh('dusk', false, 4.3, [[0.1, 0.0, 0.5, '#1b2a6b'], [0.9, 0.05, 0.5, '#3b2f8f'], [0.5, 0.55, 0.35, '#8a3f9e'], [0.1, 1.0, 0.45, '#ff8a5c'], [0.9, 0.95, 0.5, '#e2557f']]),
  mesh('nebula', false, 2.9, [[0.05, 0.1, 0.5, '#0b1030'], [0.75, 0.15, 0.35, '#5b2bd9'], [0.35, 0.6, 0.3, '#1f6bff'], [0.05, 0.95, 0.5, '#0a0d24'], [0.95, 0.9, 0.45, '#c2389a']], 0.16),
  mesh('pearl', true, 5.8, [[0.05, 0.1, 0.5, '#f7f4ff'], [0.9, 0.05, 0.5, '#e3ecff'], [0.5, 0.55, 0.35, '#fdeef4'], [0.1, 0.95, 0.5, '#dff3f5'], [0.95, 0.95, 0.5, '#e9e2ff']]),
  waves('tide', false, 1.3, ['#8fd3ff', '#3f8cff'], [['#5fb4ff', '#2a6df0'], ['#3c8dff', '#1b4fd0'], ['#2a68ea', '#123a9f'], ['#1b47b8', '#0b2467']]),
  waves('dunes', true, 4.1, ['#ffe6c4', '#ffc79a'], [['#ffcf9c', '#f6a56b'], ['#f9b27a', '#e98852'], ['#ec9160', '#cf6a43'], ['#d1704a', '#a34a35']]),
  waves('blossom', false, 7.7, ['#ffd3e6', '#ff9fc6'], [['#ffa6cd', '#f571ac'], ['#f77fba', '#d95aa8'], ['#d865b8', '#a544a8'], ['#9f4bb5', '#5f2d8c']]),
  waves('evergreen', false, 2.6, ['#c9f2d8', '#7fd6b0'], [['#83dcb4', '#3fae8b'], ['#4fbb96', '#248a72'], ['#2c957d', '#136457'], ['#176b5f', '#083c3a']]),
  waves('midnight-sea', false, 5.4, ['#2b3a78', '#141a42'], [['#33489a', '#1e2c6b'], ['#27397f', '#161f52'], ['#1a2760', '#0e143a'], ['#111a45', '#070a20']]),
  silk('aurora-silk', false, ['#071a2e', '#0d5c63', '#31e0a1', '#3d7bff', '#2a1454'], 2.1, 0.55, 0.35),
  silk('ember-silk', false, ['#1a0710', '#7a1237', '#ff5b3a', '#ffb24d', '#5a0f3c'], 1.9, -0.5, 0.35),
  silk('violet-silk', false, ['#120a33', '#4322a8', '#a35bff', '#ff8ad8', '#2a1266'], 2.2, 0.8, 0.4),
  silk('snow-silk', true, ['#dfe6f2', '#ffffff', '#cfd9ea', '#f6f8fc', '#dde3f0'], 1.8, 0.45, 0.25),
  silk('graphite-silk', false, ['#0c0d11', '#2a2d36', '#565c6b', '#23262f', '#0f1014'], 2.0, 0.6, 0.3),
]
export const WALLPAPER_IDS = WALLPAPERS.map(item => item.id)
const byId = new Map(WALLPAPERS.map(item => [item.id, item]))
export const wallpaperInfo = (id: string | undefined): WallpaperInfo => byId.get(id ?? '') ?? WALLPAPERS[0]

const clamp01 = (n: number) => n < 0 ? 0 : n > 1 ? 1 : n
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t) }
// 颜色在接近线性光的空间里混合，鲜艳的颜色交界处才不会发灰
const parse = (hex: string): Rgb => { const n = parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => (v / 255) ** 2.2) as Rgb }
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** 线性光换回屏幕颜色的对照表，比逐个像素开方快得多 */
const ENCODE = Float32Array.from({ length: 4096 }, (_, i) => (i / 4095) ** (1 / 2.2) * 255)

type Shader = (u: number, v: number, column: number) => Rgb

function meshShader(look: MeshLook, aspect: number): Shader {
  const blobs = look.blobs.map(([x, y, size, color]) => ({ x: x * aspect, y, inv: 1 / (size * size), color: parse(color) }))
  const { warp, phase } = look
  return (u, v) => {
    const x = u * aspect + warp * Math.sin(v * 3.6 + phase) + warp * 0.6 * Math.sin(u * 4.4 + v * 2.3 + phase * 1.7)
    const y = v + warp * Math.sin(u * 3.9 + phase * 2.3) + warp * 0.6 * Math.cos(v * 3.8 - u * 2.1 + phase)
    let r = 0, g = 0, b = 0, total = 0
    for (const blob of blobs) {
      const dx = x - blob.x, dy = y - blob.y, weight = Math.exp(-(dx * dx + dy * dy) * blob.inv * 1.15) + 1e-4
      r += blob.color[0] * weight; g += blob.color[1] * weight; b += blob.color[2] * weight; total += weight
    }
    return [r / total, g / total, b / total]
  }
}

function wavesShader(look: WavesLook, aspect: number, pixel: number, width: number): Shader {
  const sky = look.sky.map(parse) as [Rgb, Rgb], layers = look.layers.map(pair => pair.map(parse) as [Rgb, Rgb])
  const ridge = (i: number, x: number) => {
    const phase = look.seed * (i + 1) * 1.7
    return 0.3 + i * 0.165 + 0.085 * Math.sin(x * 2.1 + phase) + 0.035 * Math.sin(x * 4.3 - phase * 1.3) + (i % 2 ? 1 : -1) * 0.05 * (x - aspect / 2)
  }
  // 每一列的波浪高度只和横向位置有关，先算好，不用每个像素重算
  const ridges = layers.map((_, i) => Float64Array.from({ length: width }, (_, column) => ridge(i, (column + 0.5) / width * aspect)))
  return (u, v, column) => {
    const x = u * aspect
    // 被前面的波浪完全盖住的层不用算
    let first = layers.length - 1
    while (first >= 0 && v - ridges[first][column] < pixel * 1.6) first--
    // 天空右上方有一团柔光
    const sun = Math.exp(-((x - aspect * 0.72) ** 2 + (v - 0.12) ** 2) * 5)
    let color = first >= 0 ? sky[1] : mix(mix(sky[0], sky[1], smooth(0, 0.75, v)), [1, 1, 1], sun * 0.35)
    for (let i = Math.max(0, first); i < layers.length; i++) {
      const below = v - ridges[i][column]
      // 前一层在后一层上投下的影子
      if (below < 0) { color = mix(color, layers[i][1], 0.38 * Math.exp(below * 16)); continue }
      const shade = mix(layers[i][0], layers[i][1], smooth(0, 0.34, below))
      const lit = mix(shade, [1, 1, 1], 0.22 * Math.exp(-below * 60))
      color = mix(color, lit, smooth(0, pixel * 1.6, below))
    }
    return color
  }
}

function silkShader(look: SilkLook, aspect: number, light: boolean): Shader {
  const ramp = look.ramp.map(parse), cos = Math.cos(look.angle), sin = Math.sin(look.angle)
  const field = (x: number, y: number) => {
    const a = x * cos + y * sin, b = -x * sin + y * cos
    return b + 0.2 * Math.sin(a * 2.3 + b * 1.4) + 0.09 * Math.sin(a * 4.1 - b * 3.2 + 1.3) + 0.04 * Math.sin(a * 7.3 + b * 2.2)
  }
  return (u, v) => {
    const x = (u - 0.5) * aspect, y = v - 0.5, height = field(x, y)
    const along = clamp01(height * 0.62 + 0.5) * (ramp.length - 1), index = Math.min(ramp.length - 2, Math.floor(along))
    const t = along - index
    const base = mix(ramp[index], ramp[index + 1], t * t * (3 - 2 * t))
    // 褶皱：受光面亮、背光面暗，棱上有一道柔和的高光
    const fold = Math.sin(height * Math.PI * 2 * look.folds), lightness = light ? 0.9 + 0.1 * fold : 0.72 + 0.28 * fold
    const glow = look.shine * Math.max(0, fold) ** 7
    return [base[0] * lightness + glow * (0.35 + base[0]), base[1] * lightness + glow * (0.35 + base[1]), base[2] * lightness + glow * (0.35 + base[2])]
  }
}

/** 画出一张背景的全部像素（RGBA）。 */
export function renderWallpaperPixels(id: string, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const { look, light } = wallpaperInfo(id), aspect = width / height
  const shader = look.kind === 'mesh' ? meshShader(look, aspect) : look.kind === 'waves' ? wavesShader(look, aspect, 1 / height, width) : silkShader(look, aspect, light)
  const out = new Uint8ClampedArray(width * height * 4)
  // 大片渐变压成 8 位颜色会出现一圈圈色带，加一点点固定的噪点打散
  let noise = 0x2545f491
  for (let y = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, at += 4) {
    const color = shader((x + 0.5) / width, (y + 0.5) / height, x)
    noise ^= noise << 13; noise ^= noise >>> 17; noise ^= noise << 5
    const dither = ((noise >>> 0) / 0xffffffff - 0.5) * 1.6
    for (let c = 0; c < 3; c++) out[at + c] = ENCODE[clamp01(color[c]) * 4095 | 0] + dither
    out[at + 3] = 255
  }
  return out
}

// 逐像素计算较慢，画过的尺寸留着；每帧都要用，不能每次重画
const cache = new Map<string, HTMLCanvasElement>()
const CACHE_SIZE = 4
/** 算到这么大就够了，再大直接放大：弥散渐变全是大色块，波浪有清楚的边 */
const MAX_EDGE = { mesh: 720, silk: 1100, waves: 1920 }

/** 取一张画好的背景。没有网页画布的环境（单元测试）返回 null。 */
export function wallpaperCanvas(id: string, width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const scale = Math.min(1, MAX_EDGE[wallpaperInfo(id).look.kind] / Math.max(width, height)), w = Math.max(2, Math.round(width * scale)), h = Math.max(2, Math.round(height * scale))
  const key = `${wallpaperInfo(id).id}|${w}|${h}`
  let canvas = cache.get(key)
  if (canvas) { cache.delete(key); cache.set(key, canvas); return canvas }
  canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.putImageData(new ImageData(renderWallpaperPixels(id, w, h), w, h), 0, 0)
  cache.set(key, canvas)
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
  return canvas
}

/** 在选择面板的小格子里画出背景的样子。 */
export function drawWallpaperSwatch(element: unknown, id: string): void {
  if (!(element instanceof HTMLCanvasElement) || element.dataset.wallpaper === id) return
  element.dataset.wallpaper = id; element.width = 96; element.height = 60
  element.getContext('2d')?.putImageData(new ImageData(renderWallpaperPixels(id, 96, 60), 96, 60), 0, 0)
}
