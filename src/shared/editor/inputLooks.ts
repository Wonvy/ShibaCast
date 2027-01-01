// 立体键帽和立体鼠标指针的画法。预览、导出和样式卡片都用这里的函数，所见即所得。
// press 一律是 0–1：0 是弹起，1 是按到底。

type Ctx = CanvasRenderingContext2D

/** 键帽的一种配色：侧面、顶面、文字 */
interface CapPaint { skirt: [string, string]; face: [string, string]; text: string }
export interface SculptedCaps {
  base: CapPaint
  /** Ctrl / Shift 这类辅助键用另一种颜色 */
  modifier?: Partial<CapPaint>
  /** Enter / Esc 用的点缀色 */
  accent?: Partial<CapPaint>
  /** 按顺序轮流使用的配色（糖果键帽） */
  cycle?: CapPaint[]
  radius: number
  /** 顶面边缘的亮边 */
  rim: string
  /** 键帽下面固定不动的底座；键帽按下去时靠它看出位移 */
  well?: string
  /** 键帽底下透出来的彩色灯光，每个键一种颜色，按下时更亮 */
  backlight?: boolean
  /** 顶面材质：拉丝金属的细纹、糖果的高光、水晶的反光 */
  finish?: 'brushed' | 'glossy' | 'crystal'
  /** 像素风：直角台阶边，不用渐变和圆角 */
  pixel?: boolean
}

export const SCULPTED_CAPS = {
  pbt: {
    base: { skirt: ['#d9cdb6', '#a99c82'], face: ['#f8f3e7', '#e7ddca'], text: '#3a342b' },
    modifier: { skirt: ['#948d7f', '#686257'], face: ['#bdb7a9', '#a39d8f'], text: '#25221d' },
    accent: { skirt: ['#b8431f', '#842a0e'], face: ['#f47d55', '#dd5a33'], text: '#fff8f2' },
    radius: 8, rim: '#ffffffb3', well: '#1d1a16e6',
  },
  mech: {
    base: { skirt: ['#2b2d34', '#101115'], face: ['#4a4d57', '#31343b'], text: '#f4f5f8' },
    modifier: { text: '#ffb45c' },
    accent: { skirt: ['#a85c0c', '#6b3803'], face: ['#ffb45c', '#ec8c24'], text: '#2a1a05' },
    radius: 8, rim: '#ffffff47', well: '#050608e6',
  },
  rgb: {
    base: { skirt: ['#17181d', '#08090b'], face: ['#2b2d35', '#1a1b21'], text: '#ffffff' },
    radius: 8, rim: '#ffffff38', well: '#050507f2', backlight: true,
  },
  crystal: {
    base: { skirt: ['#d8efffb8', '#6fa9dcd9'], face: ['#ffffffe6', '#c4e3fbc7'], text: '#12355c' },
    radius: 11, rim: '#ffffff', finish: 'crystal',
  },
  candy: {
    base: { skirt: ['#e86a8d', '#b8405f'], face: ['#ffa9c0', '#ff86a5'], text: '#5c1029' },
    cycle: [
      { skirt: ['#e86a8d', '#b8405f'], face: ['#ffb3c7', '#ff8aa8'], text: '#5c1029' },
      { skirt: ['#4fa6e0', '#2a73a8'], face: ['#a5dbff', '#74c2f7'], text: '#0b3553' },
      { skirt: ['#e0ac33', '#a87810'], face: ['#ffe596', '#ffd05c'], text: '#4f3600' },
      { skirt: ['#55be7c', '#2c8450'], face: ['#b0f2c6', '#82dca1'], text: '#0d4023' },
    ],
    radius: 15, rim: '#ffffffa6', finish: 'glossy',
  },
  metal: {
    base: { skirt: ['#9aa1ab', '#5d636d'], face: ['#f3f5f8', '#bcc2cb'], text: '#272c34' },
    radius: 7, rim: '#ffffff', well: '#16181ccc', finish: 'brushed',
  },
  pixel: {
    base: { skirt: ['#5a5f8f', '#5a5f8f'], face: ['#f4f4f4', '#f4f4f4'], text: '#1a1c2c' },
    modifier: { face: ['#73eff7', '#73eff7'] },
    accent: { face: ['#ffcd75', '#ffcd75'] },
    radius: 0, rim: '#ffffff', pixel: true,
  },
} satisfies Record<string, SculptedCaps>

const MODIFIER = /^(Ctrl|Shift|Alt|Win|⌃|⇧|⌥|⌘)$/
const ACCENT = /^(Enter|Return|Esc|Escape|↩|⎋)$/
const capPaint = (caps: SculptedCaps, token: string, index: number): CapPaint => ({
  ...(caps.cycle?.[index % caps.cycle.length] ?? caps.base),
  ...(ACCENT.test(token) ? caps.accent : MODIFIER.test(token) ? caps.modifier : undefined),
})
const shade = (ctx: Ctx, y: number, h: number, [from, to]: [string, string]) => {
  const fill = ctx.createLinearGradient(0, y, 0, y + h)
  fill.addColorStop(0, from); fill.addColorStop(1, to)
  return fill
}
const panel = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) => {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); ctx.fillStyle = fill; ctx.fill()
}

/**
 * 画一个立体键帽。x / y / w / h 是弹起时顶面所在的格子，depth 是它下面留给侧面的高度；
 * 键帽的底边始终落在 y + h + depth，按下时只有上半部分往下沉，侧面随之变矮。
 */
export function drawSculptedCap(ctx: Ctx, caps: SculptedCaps, cap: {
  x: number; y: number; w: number; h: number; depth: number; scale: number; press: number; token: string; index: number
}): void {
  const { x, y, w, h, depth, scale, press, token, index } = cap
  const paint = capPaint(caps, token, index), travel = depth * 0.72 * press, top = y + travel, bottom = y + h + depth
  const hue = (190 + index * 75) % 360
  ctx.save()
  if (caps.pixel) {
    const p = Math.max(1, Math.round(3 * scale)), sink = Math.round(travel / p) * p
    const block = (bx: number, by: number, bw: number, bh: number, color: string) => {
      ctx.fillStyle = color
      ctx.fillRect(bx + p, by, bw - p * 2, bh); ctx.fillRect(bx, by + p, bw, bh - p * 2)
    }
    block(x, y + sink, w, bottom - y - sink, '#1a1c2c')
    block(x + p, y + sink + p, w - p * 2, bottom - y - sink - p * 2, paint.skirt[0])
    block(x + p, y + sink + p, w - p * 2, h - p * 2, press > 0.5 ? '#c7cfdd' : paint.face[0])
    if (press <= 0.5) { ctx.fillStyle = caps.rim; ctx.fillRect(x + p * 2, y + p, w - p * 4, p) }
    ctx.fillStyle = paint.text
    ctx.fillText(token, x + w / 2, y + sink + h / 2, Math.max(1, w - p * 6))
    ctx.restore()
    return
  }
  const r = caps.radius * scale
  // 落在画面上的投影：按下去时离得更近，所以更小更浅
  ctx.save()
  ctx.shadowColor = `rgba(0,0,0,${0.5 - press * 0.22})`; ctx.shadowBlur = (16 - press * 9) * scale; ctx.shadowOffsetY = (8 - press * 6) * scale
  if (caps.well) panel(ctx, x - 3 * scale, y + 5 * scale, w + 6 * scale, h + depth - 2 * scale, r + 3 * scale, caps.well)
  else panel(ctx, x, top, w, bottom - top, r, shade(ctx, top, bottom - top, paint.skirt))
  ctx.restore()
  if (caps.backlight) {
    ctx.save()
    ctx.shadowColor = `hsl(${hue} 100% 60%)`; ctx.shadowBlur = (12 + press * 20) * scale
    ctx.globalAlpha *= 0.65 + press * 0.35
    panel(ctx, x - 1.5 * scale, bottom - h * 0.5, w + 3 * scale, h * 0.5, r, `hsl(${hue} 100% ${50 + press * 14}%)`)
    ctx.restore()
  }
  if (caps.well) panel(ctx, x, top, w, bottom - top, r, shade(ctx, top, bottom - top, paint.skirt))
  // 顶面比底部窄一圈，四周露出来的就是键帽的斜边
  const side = 4.5 * scale, fx = x + side, fy = top + 2 * scale, fw = Math.max(1, w - side * 2), fh = Math.max(1, h - 6.5 * scale), fr = Math.max(0, r - 1.5 * scale)
  panel(ctx, fx, fy, fw, fh, fr, shade(ctx, fy, fh, paint.face))
  ctx.save(); ctx.beginPath(); ctx.roundRect(fx, fy, fw, fh, Math.min(fr, fw / 2, fh / 2)); ctx.clip()
  // 顶面中间微微凹下去：左边暗、右边亮
  const dish = ctx.createLinearGradient(fx, 0, fx + fw, 0)
  dish.addColorStop(0, 'rgba(0,0,0,0.10)'); dish.addColorStop(0.3, 'rgba(0,0,0,0)'); dish.addColorStop(0.75, 'rgba(255,255,255,0)'); dish.addColorStop(1, 'rgba(255,255,255,0.16)')
  ctx.fillStyle = dish; ctx.fillRect(fx, fy, fw, fh)
  if (caps.finish === 'brushed') {
    const step = Math.max(1, 1.6 * scale)
    for (let line = 0; line * step < fh; line++) {
      ctx.fillStyle = line % 2 ? 'rgba(255,255,255,0.16)' : 'rgba(30,36,46,0.06)'
      ctx.fillRect(fx, fy + line * step, fw, step / 2)
    }
  } else if (caps.finish === 'glossy') {
    panel(ctx, fx + 5 * scale, fy + 3 * scale, Math.max(1, fw - 10 * scale), fh * 0.3, fh * 0.15, 'rgba(255,255,255,0.5)')
  } else if (caps.finish === 'crystal') {
    ctx.beginPath(); ctx.moveTo(fx + fw * 0.08, fy + fh); ctx.lineTo(fx + fw * 0.34, fy); ctx.lineTo(fx + fw * 0.52, fy); ctx.lineTo(fx + fw * 0.26, fy + fh); ctx.closePath()
    ctx.fillStyle = 'rgba(255,255,255,0.42)'; ctx.fill()
  }
  if (press > 0) { ctx.fillStyle = caps.backlight ? `hsl(${hue} 100% 60% / ${press * 0.28})` : `rgba(0,0,0,${press * 0.13})`; ctx.fillRect(fx, fy, fw, fh) }
  ctx.restore()
  ctx.beginPath(); ctx.roundRect(fx, fy, fw, fh, Math.min(fr, fw / 2, fh / 2))
  ctx.strokeStyle = shade(ctx, fy, fh, [caps.rim, 'rgba(255,255,255,0)']); ctx.lineWidth = Math.max(0.75, 1.2 * scale); ctx.stroke()
  ctx.fillStyle = caps.backlight ? `hsl(${hue} 100% ${78 + press * 14}%)` : paint.text
  if (caps.backlight) { ctx.shadowColor = `hsl(${hue} 100% 62%)`; ctx.shadowBlur = (7 + press * 9) * scale }
  ctx.fillText(token, x + w / 2, fy + fh / 2, Math.max(1, fw - 8 * scale))
  ctx.restore()
}

// ---------- 鼠标指针 ----------
/** 会随点击按下去的立体指针外观 */
export type SolidCursorShape = 'arrow-3d' | 'hand-3d' | 'mouse-3d' | 'orb' | 'arrow-neon' | 'arrow-pixel'
export const SOLID_CURSOR_SHAPES: SolidCursorShape[] = ['arrow-3d', 'hand-3d', 'mouse-3d', 'orb', 'arrow-neon', 'arrow-pixel']
export const isSolidCursor = (shape: string): shape is SolidCursorShape => (SOLID_CURSOR_SHAPES as string[]).includes(shape)
export interface CursorPress { left: number; right: number; middle: number }

const ARROW = [[0, 0], [0.04, 0.98], [0.3, 0.74], [0.5, 1.14], [0.72, 1.03], [0.53, 0.65], [0.88, 0.6]]
function arrowPath(ctx: Ctx, size: number, dx = 0, dy = 0) {
  ctx.beginPath()
  ARROW.forEach(([x, y], i) => i ? ctx.lineTo(x * size + dx, y * size + dy) : ctx.moveTo(x * size + dx, y * size + dy))
  ctx.closePath()
}
const noShadow = (ctx: Ctx) => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0 }
/** 默认的白色对发光和玻璃外观来说太素，没改过颜色时换成一个合适的颜色 */
const tint = (color: string, fallback: string) => /^#f{6}$/i.test(color) ? fallback : color
/** 把 #rrggbb 调暗（amount < 0）或调亮（> 0） */
function toned(color: string, amount: number): string {
  const value = /^#[0-9a-f]{6}$/i.test(color) ? parseInt(color.slice(1), 16) : 0xffffff, goal = amount < 0 ? 0 : 255, t = Math.abs(amount)
  return `rgb(${[16, 8, 0].map(bit => { const c = (value >> bit) & 255; return Math.round(c + (goal - c) * t) }).join(',')})`
}

function drawArrow3D(ctx: Ctx, size: number, color: string, press: number) {
  // 箭头有厚度，往右下方延伸；按下时整片贴向画面，厚度变薄
  const thick = size * 0.17, sunk = thick * 0.75 * press, layers = Math.max(3, Math.ceil(thick / 1.5))
  ctx.lineJoin = 'round'; ctx.lineWidth = size * 0.07
  const side = toned(color, -0.52)
  for (let i = layers; i >= 1; i--) {
    const at = sunk + (thick - sunk) * i / layers
    arrowPath(ctx, size, at * 0.55, at); ctx.fillStyle = side; ctx.strokeStyle = side; ctx.fill(); ctx.stroke()
    noShadow(ctx)
  }
  arrowPath(ctx, size, sunk * 0.55, sunk)
  const face = ctx.createLinearGradient(0, sunk, size * 0.7, size)
  face.addColorStop(0, toned(color, 0.35)); face.addColorStop(0.55, color); face.addColorStop(1, toned(color, -0.2))
  ctx.strokeStyle = face; ctx.stroke(); ctx.fillStyle = face; ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = Math.max(0.75, size * 0.025); ctx.stroke()
}

function drawHand3D(ctx: Ctx, size: number, color: string, press: number) {
  // 卡通手套，食指尖是点击位置；按下时食指往回缩、手跟着压低
  const s = size * 1.05, drop = s * 0.07 * press
  const parts: Array<[number, number, number, number, number]> = [
    [-0.13, 0, 0.26, 0.75, 0.13], [0.11, 0.38, 0.24, 0.45, 0.12], [0.33, 0.43, 0.23, 0.42, 0.115], [0.54, 0.49, 0.21, 0.38, 0.105],
    [-0.36, 0.52, 0.34, 0.24, 0.12], [-0.17, 0.5, 0.92, 0.6, 0.2],
  ]
  const trace = (grow: number, dy: number) => {
    ctx.beginPath()
    parts.forEach(([x, y, w, h, r], i) => {
      const shrink = i === 0 ? drop : drop * 0.5
      ctx.roundRect(x * s - grow, y * s + shrink + dy - grow, w * s + grow * 2, h * s - (i === 0 ? drop * 0.6 : 0) + grow * 2, r * s + grow)
    })
  }
  const line = Math.max(1, s * 0.05), thick = s * 0.1 * (1 - press * 0.7)
  trace(line, thick); ctx.fillStyle = '#141824'; ctx.fill(); noShadow(ctx)
  trace(line, 0); ctx.fill()
  trace(0, thick * 0.55); ctx.fillStyle = toned(color, -0.3); ctx.fill()
  trace(0, 0)
  const skin = ctx.createLinearGradient(0, 0, 0, s * 1.1)
  skin.addColorStop(0, toned(color, 0.4)); skin.addColorStop(0.6, color); skin.addColorStop(1, toned(color, -0.14))
  ctx.fillStyle = skin; ctx.fill()
  // 手指之间的缝
  ctx.strokeStyle = '#141824'; ctx.lineWidth = line * 0.7; ctx.lineCap = 'round'; ctx.beginPath()
  for (const [x, from, to] of [[0.12, 0.47, 0.7], [0.34, 0.52, 0.7], [0.545, 0.57, 0.72]]) { ctx.moveTo(x * s, from * s + drop * 0.5); ctx.lineTo(x * s, to * s + drop * 0.5) }
  ctx.stroke()
  // 袖口
  const cuff = s * 1.06 + drop * 0.5
  panel(ctx, -0.13 * s - line, cuff - line, 0.84 * s + line * 2, 0.2 * s + line * 2, s * 0.09, '#141824')
  panel(ctx, -0.13 * s, cuff, 0.84 * s, 0.2 * s, s * 0.07, shade(ctx, cuff, 0.2 * s, ['#ffb45c', '#e5811b']))
}

function drawMouse3D(ctx: Ctx, size: number, color: string, press: CursorPress, colors: { left: string; right: string }) {
  // 普通箭头负责指位置，旁边的小鼠标显示按的是哪个键
  arrowPath(ctx, size * 0.92); ctx.lineJoin = 'round'
  ctx.fillStyle = color; ctx.strokeStyle = '#111827'; ctx.lineWidth = Math.max(1, size / 14); ctx.stroke(); ctx.fill()
  const w = size * 0.8, h = size * 1.14, x = size * 0.95, y = size * 0.62, r = w * 0.46, split = h * 0.44, line = Math.max(1, size * 0.045)
  panel(ctx, x - line, y - line, w + line * 2, h + line * 2 + size * 0.08, r + line, '#0d1017')
  noShadow(ctx)
  panel(ctx, x, y + size * 0.07, w, h, r, '#8b94a3')
  panel(ctx, x, y, w, h, r, shade(ctx, y, h, ['#ffffff', '#cfd5de']))
  ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.clip()
  for (const side of ['left', 'right'] as const) {
    const level = press[side], bx = side === 'left' ? x : x + w / 2
    if (level <= 0) continue
    ctx.fillStyle = '#5f6877'; ctx.globalAlpha = level; ctx.fillRect(bx, y, w / 2, split)
    ctx.fillStyle = colors[side]; ctx.fillRect(bx, y + size * 0.06 * level, w / 2, split - size * 0.06 * level)
    ctx.globalAlpha = 1
  }
  ctx.strokeStyle = '#39414f'; ctx.lineWidth = line * 0.8; ctx.beginPath()
  ctx.moveTo(x, y + split); ctx.lineTo(x + w, y + split); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + split); ctx.stroke()
  ctx.restore()
  panel(ctx, x + w / 2 - w * 0.1, y + h * 0.1 + size * 0.05 * press.middle, w * 0.2, h * 0.25, w * 0.1, press.middle > 0.2 ? '#a855f7' : '#2a303b')
}

function drawOrb(ctx: Ctx, size: number, color: string, press: number) {
  const glass = tint(color, '#5ec8ff'), r = size * 0.46 * (1 - press * 0.2)
  if (press > 0) { ctx.save(); noShadow(ctx); ctx.globalAlpha *= press * 0.5; ctx.beginPath(); ctx.arc(0, 0, r * 1.45, 0, Math.PI * 2); ctx.fillStyle = glass; ctx.fill(); ctx.restore() }
  const ball = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.08, 0, 0, r)
  ball.addColorStop(0, '#ffffff'); ball.addColorStop(0.3, toned(glass, 0.35)); ball.addColorStop(0.75, glass); ball.addColorStop(1, toned(glass, -0.45))
  ctx.globalAlpha *= 0.92
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = ball; ctx.fill(); noShadow(ctx)
  ctx.beginPath(); ctx.arc(0, r * 0.1, r * 0.78, Math.PI * 0.18, Math.PI * 0.82); ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = Math.max(0.75, r * 0.1); ctx.lineCap = 'round'; ctx.stroke()
}

function drawNeonArrow(ctx: Ctx, size: number, color: string, press: number) {
  const light = tint(color, '#35f0d0')
  ctx.lineJoin = 'round'; arrowPath(ctx, size)
  ctx.fillStyle = 'rgba(8,12,22,0.82)'; ctx.fill(); noShadow(ctx)
  if (press > 0) { ctx.save(); ctx.globalAlpha *= press * 0.75; ctx.fillStyle = light; ctx.fill(); ctx.restore() }
  ctx.shadowColor = light; ctx.strokeStyle = light; ctx.lineWidth = Math.max(1.5, size * 0.085)
  ctx.shadowBlur = size * (0.45 + press * 0.55); ctx.stroke()
  ctx.shadowBlur = size * 0.16; ctx.stroke()
  noShadow(ctx); ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = Math.max(0.75, size * 0.028); ctx.stroke()
}

// # 是描边，. 是填充
const PIXEL_ARROW = ['#', '##', '#.#', '#..#', '#...#', '#....#', '#.....#', '#......#', '#.......#', '#........#', '#.....#####', '#..#..#', '#.# #..#', '##  #..#', '#    #..#', '     #..#', '      ##']
function drawPixelArrow(ctx: Ctx, size: number, color: string, press: number) {
  const cell = size * 1.12 / PIXEL_ARROW.length, pressed = press > 0.5, sink = pressed ? cell : 0
  const cells = (pick: (c: string) => boolean, dx: number, dy: number, fill: string) => {
    ctx.fillStyle = fill; ctx.beginPath()
    // 每格多画一点点，避免缩放后格子之间出现细缝
    PIXEL_ARROW.forEach((row, y) => [...row].forEach((c, x) => { if (pick(c)) ctx.rect(x * cell + dx, y * cell + dy, cell * 1.04, cell * 1.04) }))
    ctx.fill()
  }
  if (!pressed) cells(c => c !== ' ', cell, cell, 'rgba(26,28,44,0.55)')
  noShadow(ctx)
  cells(c => c === '.', sink, sink, pressed ? '#ffcd75' : color)
  cells(c => c === '#', sink, sink, '#1a1c2c')
}

/** 画一个立体指针，点击位置在原点。阴影由调用方先设置好，这里只让最底下一层带阴影。 */
export function drawSolidCursor(ctx: Ctx, shape: SolidCursorShape, size: number, color: string, press: CursorPress, colors: { left: string; right: string }): void {
  const level = Math.max(press.left, press.right, press.middle)
  if (shape === 'arrow-3d') drawArrow3D(ctx, size, color, level)
  else if (shape === 'hand-3d') drawHand3D(ctx, size, color, level)
  else if (shape === 'mouse-3d') drawMouse3D(ctx, size, color, press, colors)
  else if (shape === 'orb') drawOrb(ctx, size, color, level)
  else if (shape === 'arrow-neon') drawNeonArrow(ctx, size, color, level)
  else drawPixelArrow(ctx, size, color, level)
}
