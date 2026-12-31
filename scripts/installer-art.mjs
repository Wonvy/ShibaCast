// 纯 Node.js（零第三方依赖）生成 ShibaCast 统一风格 Windows NSIS / WiX MSI 24 位 RGB BMP 安装界面配图：
// - nsis-hero-150.bmp (969x270)：由 2x 高清横幅 nsis-hero-2x.png 超采样生成，用作 GDI+ 动图播放器的静态高分屏兜底图
// - nsis-header.bmp (150x57) / nsis-sidebar.bmp (164x314)：呼应小柴录屏暮光紫主视觉，供卸载向导与兼容页使用
// - msi-banner.bmp (493x58) / msi-dialog.bmp (493x312)：统一 WiX MSI 安装包视觉风格

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const ROOT = path.resolve(import.meta.dirname, '..')
const ICON_SRC = path.join(ROOT, 'src-tauri', 'icons', '128x128@2x.png')
const OUT_DIR = path.join(ROOT, 'src-tauri', 'installer')
const HERO_2X_SRC = path.join(OUT_DIR, 'nsis-hero-2x.png')

// 呼应 ShibaCast 官方横幅（小柴录屏暮光紫渐变 #8B68FF -> #5E3BEE）
const TOP = [0x8b, 0x68, 0xff]
const BOTTOM = [0x5e, 0x3b, 0xee]
const WHITE = [255, 255, 255]

function decodePngRgba(buf) {
  let pos = 8
  let width = 0
  let height = 0
  let colorType = 6
  const idatParts = []
  let palette = null
  let trns = null

  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    pos += 12 + len
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      colorType = data[9]
    } else if (type === 'PLTE') {
      palette = data
    } else if (type === 'tRNS') {
      trns = data
    } else if (type === 'IDAT') {
      idatParts.push(data)
    } else if (type === 'IEND') {
      break
    }
  }

  const raw = zlib.inflateSync(Buffer.concat(idatParts))
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1
  const stride = width * bpp
  const out = new Uint8Array(width * height * 4)
  const prev = new Uint8Array(stride)
  const cur = new Uint8Array(stride)

  const paeth = (a, b, c) => {
    const p = a + b - c
    const pa = Math.abs(p - a)
    const pb = Math.abs(p - b)
    const pc = Math.abs(p - c)
    if (pa <= pb && pa <= pc) return a
    return pb <= pc ? b : c
  }

  let inOff = 0
  for (let y = 0; y < height; y++) {
    const filter = raw[inOff++]
    for (let x = 0; x < stride; x++) {
      const byte = raw[inOff++]
      const left = x >= bpp ? cur[x - bpp] : 0
      const up = prev[x]
      const upLeft = x >= bpp ? prev[x - bpp] : 0
      let val = byte
      if (filter === 1) val = (byte + left) & 0xff
      else if (filter === 2) val = (byte + up) & 0xff
      else if (filter === 3) val = (byte + ((left + up) >> 1)) & 0xff
      else if (filter === 4) val = (byte + paeth(left, up, upLeft)) & 0xff
      cur[x] = val
    }
    for (let px = 0; px < width; px++) {
      const di = (y * width + px) * 4
      if (colorType === 3 && palette) {
        const idx = cur[px]
        out[di] = palette[idx * 3]
        out[di + 1] = palette[idx * 3 + 1]
        out[di + 2] = palette[idx * 3 + 2]
        out[di + 3] = trns && idx < trns.length ? trns[idx] : 255
      } else if (colorType === 0 || colorType === 4) {
        const si = px * bpp
        out[di] = out[di + 1] = out[di + 2] = cur[si]
        out[di + 3] = colorType === 4 ? cur[si + 1] : 255
      } else {
        const si = px * bpp
        out[di] = cur[si]
        out[di + 1] = cur[si + 1]
        out[di + 2] = cur[si + 2]
        out[di + 3] = bpp === 4 ? cur[si + 3] : 255
      }
    }
    prev.set(cur)
  }
  return { width, height, data: out }
}

function trimPng(img) {
  let minX = img.width,
    minY = img.height,
    maxX = 0,
    maxY = 0
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const a = img.data[(y * img.width + x) * 4 + 3]
      if (a >= 10) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < minX || maxY < minY) return img
  const nw = maxX - minX + 1
  const nh = maxY - minY + 1
  const out = new Uint8Array(nw * nh * 4)
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const si = ((minY + y) * img.width + (minX + x)) * 4
      const di = (y * nw + x) * 4
      out[di] = img.data[si]
      out[di + 1] = img.data[si + 1]
      out[di + 2] = img.data[si + 2]
      out[di + 3] = img.data[si + 3]
    }
  }
  return { width: nw, height: nh, data: out }
}

function resizeArea(src, dstW, dstH) {
  const out = new Uint8Array(dstW * dstH * 4)
  const scaleX = src.width / dstW
  const scaleY = src.height / dstH
  for (let dy = 0; dy < dstH; dy++) {
    const sy0 = dy * scaleY
    const sy1 = (dy + 1) * scaleY
    const iy0 = Math.floor(sy0)
    const iy1 = Math.min(src.height - 1, Math.floor(sy1 - 1e-6))
    for (let dx = 0; dx < dstW; dx++) {
      const sx0 = dx * scaleX
      const sx1 = (dx + 1) * scaleX
      const ix0 = Math.floor(sx0)
      const ix1 = Math.min(src.width - 1, Math.floor(sx1 - 1e-6))
      let r = 0,
        g = 0,
        b = 0,
        a = 0,
        wSum = 0
      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0)
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0)
          const w = wx * wy
          const i = (sy * src.width + sx) * 4
          const alpha = src.data[i + 3] / 255
          r += src.data[i] * alpha * w
          g += src.data[i + 1] * alpha * w
          b += src.data[i + 2] * alpha * w
          a += alpha * w
          wSum += w
        }
      }
      const di = (dy * dstW + dx) * 4
      if (wSum > 0 && a > 0) {
        out[di] = Math.round(r / a)
        out[di + 1] = Math.round(g / a)
        out[di + 2] = Math.round(b / a)
        out[di + 3] = Math.round((a / wSum) * 255)
      }
    }
  }
  return { width: dstW, height: dstH, data: out }
}

function rgbaToCanvas(img, bg = WHITE) {
  const c = createCanvas(img.width, img.height, bg)
  for (let i = 0; i < img.width * img.height; i++) {
    const a = img.data[i * 4 + 3] / 255
    const inv = 1 - a
    c.data[i * 3] = Math.round(bg[0] * inv + img.data[i * 4] * a)
    c.data[i * 3 + 1] = Math.round(bg[1] * inv + img.data[i * 4 + 1] * a)
    c.data[i * 3 + 2] = Math.round(bg[2] * inv + img.data[i * 4 + 2] * a)
  }
  return c
}

function createCanvas(w, h, rgb = WHITE) {
  const data = new Uint8Array(w * h * 3)
  for (let i = 0; i < w * h; i++) {
    data[i * 3] = rgb[0]
    data[i * 3 + 1] = rgb[1]
    data[i * 3 + 2] = rgb[2]
  }
  return { width: w, height: h, data }
}

function blendPixel(canvas, x, y, r, g, b, alpha) {
  if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height || alpha <= 0) return
  const i = (y * canvas.width + x) * 3
  const inv = 1 - alpha
  canvas.data[i] = Math.round(canvas.data[i] * inv + r * alpha)
  canvas.data[i + 1] = Math.round(canvas.data[i + 1] * inv + g * alpha)
  canvas.data[i + 2] = Math.round(canvas.data[i + 2] * inv + b * alpha)
}

function drawRoundedRect(canvas, rx, ry, rw, rh, radius, rgb, opacity = 1) {
  const x0 = Math.floor(rx),
    y0 = Math.floor(ry),
    x1 = Math.ceil(rx + rw),
    y1 = Math.ceil(ry + rh)
  const cxMid = rx + rw / 2,
    cyMid = ry + rh / 2
  const halfW = rw / 2 - radius,
    halfH = rh / 2 - radius
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = Math.max(0, Math.abs(x + 0.5 - cxMid) - halfW)
      const dy = Math.max(0, Math.abs(y + 0.5 - cyMid) - halfH)
      const dist = Math.hypot(dx, dy)
      if (dist <= radius + 0.5) {
        const cov = Math.min(1, Math.max(0, radius + 0.5 - dist))
        blendPixel(canvas, x, y, rgb[0], rgb[1], rgb[2], cov * opacity)
      }
    }
  }
}

function blitIcon(canvas, icon, boxX, boxY, boxSize) {
  const scale = Math.min(boxSize / icon.width, boxSize / icon.height)
  const nw = Math.max(1, Math.round(icon.width * scale))
  const nh = Math.max(1, Math.round(icon.height * scale))
  const scaled = resizeArea(icon, nw, nh)
  const ox = Math.round(boxX + (boxSize - nw) / 2)
  const oy = Math.round(boxY + (boxSize - nh) / 2)
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const si = (y * nw + x) * 4
      const a = scaled.data[si + 3] / 255
      if (a > 0) {
        blendPixel(canvas, ox + x, oy + y, scaled.data[si], scaled.data[si + 1], scaled.data[si + 2], a)
      }
    }
  }
}

function buildSidePanel(w, h, icon) {
  const c = createCanvas(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = Math.min(1, Math.max(0, (y / h) * 0.85 + (x / w) * 0.15))
      let r = TOP[0] + (BOTTOM[0] - TOP[0]) * t
      let g = TOP[1] + (BOTTOM[1] - TOP[1]) * t
      let b = TOP[2] + (BOTTOM[2] - TOP[2]) * t
      const d = Math.hypot(x / w - 0.2, y / h - 0.06)
      if (d < 0.6) {
        const gl = 0.26 * (1 - d / 0.6)
        r += (255 - r) * gl
        g += (255 - g) * gl
        b += (255 - b) * gl
      }
      const i = (y * w + x) * 3
      c.data[i] = Math.round(r)
      c.data[i + 1] = Math.round(g)
      c.data[i + 2] = Math.round(b)
    }
  }

  const cardSize = Math.min(w * 0.56, 94)
  const lx = (w - cardSize) / 2
  const ly = h * 0.2
  const rad = cardSize * 0.23

  drawRoundedRect(c, lx, ly + 4, cardSize, cardSize, rad, [32, 16, 88], 0.26)
  drawRoundedRect(c, lx, ly, cardSize, cardSize, rad, WHITE, 1)

  const iconBox = Math.round(cardSize * 0.84)
  blitIcon(c, icon, lx + (cardSize - iconBox) / 2, ly + (cardSize - iconBox) / 2, iconBox)

  const yStart = ly + cardSize + h * 0.13
  ;[
    [0.62, 0.34],
    [0.46, 0.24],
    [0.3, 0.16],
  ].forEach(([frac, alpha], idx) => {
    const lw = w * frac
    drawRoundedRect(c, (w - lw) / 2, yStart + idx * 14, lw, 5, 2.5, WHITE, alpha)
  })
  return c
}

function buildHeader(w, h, logoSize, icon) {
  const c = createCanvas(w, h, WHITE)
  const pad = (h - logoSize) / 2
  blitIcon(c, icon, w - logoSize - pad, pad, logoSize)
  const y0 = h / 2 - 10
  ;[
    [0.42, 0.22],
    [0.3, 0.15],
    [0.18, 0.1],
  ].forEach(([frac, alpha], idx) => {
    const lw = ((w - logoSize - pad * 3) * frac) / 0.42
    const x1 = w - logoSize - pad * 2
    drawRoundedRect(c, x1 - lw, y0 + idx * 9, lw, 3.2, 1.6, BOTTOM, alpha)
  })
  return c
}

function writeBmp24(filePath, canvas) {
  const { width, height, data } = canvas
  const rowStride = (width * 3 + 3) & ~3
  const pixelBytes = rowStride * height
  const buf = Buffer.alloc(54 + pixelBytes)
  buf.write('BM', 0, 'ascii')
  buf.writeUInt32LE(54 + pixelBytes, 2)
  buf.writeUInt32LE(54, 10)
  buf.writeUInt32LE(40, 14)
  buf.writeInt32LE(width, 18)
  buf.writeInt32LE(height, 22)
  buf.writeUInt16LE(1, 26)
  buf.writeUInt16LE(24, 28)
  buf.writeUInt32LE(pixelBytes, 34)
  buf.writeInt32LE(2835, 38)
  buf.writeInt32LE(2835, 42)

  for (let y = 0; y < height; y++) {
    const srcY = height - 1 - y
    const rowOff = 54 + y * rowStride
    for (let x = 0; x < width; x++) {
      const si = (srcY * width + x) * 3
      const di = rowOff + x * 3
      buf[di] = data[si + 2] // B
      buf[di + 1] = data[si + 1] // G
      buf[di + 2] = data[si] // R
    }
  }
  fs.writeFileSync(filePath, buf)
}

fs.mkdirSync(OUT_DIR, { recursive: true })
const rawPng = fs.readFileSync(ICON_SRC)
const icon = trimPng(decodePngRgba(rawPng))

if (fs.existsSync(HERO_2X_SRC)) {
  const hero2x = decodePngRgba(fs.readFileSync(HERO_2X_SRC))
  const hero150 = resizeArea(hero2x, 969, 270)
  writeBmp24(path.join(OUT_DIR, 'nsis-hero-150.bmp'), rgbaToCanvas(hero150, WHITE))
}

writeBmp24(path.join(OUT_DIR, 'nsis-sidebar.bmp'), buildSidePanel(164, 314, icon))
writeBmp24(path.join(OUT_DIR, 'nsis-header.bmp'), buildHeader(150, 57, 44, icon))
writeBmp24(path.join(OUT_DIR, 'msi-banner.bmp'), buildHeader(493, 58, 44, icon))

const msiDialog = createCanvas(493, 312, WHITE)
const leftPanel = buildSidePanel(164, 312, icon)
for (let y = 0; y < 312; y++) {
  for (let x = 0; x < 164; x++) {
    const si = (y * 164 + x) * 3
    const di = (y * 493 + x) * 3
    msiDialog.data[di] = leftPanel.data[si]
    msiDialog.data[di + 1] = leftPanel.data[si + 1]
    msiDialog.data[di + 2] = leftPanel.data[si + 2]
  }
}
writeBmp24(path.join(OUT_DIR, 'msi-dialog.bmp'), msiDialog)
console.log('Generated unified ShibaCast 24-bit BMP installer artwork in', OUT_DIR)
