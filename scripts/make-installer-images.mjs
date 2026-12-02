// 生成 Windows 安装程序用的图片（NSIS 安装程序和 MSI 安装包各两张）。
// 图片是 24 位 BMP，直接提交在 src-tauri/installer/ 里；只有改了图标或想换设计时才需要重新运行：
//   node scripts/make-installer-images.mjs
// 需要本机有 Edge 或 Chrome（用来把网页排版画成图片）和 ffmpeg（转成 BMP）。
import { chromium } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const out = resolve('src-tauri/installer')
const logo = `data:image/png;base64,${readFileSync('src-tauri/icons/icon.png').toString('base64')}`
const ffmpeg = ['ffmpeg/bin/ffmpeg', 'ffmpeg/bin/ffmpeg.exe', 'ffmpeg/ffmpeg-8.0.1-essentials_build/bin/ffmpeg.exe'].find(p => existsSync(p)) ?? 'ffmpeg'
// 字体名用单引号：这段文字会放进双引号的 style 属性里
const font = `-apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif`

// 深色面板：欢迎页和完成页左侧的竖图
const darkPanel = (width, height) => `
  <div style="width:${width}px;height:${height}px;position:relative;overflow:hidden;background:linear-gradient(165deg,#24222a 0%,#17161b 58%,#2b1f12 100%);font-family:${font};color:#fff">
    <div style="position:absolute;left:-60px;bottom:-90px;width:260px;height:260px;border-radius:50%;background:radial-gradient(circle,rgba(242,154,56,.42),rgba(242,154,56,0) 68%)"></div>
    <div style="position:absolute;right:-70px;top:-70px;width:180px;height:180px;border-radius:50%;background:radial-gradient(circle,rgba(124,92,255,.22),rgba(124,92,255,0) 70%)"></div>
    <div style="position:absolute;left:0;right:0;top:${Math.round(height * 0.2)}px;display:flex;flex-direction:column;align-items:center;gap:12px">
      <img src="${logo}" style="width:76px;height:76px;filter:drop-shadow(0 8px 18px rgba(0,0,0,.45))">
      <div style="font-size:20px;font-weight:700;letter-spacing:.2px">ShibaCast</div>
      <div style="width:28px;height:3px;border-radius:2px;background:#f29a38"></div>
      <div style="font-size:12px;line-height:1.7;color:#c9c5bd;text-align:center">录屏 · 自动镜头 · 剪辑<br><span style="color:#8e8a84">Record · Zoom · Edit</span></div>
    </div>
  </div>`
// 浅色页眉：安装过程各页右上角的小图（页眉本身是白底，文字由安装程序画在左边）
const header = (width, height) => `
  <div style="width:${width}px;height:${height}px;background:#fff;display:flex;align-items:center;justify-content:flex-end;gap:8px;padding-right:12px;box-sizing:border-box;font-family:${font}">
    <div style="font-size:14px;font-weight:700;color:#24222a">ShibaCast</div>
    <img src="${logo}" style="width:${height - 18}px;height:${height - 18}px">
  </div>`
// MSI 的欢迎页整图：左边是深色面板，右边留白给安装程序写字
const msiDialog = (width, height) => `
  <div style="width:${width}px;height:${height}px;background:#fff;display:flex">${darkPanel(164, height)}</div>`

const images = [
  ['nsis-sidebar', 164, 314, darkPanel(164, 314)],
  ['nsis-header', 150, 57, header(150, 57)],
  ['msi-dialog', 493, 312, msiDialog(493, 312)],
  ['msi-banner', 493, 58, header(493, 58)],
]

const work = mkdtempSync(join(tmpdir(), 'shibacast-installer-'))
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' })
try {
  for (const [name, width, height, html] of images) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    await page.setContent(`<body style="margin:0">${html}</body>`)
    const png = join(work, `${name}.png`)
    await page.screenshot({ path: png, clip: { x: 0, y: 0, width, height } })
    await page.close()
    // 安装程序只认 24 位、不带透明通道的 BMP
    const result = spawnSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', png, '-pix_fmt', 'bgr24', join(out, `${name}.bmp`)], { stdio: 'inherit' })
    if (result.status !== 0) throw new Error(`无法生成 ${name}.bmp`)
    console.log(`已生成 src-tauri/installer/${name}.bmp（${width}×${height}）`)
  }
} finally { await browser.close(); rmSync(work, { recursive: true, force: true }) }
