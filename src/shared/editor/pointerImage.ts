// 鼠标指针的清晰放大。录到的指针通常只有 32×32 像素，直接放大会糊成一团。
// 系统指针优先换成指针文件里的高清图（由调用方提供）；没有高清图的，按轮廓重新描边放大。
import type { CursorSnapshot } from './model'

export interface PixelImage { data: Uint8ClampedArray; width: number; height: number }

const SCALE = 8
const clamp01 = (n: number) => n < 0 ? 0 : n > 1 ? 1 : n
const edge = (value: number, half: number) => { const t = clamp01((value - 0.5 + half) / (half * 2)); return t * t * (3 - 2 * t) }
/** 三次 B 样条和插值曲线之间的折中：斜边圆顺，又不把细线抹没 */
const kernel = (x: number) => {
  const a = Math.abs(x), B = 0.35, C = 0.33
  if (a < 1) return ((12 - 9 * B - 6 * C) * a ** 3 + (-18 + 12 * B + 6 * C) * a ** 2 + (6 - 2 * B)) / 6
  if (a < 2) return ((-B - 6 * C) * a ** 3 + (6 * B + 30 * C) * a ** 2 + (-12 * B - 48 * C) * a + (8 * B + 24 * C)) / 6
  return 0
}

/** 把小图放大 8 倍，边缘重新收紧成清楚的线条。黑白指针连内部的黑白交界一起收紧；彩色指针只收紧外轮廓。 */
export function enlargePointer(source: PixelImage): PixelImage {
  const { data, width, height } = source
  // 外圈留一像素透明边，贴着图片边缘的轮廓也能收紧；输出仍然和原图对齐
  const read = (x: number, y: number, c: number) => x < 0 || y < 0 || x >= width || y >= height ? 0 : c === 3 ? data[(y * width + x) * 4 + 3] / 255 : data[(y * width + x) * 4 + c] / 255 * (data[(y * width + x) * 4 + 3] / 255)
  let grey = true
  for (let i = 0; i < data.length && grey; i += 4) if (data[i + 3] > 24 && Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 28) grey = false
  const outW = width * SCALE, outH = height * SCALE, out = new Uint8ClampedArray(outW * outH * 4)
  const weights = Array.from({ length: SCALE }, (_, i) => { const f = (i + 0.5) / SCALE - 0.5, base = Math.floor(f); return { base, w: [-1, 0, 1, 2].map(k => kernel(k + base - f)) } })
  // 先横向再纵向，颜色按透明度加权，边缘不会渗进杂色
  const rows = new Float32Array(outW * (height + 4) * 4)
  for (let y = -2; y < height + 2; y++) for (let x = 0; x < width; x++) for (let i = 0; i < SCALE; i++) {
    const { base, w } = weights[i], at = ((y + 2) * outW + x * SCALE + i) * 4
    for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) rows[at + c] += read(x + base + k - 1, y, c) * w[k]
  }
  const pixel = [0, 0, 0, 0]
  for (let y = 0; y < height; y++) for (let j = 0; j < SCALE; j++) for (let x = 0; x < outW; x++) {
    const { base, w } = weights[j], at = ((y * SCALE + j) * outW + x) * 4
    pixel.fill(0)
    for (let k = 0; k < 4; k++) { const from = ((y + base + k - 1 + 2) * outW + x) * 4; for (let c = 0; c < 4; c++) pixel[c] += rows[from + c] * w[k] }
    const alpha = clamp01(pixel[3])
    if (alpha <= 0.02) continue
    for (let c = 0; c < 3; c++) { const value = clamp01(pixel[c] / alpha); out[at + c] = (grey ? edge(value, 0.16) : value) * 255 }
    out[at + 3] = edge(alpha, 0.16) * 255
  }
  return { data: out, width: outW, height: outH }
}

/** 两张指针图是不是同一个图案：把高清图缩到录下的尺寸，逐格比较。用户录完后换了指针方案时就不能替换。 */
export function samePointer(recorded: PixelImage, sharp: PixelImage): boolean {
  if (recorded.width * sharp.height !== recorded.height * sharp.width) return false
  const k = sharp.width / recorded.width
  let difference = 0, ink = 0
  for (let y = 0; y < recorded.height; y++) for (let x = 0; x < recorded.width; x++) {
    const sum = [0, 0, 0, 0]
    let count = 0
    for (let v = Math.floor(y * k); v < Math.max(Math.floor(y * k) + 1, (y + 1) * k); v++) for (let u = Math.floor(x * k); u < Math.max(Math.floor(x * k) + 1, (x + 1) * k); u++) {
      const at = (Math.min(sharp.height - 1, v) * sharp.width + Math.min(sharp.width - 1, u)) * 4, alpha = sharp.data[at + 3] / 255
      for (let c = 0; c < 3; c++) sum[c] += sharp.data[at + c] * alpha
      sum[3] += sharp.data[at + 3]; count++
    }
    const at = (y * recorded.width + x) * 4, alpha = recorded.data[at + 3]
    difference += Math.abs(alpha - sum[3] / count)
    // 取差得最多的那个颜色通道：形状一样、只是换了颜色的指针也要认出来
    difference += Math.max(...[0, 1, 2].map(c => Math.abs(recorded.data[at + c] * alpha / 255 - sum[c] / count)))
    ink += Math.max(alpha, sum[3] / count)
  }
  // 实测：同一个指针的大小两版在 0.5 以内，不同的指针都在 1 以上
  return ink > 0 && difference / ink < 0.6
}

const loadPng = (data: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image()
  image.onload = () => resolve(image); image.onerror = reject
  image.src = `data:image/png;base64,${data}`
})
function pixelsOf(image: HTMLImageElement): PixelImage {
  const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0)
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

/** 向系统要某种指针的高清图；没有就返回 null。 */
export type SharpPointerSource = (state: string) => Promise<Pick<CursorSnapshot, 'image_data'> | null>

/** 为一张录下来的指针图准备用来画的版本。读不出图片时会失败；高清化出问题时退回原图。 */
export async function preparePointer(data: string, state: string | undefined, sharpSource?: SharpPointerSource): Promise<CanvasImageSource> {
  const image = await loadPng(data)
  // 新录的视频已经存了高清图；特别大的指针也不需要处理
  if (image.naturalWidth > 64 || image.naturalHeight > 64) return image
  try {
    const recorded = pixelsOf(image)
    const sharp = state && sharpSource ? await sharpSource(state).catch(() => null) : null
    if (sharp) {
      const large = await loadPng(sharp.image_data).catch(() => null)
      if (large && samePointer(recorded, pixelsOf(large))) return large
    }
    const enlarged = enlargePointer(recorded), canvas = document.createElement('canvas')
    canvas.width = enlarged.width; canvas.height = enlarged.height
    canvas.getContext('2d')!.putImageData(new ImageData(enlarged.data as Uint8ClampedArray<ArrayBuffer>, enlarged.width, enlarged.height), 0, 0)
    return canvas
  } catch { return image }
}
