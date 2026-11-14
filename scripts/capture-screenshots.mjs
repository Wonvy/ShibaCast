// 生成 README 用的软件截图（docs/images/*.png）。
//
// 用浏览器加载应用的真实界面代码，后端调用换成示例数据，演示视频由 FFmpeg 合成，
// 因此不需要屏幕录制权限，也不会截到你自己的桌面内容。
//
// 用法：node scripts/capture-screenshots.mjs
// 需要：项目里的 ffmpeg（ffmpeg/bin 或系统 PATH），以及 Edge 或 Chrome（可用 SCREENSHOT_BROWSER 指定程序路径）。
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const outDir = path.join(root, 'docs/images')
const base = 'http://127.0.0.1:16543'
// 演示视频放在开发服务器能直接访问到的位置，截图结束后删除。
const demoDir = path.join(root, 'tests/harness/.tmp')

// ---------- 演示视频：一段合成的“应用界面”画面 ----------
const video = { width: 1280, height: 720, duration: 8 }
function findFfmpeg() {
  const name = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  for (const dir of ['ffmpeg/bin', 'ffmpeg/ffmpeg-8.0.1-essentials_build/bin']) {
    const candidate = path.join(root, dir, name)
    if (fs.existsSync(candidate)) return candidate
  }
  return 'ffmpeg'
}
function makeDemoVideo() {
  fs.mkdirSync(demoDir, { recursive: true })
  const file = path.join(demoDir, 'product-demo.mp4')
  const box = (x, y, w, h, color) => `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=${color}:t=fill`
  const filter = [
    `color=c=0xf4f6fb:size=${video.width}x${video.height}:rate=30`,
    box(0, 0, 1280, 56, '0x1f2937'), box(20, 18, 20, 20, '0xef4444'), box(48, 18, 20, 20, '0xf59e0b'), box(76, 18, 20, 20, '0x10b981'),
    box(0, 56, 240, 664, '0xffffff'), box(24, 88, 192, 36, '0x4f46e5'), box(24, 140, 150, 14, '0xcbd5e1'), box(24, 176, 170, 14, '0xcbd5e1'),
    box(24, 212, 130, 14, '0xcbd5e1'), box(24, 248, 160, 14, '0xcbd5e1'),
    box(280, 96, 300, 180, '0xffffff'), box(300, 116, 120, 16, '0x94a3b8'), box(300, 150, 200, 44, '0x6366f1'), box(300, 214, 160, 12, '0xe2e8f0'),
    box(620, 96, 300, 180, '0xffffff'), box(640, 116, 120, 16, '0x94a3b8'), box(640, 150, 200, 44, '0x10b981'), box(640, 214, 160, 12, '0xe2e8f0'),
    box(960, 96, 280, 180, '0xffffff'), box(980, 116, 120, 16, '0x94a3b8'), box(980, 150, 200, 44, '0xf59e0b'), box(980, 214, 160, 12, '0xe2e8f0'),
    box(280, 316, 960, 340, '0xffffff'), box(304, 340, 220, 18, '0x94a3b8'),
    ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => box(320 + i * 112, 600 - (60 + ((i * 53) % 170)), 64, 60 + ((i * 53) % 170), i % 2 ? '0xa5b4fc' : '0x6366f1')),
    box(1060, 336, 150, 40, '0x4f46e5'),
  ].join(',')
  execFileSync(findFfmpeg(), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', filter, '-t', String(video.duration),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file], { windowsHide: true })
  return file
}

// ---------- 截图 ----------
function findBrowser() {
  if (process.env.SCREENSHOT_BROWSER) return process.env.SCREENSHOT_BROWSER
  const candidates = process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
    : process.platform === 'win32'
      ? ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe']
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge']
  const found = candidates.find(candidate => fs.existsSync(candidate))
  if (!found) throw new Error('没有找到 Chrome 或 Edge，请用环境变量 SCREENSHOT_BROWSER 指定浏览器程序的路径')
  return found
}

async function waitForServer(url) {
  for (let attempt = 0; attempt < 60; attempt++) {
    try { if ((await fetch(url)).ok) return } catch { /* 还没启动 */ }
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  throw new Error(`开发服务器没有启动: ${url}`)
}

// 用浏览器自带的命令行截图模式：打开页面，等待 settle 毫秒后截图。
function shot(browser, profile, view, width, height, settle, variant = '') {
  // variant 形如 'lang=en&theme=light'：英文和亮色的截图文件名带后缀，例如 recording-en-light.png
  const suffix = variant ? '-' + variant.split('&').map(part => part.split('=')[1]).join('-') : ''
  const file = path.join(outDir, `${view}${suffix}.png`)
  // 无界面浏览器偶尔会在页面画出来之前就截图，得到一张纯色的图（文件很小）：遇到就重试。
  for (let attempt = 1; attempt <= 4; attempt++) {
    fs.rmSync(file, { force: true })
    const result = spawnSync(browser, ['--headless', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--force-device-scale-factor=2',
      `--window-size=${width},${height}`, `--timeout=${settle}`, `--screenshot=${file}`, `--user-data-dir=${profile}`,
      `${base}/tests/harness/screenshots.html?view=${view}${variant ? '&' + variant : ''}`], { timeout: settle + 60000, stdio: 'ignore' })
    if (!fs.existsSync(file)) throw new Error(`截图失败: ${view}（浏览器退出码 ${result.status}）`)
    if (fs.statSync(file).size > 60000) break
    if (attempt === 4) throw new Error(`截图是空白的: ${view}`)
    console.log('截图空白，重试', view)
  }
  console.log('已生成', path.relative(root, file))
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true })
  makeDemoVideo()
  const browser = findBrowser()
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shibacast-shots-profile-'))
  const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
  try {
    await waitForServer(`${base}/tests/harness/screenshots.html`)
    // 先打开一次，让开发服务器完成依赖预构建，后面的截图才不会截到加载中的画面。
    shot(browser, profile, 'recording', 760, 900, 12000)
    // “设置”页在无界面浏览器里渲染不稳定（标签切换的过渡不推进），所以不在这里截图。
    shot(browser, profile, 'recording', 760, 1040, 10000)
    for (const view of ['library', 'setup']) shot(browser, profile, view, 760, 900, 10000)
    shot(browser, profile, 'editor', 1440, 900, 12000)
    // 英文界面和亮色主题
    shot(browser, profile, 'recording', 760, 1040, 10000, 'lang=en&theme=light')
    shot(browser, profile, 'library', 760, 900, 10000, 'lang=en&theme=light')
    shot(browser, profile, 'editor', 1440, 900, 12000, 'lang=en')
  } finally {
    server.kill()
    fs.rmSync(profile, { recursive: true, force: true })
    fs.rmSync(demoDir, { recursive: true, force: true })
  }
}

main().catch(error => { console.error(error); process.exit(1) })
