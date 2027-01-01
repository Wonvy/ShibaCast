import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

// Browser tests exercise Vue, real H.264 decoding, canvas composition, 3D stage/ViewCube,
// gestures and the frame-export client. Native persistence/encoding has separate Rust tests.
let fixtureVideo
let fixtureBytes
const width = 640, height = 360, duration = 5
const clicks = [
  { event_type: 'click', x: 128, y: 108, timestamp: 700 },
  { event_type: 'click', x: 512, y: 108, timestamp: 2000 },
  { event_type: 'right_click', button: 'right', x: 320, y: 252, timestamp: 3500 },
]
const mouseEvents = [{ event_type: 'move', x: 80, y: 180, timestamp: 0 }, ...clicks]
const keyboardEvents = [
  { key: 'Ctrl+C', is_down: true, timestamp_ms: 2150 },
  { key: 'Ctrl+C', is_down: false, timestamp_ms: 2350 },
  { key: 'Shift+R', is_down: true, timestamp_ms: 3800 },
  { key: 'Shift+R', is_down: false, timestamp_ms: 4000 },
]

test.beforeAll(() => {
  fixtureVideo = process.env.EDITOR_SMOKE_VIDEO
  if (!fixtureVideo) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'shibacast-editor-fixture-'))
    fixtureVideo = path.join(folder, 'demo-recording.mp4')
    // Windows 的包在 ffmpeg/ffmpeg-8.0.1-essentials_build/bin，macOS 的在 ffmpeg/bin
    const name = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
    const ffmpeg = ['ffmpeg/ffmpeg-8.0.1-essentials_build/bin', 'ffmpeg/bin'].map(dir => path.resolve(dir, name)).find(file => fs.existsSync(file)) || 'ffmpeg'
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
      'color=c=0x111827:size=640x360:rate=30,drawbox=x=68:y=68:w=120:h=80:color=0x3b82f6:t=fill,drawbox=x=452:y=68:w=120:h=80:color=0x8b5cf6:t=fill,drawbox=x=250:y=212:w=140:h=80:color=0x10b981:t=fill',
      '-t', String(duration), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', fixtureVideo], { windowsHide: true })
  }
  fixtureBytes = fs.readFileSync(fixtureVideo)
})

// 胶片条要从头到尾铺满：缩略图一张接一张，不留空档，也不随点击次数变多变少
async function expectFilledFilmstrip(page) {
  await expect.poll(() => page.locator('.filmstrip').evaluate(strip => {
    const box = strip.getBoundingClientRect(), tiles = [...strip.querySelectorAll('img')].map(img => img.getBoundingClientRect())
    if (!tiles.length) return 'empty'
    const gap = tiles.reduce((worst, tile, i) => Math.max(worst, Math.abs(tile.left - (i ? tiles[i - 1].right : tiles[0].left))), 0)
    return gap <= 1 && Math.abs(tiles[0].left - box.left) <= 3 && Math.abs(tiles.at(-1).right - box.right) <= 3 ? 'filled' : JSON.stringify({ gap, left: tiles[0].left - box.left, right: tiles.at(-1).right - box.right })
  })).toBe('filled')
}

async function launchEditor(page, audioTrackCount = 2) {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/__editor_fixture.mp4', route => {
    const range = route.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/)
    if (range) {
      const start = Number(range[1]), end = range[2] ? Math.min(Number(range[2]), fixtureBytes.length - 1) : fixtureBytes.length - 1
      return route.fulfill({ status: 206, contentType: 'video/mp4', headers: {
        'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${fixtureBytes.length}`,
      }, body: fixtureBytes.subarray(start, end + 1) })
    }
    return route.fulfill({ status: 200, contentType: 'video/mp4', headers: { 'Accept-Ranges': 'bytes' }, body: fixtureBytes })
  })
  await page.addInitScript(({ sourcePath, width, height, duration, mouseEvents, keyboardEvents, audioTrackCount }) => {
    // 这些测试覆盖导航器：让它默认展开（应用里默认是收起的）
    localStorage.setItem('editor_show_navigator', 'true')
    const projects = {}
    const copy = value => JSON.parse(JSON.stringify(value))
    const mock = window.__editorMock = { projects, savedProject: null, exportRequest: null, frames: [], finished: false,
      sourcePath, projectPath: `${sourcePath}.shibacast.json`, outputPath: `${sourcePath}.edited.mp4`, calls: [] }
    let nextCallback = 1
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      convertFileSrc: filePath =>
        typeof filePath === 'string' && /^(data:|blob:|https?:)/i.test(filePath)
          ? filePath
          : `${location.origin}/${/\.(srt|vtt|ass)$/.test(filePath) ? '__captions.srt' : '__editor_fixture.mp4'}`,
      transformCallback: () => nextCallback++,
      unregisterCallback() {},
      async invoke(command, args = {}, options = {}) {
        mock.calls.push(command)
        if (command.startsWith('plugin:event|')) return 1
        if (command === 'load_editor_source') return { videoPath: sourcePath, width, height, duration, fps: 30, cursorBaked: false,
          mouseEvents: copy(mouseEvents), keyboardEvents: copy(keyboardEvents), capture: { platform: 'windows', width, height, fps: 30, cursorBaked: false, audioTracks: [{ label: 'system' }, { label: 'microphone' }].slice(0, audioTrackCount) }, audioTracks: audioTrackCount }
        if (command === 'plugin:dialog|open') {
          if (mock.pickedImage && args.options?.filters?.[0]?.extensions?.includes('png')) return mock.pickedImage
          if (args.options?.filters?.[0]?.extensions?.includes('srt')) return 'C:\\subs\\demo.srt'
          return args.options.title.includes('工程') ? mock.projectPath : sourcePath
        }
        if (command === 'plugin:dialog|save') return args.options.title.includes('导出') ? mock.outputPath : mock.projectPath
        if (command === 'save_text_file') { mock.savedText = args.content; return null }
        if (command === 'load_editor_project') {
          if (!projects[args.path]) throw new Error('尚无保存工程')
          return copy(projects[args.path])
        }
        if (command === 'save_editor_project') {
          projects[args.path] = copy(args.project)
          if (!args.path.includes('.autosave.')) mock.savedProject = copy(args.project)
          return args.path
        }
        if (command === 'start_editor_export') { mock.exportRequest = copy(args.request); mock.frames = []; mock.finished = false; return 'browser-test-export' }
        if (command === 'push_editor_export_frame') {
          // 画面是原始字节，直接作为请求体；任务 id 和帧序号在请求头里
          const frameIndex = Number(options.headers?.['x-frame-index']), bytes = args
          if (!(bytes instanceof Uint8Array) || options.headers?.['x-export-id'] !== 'browser-test-export') throw new Error('帧数据格式无效')
          if (frameIndex !== mock.frames.length) throw new Error('帧顺序无效')
          if (bytes.length !== mock.exportRequest.width * mock.exportRequest.height * 4) throw new Error('帧尺寸无效')
          let hash = 2166136261
          for (let i = 0; i < bytes.length; i += 97) hash = Math.imul(hash ^ bytes[i], 16777619) >>> 0
          mock.frames.push({ index: frameIndex, length: bytes.length, hash })
          return null
        }
        if (command === 'finish_editor_export') { mock.finished = true; return mock.outputPath }
        if (command === 'cancel_editor_export') return null
        if (command === 'list_system_wallpapers') return mock.wallpapers ?? []
        if (command === 'get_sharp_cursor') { (mock.sharpAsked ??= []).push(args.cursorState); return mock.sharpCursor ?? null }
        if (command === 'library_music_path') return mock.musicFiles?.[args.id] ?? null
        if (command === 'save_library_music') {
          const id = options.headers['x-music-id'], view = new DataView(args.buffer)
          mock.savedMusic = { id, length: args.length, tag: String.fromCharCode(...args.slice(0, 4)), rate: view.getUint32(24, true) }
          return (mock.musicFiles ??= {})[id] = `C:\\music\\${id}.wav`
        }
        throw new Error(`未处理的测试命令 ${command}`)
      },
    }
  }, { sourcePath: fixtureVideo, width, height, duration, mouseEvents, keyboardEvents, audioTrackCount })
  await page.goto(`/video-player.html?video=${encodeURIComponent(fixtureVideo)}`)
  await expect(page.locator('.timeline-toolbar')).toBeVisible()
  await expect(page.locator('.preview-loading')).toHaveCount(0)
  await expectFilledFilmstrip(page)
  await expect(page.locator('.filmstrip img').first()).toHaveJSProperty('naturalWidth', 160)
  return errors
}

async function clickFileMenu(page, itemName) {
  await page.getByRole('button', { name: '文件', exact: true }).click()
  await page.getByRole('menuitem', { name: itemName }).click()
}

async function saveSnapshot(page) {
  await page.evaluate(() => { window.__editorMock.savedProject = null })
  await clickFileMenu(page, /保存工程/)
  await expect.poll(() => page.evaluate(() => window.__editorMock.savedProject)).not.toBeNull()
  return page.evaluate(() => window.__editorMock.savedProject)
}

async function openSavedProject(page) {
  await clickFileMenu(page, '打开工程')
}

async function ensureEventTracks(page) {
  const btn = page.getByRole('button', { name: '键鼠轨', exact: true })
  const active = await btn.evaluate(el => el.classList.contains('active'))
  if (!active) await btn.click()
}

async function seekRuler(page, seconds) {
  const ruler = page.locator('.ruler .track-content')
  const box = await ruler.boundingBox()
  await page.mouse.click(box.x + box.width * (seconds / duration), box.y + box.height / 2)
}

async function chooseDrawTool(page, toolName) {
  await page.getByRole('button', { name: '标注', exact: true }).click()
  await page.getByRole('menuitem', { name: toolName, exact: true }).click()
}

test('source import, timeline selection/drag, manual zoom, save/reopen and composed frame export', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const before = await saveSnapshot(page)
  expect(before.clicks).toHaveLength(3)
  expect(before.cameras).toHaveLength(3)
  expect(before.motions).toHaveLength(3)
  expect(before.cursor.visible).toBe(true)
  await page.locator('.cameras .timeline-clip').first().click()
  await page.locator('.ruler .track-content').click({ position: { x: 310, y: 10 } })
  const selected = await saveSnapshot(page)
  expect(selected.cameras.every(clip => clip.origin === 'auto')).toBe(true)

  const firstCamera = page.locator('.cameras .timeline-clip').first()
  const box = await firstCamera.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 35, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  const moved = await saveSnapshot(page)
  expect(moved.cameras[0].origin).toBe('manual')
  expect(moved.cameras[0].start).toBeGreaterThan(before.cameras[0].start)

  // 切换到镜头页并切换预设（即时生效，自动片段重算并保留手动修改）
  await page.getByRole('button', { name: '镜头', exact: true }).click()
  await page.getByRole('button', { name: '灵动', exact: true }).click()
  const regenerated = await saveSnapshot(page)
  expect(new Set([...regenerated.motions, ...regenerated.cameras].map(clip => clip.id)).size)
    .toBe(regenerated.motions.length + regenerated.cameras.length)
  expect(regenerated.cameras.some(clip => clip.origin === 'manual')).toBe(true)

  await ensureEventTracks(page)
  await page.locator('.keys .timeline-clip').first().click()
  await page.getByRole('button', { name: '框选放大', exact: true }).click()
  const preview = await page.locator('.preview-frame > canvas').boundingBox()
  await page.mouse.move(preview.x + preview.width * 0.25, preview.y + preview.height * 0.25)
  await page.mouse.down()
  await page.mouse.move(preview.x + preview.width * 0.7, preview.y + preview.height * 0.7, { steps: 8 })
  await page.mouse.up()
  const zoomed = await saveSnapshot(page)
  expect(zoomed.cameras).toHaveLength(regenerated.cameras.length + 1)
  expect(zoomed.cameras.some(clip => clip.origin === 'manual' && clip.zoom > 1)).toBe(true)

  await seekRuler(page, 3)
  await expect.poll(() => page.locator('video').evaluate(video => video.currentTime)).toBeCloseTo(3, 1)
  await openSavedProject(page)
  await expect.poll(() => page.locator('video').evaluate(video => video.currentTime)).toBe(0)
  await expect(page.locator('.transport-time')).toContainText('0:00')
  await expectFilledFilmstrip(page)
  await page.screenshot({ path: testInfo.outputPath('editor-preview.png'), fullPage: true })

  await page.getByRole('button', { name: '导出 MP4', exact: true }).click()
  await page.getByRole('button', { name: '选择位置并导出', exact: true }).click()
  await expect(page.getByText(/导出完成：/)).toBeVisible({ timeout: 60000 })
  const exported = await page.evaluate(() => ({ request: window.__editorMock.exportRequest, frames: window.__editorMock.frames, finished: window.__editorMock.finished }))
  expect(exported.finished).toBe(true)
  expect(exported.request).toMatchObject({ width, height, fps: 30, frameCount: 150 })
  expect(exported.frames).toHaveLength(150)
  expect(new Set(exported.frames.map(frame => frame.hash)).size).toBeGreaterThan(10)
  expect(errors).toEqual([])
})

test('navigation overview, preview quality, wheel navigation and separate click style controls', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await ensureEventTracks(page)
  await expect(page.locator('.keys .timeline-clip').first()).toHaveText('Ctrl + C')
  await expect(page.locator('.clicks .timeline-clip').last()).toHaveAttribute('title', /右键单击/)
  expect(await page.locator('.clicks .timeline-clip').last().evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(245, 158, 11)')
  await expect(page.getByLabel('全画面导航视图')).toBeVisible()
  await page.locator('.clicks .timeline-clip').first().click()
  await seekRuler(page, 1.5)
  await expect(page.locator('.navigation-view output')).toHaveText('1.80×')

  await page.getByRole('button', { name: '文件', exact: true }).click()
  await page.getByLabel('预览清晰度').selectOption('source')
  await expect(page.locator('.preview-frame > canvas')).toHaveJSProperty('width', 640)
  await page.getByLabel('预览清晰度').selectOption('360')
  await expect(page.locator('.preview-frame > canvas')).toHaveJSProperty('height', 360)
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: '光标', exact: true }).click()
  await page.locator('.cursor-section .more-details summary').click()
  // 左右键的样式分成两个标签页，先切到右键
  await page.getByRole('tab', { name: '右键', exact: true }).click()
  const right = page.locator('.click-effect-settings').last()
  await right.getByLabel('样式').selectOption('filled')
  await right.getByLabel('颜色', { exact: true }).fill('#ff0000')
  await right.getByRole('spinbutton', { name: '时长', exact: true }).fill('1.25')
  const saved = await saveSnapshot(page)
  expect(saved.cursor.clickEffects.right).toMatchObject({ style: 'filled', color: '#ff0000', duration: 1.25 })
  expect(saved.cursor.clickEffects.left.color).toBe('#5f93ff')

  const timeline = page.locator('.timeline-scroll')
  const box = await timeline.boundingBox()
  const oldWidth = await timeline.evaluate(e => e.scrollWidth)
  await page.mouse.move(box.x + box.width / 2, box.y + 35)
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -500); await page.keyboard.up('Control')
  await expect.poll(() => timeline.evaluate(e => e.scrollWidth)).toBeGreaterThan(oldWidth)
  const oldScroll = await timeline.evaluate(e => e.scrollLeft)
  await page.mouse.wheel(0, 120)
  await expect.poll(() => timeline.evaluate(e => e.scrollLeft)).toBeGreaterThan(oldScroll)
  await page.screenshot({ path: testInfo.outputPath('editor-navigation.png'), fullPage: true })
  expect(errors).toEqual([])
})

test('recorded cursor PNG is decoded and rendered using its recorded hotspot', async ({ page }) => {
  const errors = await launchEditor(page)
  const result = await page.evaluate(async () => {
    const engine = await import('/src/shared/editor/engine.ts')
    const pointer = document.createElement('canvas'); pointer.width = pointer.height = 12
    const ink = pointer.getContext('2d'); ink.fillStyle = '#ff0000'; ink.fillRect(0, 0, 12, 12)
    const p = engine.createProject({ path: window.__editorMock.sourcePath, width: 640, height: 360, duration: 5, fps: 30, cursorBaked: false }, [
      { event_type: 'move', timestamp: 0, x: 320, y: 180, cursor_state: 'hand', cursor_image: { image_data: pointer.toDataURL('image/png').split(',')[1], width: 12, height: 12, hotspot_x: 6, hotspot_y: 6, visible: true } },
    ])
    p.cursor.shadow = false
    await engine.prepareCursorImages(p)
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360
    const ctx = canvas.getContext('2d')
    engine.renderFrame(ctx, document.querySelector('video'), p, 1)
    return { pixel: Array.from(ctx.getImageData(320, 180, 1, 1).data), shape: p.cursor.shape }
  })
  expect(result.shape).toBe('system')
  expect(result.pixel).toEqual([255, 0, 0, 255])
  expect(errors).toEqual([])
})

test('minimalist layout fits viewport across timeline resizing and compact property editing', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const timeline = page.locator('.timeline')
  await expect(timeline).toBeVisible()
  await expect(page.locator('.navigation-source output')).toHaveText('640 × 360')
  const desktop = await timeline.boundingBox()
  expect(Math.round(desktop.y + desktop.height + 10)).toBe(900)
  const separator = page.getByRole('separator', { name: '调整时间轴高度' })
  const handle = await separator.boundingBox(), oldHeight = desktop.height
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down(); await page.mouse.move(handle.x + handle.width / 2, handle.y - 50, { steps: 5 }); await page.mouse.up()
  expect((await timeline.boundingBox()).height).toBeGreaterThan(oldHeight)
  await page.screenshot({ path: testInfo.outputPath('editor-layout-desktop.png'), fullPage: true })

  await page.setViewportSize({ width: 620, height: 720 })
  await expect(page.locator('.inspector')).not.toBeVisible()
  await page.getByRole('button', { name: '属性', exact: true }).click()
  await expect(page.locator('.inspector')).toBeVisible()
  await page.locator('.inspector .inspector-body').evaluate(el => { el.scrollTop = el.scrollHeight })
  await page.getByRole('button', { name: '收起属性面板' }).click()
  await expect(page.locator('.inspector')).not.toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('editor-layout-compact.png'), fullPage: true })

  await page.setViewportSize({ width: 390, height: 680 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  expect((await page.locator('.preview-stage').boundingBox()).height).toBeGreaterThan(80)
  expect(errors).toEqual([])
})

test('split panel width, file menu preview quality, pointer size wheel control and icon tooltips', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const divider = page.getByRole('separator', { name: '调整属性面板宽度' })
  const handle = await divider.boundingBox(), before = await page.locator('.inspector').boundingBox()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down(); await page.mouse.move(handle.x - 55, handle.y + handle.height / 2, { steps: 6 }); await page.mouse.up()
  expect((await page.locator('.inspector').boundingBox()).width).toBeGreaterThan(before.width + 40)

  await page.getByRole('button', { name: '文件', exact: true }).click()
  const popover = page.locator('.floating-popover')
  await expect(popover).toBeVisible()
  await expect(popover.getByLabel('预览清晰度')).toBeVisible()
  await expect(popover.getByRole('menuitem', { name: /保存工程/ })).toContainText('Ctrl+S')
  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)

  await expect(page.getByRole('button', { name: '框选放大', exact: true })).toHaveAttribute('title', '框选放大 (Z)')
  await page.getByRole('button', { name: '光标', exact: true }).click()
  const slider = page.getByRole('slider', { name: '鼠标大小' })
  await expect(slider).toHaveValue('28')
  await slider.hover(); await page.mouse.wheel(0, -120)
  await expect(slider).toHaveValue('29')
  const saved = await saveSnapshot(page)
  expect(saved.cursor.size).toBe(29)
  await page.screenshot({ path: testInfo.outputPath('editor-split-controls.png'), fullPage: true })
  expect(errors).toEqual([])
})

test('playback composes using presented video frames even with the hidden decoding video', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLVideoElement.prototype.requestVideoFrameCallback
    HTMLVideoElement.prototype.requestVideoFrameCallback = function(callback) {
      return original.call(this, (now, metadata) => {
        this.dataset.presentedTime = String(metadata.mediaTime)
        this.dataset.presentedFrames = String(metadata.presentedFrames)
        callback(now, metadata)
      })
    }
  })
  const errors = await launchEditor(page)
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect.poll(() => page.locator('video').evaluate(v => Number(v.dataset.presentedTime || 0))).toBeGreaterThan(0.4)
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  const value = await page.locator('video').evaluate(v => ({ presented: Number(v.dataset.presentedTime), frames: Number(v.dataset.presentedFrames) }))
  expect(value.frames).toBeGreaterThan(3)
  const text = await page.locator('.transport-time').first().innerText()
  const parts = text.split(' / ')[0].trim().split(':')
  const shownSeconds = Number(parts[0]) * 60 + Number(parts[1])
  expect(Math.abs(shownSeconds - Math.floor(value.presented))).toBeLessThanOrEqual(1)
  expect(errors).toEqual([])
})

test('modifier presses and shortcut chords use separate lanes and dropdown popups are styled', async ({ page }, testInfo) => {
  keyboardEvents.push(
    { key: 'ControlLeft', is_down: true, timestamp_ms: 2050 },
    { key: 'ControlLeft', is_down: false, timestamp_ms: 2450 },
    { key: 'ShiftLeft', is_down: true, timestamp_ms: 2100 },
    { key: 'ShiftLeft', is_down: false, timestamp_ms: 2400 },
    { key: 'MetaLeft', is_down: true, timestamp_ms: 2700 },
    { key: 'MetaLeft', is_down: false, timestamp_ms: 2900 },
    { key: 'AltLeft', is_down: true, timestamp_ms: 3200 },
    { key: 'AltLeft', is_down: false, timestamp_ms: 3400 },
  )
  try {
    const errors = await launchEditor(page)
    await ensureEventTracks(page)
    const modifier = page.locator('.keys .modifier-key').filter({ hasText: 'Ctrl' })
    await expect(modifier).toBeVisible()
    const chord = page.locator('.keys .timeline-clip').filter({ hasText: 'Ctrl + C' })
    const shift = page.locator('.keys .modifier-key').filter({ hasText: 'Shift' })
    const ctrlBox = await modifier.boundingBox(), shiftBox = await shift.boundingBox(), chordBox = await chord.boundingBox()
    expect(ctrlBox.y + ctrlBox.height).toBeLessThan(shiftBox.y)
    expect(shiftBox.y + shiftBox.height).toBeLessThan(chordBox.y)
    await expect(page.locator('.keys .modifier-key').filter({ hasText: 'Win' })).toBeVisible()
    await expect(page.locator('.keys .modifier-key').filter({ hasText: 'Alt' })).toBeVisible()

    await page.getByRole('button', { name: '镜头', exact: true }).click()
    await page.locator('.inspector .more-details summary').click()
    const select = page.getByRole('combobox', { name: '动画缓动' })
    await select.selectOption('spring')
    await expect(select).toHaveValue('spring')
    await page.screenshot({ path: testInfo.outputPath('editor-refined-dropdown.png'), fullPage: true })
    expect(errors).toEqual([])
  } finally { keyboardEvents.splice(4) }
})

test('live camera parameters update automatic clips immediately and persist across reopen', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  expect(await page.locator('.navigation-panel input[type=range]').count()).toBe(0)
  await page.getByRole('button', { name: '镜头', exact: true }).click()
  const before = await saveSnapshot(page)
  await page.locator('.inspector .more-details summary').click()
  const smooth = page.getByRole('slider', { name: '镜头平滑时长（毫秒）', exact: true })
  await expect(smooth).toHaveValue('450')
  await smooth.focus()
  for (let i = 0; i < 4; i++) await smooth.press('ArrowRight')
  const after = await saveSnapshot(page)
  expect(after.settings.transitionDuration).toBe(0.65)
  expect(after.cameras[0].transitionIn).toBe(0.65)
  expect(after.motions).toEqual(before.motions)
  await openSavedProject(page)
  await expect(smooth).toHaveValue('650')
  await page.screenshot({ path: testInfo.outputPath('editor-unified-animation.png'), fullPage: true })
  expect(errors).toEqual([])
})

test('shortcut duration determines clip width across zoom and timeline clips use clean rounded pills', async ({ page }, testInfo) => {
  keyboardEvents.push(
    { key: 'Ctrl+V', is_down: true, timestamp_ms: 1000 },
    { key: 'Ctrl+V', is_down: true, timestamp_ms: 1500 },
    { key: 'Ctrl+V', is_down: false, timestamp_ms: 3000 },
  )
  try {
    const errors = await launchEditor(page)
    await ensureEventTracks(page)
    const held = page.locator('.keys .timeline-clip').filter({ hasText: 'Ctrl + V' })
    await expect(held).toHaveCount(1)
    const short = page.locator('.keys .timeline-clip').filter({ hasText: 'Ctrl + C' })
    const slider = page.getByRole('slider', { name: '时间轴缩放', exact: true })
    for (const zoom of [200, 400]) {
      await slider.evaluate((el, val) => { el.value = String(val); el.dispatchEvent(new Event('input', { bubbles: true })) }, zoom)
      const trackWidth = (await page.locator('.keys .track-content').boundingBox()).width
      expect(Math.abs((await held.boundingBox()).width - trackWidth * 2 / duration)).toBeLessThan(1.5)
      expect(Math.abs((await short.boundingBox()).width - trackWidth * 0.2 / duration)).toBeLessThan(1.5)
    }
    await expect(held).toHaveAttribute('title', /2000 ms/)
    await held.click()
    await expect(page.locator('.selection-details').getByText('2000 ms', { exact: true })).toBeVisible()
    const radii = await page.locator('.cameras .timeline-clip, .keys .timeline-clip').evaluateAll(elements => elements.map(el => parseFloat(getComputedStyle(el).borderTopLeftRadius)))
    expect(radii.every(r => r >= 4)).toBe(true)
    await page.screenshot({ path: testInfo.outputPath('editor-held-shortcut.png'), fullPage: true })
    expect(errors).toEqual([])
  } finally { keyboardEvents.splice(4) }
})

test('inspector tabs remain fixed outside the scrolling property content', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  for (const [vw, vh] of [[1148, 683], [620, 720]]) {
    await page.setViewportSize({ width: vw, height: vh })
    if (vw <= 800) await page.getByRole('button', { name: '属性', exact: true }).click()
    await page.getByRole('button', { name: '光标', exact: true }).click()
    const details = page.locator('.cursor-section .more-details')
    if (!(await details.evaluate(el => el.hasAttribute('open')))) {
      await details.locator('summary').click()
    }
    const tabs = page.locator('.inspector-tabs'), body = page.locator('.inspector .inspector-body')
    const tabsBefore = await tabs.boundingBox(), content = await body.boundingBox()
    expect(content.y).toBeGreaterThanOrEqual(tabsBefore.y + tabsBefore.height - 1)
    expect(await page.locator('.inspector').evaluate(el => getComputedStyle(el).overflowY)).toBe('hidden')
    expect(await body.evaluate(el => getComputedStyle(el).overflowY)).toBe('auto')
    await body.hover(); await page.mouse.wheel(0, 1200)
    await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
    expect((await tabs.boundingBox()).y).toBe(tabsBefore.y)
    expect(await page.locator('.inspector').evaluate(el => el.scrollTop)).toBe(0)
    await expect(tabs).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`editor-fixed-properties-${vw}.png`), fullPage: true })
  }
  expect(errors).toEqual([])
})

test('selected zoom edits a crop directly, preserves timing and survives regeneration and reopen', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const original = await saveSnapshot(page)
  await page.locator('.cameras .timeline-clip').first().click()
  const crop = page.getByRole('button', { name: '移动取景框', exact: true })
  await expect(crop).toBeVisible()
  const box = await crop.boundingBox(), frame = await page.locator('.preview-frame').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + frame.width * 0.08, box.y + box.height / 2 + frame.height * 0.06, { steps: 8 }); await page.mouse.up()
  const moved = await saveSnapshot(page)
  const camera = moved.cameras.find(c => c.id === original.cameras[0].id)
  expect(camera.origin).toBe('manual')
  expect(camera.x).toBeGreaterThan(original.cameras[0].x)
  expect(camera.y).toBeGreaterThan(original.cameras[0].y)

  const handle = page.getByRole('button', { name: '调整取景框右下角', exact: true })
  const corner = await handle.boundingBox()
  await page.mouse.move(corner.x + 4, corner.y + 4); await page.mouse.down()
  await page.mouse.move(corner.x + 4 - frame.width * 0.08, corner.y + 4 - frame.height * 0.08, { steps: 8 }); await page.mouse.up()
  const resized = await saveSnapshot(page), edited = resized.cameras.find(c => c.id === camera.id)
  expect(edited.zoom).toBeGreaterThan(camera.zoom)
  expect(edited.start).toBe(camera.start); expect(edited.end).toBe(camera.end)
  expect(edited.transitionIn).toBe(camera.transitionIn); expect(edited.transitionOut).toBe(camera.transitionOut)
  expect(resized.clicks).toEqual(original.clicks); expect(resized.motions).toEqual(original.motions)

  await page.getByRole('button', { name: '撤销', exact: true }).click()
  expect((await saveSnapshot(page)).cameras.find(c => c.id === camera.id).zoom).toBeCloseTo(camera.zoom)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  expect((await saveSnapshot(page)).cameras.find(c => c.id === camera.id).zoom).toBeCloseTo(edited.zoom)
  await page.locator('.cameras .timeline-clip').first().click()
  await page.screenshot({ path: testInfo.outputPath('editor-crop-editing.png'), fullPage: true })
  await page.getByRole('button', { name: '完成取景调整', exact: true }).click()
  await expect(crop).toHaveCount(0)

  await page.getByRole('button', { name: '镜头', exact: true }).click()
  await page.getByRole('button', { name: '柔和', exact: true }).click()
  expect((await saveSnapshot(page)).cameras.find(c => c.id === camera.id)).toEqual(edited)
  await openSavedProject(page)
  expect((await saveSnapshot(page)).cameras.find(c => c.id === camera.id)).toEqual(edited)
  await page.locator('.cameras .timeline-clip').first().click()
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(crop).toHaveCount(0)
  expect(errors).toEqual([])
})

test('track toggles suspend effects, selected camera wheel changes zoom, and audio lanes use source streams', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await ensureEventTracks(page)
  const before = await saveSnapshot(page)
  await expect(page.locator('.audio-source-clip')).toHaveCount(2)
  await expect(page.locator('.audio-source-clip').first()).toContainText('系统音频')
  await expect(page.locator('.audio-source-clip').last()).toContainText('麦克风')

  await page.locator('.cameras .timeline-clip').first().click()
  const clip = page.locator('.cameras .timeline-clip').first()
  await clip.hover(); await page.mouse.wheel(0, -120)
  const wheeled = await saveSnapshot(page)
  expect(wheeled.cameras[0].zoom).toBeCloseTo(before.cameras[0].zoom + 0.1)
  expect(wheeled.cameras[0].origin).toBe('manual')
  await page.getByRole('button', { name: '完成取景调整', exact: true }).click()

  await page.getByRole('button', { name: '隐藏缩放效果', exact: true }).click()
  await expect(page.locator('.navigation-view output')).toHaveText('1.00×')
  const disabled = await saveSnapshot(page)
  expect(disabled.trackVisibility.cameras).toBe(false)
  expect(disabled.cameras).toEqual(wheeled.cameras)

  await page.getByRole('button', { name: '隐藏快捷键效果', exact: true }).click()
  expect((await saveSnapshot(page)).cursor.keyHints).toBe(false)

  await openSavedProject(page)
  await expect(page.getByRole('button', { name: '显示缩放效果', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '显示快捷键效果', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '显示缩放效果', exact: true }).click()
  await page.getByRole('button', { name: '显示快捷键效果', exact: true }).click()
  const restored = await saveSnapshot(page)
  expect(restored.trackVisibility.cameras).toBe(true)
  expect(restored.cursor.keyHints).toBe(true)
  await page.locator('.audio-source-clip').first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('editor-audio-tracks.png'), fullPage: true })
  expect(errors).toEqual([])
})

test('silent source omits empty audio rows to keep the timeline clean', async ({ page }) => {
  await launchEditor(page, 0)
  await expect(page.locator('.audio-source-clip')).toHaveCount(0)
  await expect(page.locator('.track.audio')).toHaveCount(0)
})

test('track labels resize, visibility controls are leftmost and each row height persists independently', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await ensureEventTracks(page)
  const original = await saveSnapshot(page)
  const cameraTrack = page.locator('.track.cameras'), keysTrack = page.locator('.track.keys')
  const toggle = await cameraTrack.locator('.track-toggle').boundingBox()
  const icon = await cameraTrack.locator('.track-toggle>svg').boundingBox()
  expect(icon.x).toBeGreaterThanOrEqual(toggle.x)
  expect(icon.x - toggle.x).toBeLessThan(20)

  const label = cameraTrack.locator('.track-label'), beforeLabel = await label.boundingBox()
  const column = page.getByRole('separator', { name: '调整轨道名称栏宽度', exact: true })
  const boundary = await column.boundingBox()
  await page.mouse.move(boundary.x + 3, boundary.y + 20); await page.mouse.down()
  await page.mouse.move(boundary.x + 63, boundary.y + 20, { steps: 8 }); await page.mouse.up()
  expect((await label.boundingBox()).width).toBeGreaterThan(beforeLabel.width + 50)
  const ruler = await page.locator('.ruler .track-content').boundingBox(), content = await cameraTrack.locator('.track-content').boundingBox()
  expect(Math.abs(ruler.x - content.x)).toBeLessThan(1)

  const before = await cameraTrack.boundingBox(), keysBefore = await keysTrack.boundingBox()
  const heightHandle = page.getByRole('separator', { name: '调整缩放轨道高度', exact: true })
  const edge = await heightHandle.boundingBox()
  await page.mouse.move(edge.x + 240, edge.y + 2); await page.mouse.down()
  await page.mouse.move(edge.x + 240, edge.y + 52, { steps: 8 }); await page.mouse.up()
  expect((await cameraTrack.boundingBox()).height).toBeGreaterThan(before.height + 40)
  expect((await keysTrack.boundingBox()).height).toBe(keysBefore.height)

  const stored = await page.evaluate(() => ({ labels: localStorage.getItem('editor_track_label_width'), heights: JSON.parse(localStorage.getItem('editor_track_heights')) }))
  expect(Number(stored.labels)).toBeGreaterThan(beforeLabel.width + 50)
  expect(stored.heights.cameras).toBeGreaterThan(before.height + 40)
  const saved = await saveSnapshot(page)
  expect(saved.cameras).toEqual(original.cameras)
  expect(saved.clicks).toEqual(original.clicks)
  await page.reload(); await expect(page.locator('.preview-loading')).toHaveCount(0)
  expect((await label.boundingBox()).width).toBeCloseTo(Number(stored.labels), 0)
  expect((await cameraTrack.boundingBox()).height).toBeCloseTo(stored.heights.cameras, 0)
  await page.screenshot({ path: testInfo.outputPath('editor-track-resizing.png'), fullPage: true })
  expect(errors).toEqual([])
})

test('navigator footer columns, centered playback toolbar, equal gutters and preview viewport zoom', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const view = await page.locator('.navigation-view').boundingBox(), source = await page.locator('.navigation-source').boundingBox()
  const image = await page.locator('.overview').boundingBox()
  expect(view.y).toBeGreaterThanOrEqual(image.y + image.height)
  expect(source.x).toBeGreaterThan(view.x + view.width)
  expect(source.y).toBe(view.y)

  for (const [vw, vh] of [[1280, 900], [1148, 683], [390, 680]]) {
    await page.setViewportSize({ width: vw, height: vh })
    const bar = await page.locator('.timeline-toolbar').boundingBox(), middle = await page.locator('.toolbar-center').boundingBox()
    if (vw > 720) {
      expect(Math.abs(middle.x + middle.width / 2 - (bar.x + bar.width / 2))).toBeLessThan(3)
    }
    if (vw > 800) {
      const nav = await page.locator('.navigation-panel').boundingBox(), preview = await page.locator('.preview-panel').boundingBox(), inspector = await page.locator('.inspector').boundingBox()
      expect(Math.round(preview.x - nav.x - nav.width)).toBe(10)
      expect(Math.round(inspector.x - preview.x - preview.width)).toBe(10)
    }
    expect((await page.getByRole('separator', { name: '调整时间轴高度', exact: true }).boundingBox()).height).toBe(10)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(vw)
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  // 快捷键 + / - / 0 放大缩小预览检视窗口并一键复位
  await expect(page.locator('.view-zoom-badge')).toHaveCount(0)
  await page.keyboard.press('=')
  await expect(page.locator('.view-zoom-badge')).toHaveText('120%')
  await page.keyboard.press('0')
  await expect(page.locator('.view-zoom-badge')).toHaveCount(0)

  const blocked = await page.locator('.preview-stage').evaluate(el => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -120 })
    el.dispatchEvent(event); return event.defaultPrevented
  })
  expect(blocked).toBe(true)
  await page.keyboard.press('0')

  const zoom = page.getByRole('slider', { name: '时间轴缩放', exact: true })
  const beforeZoom = Number(await zoom.inputValue())
  const track = await page.locator('.timeline-scroll').boundingBox()
  await page.mouse.move(track.x + 350, track.y + 15)
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.keyboard.up('Control')
  await expect.poll(async () => Number(await zoom.inputValue())).toBeGreaterThan(beforeZoom)

  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect.poll(() => page.locator('video').evaluate(v => v.currentTime)).toBeGreaterThan(0.1)
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await page.locator('.timeline-scroll').focus()
  await page.keyboard.press('Home')
  await expect.poll(() => page.locator('video').evaluate(v => v.currentTime)).toBe(0)
  expect(await page.locator('video').evaluate(v => v.paused)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('editor-balanced-layout.png'), fullPage: true })
  expect(errors).toEqual([])
})

test('shortcut property styles preview, render distinctly, undo and persist on reopen', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await ensureEventTracks(page)
  await page.locator('.keys .timeline-clip').first().click()
  await seekRuler(page, 2.2)
  await expect.poll(() => page.locator('video').evaluate(v => v.seeking ? -1 : v.currentTime)).toBeCloseTo(2.2, 1)
  await expect(page.getByRole('group', { name: '快捷键风格', exact: true })).toBeVisible()
  await expect(page.locator('.shortcut-style-card')).toHaveCount(17)
  await expect.poll(() => page.locator('.shortcut-style-card canvas').evaluateAll(canvases => new Set(canvases.map(canvas => canvas.toDataURL())).size)).toBe(17)

  // 选中了快捷键时样式只改选中的那几个；先点清除选择回到全局快捷键样式
  await expect(page.locator('.key-hint-target')).toHaveText('正在调整：所选的 1 个快捷键')
  await page.getByRole('button', { name: '清除选择', exact: true }).click()
  await expect(page.locator('.key-hint-target')).toHaveCount(0)

  const hashes = [], options = [['深色胶囊', 'dark'], ['深色键帽', 'keycaps-dark'], ['极简文字', 'minimal'], ['浅色键帽', 'keycaps-light']]
  for (const [label, value] of options) {
    const card = page.getByRole('button', { name: label, exact: true })
    await card.click(); await expect(card).toHaveAttribute('aria-pressed', 'true')
    expect((await saveSnapshot(page)).cursor.keyHintStyle).toBe(value)
    hashes.push(await page.locator('.preview-frame>canvas').evaluate(canvas => canvas.toDataURL()))
  }
  expect(new Set(hashes).size).toBe(4)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.getByRole('button', { name: '极简文字', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect(page.getByRole('button', { name: '浅色键帽', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await saveSnapshot(page)
  await page.screenshot({ path: testInfo.outputPath('editor-shortcut-styles.png'), fullPage: true })
  await openSavedProject(page)
  await expect(page.getByRole('button', { name: '浅色键帽', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const toggle = page.getByLabel('画面显示快捷键提示', { exact: true })
  await toggle.uncheck()
  expect((await saveSnapshot(page)).cursor.keyHints).toBe(false)
  await expect(page.getByRole('button', { name: '显示快捷键效果', exact: true })).toBeVisible()
  expect(errors).toEqual([])
})

test('reopening a project while the video is still seeking goes back to the start', async ({ page }) => {
  const errors = await launchEditor(page)
  await saveSnapshot(page)
  await seekRuler(page, 3)
  await expect.poll(() => page.locator('video').evaluate(v => v.seeking ? -1 : v.currentTime)).toBeCloseTo(3, 1)
  // 跳转没完成时，浏览器报告的就绪程度只有 1；保持这个状态，直到画面跳回开头
  await page.locator('video').evaluate(v => {
    const ready = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'readyState').get
    Object.defineProperty(v, 'readyState', { configurable: true, get() { return this.currentTime > 0 ? Math.min(1, ready.call(this)) : ready.call(this) } })
  })
  await openSavedProject(page)
  await expect.poll(() => page.locator('video').evaluate(v => v.currentTime)).toBe(0)
  await expect(page.locator('.preview-loading')).toHaveCount(0)
  await expect(page.locator('.transport-time')).toContainText('0:00')
  await expect(page.locator('.play-pill')).toBeEnabled()
  expect(errors).toEqual([])
})

test('cursor shapes are picked from visual cards, demo the press on hover, undo and persist', async ({ page }) => {
  const errors = await launchEditor(page)
  await page.getByRole('button', { name: '光标', exact: true }).click()
  const group = page.getByRole('group', { name: '鼠标外观', exact: true })
  await expect(group.locator('.shortcut-style-card')).toHaveCount(10)
  const card = group.getByRole('button', { name: '箭头 + 小鼠标', exact: true }), sample = card.locator('canvas')
  const picture = () => sample.evaluate(canvas => canvas.toDataURL())
  const rest = await picture()
  await card.hover()
  await expect.poll(picture, { intervals: [30] }).not.toBe(rest)
  // 演示一次之后回到弹起的样子
  await expect.poll(picture).toBe(rest)
  await card.click()
  await expect(card).toHaveAttribute('aria-pressed', 'true')
  expect((await saveSnapshot(page)).cursor.shape).toBe('mouse-3d')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(group.getByRole('button', { name: '自动还原录制指针', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(errors).toEqual([])
})

test('marquee selection applies live zoom only to selected clips, while global edits preserve manual clips', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const before = await saveSnapshot(page)
  const second = page.locator('.cameras .timeline-clip').nth(1)
  const track = await page.locator('.cameras .track-content').boundingBox(), end = await second.boundingBox()
  await page.mouse.move(track.x + 4, track.y + 1); await page.mouse.down()
  await page.mouse.move(end.x + end.width - 8, track.y + track.height - 1, { steps: 12 })
  await expect(page.locator('.timeline-marquee')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('editor-marquee-selection.png'), fullPage: true })
  await page.mouse.up()
  await expect(page.locator('.cameras .timeline-clip.chosen')).toHaveCount(2)

  // 框选两个镜头片段后，调节放大倍率即时仅作用于这两个所选片段
  const zoom = page.getByRole('slider', { name: '自动放大倍率', exact: true })
  await zoom.hover(); await page.mouse.wheel(0, -120)
  await expect(zoom).toHaveValue('1.9')
  const selected = await saveSnapshot(page)
  for (let i = 0; i < 2; i++) {
    expect(selected.cameras[i].zoom).toBe(1.9); expect(selected.cameras[i].origin).toBe('manual')
    for (const key of ['x', 'y', 'start', 'end', 'easing', 'transitionIn', 'transitionOut']) expect(selected.cameras[i][key]).toBe(before.cameras[i][key])
  }
  expect(selected.cameras[2]).toEqual(before.cameras[2]); expect(selected.settings).toEqual(before.settings)
  expect(selected.motions).toEqual(before.motions)

  // 按 Esc 取消选择后，再调全局倍率：只更新剩余自动片段，保留刚才手动调整的两个片段
  await page.keyboard.press('Escape')
  await expect(page.locator('.cameras .timeline-clip.chosen')).toHaveCount(0)
  await zoom.hover(); await page.mouse.wheel(0, -120); await page.mouse.wheel(0, -120)
  await expect(zoom).toHaveValue('2')
  const all = await saveSnapshot(page)
  expect(all.cameras.slice(0, 2)).toEqual(selected.cameras.slice(0, 2))
  expect(all.cameras[2].zoom).toBe(2); expect(all.settings.zoom).toBe(2)
  expect(all.motions).toEqual(before.motions)

  await openSavedProject(page)
  expect((await saveSnapshot(page)).cameras).toEqual(all.cameras)
  expect(errors).toEqual([])
})

test('multi-selected clips move and delete as one undo operation', async ({ page }) => {
  const errors = await launchEditor(page), before = await saveSnapshot(page)
  const clips = page.locator('.cameras .timeline-clip')
  await clips.nth(0).click(); await clips.nth(1).click({ modifiers: ['Control'] })
  await expect(page.locator('.cameras .chosen')).toHaveCount(2)
  const box = await clips.nth(0).boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 35, box.y + box.height / 2, { steps: 7 }); await page.mouse.up()
  const moved = await saveSnapshot(page), delta = moved.cameras[0].start - before.cameras[0].start
  expect(delta).toBeGreaterThan(0)
  expect(moved.cameras[1].start - before.cameras[1].start).toBeCloseTo(delta)
  expect(moved.cameras[2]).toEqual(before.cameras[2])
  await page.keyboard.press('Delete')
  const deleted = await saveSnapshot(page)
  expect(deleted.cameras).toHaveLength(1)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  expect((await saveSnapshot(page)).cameras).toEqual(moved.cameras)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  expect((await saveSnapshot(page)).cameras).toEqual(before.cameras)
  expect(errors).toEqual([])
})

test('time zoom keeps all row heights fixed and uses continuous thin playhead with minimalist ruler ticks', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const heights = () => page.locator('.timeline .track:not(.ruler)').evaluateAll(rows => rows.map(el => Math.round(el.getBoundingClientRect().height)))
  const before = await heights(), zoom = page.getByRole('slider', { name: '时间轴缩放', exact: true })
  for (const value of ['20', '400', '100']) {
    await zoom.evaluate((el, val) => { el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })) }, value)
    await expect.poll(heights).toEqual(before)
  }
  await expect(page.locator('.minor-tick').first()).toBeAttached()
  expect(await page.locator('.ruler .playhead').evaluate(el => getComputedStyle(el, '::before').borderRadius)).toBe('50%')
  expect(await page.locator('.cameras .track-content').evaluate(el => getComputedStyle(el).borderTopWidth)).toBe('0px')
  await expect(page.locator('.tick').first()).toHaveText(/^0:00(\.0)?$/)
  await page.screenshot({ path: testInfo.outputPath('editor-single-line-timeline.png'), fullPage: true })
  expect(errors).toEqual([])
})

test('screen hover decodes a large frame without seeking or stopping the player', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const strip = page.locator('.footage .track-content')
  await strip.hover({ position: { x: 180, y: 15 } })
  const popup = page.getByRole('img', { name: '屏幕轨道大图预览', exact: true })
  await expect(popup).toBeVisible()
  await expect(popup.locator('canvas')).toHaveAttribute('data-frame-time', /[0-9]/)
  expect((await popup.boundingBox()).width).toBeGreaterThan(250)
  expect(await page.locator('.decode-video').evaluate(el => el.currentTime)).toBe(0)
  const pixels = await popup.locator('canvas').evaluate(el => [...el.getContext('2d').getImageData(0, 0, el.width, el.height).data].some((v, i) => i % 4 !== 3 && v > 100))
  expect(pixels).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('editor-screen-hover.png'), fullPage: true })
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await strip.hover({ position: { x: 220, y: 15 } })
  await expect(popup.locator('canvas')).toHaveAttribute('data-frame-time', /[0-9]/)
  expect(await page.locator('.decode-video').evaluate(el => el.paused)).toBe(false)
  await page.mouse.move(5, 5)
  await expect(popup).toHaveCount(0)
  expect(errors).toEqual([])
})

test('trim start and end with I/O keys, drag handles, save and restore full length', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await page.locator('.timeline-scroll').focus()
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('i')
  await expect(page.locator('.transport-trim')).toContainText('保留')
  let saved = await saveSnapshot(page)
  expect(saved.trim.start).toBeCloseTo(1, 1)
  const full = saved.source.duration
  expect(saved.trim.end).toBeCloseTo(full, 3)
  // 终点：回到末尾再退一秒
  await page.keyboard.press('End'); await page.keyboard.press('Shift+ArrowLeft'); await page.keyboard.press('o')
  saved = await saveSnapshot(page)
  expect(saved.trim.end).toBeCloseTo(full - 1, 1)
  // Home / End 落在保留范围的两端
  await page.keyboard.press('Home')
  await expect(page.locator('.transport-time span').first()).toHaveText('0:01')
  expect(await page.locator('.trim-shade').count()).toBeGreaterThanOrEqual(4)
  await expect(page.locator('.trim-handle')).toHaveCount(2)
  await page.screenshot({ path: testInfo.outputPath('editor-trim.png'), fullPage: true })
  // 点“恢复完整时长”
  await page.getByRole('button', { name: '恢复完整时长' }).click()
  await expect(page.locator('.transport-trim')).toHaveCount(0)
  saved = await saveSnapshot(page)
  expect(saved.trim).toBeUndefined()
  expect(errors).toEqual([])
})

test('cut a middle section, adjust audio volume and mute, and open the shortcut list', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await page.locator('.timeline-scroll').focus()
  await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('x')
  let saved = await saveSnapshot(page)
  expect(saved.cuts).toHaveLength(1)
  expect(saved.cuts[0].start).toBeCloseTo(2, 1); expect(saved.cuts[0].end).toBeCloseTo(3, 1)
  await expect(page.locator('.transport-trim')).toContainText('0:04')
  await expect(page.locator('.trim-handle.cut')).toHaveCount(2)
  // 音量和静音
  const volume = page.getByRole('slider', { name: /音量$/ }).first()
  await volume.fill('50')
  await page.getByRole('button', { name: /^静音 / }).nth(1).click()
  saved = await saveSnapshot(page)
  expect(saved.audio['0']).toEqual({ volume: 0.5, muted: false })
  expect(saved.audio['1'].muted).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('editor-cut-audio.png'), fullPage: true })
  // 恢复被剪掉的一段
  await page.getByRole('button', { name: '恢复这一段' }).click()
  saved = await saveSnapshot(page)
  expect(saved.cuts).toBeUndefined()
  // 从文件菜单打开编辑器快捷键列表
  await clickFileMenu(page, '编辑器快捷键')
  const dialog = page.getByRole('dialog', { name: '编辑器快捷键' })
  await expect(dialog).toContainText('把播放头设为起点 / 终点')
  await expect(dialog).toContainText('放大 / 缩小预览视图')
  await page.screenshot({ path: testInfo.outputPath('editor-shortcuts.png'), fullPage: true })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(errors).toEqual([])
})

test('browser context menu is suppressed outside text inputs', async ({ page }) => {
  const errors = await launchEditor(page)
  const prevented = selector => page.locator(selector).first().evaluate(element => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    element.dispatchEvent(event)
    return event.defaultPrevented
  })
  expect(await prevented('.preview-stage')).toBe(true)
  expect(await prevented('.timeline')).toBe(true)
  expect(await prevented('.editor-header')).toBe(true)
  await page.evaluate(() => { const input = document.createElement('input'); input.type = 'text'; input.id = 'context-probe'; document.body.append(input) })
  expect(await prevented('#context-probe')).toBe(false)
  expect(errors).toEqual([])
})

test('dragging a clip edge snaps to the next clip and shows a guide line; Alt turns snapping off', async ({ page }) => {
  const errors = await launchEditor(page)
  const before = await saveSnapshot(page)
  const clips = page.locator('.timeline-clip[data-kind="cameras"]')
  const id = await clips.nth(0).getAttribute('data-id'), nextId = await clips.nth(1).getAttribute('data-id')
  const nextStart = before.cameras.find(camera => camera.id === nextId).start
  const next = await clips.nth(1).boundingBox()
  const handle = await clips.nth(0).locator('.resize-handle.right').boundingBox()
  const y = handle.y + handle.height / 2
  const edgeBox = () => page.locator(`.timeline-clip[data-id="${id}"] .resize-handle.right`).boundingBox()
  const endOf = async () => (await saveSnapshot(page)).cameras.find(camera => camera.id === id).end
  await page.mouse.move(handle.x + handle.width / 2, y)
  await page.keyboard.down('Alt')
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2 - 60, y, { steps: 6 })
  await expect(page.locator('.snap-guide')).toHaveCount(0)
  await page.mouse.up()
  await page.keyboard.up('Alt')
  const shortened = await endOf()
  expect(shortened).toBeLessThan(nextStart - 0.1)

  const edge = await edgeBox()
  await page.mouse.move(edge.x + edge.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(next.x - 5, y, { steps: 8 })
  await expect(page.locator('.snap-guide').first()).toBeVisible()
  await page.mouse.up()
  await expect(page.locator('.snap-guide')).toHaveCount(0)
  expect(await endOf()).toBe(nextStart)
  expect(errors).toEqual([])
})

test('shortcut hints: new styles, drag and resize in the preview without zooming viewport, and right-click sync', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await page.getByRole('button', { name: '叠加', exact: true }).click()
  await page.getByRole('button', { name: '快捷键提示', exact: true }).click()
  await expect(page.locator('.shortcut-style-card')).toHaveCount(17)
  await page.getByRole('button', { name: '霓虹', exact: true }).click()
  let saved = await saveSnapshot(page)
  expect(saved.cursor.keyHintStyle).toBe('neon')

  const box = page.locator('.key-hint-box')
  await expect(box).toBeVisible()
  const frame = await page.locator('.preview-frame canvas').boundingBox(), start = await box.boundingBox()
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(start.x + start.width / 2 - frame.width * 0.2, start.y + start.height / 2 - frame.height * 0.3, { steps: 6 })
  await page.mouse.up()
  saved = await saveSnapshot(page)
  expect(saved.cursor.keyHintLayout.x).toBeCloseTo(0.3, 1)
  expect(saved.cursor.keyHintLayout.y).toBeLessThan(0.75)
  expect(saved.keyHintOverrides).toBeUndefined()

  // 滚轮放大快捷键框，同时不冒泡触发预览检视窗缩放
  await box.hover(); await page.mouse.wheel(0, -120); await page.mouse.wheel(0, -120)
  await expect(page.locator('.view-zoom-badge')).toHaveCount(0)
  saved = await saveSnapshot(page)
  expect(saved.cursor.keyHintLayout.scale).toBeGreaterThan(1.1)
  await page.screenshot({ path: testInfo.outputPath('editor-key-hint.png'), fullPage: true })

  // 选中时间轴上的一个快捷键：只调整它自己
  const keys = page.locator('.timeline-clip[data-kind="keys"]')
  const firstId = await keys.nth(0).getAttribute('data-id'), secondId = await keys.nth(1).getAttribute('data-id')
  await keys.nth(0).click()
  await expect(page.locator('.key-hint-target')).toHaveText('正在调整：所选的 1 个快捷键')
  await page.getByRole('button', { name: '渐变胶囊', exact: true }).click()
  await page.getByRole('slider', { name: '快捷键提示大小' }).fill('200')
  saved = await saveSnapshot(page)
  expect(saved.keyHintOverrides[firstId].style).toBe('gradient')
  expect(saved.keyHintOverrides[firstId].scale).toBe(2)
  expect(saved.keyHintOverrides[secondId]).toBeUndefined()
  expect(saved.cursor.keyHintStyle).toBe('neon')

  // 再加选第二个（Ctrl 点击），在第一个上右键：同步到所选
  await keys.nth(1).click({ modifiers: ['ControlOrMeta'] })
  await keys.nth(0).click({ button: 'right' })
  await page.screenshot({ path: testInfo.outputPath('editor-key-menu.png'), fullPage: true })
  await page.getByRole('menuitem', { name: /同步到所选的 2 个快捷键/ }).click()
  saved = await saveSnapshot(page)
  expect(saved.keyHintOverrides[secondId]).toEqual(saved.keyHintOverrides[firstId])
  expect(saved.keyHintOverrides[secondId].style).toBe('gradient')

  // 右键：同步到全部 —— 变成全局设置，个别设置清空
  await keys.nth(0).click({ button: 'right' })
  await page.getByRole('menuitem', { name: /同步到全部快捷键/ }).click()
  saved = await saveSnapshot(page)
  expect(saved.keyHintOverrides).toBeUndefined()
  expect(saved.cursor.keyHintStyle).toBe('gradient')
  expect(saved.cursor.keyHintLayout.scale).toBe(2)

  // 清除选择后恢复默认位置和大小
  await page.getByRole('button', { name: '清除选择', exact: true }).click()
  await page.getByRole('button', { name: '恢复默认位置和大小' }).click()
  saved = await saveSnapshot(page)
  expect(saved.cursor.keyHintLayout).toBeUndefined()
  expect(errors).toEqual([])
})

test('layer tracks: add, add text, edit text, reorder, hide, lock, rename and delete', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const rowNames = () => page.locator('.timeline-scroll .track .track-label span').allTextContents()
  await page.getByRole('button', { name: '叠加', exact: true }).click()
  // 添加两条轨道：新轨道在时间轴上排在上面
  await page.getByRole('button', { name: '添加轨道', exact: true }).click()
  await page.getByRole('button', { name: '添加轨道', exact: true }).click()
  const names = await rowNames()
  expect(names.indexOf('图层 2')).toBeLessThan(names.indexOf('图层 1'))
  expect(names.indexOf('图层 1')).toBeLessThan(names.indexOf('文字'))
  let saved = await saveSnapshot(page)
  expect(saved.overlayTracks.map(track => track.name)).toEqual(['图层 1', '图层 2'])

  // 在“图层 1”上右键添加文字
  const layer1 = page.locator('.track[data-track^="overlay:"]').filter({ hasText: '图层 1' })
  await layer1.locator('.track-label').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '在这条轨道上添加文字' }).click()
  await expect(layer1.locator('.timeline-clip')).toHaveCount(1)
  const content = page.getByRole('textbox', { name: '文字内容' })
  await expect(content).toBeVisible()
  await content.fill('第一步：打开设置')
  await page.getByRole('slider', { name: '文字字号' }).fill('64')
  await page.getByRole('slider', { name: '文字水平位置' }).fill('30')
  saved = await saveSnapshot(page)
  expect(saved.overlayTracks[0].clips).toHaveLength(1)
  expect(saved.overlayTracks[0].clips[0]).toMatchObject({ text: '第一步：打开设置', fontSize: 64, x: 0.3 })
  expect(saved.annotations).toHaveLength(0)
  await expect(layer1.locator('.timeline-clip')).toContainText('第一步：打开设置')
  await page.screenshot({ path: testInfo.outputPath('editor-tracks.png'), fullPage: true })

  // 上移一层
  await layer1.locator('.track-label').click({ button: 'right' })
  await page.screenshot({ path: testInfo.outputPath('editor-track-menu.png'), fullPage: true })
  await page.getByRole('menuitem', { name: '上移一层' }).click()
  saved = await saveSnapshot(page)
  expect(saved.overlayTracks.map(track => track.name)).toEqual(['图层 2', '图层 1'])

  // 点轨道名称隐藏
  await layer1.locator('.track-label').click()
  saved = await saveSnapshot(page)
  expect(saved.overlayTracks[1].visible).toBe(false)
  await layer1.locator('.track-label').click()

  // 锁定后片段删不掉
  await layer1.locator('.track-label').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '锁定轨道' }).click()
  await layer1.locator('.timeline-clip').click()
  await page.keyboard.press('Delete')
  saved = await saveSnapshot(page)
  expect(saved.overlayTracks[1].locked).toBe(true)
  expect(saved.overlayTracks[1].clips).toHaveLength(1)
  await expect(content).toBeDisabled()

  // 重命名
  await layer1.locator('.track-label').click({ button: 'right' })
  const nameInput = page.getByRole('textbox', { name: '轨道名称' })
  await nameInput.fill('步骤说明'); await nameInput.press('Enter')
  saved = await saveSnapshot(page)
  expect(saved.overlayTracks[1].name).toBe('步骤说明')

  // 删除轨道；撤销恢复
  const renamed = page.locator('.track[data-track^="overlay:"]').filter({ hasText: '步骤说明' })
  await renamed.locator('.track-label').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '删除轨道' }).click()
  saved = await saveSnapshot(page)
  expect(saved.overlayTracks.map(track => track.name)).toEqual(['图层 2'])
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  saved = await saveSnapshot(page)
  expect(saved.overlayTracks.map(track => track.name)).toEqual(['图层 2', '步骤说明'])
  expect(errors).toEqual([])
})

test('media panel presets, transform box, shape tools and the pen create and edit layer clips', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const layers = async () => { const saved = await saveSnapshot(page); return [...saved.annotations, ...(saved.overlayTracks ?? []).flatMap(track => track.clips)] }
  // 媒体栏：花字预设
  await page.getByRole('tab', { name: '花字', exact: true }).click()
  await expect(page.locator('.media-card')).toHaveCount(10)
  await page.locator('.media-panel').getByRole('button', { name: '标题条', exact: true }).click()
  let clips = await layers()
  expect(clips).toHaveLength(1)
  expect(clips[0]).toMatchObject({ space: 'screen', fontSize: 64, style: { background: '#111827' }, animation: { in: 'slide' } })

  // 选中后预览里出现变换框；拖动移动
  const box = page.locator('.layer-box')
  await expect(box).toBeVisible()
  const frame = await page.locator('.preview-frame canvas').boundingBox()
  let rect = await box.boundingBox()
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await page.mouse.down(); await page.mouse.move(rect.x + rect.width / 2 + frame.width * 0.1, rect.y + rect.height / 2 + frame.height * 0.3, { steps: 5 }); await page.mouse.up()
  clips = await layers()
  expect(clips[0].x).toBeCloseTo(0.6, 1); expect(clips[0].y).toBeCloseTo(0.44, 1)

  // 拖角放大文字
  rect = await box.boundingBox()
  await page.mouse.move(rect.x + rect.width, rect.y + rect.height)
  await page.mouse.down(); await page.mouse.move(rect.x + rect.width + 40, rect.y + rect.height + 12, { steps: 4 }); await page.mouse.up()
  expect((await layers())[0].fontSize).toBeGreaterThan(64)

  // 拖上方的圆点旋转
  const dot = await page.locator('.layer-rotate').boundingBox(); rect = await box.boundingBox()
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2)
  await page.mouse.down(); await page.mouse.move(rect.x + rect.width / 2 + 80, rect.y + rect.height / 2 - 20, { steps: 5 }); await page.mouse.up()
  expect(Math.abs((await layers())[0].rotation)).toBeGreaterThan(20)

  // 属性面板：改入场动画
  await page.getByRole('combobox', { name: '入场' }).selectOption('pop')
  expect((await layers())[0].animation.in).toBe('pop')

  // 标注：序号自动递增
  await page.getByRole('tab', { name: '标注', exact: true }).click()
  const badge = page.locator('.media-panel').getByRole('button', { name: '序号', exact: true })
  await badge.click(); await badge.click()
  clips = await layers()
  expect(clips.filter(clip => clip.shape === 'badge').map(clip => clip.text)).toEqual(['1', '2'])

  // 形状工具：从标注菜单选矩形并在画面上拖出
  await chooseDrawTool(page, '矩形')
  await page.mouse.move(frame.x + frame.width * 0.1, frame.y + frame.height * 0.1)
  await page.mouse.down(); await page.mouse.move(frame.x + frame.width * 0.4, frame.y + frame.height * 0.3, { steps: 5 }); await page.mouse.up()
  clips = await layers()
  const drawn = clips.find(clip => clip.shape === 'rect')
  expect(drawn).toBeTruthy()
  expect(Math.abs(drawn.width)).toBeGreaterThan(0.05); expect(Math.abs(drawn.height)).toBeGreaterThan(0.03)
  await page.screenshot({ path: testInfo.outputPath('editor-layers.png'), fullPage: true })

  // 钢笔：点三个锚点，回车完成
  await chooseDrawTool(page, '钢笔')
  for (const [x, y] of [[0.2, 0.7], [0.4, 0.5], [0.6, 0.75]]) await page.mouse.click(frame.x + frame.width * x, frame.y + frame.height * y)
  await expect(page.locator('.pen-overlay circle')).toHaveCount(3)
  await page.keyboard.press('Enter')
  clips = await layers()
  const pathClip = clips.find(clip => clip.kind === 'path')
  expect(pathClip.nodes).toHaveLength(3)
  await expect(page.locator('.path-node')).toHaveCount(3)

  // 在预览里点一下形状就能选中它
  await page.mouse.click(frame.x + frame.width * 0.25, frame.y + frame.height * 0.1 + 2)
  await expect(page.getByRole('heading', { name: '矩形', exact: true })).toBeVisible()

  // 删除选中的图层；撤销恢复
  await page.locator('.timeline-scroll').focus()
  await page.keyboard.press('Delete')
  expect((await layers()).some(clip => clip.shape === 'rect')).toBe(false)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  expect((await layers()).some(clip => clip.shape === 'rect')).toBe(true)
  expect(errors).toEqual([])
})

test('layer clips are composited into exported frames and leave later frames untouched', async ({ page }) => {
  const errors = await launchEditor(page)
  const panel = page.locator('.media-panel')
  const exportFrames = async () => {
    await page.getByRole('button', { name: '导出 MP4', exact: true }).click()
    await page.getByRole('button', { name: '选择位置并导出', exact: true }).click()
    await expect(page.getByText(/导出完成：/)).toBeVisible({ timeout: 60000 })
    const result = await page.evaluate(() => ({ fps: window.__editorMock.exportRequest.fps, hashes: window.__editorMock.frames.map(frame => frame.hash), finished: window.__editorMock.finished }))
    await page.evaluate(() => { window.__editorMock.frames = [] })
    return result
  }
  const plain = await exportFrames()
  expect(plain.finished).toBe(true)

  await page.getByRole('tab', { name: '花字', exact: true }).click()
  await panel.getByRole('button', { name: '粗描边', exact: true }).click()
  await page.getByRole('tab', { name: '标注', exact: true }).click()
  await panel.getByRole('button', { name: '聚光灯', exact: true }).click()
  const layered = await exportFrames()
  expect(layered.finished).toBe(true)
  expect(layered.hashes).toHaveLength(plain.hashes.length)
  const frame = seconds => Math.round(seconds * layered.fps)
  expect(layered.hashes[frame(1.5)]).not.toBe(plain.hashes[frame(1.5)])
  expect(layered.hashes.slice(frame(3.8))).toEqual(plain.hashes.slice(frame(3.8)))

  await panel.getByRole('button', { name: '马赛克', exact: true }).click()
  const masked = await exportFrames()
  expect(masked.finished).toBe(true)
  expect(masked.hashes[frame(2)]).not.toBe(layered.hashes[frame(2)])
  expect(errors).toEqual([])
})

test('layer clips can be dragged to another track and duplicated', async ({ page }) => {
  const errors = await launchEditor(page)
  await page.getByRole('button', { name: '叠加', exact: true }).click()
  await page.getByRole('button', { name: '添加轨道', exact: true }).click()
  const layer1 = page.locator('.track[data-track^="overlay:"]').filter({ hasText: '图层 1' })
  const builtin = page.locator('.track[data-track="annotations"]')
  await builtin.locator('.track-label').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '在这条轨道上添加文字' }).click()
  await expect(builtin.locator('.timeline-clip')).toHaveCount(1)
  const clip = await builtin.locator('.timeline-clip').boundingBox(), target = await layer1.boundingBox()
  await page.mouse.move(clip.x + clip.width / 2, clip.y + clip.height / 2)
  await page.mouse.down(); await page.mouse.move(clip.x + clip.width / 2, target.y + target.height / 2, { steps: 6 }); await page.mouse.up()
  await expect(layer1.locator('.timeline-clip')).toHaveCount(1)
  await expect(builtin.locator('.timeline-clip')).toHaveCount(0)
  let saved = await saveSnapshot(page)
  expect(saved.annotations).toHaveLength(0); expect(saved.overlayTracks[0].clips).toHaveLength(1)
  expect(saved.overlayTracks[0].clips[0].start).toBeCloseTo(0, 2)

  await layer1.locator('.timeline-clip').click()
  await page.locator('.timeline-scroll').focus()
  await page.keyboard.press('ControlOrMeta+d')
  saved = await saveSnapshot(page)
  const clips = [...saved.annotations, ...saved.overlayTracks.flatMap(track => track.clips)]
  expect(clips).toHaveLength(2)
  const original = saved.overlayTracks[0].clips[0], copy = clips.find(item => item.id !== original.id)
  expect(copy.start).toBeCloseTo(original.start, 3); expect(copy.text).toBe(original.text)
  expect(copy.x).toBeGreaterThan(original.x)
  expect(saved.overlayTracks[0].clips).toHaveLength(1)
  expect(errors).toEqual([])
})

test('layer text is edited in place; pen anchors get handles; clips copy, paste, align and save as presets', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const layers = async () => { const saved = await saveSnapshot(page); return [...saved.annotations, ...(saved.overlayTracks ?? []).flatMap(track => track.clips)] }
  const frame = await page.locator('.preview-frame canvas').boundingBox()
  const box = page.locator('.layer-box')
  // ---- 双击文字直接修改 ----
  await page.getByRole('tab', { name: '花字', exact: true }).click()
  await page.locator('.media-panel').getByRole('button', { name: '便签', exact: true }).click()
  await expect(box).toBeVisible()
  await box.dblclick()
  const editor = page.locator('.layer-text-editor')
  await expect(editor).toBeFocused()
  await editor.fill('第一行\n第二行')
  await page.keyboard.press('Control+Enter')
  await expect(editor).toHaveCount(0)
  expect((await layers())[0].text).toBe('第一行\n第二行')

  await box.dblclick(); await editor.fill('不要这个'); await page.keyboard.press('Escape')
  expect((await layers())[0].text).toBe('第一行\n第二行')
  await box.dblclick(); await editor.fill(''); await page.mouse.click(frame.x + 4, frame.y + frame.height - 4)
  await expect(editor).toHaveCount(0)
  expect((await layers())[0].text).toBe('第一行\n第二行')

  await page.getByRole('button', { name: '撤销', exact: true }).click()
  expect((await layers())[0].text).toBe('在这里输入标注')
  await page.getByRole('button', { name: '重做', exact: true }).click()
  expect((await layers())[0].text).toBe('第一行\n第二行')

  // ---- 对齐：单个片段对齐到画面 ----
  await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height / 2)
  await expect(box).toBeVisible()
  await page.getByRole('button', { name: '左对齐', exact: true }).click()
  let rect = await box.boundingBox()
  expect(Math.abs(rect.x - frame.x)).toBeLessThan(8)
  await page.getByRole('button', { name: '底部对齐', exact: true }).click()
  rect = await box.boundingBox()
  expect(Math.abs(rect.y + rect.height - (frame.y + frame.height))).toBeLessThan(8)
  await page.getByRole('button', { name: '水平居中', exact: true }).click()
  rect = await box.boundingBox()
  expect(Math.abs(rect.x + rect.width / 2 - (frame.x + frame.width / 2))).toBeLessThan(4)
  await expect(page.getByRole('button', { name: '水平等距分布', exact: true })).toBeDisabled()

  // ---- 复制、粘贴、剪切 ----
  await page.locator('.timeline-scroll').focus()
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')
  let clips = await layers()
  expect(clips).toHaveLength(2)
  expect(clips[1].text).toBe(clips[0].text)
  expect(clips[1].id).not.toBe(clips[0].id)
  await page.keyboard.press('Control+x')
  expect(await layers()).toHaveLength(1)
  await page.keyboard.press('Control+v')
  expect(await layers()).toHaveLength(2)

  // ---- 保存为预设，在媒体栏里再用、删除 ----
  await page.getByRole('button', { name: '保存为预设', exact: true }).click()
  const mine = page.locator('.media-card.custom')
  await expect(mine).toHaveCount(1)
  await mine.locator('.asset-add').click()
  clips = await layers()
  expect(clips).toHaveLength(3)
  expect(clips[2].style).toMatchObject({ background: '#fff3bf' })
  await page.getByRole('tab', { name: '形状', exact: true }).click()
  await expect(mine).toHaveCount(0)
  await page.getByRole('tab', { name: '花字', exact: true }).click()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('shibacast.layerPresets')).length)).toBe(1)
  await mine.locator('.asset-remove').click()
  await expect(mine).toHaveCount(0)

  // ---- 钢笔：画好之后再调锚点和手柄 ----
  await chooseDrawTool(page, '钢笔')
  for (const [x, y] of [[0.2, 0.3], [0.5, 0.2], [0.8, 0.3], [0.8, 0.6]]) await page.mouse.click(frame.x + frame.width * x, frame.y + frame.height * y)
  await page.keyboard.press('Enter')
  const nodes = page.locator('.path-node'), handles = page.locator('.path-handle')
  await expect(nodes).toHaveCount(4)
  await expect(handles).toHaveCount(0)
  const pathClip = async () => (await layers()).find(clip => clip.kind === 'path')

  let node = await nodes.nth(1).boundingBox()
  await page.keyboard.down('Alt')
  await page.mouse.move(node.x + node.width / 2, node.y + node.height / 2)
  await page.mouse.down(); await page.mouse.move(node.x + 70, node.y + 5, { steps: 4 }); await page.mouse.up()
  await page.keyboard.up('Alt')
  await expect(handles).toHaveCount(2)
  let second = (await pathClip()).nodes[1]
  expect(second.outX).toBeGreaterThan(second.x)
  expect(second.inX + second.outX).toBeCloseTo(second.x * 2, 5)

  const out = await handles.nth(1).boundingBox()
  await page.mouse.move(out.x + out.width / 2, out.y + out.height / 2)
  await page.mouse.down(); await page.mouse.move(out.x, out.y + 60, { steps: 4 }); await page.mouse.up()
  second = (await pathClip()).nodes[1]
  expect(second.outY).toBeGreaterThan(second.y)
  expect(second.inY).toBeLessThan(second.y)
  await page.screenshot({ path: testInfo.outputPath('editor-pen-handles.png'), fullPage: true })

  node = await nodes.nth(1).boundingBox()
  await page.keyboard.down('Alt'); await page.mouse.click(node.x + node.width / 2, node.y + node.height / 2); await page.keyboard.up('Alt')
  await expect(handles).toHaveCount(0)
  expect((await pathClip()).nodes[1].outX).toBeUndefined()

  await nodes.nth(3).dblclick(); await expect(nodes).toHaveCount(3)
  await nodes.nth(2).dblclick(); await expect(nodes).toHaveCount(2)
  await nodes.nth(1).dblclick(); await expect(nodes).toHaveCount(2)
  expect(errors).toEqual([])
})

test('background music: add, adjust, shown on the timeline, sent with the export, removed and undone', async ({ page }) => {
  const errors = await launchEditor(page)
  await page.getByRole('tab', { name: '声音', exact: true }).click()
  const panel = page.locator('.music-panel')
  await panel.getByRole('button', { name: '导入自己的音乐', exact: true }).click()
  await expect(panel.locator('.music-card')).toBeVisible()
  let saved = await saveSnapshot(page)
  expect(saved.music).toMatchObject({ volume: 0.5, offset: 0, fadeIn: 1, fadeOut: 2, loop: true })
  expect(saved.music.duration).toBeGreaterThan(1)

  const bar = page.locator('.music-lane .music-bar')
  await expect(bar).toBeVisible()
  const lane = await page.locator('.music-lane .track-content').boundingBox(), full = await bar.boundingBox()
  expect(full.width).toBeGreaterThan(lane.width * 0.95)

  await panel.getByRole('spinbutton', { name: '背景音乐音量' }).fill('80')
  await panel.getByRole('checkbox', { name: '循环播放' }).click()
  saved = await saveSnapshot(page)
  expect(saved.music).toMatchObject({ volume: 0.8, loop: false })

  await page.evaluate(() => {
    window.__music = { plays: 0, pauses: 0, volume: -1, rate: 0 }
    const play = HTMLMediaElement.prototype.play, pause = HTMLMediaElement.prototype.pause
    HTMLMediaElement.prototype.play = function () { if (this.tagName === 'AUDIO') { window.__music.plays++; window.__music.volume = this.volume; window.__music.rate = this.playbackRate } return play.call(this) }
    HTMLMediaElement.prototype.pause = function () { if (this.tagName === 'AUDIO') window.__music.pauses++; return pause.call(this) }
  })
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__music.plays)).toBeGreaterThan(0)
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__music.pauses)).toBeGreaterThan(0)
  const heard = await page.evaluate(() => window.__music)
  expect(heard.volume).toBeGreaterThanOrEqual(0); expect(heard.volume).toBeLessThanOrEqual(0.8); expect(heard.rate).toBe(1)

  await page.getByRole('button', { name: '导出 MP4', exact: true }).click()
  await expect(page.getByText('有背景音乐或声音片段时，所有声音会混成一条音轨。')).toBeVisible()
  await page.getByRole('button', { name: '选择位置并导出', exact: true }).click()
  await expect(page.getByText(/导出完成：/)).toBeVisible({ timeout: 60000 })
  const request = await page.evaluate(() => window.__editorMock.exportRequest)
  expect(request.music).toMatchObject({ path: saved.music.path, volume: 0.8, offset: 0, fadeIn: 1, fadeOut: 2, loop: false })
  expect(request.music.duration).toBeGreaterThan(1)
  expect(request.music.duration).toBeLessThanOrEqual(request.frameCount / request.fps + 0.05)

  await panel.getByRole('button', { name: '移除背景音乐', exact: true }).click()
  await expect(page.locator('.music-lane')).toHaveCount(0)
  expect((await saveSnapshot(page)).music).toBeUndefined()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.locator('.music-lane')).toHaveCount(1)
  expect((await saveSnapshot(page)).music.volume).toBe(0.8)
  expect(errors).toEqual([])
})

test('built-in music: pick a category, preview, use, see the waveform, and rebuild a missing file', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await page.getByRole('tab', { name: '声音', exact: true }).click()
  const panel = page.locator('.music-panel'), drawn = locator => locator.evaluate(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n / (d.length / 4) })
  await panel.getByRole('radio', { name: '科技', exact: true }).click()
  await expect(panel.locator('.music-list li')).toHaveCount(3)
  // 曲库的波形不用等曲子生成
  expect(await drawn(panel.locator('.track-wave canvas').first())).toBeGreaterThan(0.1)
  await panel.getByRole('button', { name: '试听 数据脉冲', exact: true }).click()
  await expect(panel.getByRole('button', { name: '停止试听 数据脉冲', exact: true })).toBeVisible({ timeout: 40000 })
  await page.screenshot({ path: testInfo.outputPath('music-library.png') })
  // 播放视频时试听让开
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(panel.getByRole('button', { name: '试听 数据脉冲', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '暂停', exact: true }).click()

  await panel.getByRole('button', { name: '使用 数据脉冲', exact: true }).click()
  await expect(panel.locator('.music-card')).toBeVisible({ timeout: 40000 })
  const saved = await saveSnapshot(page), written = await page.evaluate(() => window.__editorMock.savedMusic)
  expect(written).toMatchObject({ id: 'tech-pulse-v1', tag: 'RIFF', rate: 44100 })
  expect(saved.music).toMatchObject({ name: '数据脉冲', library: 'tech-pulse', path: 'C:\\music\\tech-pulse-v1.wav', volume: 0.5, loop: true })
  expect(written.length).toBe(44 + Math.round(saved.music.duration * 44100) * 4)
  await expect(panel.getByRole('button', { name: '使用 数据脉冲', exact: true })).toBeDisabled()
  const wave = page.locator('.music-lane .music-bar canvas')
  await expect(wave).toBeVisible()
  expect(await drawn(wave)).toBeGreaterThan(0.05)
  // 点波形选起点
  const box = await panel.locator('.music-wave').boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  expect(Math.abs((await saveSnapshot(page)).music.offset - saved.music.duration / 2)).toBeLessThan(1)
  await page.locator('.music-lane').scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('music-used.png') })

  // 换一台电脑打开工程：文件不在，重新生成并改用新位置
  await page.evaluate(() => {
    const mock = window.__editorMock
    mock.musicFiles = {}; mock.savedMusic = null
    mock.projects[mock.projectPath] = { ...mock.savedProject, music: { ...mock.savedProject.music, path: 'D:\\old\\tech-pulse-v1.wav' } }
  })
  await clickFileMenu(page, /打开工程/)
  await expect.poll(() => page.evaluate(() => window.__editorMock.savedMusic?.id), { timeout: 40000 }).toBe('tech-pulse-v1')
  await expect.poll(async () => (await saveSnapshot(page)).music.path).toBe('C:\\music\\tech-pulse-v1.wav')
  expect(errors).toEqual([])
})

test('stage wallpapers: built-in pictures, system wallpapers and no leftover assets', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const corner = () => page.locator('.preview-frame > canvas').evaluate(c => Array.from(c.getContext('2d').getImageData(6, 6, 1, 1).data))
  await page.evaluate(() => {
    const paint = color => { const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 64, 40); return c.toDataURL('image/png') }
    window.__editorMock.wallpapers = [{ path: paint('#ff2020'), name: 'img0', current: true }, { path: paint('#2020ff'), name: 'img1', current: false }]
  })
  const modes = page.locator('.backdrop-mode-pills')
  await modes.getByRole('radio', { name: '壁纸', exact: true }).click()
  await expect(page.locator('.wallpaper-tile')).toHaveCount(18)
  await page.getByRole('radio', { name: '蓝潮', exact: true }).click()
  let saved = await saveSnapshot(page)
  expect(saved.scene3d).toMatchObject({ enabled: true, backdrop: 'wallpaper', wallpaper: 'tide' })
  const tide = await corner()
  expect(tide[2]).toBeGreaterThan(tide[0] + 40)
  await page.locator('.backdrop-block').screenshot({ path: testInfo.outputPath('wallpapers.png') })
  await page.screenshot({ path: testInfo.outputPath('wallpaper-stage.png') })
  await page.getByRole('radio', { name: '沙丘', exact: true }).click()
  await expect.poll(async () => { const [r, , b] = await corner(); return r > b + 20 }).toBe(true)

  await modes.getByRole('radio', { name: '图片', exact: true }).click()
  const system = page.getByRole('radiogroup', { name: '系统壁纸', exact: true })
  await system.getByRole('radio', { name: 'img0', exact: true }).click()
  await expect.poll(async () => { const [r, , b] = await corner(); return r > b + 100 }).toBe(true)
  await system.getByRole('radio', { name: 'img1', exact: true }).click()
  await expect.poll(async () => { const [r, , b] = await corner(); return b > r + 100 }).toBe(true)
  saved = await saveSnapshot(page)
  // 试过的第一张没有留在素材里
  expect(saved.assets).toHaveLength(1)
  expect(saved.scene3d).toMatchObject({ backdrop: 'image', backgroundImage: saved.assets[0].id })
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect.poll(async () => { const [r, , b] = await corner(); return r > b + 100 }).toBe(true)
  expect(errors).toEqual([])
})

test('enlarged pointers stay sharp: system picture when it matches, redrawn outline otherwise', async ({ page }) => {
  const errors = await launchEditor(page)
  const result = await page.evaluate(async () => {
    const engine = await import('/src/shared/editor/engine.ts')
    const arrow = (n, color) => { const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); g.scale(n / 32, n / 32); g.fillStyle = color; g.beginPath(); g.moveTo(4, 2); g.lineTo(28, 16); g.lineTo(4, 30); g.fill(); return c.toDataURL('image/png').split(',')[1] }
    const video = document.querySelector('video')
    /** 放大后的指针横切一行，数出半透明的过渡像素；draw 传 null 时量没有处理过的原图 */
    const soft = async (color, state, sharp) => {
      const p = engine.createProject({ path: 'x', width: 640, height: 360, duration: 5, fps: 30, cursorBaked: false }, [{ event_type: 'move', timestamp: 0, x: 320, y: 180, cursor_state: state, cursor_image: { image_data: arrow(32, color), width: 32, height: 32, hotspot_x: 16, hotspot_y: 16, visible: true } }])
      p.cursor.shadow = false; p.cursor.size = 120
      const asked = []
      await engine.prepareCursorImages(p, async name => { asked.push(name); return sharp ? { image_data: arrow(128, sharp) } : null })
      const c = document.createElement('canvas'); c.width = 1920; c.height = 1080
      const ctx = c.getContext('2d'), before = document.createElement('canvas'); before.width = 1920; before.height = 1080
      engine.renderFrame(ctx, video, p, 1)
      p.cursor.visible = false; engine.renderFrame(before.getContext('2d'), video, p, 1)
      const row = target => target.getContext('2d').getImageData(900, 540, 50, 1).data, a = row(c), b = row(before)
      const want = color.slice(1).match(/../g).map(h => parseInt(h, 16)); let count = 0
      for (let i = 0; i < a.length; i += 4) { const near = (x, y) => Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]) < 30, px = a.slice(i, i + 3); if (!near(px, want) && !near(px, b.slice(i, i + 3))) count++ }
      return { count, asked }
    }
    return { same: await soft('#ff0000', 'arrow', '#ff0000'), other: await soft('#00ff00', 'arrow', '#0000ff'), unknown: await soft('#ff00ff', 'unknown', null) }
  })
  // 32 像素的图放大四倍多，直接画过渡带有 5 像素以上
  expect(result.same.count).toBeLessThanOrEqual(3); expect(result.same.asked).toEqual(['arrow'])
  expect(result.other.count).toBeLessThanOrEqual(3)
  expect(result.unknown.count).toBeLessThanOrEqual(3); expect(result.unknown.asked).toEqual([])
  expect(errors).toEqual([])
})

test('3D showcase presets, ViewCube orthographic vertex snap, direct preview orbit drag and timeline 3D clips', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const gizmo = page.locator('.view-cube-gizmo')
  await expect(gizmo).toBeVisible()
  // ViewCube 底部不显示任何冗余描述或按钮，且六个面位于 CSS 3D preserve-3d 容器内
  expect(await gizmo.evaluate(el => el.children.length)).toBe(1)
  expect(await gizmo.locator('.cube-body').evaluate(el => getComputedStyle(el).transformStyle)).toBe('preserve-3d')
  await expect(gizmo.locator('.face-front .face-text')).toHaveText('正')

  const flatDataUrl = await page.locator('.preview-frame > canvas').evaluate(c => c.toDataURL())

  // 1. 一键三维动画预设
  await page.getByRole('button', { name: '跟随点击', exact: true }).click()
  let saved = await saveSnapshot(page)
  expect(saved.scene3d).toMatchObject({ enabled: true, preset: 'cinema', motion: 'cinema' })
  const cinemaDataUrl = await page.locator('.preview-frame > canvas').evaluate(c => c.toDataURL())
  expect(cinemaDataUrl).not.toBe(flatDataUrl)

  // 2. 点击三维立方体顶点，平滑切换为正交等轴测投影（orthographic: true）
  await gizmo.hover()
  const vertex = gizmo.locator('.vertex-spot').first()
  await expect(vertex).toBeVisible()
  await vertex.click()
  await page.waitForTimeout(260)
  saved = await saveSnapshot(page)
  expect(saved.scene3d.orthographic).toBe(true)
  expect(Math.abs(saved.scene3d.rotateX)).toBeCloseTo(22, 0)
  expect(Math.abs(saved.scene3d.rotateY)).toBeCloseTo(26, 0)

  // 3. 在预览画面直接拖拽旋转三维角度
  const canvasBox = await page.locator('.preview-frame > canvas').boundingBox()
  const beforeY = saved.scene3d.rotateY
  await page.mouse.move(canvasBox.x + canvasBox.width * 0.5, canvasBox.y + canvasBox.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(canvasBox.x + canvasBox.width * 0.5 + 80, canvasBox.y + canvasBox.height * 0.5 - 30, { steps: 6 })
  await page.mouse.up()
  saved = await saveSnapshot(page)
  expect(saved.scene3d.preset).toBe('custom')
  expect(saved.scene3d.rotateY).toBeGreaterThan(beforeY + 5)

  // 4. 移动录屏画面位置（点击左上角移动模式按钮直接拖拽移动，双击归中）
  const moveModeBtn = page.locator('.stage-mode-switch button').nth(1)
  await moveModeBtn.click()
  const centeredUrl = await page.locator('.preview-frame > canvas').evaluate(c => c.toDataURL())
  await page.mouse.move(canvasBox.x + canvasBox.width * 0.5, canvasBox.y + canvasBox.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(canvasBox.x + canvasBox.width * 0.68, canvasBox.y + canvasBox.height * 0.36, { steps: 6 })
  await page.mouse.up()
  saved = await saveSnapshot(page)
  expect(saved.scene3d.offsetX).toBeGreaterThan(0.12)
  expect(saved.scene3d.offsetY).toBeLessThan(-0.08)
  const shiftedUrl = await page.locator('.preview-frame > canvas').evaluate(c => c.toDataURL())
  expect(shiftedUrl).not.toBe(centeredUrl)
  // 双击移动模式按钮一键归中
  await moveModeBtn.dblclick()
  saved = await saveSnapshot(page)
  expect(saved.scene3d.offsetX).toBe(0)
  expect(saved.scene3d.offsetY).toBe(0)

  // 5. 在播放头添加局部三维动画片段并校验时间轴轨道
  await page.getByRole('button', { name: /从播放位置加一段角度变化/ }).click()
  await expect(page.locator('.track.scene3d .timeline-clip')).toHaveCount(1)
  saved = await saveSnapshot(page)
  expect(saved.scene3dClips).toHaveLength(1)

  // 6. 自定义舞台背景：切换自定义渐变与上传自定义图片背景（支持模糊与压暗调节，保存并重新打开一致）
  const beforeBgCorner = await page.locator('.preview-frame > canvas').evaluate(c => {
    const ctx = c.getContext('2d')
    return Array.from(ctx.getImageData(4, 4, 1, 1).data)
  })
  await page.locator('.backdrop-mode-pills').getByRole('radio', { name: '渐变', exact: true }).click()
  await page.getByLabel('起始色', { exact: true }).evaluate(el => {
    el.value = '#ff3366'
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.getByLabel('终止色', { exact: true }).evaluate(el => {
    el.value = '#2563eb'
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  saved = await saveSnapshot(page)
  expect(saved.scene3d).toMatchObject({ backdrop: 'gradient', backgroundColor: '#ff3366', backgroundColorEnd: '#2563eb' })
  const gradCorner = await page.locator('.preview-frame > canvas').evaluate(c => {
    const ctx = c.getContext('2d')
    return Array.from(ctx.getImageData(4, 4, 1, 1).data)
  })
  expect(gradCorner).not.toEqual(beforeBgCorner)

  // 生成一张纯青绿色壁纸 DataURL 并通过图片背景选择器导入
  await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 64
    c.height = 36
    const g = c.getContext('2d')
    g.fillStyle = '#00e5a3'
    g.fillRect(0, 0, 64, 36)
    window.__editorMock.pickedImage = c.toDataURL('image/png')
  })
  await page.locator('.backdrop-mode-pills').getByRole('radio', { name: '图片', exact: true }).click()
  await page.getByRole('button', { name: '选择背景图片', exact: true }).click()
  await page.getByRole('spinbutton', { name: '背景压暗', exact: true }).fill('10')
  saved = await saveSnapshot(page)
  expect(saved.scene3d.backdrop).toBe('image')
  expect(saved.scene3d.backgroundImage).toBeTruthy()
  expect(saved.assets?.length).toBe(1)
  const imgCorner = await page.locator('.preview-frame > canvas').evaluate(c => {
    const ctx = c.getContext('2d')
    return Array.from(ctx.getImageData(4, 4, 1, 1).data)
  })
  // 青绿色壁纸在 10% 压暗下 G 通道显著高于 R 通道
  expect(imgCorner[1]).toBeGreaterThan(160)
  expect(imgCorner[0]).toBeLessThan(30)

  await page.screenshot({ path: testInfo.outputPath('editor-3d-viewcube.png'), fullPage: true })
  expect(errors).toEqual([])
})

test('reference showcase features: ice-blue stage, macOS window frame, frosted focus card, speed ramp, auto SFX and 3D stack outro export', async ({ page }) => {
  const errors = await launchEditor(page)

  // 1. 一键冰川浅蓝舞台 + macOS 浅色窗口顶栏套壳 + 片尾 3D 卡片散落汇聚落版
  await page.getByRole('button', { name: '冰川浅蓝', exact: true }).click()
  await page.getByRole('radio', { name: 'macOS 浅色', exact: true }).click()
  await page.getByRole('checkbox', { name: '启用片尾 3D 品牌落版卡' }).click()
  await page.getByLabel('胶囊标签', { exact: true }).fill('Skill')
  await page.getByLabel('主标题', { exact: true }).fill('国创赛网评材料诊断')
  await page.getByLabel('副标题标语', { exact: true }).fill('理清项目事实，让修改有依据')

  // 2. 从媒体栏一键添加“景深浮卡”（毛玻璃背景虚化 + 选区浮起放大）
  await page.getByRole('tab', { name: '标注', exact: true }).click()
  await page.locator('.media-panel').getByRole('button', { name: '景深浮卡', exact: true }).click()

  // 3. 在时间轴添加区间变速快进片段并调为 4×
  await page.getByRole('button', { name: '添加区间快进', exact: true }).click()
  await expect(page.locator('.track.speed .timeline-clip')).toHaveCount(1)
  await page.locator('.speed-editor-card').getByRole('button', { name: '4×', exact: true }).click()
  await expect(page.locator('.track.speed .timeline-clip').first()).toContainText('4×')

  // 4. 开启键鼠与运镜自动配音效
  await page.getByRole('button', { name: '光标', exact: true }).click()
  await page.getByRole('checkbox', { name: '键鼠与运镜自动配音效' }).click()

  const saved = await saveSnapshot(page)
  expect(saved.scene3d).toMatchObject({ enabled: true, backdrop: 'ice', windowFrame: 'macos-light' })
  expect(saved.outroCard).toMatchObject({ enabled: true, style: 'stack', badge: 'Skill', title: '国创赛网评材料诊断' })
  expect(saved.speedClips).toHaveLength(1)
  expect(saved.speedClips[0].speed).toBe(4)
  expect(saved.sfx).toMatchObject({ enabled: true, typing: true, clicks: true, whoosh: true })

  // 5. 导出 MP4：校验分段变速音轨参数、自动合成的 WAV 音效负载，以及包含压缩时长 + 3s 片尾的总帧数
  await page.getByRole('button', { name: '导出 MP4', exact: true }).click()
  await page.getByRole('button', { name: '选择位置并导出', exact: true }).click()
  await expect(page.getByText(/导出完成：/)).toBeVisible({ timeout: 60000 })
  const exported = await page.evaluate(() => ({
    request: window.__editorMock.exportRequest,
    frameCount: window.__editorMock.frames.length,
    finished: window.__editorMock.finished,
  }))
  expect(exported.finished).toBe(true)
  expect(exported.request.audioTimedSegments?.some(seg => seg[2] === 4)).toBe(true)
  expect(exported.request.sfxWavBase64?.startsWith('UklGR')).toBe(true) // 'RIFF' in Base64
  // 5s 源视频中有一段 4× 快进（约缩短 1.65s）+ 3.0s 片尾 ≈ 6.35s * 30fps ≈ 191 帧
  expect(exported.frameCount).toBeGreaterThan(165)
  expect(exported.frameCount).toBeLessThan(230)
  expect(errors).toEqual([])
})

test('editor supports switching canvas size (portrait 9:16, square 1:1, orientation swap, custom size) and exports matching portrait frames', async ({ page }) => {
  const errors = await launchEditor(page)

  // 1. 通过舞台左上角画布比例下拉按钮切换到“竖屏 9:16”
  await page.locator('.stage-canvas-trigger').click()
  await page.locator('.canvas-popover').getByRole('radio', { name: /竖屏 9:16/ }).click()
  // 预览画布立即切换为竖屏比例（高 > 宽）
  await expect.poll(async () => {
    const box = await page.locator('.preview-frame > canvas').boundingBox()
    return box ? box.height / box.width : 0
  }).toBeGreaterThan(1.7)
  await page.keyboard.press('Escape')

  // 2. 右侧属性面板同步显示 1080 × 1920，并支持一键横竖互换与方形 1:1
  await expect(page.locator('.canvas-dims-badge')).toHaveText('1080 × 1920')
  await page.locator('.canvas-swap-btn').click()
  await expect(page.locator('.canvas-dims-badge')).toHaveText('1920 × 1080')
  await page.locator('.canvas-size-block').getByRole('radio', { name: '方形 1:1', exact: true }).click()
  await expect(page.locator('.canvas-dims-badge')).toHaveText('1080 × 1080')

  // 3. 切回竖屏 9:16 并验证工程保存和导出尺寸严格匹配竖屏（按 480p 短边缩放为 480 × 852 以加快测试）
  await page.locator('.canvas-size-block').getByRole('radio', { name: '竖屏 9:16', exact: true }).click()
  const saved = await saveSnapshot(page)
  expect(saved.canvas).toMatchObject({ preset: '9:16', width: 1080, height: 1920, fit: 'contain' })

  await page.getByRole('button', { name: '导出 MP4', exact: true }).click()
  await page.locator('.editor-modal label').filter({ hasText: '分辨率' }).locator('select').selectOption('480')
  await expect(page.locator('.editor-modal')).toContainText('480 × 852')
  await page.getByRole('button', { name: '选择位置并导出', exact: true }).click()
  await expect(page.getByText(/导出完成：/)).toBeVisible({ timeout: 60000 })
  const exported = await page.evaluate(() => ({ request: window.__editorMock.exportRequest, finished: window.__editorMock.finished }))
  expect(exported.finished).toBe(true)
  expect(exported.request).toMatchObject({ width: 480, height: 852 })
  expect(errors).toEqual([])
})

test('3D angle is one tap plus one slider, snaps straight, and going flat keeps the chosen background', async ({ page }) => {
  const errors = await launchEditor(page)
  const card = page.locator('.look-card'), look = name => card.getByRole('button', { name, exact: true })
  const shot = () => page.locator('.preview-frame > canvas').evaluate(c => c.toDataURL())
  await expect(look('平面')).toHaveAttribute('aria-pressed', 'true')
  await expect(card.getByRole('spinbutton')).toHaveCount(0)
  const original = await shot()

  // 点一个效果，再用唯一的滑条调程度；调完这个效果仍然是选中的
  await look('左侧靠前').click()
  const tilt = card.getByRole('spinbutton', { name: '倾斜程度', exact: true })
  await expect(tilt).toHaveValue('50')
  await tilt.fill('100'); await tilt.press('Enter')
  let scene = (await saveSnapshot(page)).scene3d
  expect(scene).toMatchObject({ enabled: true, preset: 'left', motion: 'none', rotateX: 12, rotateY: 36 })
  await expect(look('左侧靠前')).toHaveAttribute('aria-pressed', 'true')
  await look('缓慢环绕').click()
  await expect(look('缓慢环绕')).toHaveAttribute('aria-pressed', 'true')
  await expect(card.getByRole('spinbutton', { name: '摆动幅度', exact: true })).toBeVisible()

  // 没有加过装饰时，点“平面”就回到原始画面
  await look('平面').click()
  expect((await saveSnapshot(page)).scene3d.enabled).toBe(false)
  await expect.poll(shot).toBe(original)

  // 直接拖动画面：先转开，再拖到接近正面时自动对齐
  const box = await page.locator('.preview-frame > canvas').boundingBox()
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  await page.mouse.move(cx, cy); await page.mouse.down()
  await page.mouse.move(cx + 90, cy - 50, { steps: 6 })
  await expect(card.locator('.look-hint')).toContainText('手动调的角度')
  await page.mouse.move(cx + 8, cy - 6, { steps: 6 }); await page.mouse.up()
  scene = (await saveSnapshot(page)).scene3d
  expect([scene.rotateX, scene.rotateY]).toEqual([0, 0])
  await expect(look('平面')).toHaveAttribute('aria-pressed', 'true')

  // 选了背景以后再点“平面”，只转正，背景留着；“全部还原”才去掉
  await look('右侧靠前').click()
  await page.locator('.backdrop-mode-pills').getByRole('radio', { name: '渐变', exact: true }).click()
  await look('平面').click()
  scene = (await saveSnapshot(page)).scene3d
  expect(scene).toMatchObject({ enabled: true, backdrop: 'gradient', rotateX: 0, rotateY: 0, followIntensity: 0 })
  await expect(look('平面')).toHaveAttribute('aria-pressed', 'true')
  await card.getByRole('button', { name: '全部还原', exact: true }).click()
  await expect.poll(shot).toBe(original)
  expect(errors).toEqual([])
})

test('opening the 3D tab puts away the zoom frame so dragging the picture changes the angle', async ({ page }) => {
  await launchEditor(page)
  await page.locator('.track.cameras .timeline-clip').first().click()
  await expect(page.locator('.camera-crop-region')).toBeVisible()
  await page.locator('.inspector-tabs button').filter({ hasText: '三维' }).click()
  await expect(page.locator('.camera-crop-region')).toHaveCount(0)
  const box = await page.locator('.preview-frame > canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2, { steps: 6 }); await page.mouse.up()
  const saved = await saveSnapshot(page)
  expect(saved.scene3d.rotateY).toBeGreaterThan(10)
})

test('shapes and images on the tilted 3D stage match the drawn area and follow the pointer', async ({ page }) => {
  const errors = await launchEditor(page)
  await page.locator('.inspector-tabs button').filter({ hasText: '三维' }).click()
  await page.locator('.look-card').getByRole('button', { name: '俯视', exact: true }).click()
  const frame = await page.locator('.preview-frame canvas').boundingBox()
  const at = (x, y) => ({ x: frame.x + frame.width * x, y: frame.y + frame.height * y })
  const drag = async (a, b) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up() }
  const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  const corner = async name => { const box = await page.locator(`.layer-handle.${name}`).boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 } }
  const quad = async () => ({ nw: await corner('nw'), ne: await corner('ne'), se: await corner('se'), sw: await corner('sw') })
  const near = (a, b, limit = 3) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(limit)

  await chooseDrawTool(page, '矩形')
  const from = at(0.38, 0.5), to = at(0.6, 0.68)
  await drag(from, to)
  await expect(page.locator('.layer-box.tilted')).toBeVisible()
  let box = await quad()
  // 选中框是斜的，但四条边的中点落在框选的矩形上
  expect(Math.abs(box.ne.y - box.nw.y)).toBeGreaterThan(3)
  expect(Math.abs(middle(box.nw, box.ne).y - from.y)).toBeLessThan(3); expect(Math.abs(middle(box.sw, box.se).y - to.y)).toBeLessThan(3)
  expect(Math.abs(middle(box.nw, box.sw).x - from.x)).toBeLessThan(3); expect(Math.abs(middle(box.ne, box.se).x - to.x)).toBeLessThan(3)
  // 拖动和缩放都跟着指针走
  const grab = middle(box.nw, box.se)
  await drag(grab, { x: grab.x + 60, y: grab.y + 30 })
  await expect.poll(async () => (await corner('nw')).x - box.nw.x).toBeGreaterThan(50)
  box = await quad(); near(middle(box.nw, box.se), { x: grab.x + 60, y: grab.y + 30 })
  const target = { x: box.se.x + 40, y: box.se.y + 20 }
  await drag(box.se, target)
  await expect.poll(async () => (await corner('se')).x - box.se.x).toBeGreaterThan(30)
  near(await corner('se'), target)
  // 箭头的两端正好是画的起点和终点
  await chooseDrawTool(page, '箭头')
  const tail = at(0.35, 0.65), tip = at(0.6, 0.45)
  await drag(tail, tip)
  await expect.poll(async () => { const point = await corner('ne'); return Math.hypot(point.x - tip.x, point.y - tip.y) }).toBeLessThan(3)
  near(await corner('sw'), tail)
  // 图片：固定在成片画面上时是正的；改成跟随录屏内容后贴着画面倾斜，拖动和等比缩放都跟手
  await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 180
    const g = c.getContext('2d'); g.fillStyle = '#ff00ff'; g.fillRect(0, 0, 320, 180)
    window.__editorMock.pickedImage = c.toDataURL('image/png')
  })
  await page.getByRole('tab', { name: '素材', exact: true }).click()
  await page.locator('.media-card.import').filter({ hasText: '导入图片' }).click()
  await page.locator('.media-card.asset .asset-add').click()
  await expect(page.locator('.layer-box')).toBeVisible(); await expect(page.locator('.layer-box.tilted')).toHaveCount(0)
  await page.getByRole('combobox', { name: '位置跟随' }).selectOption('source')
  await expect(page.locator('.layer-box.tilted')).toBeVisible()
  const pixel = point => page.locator('.preview-frame > canvas').evaluate((el, [x, y]) => [...el.getContext('2d').getImageData(Math.round(x * el.width), Math.round(y * el.height), 1, 1).data.slice(0, 3)], [(point.x - frame.x) / frame.width, (point.y - frame.y) / frame.height])
  const towards = (from, to, part) => ({ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part })
  box = await quad()
  expect(Math.abs(box.ne.y - box.nw.y)).toBeGreaterThan(2)
  // 四个角往里一点都是图片的颜色，往外一点就不是了
  for (const [point, across] of [[box.nw, box.se], [box.ne, box.sw], [box.se, box.nw], [box.sw, box.ne]]) {
    expect(await pixel(towards(point, across, 0.05))).toEqual([255, 0, 255])
    expect(await pixel(towards(point, across, -0.05))).not.toEqual([255, 0, 255])
  }
  const hold = towards(box.nw, box.se, 0.5), corner0 = box.se
  await drag(hold, { x: hold.x - 50, y: hold.y - 40 })
  await expect.poll(async () => corner0.x - (await corner('se')).x).toBeGreaterThan(35)
  box = await quad()
  const wider = towards(box.nw, box.se, 1.2)
  await drag(box.se, wider)
  await expect.poll(async () => (await corner('se')).x - box.se.x).toBeGreaterThan(20)
  near(await corner('se'), wider, 6)
  expect(errors).toEqual([])
})

test('captions: import, edit text and time, restyle, shift, split, undo, and export with the video and as SRT', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const srt = '1\n00:00:00,500 --> 00:00:01,500\n第一句字幕\n\n2\n00:00:02,000 --> 00:00:03,000\n这是一句特别长的字幕用来检查自动换行会不会超出画面的左右两边所以要写得长一点再长一点\n\n3\n00:01:00,000 --> 00:01:02,000\n超出视频长度\n'
  await page.route('**/__captions.srt', route => route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: srt }))
  await page.getByRole('tab', { name: '字幕', exact: true }).click()
  const panel = page.locator('.subtitle-panel'), cues = panel.locator('.cue-list li')
  await panel.getByRole('button', { name: '导入字幕' }).click()
  await expect(cues).toHaveCount(2)
  await expect(page.getByText(/已导入 2 条字幕；1 条超出/)).toBeVisible()
  const captions = async () => (await saveSnapshot(page)).overlayTracks?.find(track => track.subtitle)?.clips.sort((a, b) => a.start - b.start)
  expect((await captions()).map(cue => [cue.start, cue.end])).toEqual([[0.5, 1.5], [2, 3]])

  // 改文字和时间；写错的时间恢复原样
  await cues.first().getByRole('textbox', { name: '字幕文字' }).fill('改过的字幕')
  const end = cues.first().getByRole('textbox', { name: '结束时间' })
  await end.fill('1.8'); await end.press('Enter'); await expect(end).toHaveValue('0:01.800')
  await end.fill('乱写'); await end.press('Enter'); await expect(end).toHaveValue('0:01.800')
  let saved = await captions()
  expect(saved[0]).toMatchObject({ text: '改过的字幕', start: 0.5, end: 1.8, space: 'screen', y: 0.8 })

  // 样式对全部生效
  await panel.getByRole('spinbutton', { name: '字幕字号' }).fill('56')
  await panel.getByRole('checkbox', { name: '文字底板' }).click()
  saved = await captions()
  expect(saved.map(cue => cue.fontSize)).toEqual([56, 56]); expect(saved.every(cue => !cue.style.background && cue.style.shadowColor)).toBe(true)
  await panel.getByRole('checkbox', { name: '文字底板' }).click()
  await seekRuler(page, 2.5)
  await expect(cues.nth(1)).toHaveClass(/current/)
  await page.waitForTimeout(400)
  await page.screenshot({ path: testInfo.outputPath('captions.png') })

  await panel.getByRole('button', { name: '全部推迟 0.5 秒' }).click()
  expect((await captions()).map(cue => +cue.start.toFixed(3))).toEqual([1, 2.5])
  await panel.getByRole('button', { name: '全部提前 0.5 秒' }).click()
  await seekRuler(page, 2.5)
  await cues.nth(1).getByRole('button', { name: '从播放头处分成两条' }).click()
  await expect(cues).toHaveCount(3)
  await cues.nth(1).getByRole('button', { name: '和下一条合并' }).click()
  await expect(cues).toHaveCount(2)
  // 新加的普通文字不会混进字幕轨
  await page.getByRole('tab', { name: '花字', exact: true }).click()
  await page.locator('.navigation-panel .media-panel button, .navigation-panel [data-preset]').first().click()
  expect(await captions()).toHaveLength(2)
  await page.getByRole('tab', { name: '字幕', exact: true }).click()

  await panel.getByRole('button', { name: '导出 SRT' }).click()
  await expect.poll(() => page.evaluate(() => window.__editorMock.savedText)).toContain('00:00:00,500 --> 00:00:01,800\n改过的字幕')
  await panel.getByRole('button', { name: '全部清除' }).click()
  await expect(cues).toHaveCount(0)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(cues).toHaveCount(2)
  expect(errors).toEqual([])
})

test('sound clips: import at the playhead, drag, trim, adjust, split, play, export, delete and undo', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await page.getByRole('tab', { name: '声音', exact: true }).click()
  await seekRuler(page, 1)
  const panel = page.locator('.sound-panel'), bars = page.locator('.sound-lane .sound-bar')
  await panel.getByRole('button', { name: '导入声音', exact: true }).click()
  await expect(bars).toHaveCount(1)
  const sounds = async () => (await saveSnapshot(page)).sounds
  let [sound] = await sounds()
  expect(sound.start).toBeCloseTo(1, 1); expect(sound.length).toBeCloseTo(duration, 1)
  const lane = await page.locator('.sound-lane .track-content').boundingBox(), perSecond = lane.width / duration
  await expect(bars.first()).toBeInViewport()
  const drag = async (x, dx) => { const box = await bars.first().boundingBox(); await page.mouse.move(x(box), box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(x(box) + dx, box.y + box.height / 2, { steps: 5 }); await page.mouse.up() }
  // 裁短结尾、移动、裁掉开头
  await drag(box => box.x + box.width - 3, -perSecond * 2)
  ;[sound] = await sounds(); expect(sound.length).toBeCloseTo(2, 1)
  await drag(box => box.x + box.width / 2, perSecond)
  ;[sound] = await sounds(); expect(sound.start).toBeCloseTo(2, 1); expect(sound.length).toBeCloseTo(2, 1)
  await drag(box => box.x + 3, perSecond * 0.5)
  ;[sound] = await sounds(); expect(sound.start).toBeCloseTo(2.5, 1); expect(sound.offset).toBeCloseTo(0.5, 1); expect(sound.length).toBeCloseTo(1.5, 1)
  await panel.getByRole('spinbutton', { name: '声音音量' }).fill('60')
  await panel.getByRole('spinbutton', { name: '声音淡入时长' }).fill('0.5')
  ;[sound] = await sounds(); expect(sound).toMatchObject({ volume: 0.6, fadeIn: 0.5 })
  await page.screenshot({ path: testInfo.outputPath('sounds.png') })

  // 播放到声音的位置才响
  await page.evaluate(() => { window.__plays = []; const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (this.tagName === 'AUDIO') window.__plays.push([this.currentTime, this.volume]); return play.call(this) } })
  await seekRuler(page, 2)
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__plays.length)).toBeGreaterThan(0)
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  const [at, volume] = await page.evaluate(() => window.__plays[0])
  expect(at).toBeGreaterThan(0.4); expect(volume).toBeLessThanOrEqual(0.6)

  await seekRuler(page, 3)
  await panel.getByRole('button', { name: '从播放头处切开' }).click()
  await expect(bars).toHaveCount(2)
  const parts = await sounds(); expect(parts.reduce((sum, part) => sum + part.length, 0)).toBeCloseTo(1.5, 1)
  // 选中后按删除键，可以撤销
  await bars.nth(1).click(); await page.keyboard.press('Delete'); await expect(bars).toHaveCount(1)
  await page.getByRole('button', { name: '撤销', exact: true }).click(); await expect(bars).toHaveCount(2)

  await page.getByRole('button', { name: '导出 MP4', exact: true }).click()
  await page.getByRole('button', { name: '选择位置并导出', exact: true }).click()
  await expect(page.getByText(/导出完成：/)).toBeVisible({ timeout: 60000 })
  const request = await page.evaluate(() => window.__editorMock.exportRequest)
  expect(request.sounds).toHaveLength(2)
  expect(request.sounds[0].at).toBeCloseTo(2.5, 1); expect(request.sounds[0]).toMatchObject({ volume: 0.6, fadeIn: 0.5 })
  expect(request.sounds[1].offset).toBeGreaterThan(request.sounds[0].offset)
  expect(errors).toEqual([])
})
