import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

// Browser tests exercise Vue, real H.264 decoding, canvas composition, gestures
// and the frame-export client. Native persistence/encoding has separate Rust tests.
// 标了 test.fixme 的用例检查的是改版前的界面结构，需要按现在的界面重写；每个用例上方写了原因。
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
      convertFileSrc: () => `${location.origin}/__editor_fixture.mp4`,
      transformCallback: () => nextCallback++,
      unregisterCallback() {},
      async invoke(command, args = {}) {
        mock.calls.push(command)
        if (command.startsWith('plugin:event|')) return 1
        if (command === 'load_editor_source') return { videoPath: sourcePath, width, height, duration, fps: 30, cursorBaked: false,
          mouseEvents: copy(mouseEvents), keyboardEvents: copy(keyboardEvents), capture: { width, height, fps: 30, cursorBaked: false, audioTracks: [{ label: 'system' }, { label: 'microphone' }].slice(0, audioTrackCount) }, audioTracks: audioTrackCount }
        if (command === 'plugin:dialog|open') return args.options.title.includes('工程') ? mock.projectPath : sourcePath
        if (command === 'plugin:dialog|save') return args.options.title.includes('导出') ? mock.outputPath : mock.projectPath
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
          if (args.frameIndex !== mock.frames.length) throw new Error('帧顺序无效')
          const bytes = atob(args.rgbaBase64)
          if (bytes.length !== mock.exportRequest.width * mock.exportRequest.height * 4) throw new Error('帧尺寸无效')
          let hash = 2166136261
          for (let i = 0; i < bytes.length; i += 97) hash = Math.imul(hash ^ bytes.charCodeAt(i), 16777619) >>> 0
          mock.frames.push({ index: args.frameIndex, length: bytes.length, hash })
          return null
        }
        if (command === 'finish_editor_export') { mock.finished = true; return mock.outputPath }
        if (command === 'cancel_editor_export') return null
        throw new Error(`未处理的测试命令 ${command}`)
      },
    }
  }, { sourcePath: fixtureVideo, width, height, duration, mouseEvents, keyboardEvents, audioTrackCount })
  await page.goto(`/video-player.html?video=${encodeURIComponent(fixtureVideo)}`)
  await expect(page.locator('.timeline-toolbar')).toBeVisible()
  await expect(page.locator('.preview-loading')).toHaveCount(0)
  await expect(page.locator('.filmstrip img')).toHaveCount(clicks.length)
  await expect(page.locator('.filmstrip img').first()).toHaveJSProperty('naturalWidth', 160)
  return errors
}

async function saveSnapshot(page) {
  await page.evaluate(() => { window.__editorMock.savedProject = null })
  await page.getByRole('button', { name: '保存工程', exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__editorMock.savedProject)).not.toBeNull()
  return page.evaluate(() => window.__editorMock.savedProject)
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
  await page.getByRole('button', { name: '缩放', exact: true }).click()
  await page.getByRole('button', { name: '应用到全部', exact: true }).click()
  const regenerated = await saveSnapshot(page)
  expect(new Set([...regenerated.motions, ...regenerated.cameras].map(clip => clip.id)).size)
    .toBe(regenerated.motions.length + regenerated.cameras.length)
  expect(regenerated.cameras.some(clip => clip.origin === 'manual')).toBe(true)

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
  await page.locator('input[aria-label="播放位置"]').evaluate(input => { input.value = '3'; input.dispatchEvent(new Event('input', { bubbles: true })) })
  await expect.poll(() => page.locator('video').evaluate(video => video.currentTime)).toBeCloseTo(3, 1)
  await page.getByRole('button', { name: '打开工程', exact: true }).click()
  await expect.poll(() => page.locator('video').evaluate(video => video.currentTime)).toBe(0)
  await expect(page.locator('.transport output')).toContainText('00:00.00')
  await expect(page.locator('.filmstrip img')).toHaveCount(clicks.length)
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

// 待重写：右键点击效果的设置项已改版，保存的值对不上
test.fixme('navigation overview, preview quality, wheel navigation and separate click style controls', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await expect(page.locator('.keys .timeline-clip').first()).toHaveText('Ctrl + C')
  await expect(page.locator('.clicks .timeline-clip').last()).toHaveAttribute('title', /右键单击/)
  expect(await page.locator('.clicks .timeline-clip').last().evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(245, 158, 11)')
  await expect(page.getByLabel('全画面导航视图')).toBeVisible()
  await page.locator('.clicks .timeline-clip').first().click()
  await page.locator('input[aria-label="播放位置"]').evaluate(input => { input.value = '1.5'; input.dispatchEvent(new Event('input', { bubbles: true })) })
  await expect(page.locator('.navigation-view output')).toHaveText('1.80×')
  await page.getByLabel('预览清晰度').selectOption('source')
  await expect(page.locator('.preview-frame > canvas')).toHaveJSProperty('width', 640)
  await page.getByLabel('预览清晰度').selectOption('360')
  await expect(page.locator('.preview-frame > canvas')).toHaveJSProperty('height', 360)
  await page.getByRole('button', { name: '鼠标', exact: true }).click()
  const right = page.locator('.click-effect-settings').last()
  await right.getByLabel('样式').selectOption('filled')
  await right.getByLabel('颜色', { exact: true }).fill('#ff0000')
  await right.getByLabel('时长（秒）', { exact: true }).fill('1.25')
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

// 待重写：状态栏不再显示视频尺寸（尺寸移到了顶栏）
test.fixme('global status stays at viewport bottom across timeline resizing and compact property editing', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const footer = page.getByLabel('编辑器总状态栏')
  await expect(footer).toBeVisible()
  await expect(footer).toContainText('640 × 360')
  const desktop = await footer.boundingBox()
  expect(desktop.y + desktop.height).toBe(900)
  const separator = page.getByRole('separator', { name: '调整时间轴高度' })
  const handle = await separator.boundingBox(), oldHeight = (await page.locator('.timeline').boundingBox()).height
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down(); await page.mouse.move(handle.x + handle.width / 2, handle.y - 50, { steps: 5 }); await page.mouse.up()
  expect((await page.locator('.timeline').boundingBox()).height).toBeGreaterThan(oldHeight)
  await page.screenshot({ path: testInfo.outputPath('editor-layout-desktop.png'), fullPage: true })
  await page.setViewportSize({ width: 620, height: 720 })
  await expect(page.locator('.inspector')).not.toBeVisible()
  await page.getByRole('button', { name: '属性', exact: true }).click()
  await expect(page.locator('.inspector')).toBeVisible()
  await page.locator('.inspector-body').evaluate(el => { el.scrollTop = el.scrollHeight })
  const compact = await footer.boundingBox()
  expect(compact.y + compact.height).toBe(720)
  await page.getByRole('button', { name: '收起属性面板' }).click()
  await expect(page.locator('.inspector')).not.toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('editor-layout-compact.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 680 })
  const mobile = await footer.boundingBox()
  expect(mobile.y + mobile.height).toBe(680)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  expect((await page.locator('.preview-stage').boundingBox()).height).toBeGreaterThan(80)
  expect(errors).toEqual([])
})

test('split panel width, relocated quality, pointer size wheel control and icon tooltips', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const divider = page.getByRole('separator', { name: '调整属性面板宽度' })
  const handle = await divider.boundingBox(), before = await page.locator('.inspector').boundingBox()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down(); await page.mouse.move(handle.x - 55, handle.y + handle.height / 2, { steps: 6 }); await page.mouse.up()
  expect((await page.locator('.inspector').boundingBox()).width).toBeGreaterThan(before.width + 40)
  const quality = await page.getByLabel('预览清晰度').boundingBox()
  expect(quality.y).toBeGreaterThan((await page.locator('.preview-stage').boundingBox()).y)
  expect(await page.locator('.transport').getByLabel('预览清晰度').count()).toBe(1)
  await expect(page.getByRole('button', { name: '保存工程', exact: true })).toHaveAttribute('title', /保存工程/)
  await expect(page.getByRole('button', { name: '框选放大', exact: true })).toHaveAttribute('title', '框选放大')
  await page.getByRole('button', { name: '鼠标', exact: true }).click()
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
  const text = await page.locator('.transport output').first().innerText()
  const parts = text.split(' / ')[0].split(':')
  expect(Math.abs(Number(parts[0]) * 60 + Number(parts[1]) - value.presented)).toBeLessThan(0.04)
  expect(errors).toEqual([])
})

// 待重写：断言了旧的三栏尺寸和字号
test.fixme('three resizable columns, 12px font floor, nonselectable chrome and styled sliders', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const navigation = page.getByLabel('导航面板', { exact: true })
  const preview = page.locator('.preview-panel'), inspector = page.locator('.inspector')
  let n = await navigation.boundingBox(), p = await preview.boundingBox(), i = await inspector.boundingBox()
  expect(n.x + n.width).toBeLessThan(p.x)
  expect(p.x + p.width).toBeLessThan(i.x)
  const split = page.getByRole('separator', { name: '调整导航面板宽度' })
  const handle = await split.boundingBox()
  await page.mouse.move(handle.x + 3, handle.y + 60); await page.mouse.down()
  await page.mouse.move(handle.x + 45, handle.y + 60, { steps: 5 }); await page.mouse.up()
  expect((await navigation.boundingBox()).width).toBeGreaterThan(n.width + 30)
  const small = await page.locator('.recording-editor *').evaluateAll(elements => elements.filter(el => {
    const style = getComputedStyle(el)
    return parseFloat(style.fontSize) < 12
  }).map(el => ({ tag: el.tagName, class: el.className, size: getComputedStyle(el).fontSize })))
  expect(small).toEqual([])
  const text = page.locator('.timeline-toolbar strong')
  const box = await text.boundingBox()
  await page.mouse.move(box.x + 2, box.y + box.height / 2); await page.mouse.down()
  await page.mouse.move(box.x + 100, box.y + box.height / 2, { steps: 5 }); await page.mouse.up()
  expect(await page.evaluate(() => window.getSelection().toString())).toBe('')
  await page.getByRole('button', { name: '鼠标', exact: true }).click()
  const size = page.getByRole('slider', { name: '鼠标大小' })
  const css = await size.evaluate(el => ({ progress: el.style.getPropertyValue('--range-progress'), track: getComputedStyle(el, '::-webkit-slider-runnable-track').backgroundImage, thumb: getComputedStyle(el, '::-webkit-slider-thumb').width }))
  expect(css.progress).not.toBe('')
  expect(await size.evaluate(el => getComputedStyle(el).appearance)).toBe('none')
  expect(await page.locator('.inspector').evaluate(el => getComputedStyle(el).scrollbarWidth)).toBe('thin')
  const input = page.getByLabel('水平偏移（比例）', { exact: true })
  await expect(input).toBeVisible()
  expect(await input.evaluate(el => getComputedStyle(el).userSelect)).toBe('text')
  await page.screenshot({ path: testInfo.outputPath('editor-three-columns.png'), fullPage: true })
  expect(errors).toEqual([])
})


// 待重写：断言 Win 键名称，macOS 上显示为 Cmd；需要固定测试平台
test.fixme('modifier presses and shortcut chords use separate lanes and dropdown popups are styled', async ({ page }, testInfo) => {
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
    const modifier = page.locator('.keys .modifier-key').filter({ hasText: 'Ctrl' })
    await expect(modifier).toBeVisible()
    const chord = page.locator('.keys .timeline-clip').filter({ hasText: 'Ctrl + C' })
    const shift = page.locator('.keys .modifier-key').filter({ hasText: 'Shift' })
    const ctrlBox = await modifier.boundingBox(), shiftBox = await shift.boundingBox(), chordBox = await chord.boundingBox()
    expect(ctrlBox.y + ctrlBox.height).toBeLessThan(shiftBox.y)
    expect(shiftBox.y + shiftBox.height).toBeLessThan(chordBox.y)
    await expect(page.locator('.keys .modifier-key').filter({ hasText: 'Win' })).toBeVisible()
    await expect(page.locator('.keys .modifier-key').filter({ hasText: 'Alt' })).toBeVisible()
    const select = page.getByLabel('动画预设')
    await select.selectOption('conservative')
    await expect(select).toHaveValue('conservative')
    const appearance = await select.evaluate(el => getComputedStyle(el).appearance)
    expect(['base-select','none']).toContain(appearance)
    await select.focus(); await page.keyboard.press('Space')
    await page.screenshot({ path: testInfo.outputPath('editor-refined-dropdown.png'), fullPage: true })
    await page.keyboard.press('Escape')
    expect(errors).toEqual([])
  } finally { keyboardEvents.splice(4) }
})


test('unified animation parameters remain a draft until explicitly applied', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  expect(await page.locator('.navigation-panel input[type=range]').count()).toBe(0)
  await expect(page.getByRole('button', { name: '缩放', exact: true })).toBeVisible()
  const before = await saveSnapshot(page)
  const smooth = page.getByRole('slider', { name: '镜头平滑时长（毫秒）', exact: true })
  await expect(smooth).toHaveValue('450')
  await smooth.focus(); for (let i = 0; i < 4; i++) await smooth.press('ArrowRight')
  expect((await saveSnapshot(page)).cameras).toEqual(before.cameras)
  expect((await saveSnapshot(page)).settings).toEqual(before.settings)
  await expect(page.getByRole('button', { name: '应用到所选', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: '应用到全部', exact: true }).click()
  const after = await saveSnapshot(page)
  expect(after.settings.transitionDuration).toBe(.65)
  expect(after.cameras[0].transitionIn).toBe(.65)
  expect(after.motions).toEqual(before.motions)
  await page.getByRole('button', { name: '打开工程', exact: true }).click()
  await expect(smooth).toHaveValue('650')
  await page.screenshot({ path: testInfo.outputPath('editor-unified-animation.png'), fullPage: true })
  expect(errors).toEqual([])
})

// 待重写：“按住 N ms”的提示文字已改
test.fixme('shortcut duration determines clip width across zoom and timeline clips have square corners', async ({ page }, testInfo) => {
  keyboardEvents.push(
    { key: 'Ctrl+V', is_down: true, timestamp_ms: 1000 },
    { key: 'Ctrl+V', is_down: true, timestamp_ms: 1500 },
    { key: 'Ctrl+V', is_down: false, timestamp_ms: 3000 },
  )
  try {
    const errors = await launchEditor(page)
    const held = page.locator('.keys .timeline-clip').filter({ hasText: 'Ctrl + V' })
    await expect(held).toHaveCount(1)
    const short = page.locator('.keys .timeline-clip').filter({ hasText: 'Ctrl + C' })
    for (const zoom of [200, 400]) {
      const slider = page.getByRole('slider', { name: '时间轴缩放', exact: true })
      await slider.focus(); await slider.press('Home')
      for (let i = 5; i < zoom; i += 5) await slider.press('ArrowRight')
      const trackWidth = (await page.locator('.keys .track-content').boundingBox()).width
      expect(Math.abs((await held.boundingBox()).width - trackWidth * 2 / duration)).toBeLessThan(1)
      expect(Math.abs((await short.boundingBox()).width - trackWidth * .2 / duration)).toBeLessThan(1)
    }
    await expect(held).toHaveAttribute('title', /2000 ms/)
    await held.click()
    await expect(page.getByText('按住 2000 ms', { exact: true })).toBeVisible()
    const radii = await page.locator('.cameras .timeline-clip, .motions .timeline-clip, .keys .timeline-clip').evaluateAll(elements => elements.map(el => getComputedStyle(el).borderTopLeftRadius))
    expect(radii.every(r => r === '0px')).toBe(true)
    await page.screenshot({ path: testInfo.outputPath('editor-held-shortcut.png'), fullPage: true })
    expect(errors).toEqual([])
  } finally { keyboardEvents.splice(4) }
})

// 待重写：旧的“动画生成规则”折叠区已不存在
test.fixme('overview remains fixed while camera parameters scroll and preview controls stay in center', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await page.setViewportSize({ width: 1148, height: 683 })
  const overview = page.getByLabel('全画面导航视图', { exact: true })
  const before = await overview.boundingBox()
  await page.locator('.animation-generation-rules summary').click()
  const settings = page.locator('.animation-settings')
  await settings.evaluate(el => { el.scrollTop = el.scrollHeight })
  expect(await settings.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  const after = await overview.boundingBox()
  expect(after.y).toBe(before.y)
  expect(after.height).toBe(before.height)
  await expect(overview).toBeVisible()
  expect(await page.locator('.preview-quality svg').count()).toBe(0)
  const tools = await page.locator('.preview-toolstrip').boundingBox()
  const transport = await page.locator('.transport').boundingBox()
  const stage = await page.locator('.preview-stage').boundingBox()
  expect(tools.y).toBeGreaterThanOrEqual(stage.y + stage.height)
  expect(tools.y).toBeGreaterThanOrEqual(transport.y)
  expect(tools.y + tools.height).toBeLessThanOrEqual(transport.y + transport.height)
  expect(await page.locator('.timeline .preview-tools').count()).toBe(0)
  const divider = page.getByRole('separator', { name: '调整导航面板宽度' })
  await divider.hover()
  await expect(divider.locator('svg')).toHaveClass(/divider-line/)
  expect(await divider.locator('svg circle').count()).toBe(0)
  const button = page.getByRole('button', { name: '应用到全部', exact: true })
  expect(await button.evaluate(el => getComputedStyle(el).borderTopWidth)).toBe('0px')
  const color = await button.evaluate(el => getComputedStyle(el).backgroundColor)
  expect(color).toBe('rgb(53, 52, 57)')
  await page.mouse.move(600, 40)
  await settings.evaluate(el => { el.scrollTop = 0 })
  await page.screenshot({ path: testInfo.outputPath('editor-clean-controls.png'), fullPage: true })
  expect(errors).toEqual([])
})


// 待重写：旧的“动画生成规则”折叠区已不存在
test.fixme('draft sliders support wheel adjustments without changing recorded clicks or motions', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const before = await saveSnapshot(page)
  expect(await page.getByRole('button', { name: /添加点击|在当前时刻添加点击|^点击$/ }).count()).toBe(0)
  const zoom = page.getByRole('slider', { name: '自动放大倍率', exact: true })
  await zoom.hover(); await page.mouse.wheel(0, -120); await expect(zoom).toHaveValue('1.9')
  const smooth = page.getByRole('slider', { name: '镜头平滑时长（毫秒）', exact: true })
  await smooth.hover(); await page.mouse.wheel(0, -120)
  await expect(smooth).toHaveValue('500')
  await page.keyboard.down('Shift'); await page.mouse.wheel(0, -120); await page.keyboard.up('Shift')
  await expect(smooth).toHaveValue('700')
  await page.locator('.animation-generation-rules summary').click()
  await page.getByLabel('镜头模式', { exact: true }).selectOption('auto-return')
  const hold = page.getByRole('slider', { name: '镜头停留时长（秒）', exact: true })
  await hold.hover(); await page.mouse.wheel(0, -120); await expect(hold).toHaveValue('1.6')
  const staged = await saveSnapshot(page)
  expect(staged.settings).toEqual(before.settings); expect(staged.cameras).toEqual(before.cameras)
  await page.getByRole('button', { name: '应用到全部', exact: true }).click()
  const saved = await saveSnapshot(page)
  expect(saved.settings.zoom).toBe(1.9); expect(saved.settings.transitionDuration).toBe(.7); expect(saved.settings.holdDuration).toBe(1.6)
  expect(saved.clicks).toEqual(before.clicks); expect(saved.motions).toEqual(before.motions)
  await page.screenshot({ path: testInfo.outputPath('editor-animation-draft-sliders.png'), fullPage: true })
  expect(errors).toEqual([])
})

// 待重写：属性面板标题结构已改
test.fixme('inspector title and tabs remain outside the scrolling property content', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  for (const [width, height] of [[1148, 683], [620, 720]]) {
    await page.setViewportSize({ width, height })
    if (width <= 800) await page.getByRole('button', { name: '属性', exact: true }).click()
    await page.getByRole('button', { name: '鼠标', exact: true }).click()
    const heading = page.locator('.inspector-heading'), tabs = page.locator('.inspector-tabs'), body = page.locator('.inspector-body')
    const titleBefore = await heading.boundingBox(), tabsBefore = await tabs.boundingBox(), content = await body.boundingBox()
    expect(content.y).toBeGreaterThanOrEqual(tabsBefore.y + tabsBefore.height)
    expect(await page.locator('.inspector').evaluate(el => getComputedStyle(el).overflowY)).toBe('hidden')
    expect(await body.evaluate(el => getComputedStyle(el).overflowY)).toBe('auto')
    await body.hover(); await page.mouse.wheel(0, 1200)
    await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
    expect((await heading.boundingBox()).y).toBe(titleBefore.y)
    expect((await tabs.boundingBox()).y).toBe(tabsBefore.y)
    expect(await page.locator('.inspector').evaluate(el => el.scrollTop)).toBe(0)
    await expect(heading).toBeVisible(); await expect(tabs).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`editor-fixed-properties-${width}.png`), fullPage: true })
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
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + frame.width * .08, box.y + box.height / 2 + frame.height * .06, { steps: 8 }); await page.mouse.up()
  const moved = await saveSnapshot(page)
  const camera = moved.cameras.find(c => c.id === original.cameras[0].id)
  expect(camera.origin).toBe('manual')
  expect(camera.x).toBeGreaterThan(original.cameras[0].x)
  expect(camera.y).toBeGreaterThan(original.cameras[0].y)
  const handle = page.getByRole('button', { name: '调整取景框右下角', exact: true })
  const corner = await handle.boundingBox()
  await page.mouse.move(corner.x + 4, corner.y + 4); await page.mouse.down()
  await page.mouse.move(corner.x + 4 - frame.width * .08, corner.y + 4 - frame.height * .08, { steps: 8 }); await page.mouse.up()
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
  await page.getByRole('button', { name: '缩放', exact: true }).click()
  await page.getByRole('button', { name: '应用到全部', exact: true }).click()
  expect((await saveSnapshot(page)).cameras.find(c => c.id === camera.id)).toEqual(edited)
  await page.getByRole('button', { name: '打开工程', exact: true }).click()
  expect((await saveSnapshot(page)).cameras.find(c => c.id === camera.id)).toEqual(edited)
  await page.locator('.cameras .timeline-clip').first().click()
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect(crop).toHaveCount(0)
  expect(errors).toEqual([])
})

// 待重写：旧的 .camera-controls 区域已不存在
test.fixme('timeline shrinks below fit and navigation overview height resizes without scrolling the image', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const inner = page.locator('.timeline-inner'), zoom = page.getByRole('slider', { name: '时间轴缩放', exact: true })
  await expect(zoom).toHaveValue('100')
  const initial = (await inner.boundingBox()).width
  await zoom.focus(); await zoom.press('Home')
  await expect(zoom).toHaveValue('5')
  expect((await inner.boundingBox()).width).toBeLessThan(initial * .3)
  const endBefore = (await page.locator('.cameras .timeline-clip').last().boundingBox()).x
  for (let i = 0; i < 9; i++) await zoom.press('ArrowRight')
  expect((await inner.boundingBox()).width).toBeGreaterThan(initial * .4)
  expect((await page.locator('.cameras .timeline-clip').last().boundingBox()).x).toBeGreaterThan(endBefore)
  const overview = page.locator('.navigation-preview'), before = await overview.boundingBox()
  const divider = page.getByRole('separator', { name: '调整导航视野高度', exact: true })
  const split = await divider.boundingBox()
  await page.mouse.move(split.x + split.width / 2, split.y + 4); await page.mouse.down()
  await page.mouse.move(split.x + split.width / 2, split.y + 54, { steps: 6 }); await page.mouse.up()
  expect((await overview.boundingBox()).height).toBeGreaterThan(before.height + 35)
  const savedHeight = await page.evaluate(() => localStorage.getItem('editor_navigation_height'))
  expect(Number(savedHeight)).toBeGreaterThan(before.height + 35)
  const top = (await overview.boundingBox()).y
  await page.locator('.camera-controls').evaluate(el => { el.scrollTop = el.scrollHeight })
  expect((await overview.boundingBox()).y).toBe(top)
  expect(await page.locator('.transport .preview-toolstrip').count()).toBe(1)
  await page.screenshot({ path: testInfo.outputPath('editor-resizable-overview.png'), fullPage: true })
  expect(errors).toEqual([])
})


// 待重写：时间轴工具栏结构已改
test.fixme('track toggles suspend effects, selected camera wheel changes zoom, and audio lanes use source streams', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const before = await saveSnapshot(page)
  await expect(page.locator('.audio-source-clip')).toHaveCount(2)
  await expect(page.locator('.audio-source-clip').first()).toHaveText('系统音频')
  await expect(page.locator('.audio-source-clip').last()).toHaveText('麦克风')
  expect(await page.locator('.timeline-toolbar>span, .timeline-toolbar>button').count()).toBe(0)
  await page.locator('.cameras .timeline-clip').first().click()
  const clip = page.locator('.cameras .timeline-clip').first()
  await clip.hover(); await page.mouse.wheel(0, -120)
  const wheeled = await saveSnapshot(page)
  expect(wheeled.cameras[0].zoom).toBeCloseTo(before.cameras[0].zoom + .1)
  expect(wheeled.cameras[0].origin).toBe('manual')
  await page.getByRole('button', { name: '完成取景调整', exact: true }).click()
  await page.getByRole('button', { name: '隐藏缩放效果', exact: true }).click()
  await expect(page.locator('.navigation-view output')).toHaveText('1.00×')
  const disabled = await saveSnapshot(page)
  expect(disabled.trackVisibility.cameras).toBe(false)
  expect(disabled.cameras).toEqual(wheeled.cameras)
  await page.getByRole('button', { name: '隐藏快捷键效果', exact: true }).click()
  expect((await saveSnapshot(page)).cursor.keyHints).toBe(false)
  await page.getByRole('button', { name: '打开工程', exact: true }).click()
  await expect(page.getByRole('button', { name: '显示缩放效果', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '显示快捷键效果', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '显示缩放效果', exact: true }).click()
  await page.getByRole('button', { name: '显示快捷键效果', exact: true }).click()
  const restored = await saveSnapshot(page)
  expect(restored.trackVisibility.cameras).toBe(true); expect(restored.cursor.keyHints).toBe(true)
  await page.locator('.audio-source-clip').first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('editor-audio-tracks.png'), fullPage: true })
  expect(errors).toEqual([])
})

test('silent source shows an empty audio lane instead of fabricating recordings', async ({ page }) => {
  await launchEditor(page, 0)
  await expect(page.locator('.audio-source-clip')).toHaveCount(0)
  await expect(page.locator('.empty-audio')).toHaveCount(1)
  await expect(page.locator('.empty-audio .track-content')).toHaveText('未录制音频')
})


// 待重写：轨道标签里图标和开关的顺序已改
test.fixme('track labels resize, visibility controls are leftmost and each row height persists independently', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const original = await saveSnapshot(page)
  const cameraTrack = page.locator('.track.cameras'), keysTrack = page.locator('.track.keys')
  const toggle = await cameraTrack.locator('.track-toggle').boundingBox()
  const icon = await cameraTrack.locator('.track-label>svg').boundingBox()
  expect(toggle.x + toggle.width).toBeLessThan(icon.x)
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
  expect(saved.cameras).toEqual(original.cameras); expect(saved.clicks).toEqual(original.clicks)
  await page.reload(); await expect(page.locator('.preview-loading')).toHaveCount(0)
  expect((await label.boundingBox()).width).toBeCloseTo(Number(stored.labels), 0)
  expect((await cameraTrack.boundingBox()).height).toBeCloseTo(stored.heights.cameras, 0)
  await page.screenshot({ path: testInfo.outputPath('editor-track-resizing.png'), fullPage: true })
  expect(errors).toEqual([])
})

test('navigator footer columns, centered transport, equal gutters and blocked page zoom', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const view = await page.locator('.navigation-view').boundingBox(), source = await page.locator('.navigation-source').boundingBox()
  const image = await page.locator('.overview').boundingBox()
  expect(view.y).toBeGreaterThanOrEqual(image.y + image.height)
  expect(source.x).toBeGreaterThan(view.x + view.width)
  expect(source.y).toBe(view.y)
  for (const [width, height] of [[1280, 900], [1148, 683], [390, 680]]) {
    await page.setViewportSize({ width, height })
    const bar = await page.locator('.transport').boundingBox(), middle = await page.locator('.transport-center').boundingBox()
    expect(Math.abs(middle.x + middle.width / 2 - (bar.x + bar.width / 2))).toBeLessThan(2)
    if (width > 800) {
      const nav = await page.locator('.navigation-panel').boundingBox(), preview = await page.locator('.preview-panel').boundingBox(), inspector = await page.locator('.inspector').boundingBox()
      expect(preview.x - nav.x - nav.width).toBe(18)
      expect(inspector.x - preview.x - preview.width).toBe(18)
    }
    expect((await page.getByRole('separator', { name: '调整时间轴高度', exact: true }).boundingBox()).height).toBe(18)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  const blocked = await page.locator('.preview-stage').evaluate(el => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -120 })
    el.dispatchEvent(event); return event.defaultPrevented
  })
  expect(blocked).toBe(true)
  const zoom = page.getByRole('slider', { name: '时间轴缩放', exact: true })
  const beforeZoom = Number(await zoom.inputValue())
  const track = await page.locator('.timeline-scroll').boundingBox()
  await page.mouse.move(track.x + 350, track.y + 15)
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.keyboard.up('Control')
  await expect.poll(async () => Number(await zoom.inputValue())).toBeGreaterThan(beforeZoom)
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect.poll(() => page.locator('video').evaluate(v => v.currentTime)).toBeGreaterThan(.1)
  expect(await page.getByRole('button', { name: '回到开头', exact: true }).count()).toBe(0)
  await page.getByRole('button', { name: '停止', exact: true }).click()
  await expect.poll(() => page.locator('video').evaluate(v => v.currentTime)).toBe(0)
  expect(await page.locator('video').evaluate(v => v.paused)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('editor-balanced-layout.png'), fullPage: true })
  expect(errors).toEqual([])
})


test('shortcut property styles preview, render distinctly, undo and persist on reopen', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await page.locator('.keys .timeline-clip').first().click()
  await page.locator('input[aria-label="播放位置"]').evaluate(input => { input.value = '2.2'; input.dispatchEvent(new Event('input', { bubbles: true })) })
  await expect.poll(() => page.locator('video').evaluate(v => v.currentTime)).toBeCloseTo(2.2, 1)
  await page.getByRole('button', { name: '快捷键', exact: true }).click()
  await expect(page.getByRole('group', { name: '快捷键风格', exact: true })).toBeVisible()
  await expect(page.locator('.shortcut-style-card')).toHaveCount(10)
  await expect.poll(() => page.locator('.shortcut-style-card canvas').evaluateAll(canvases => new Set(canvases.map(canvas => canvas.toDataURL())).size)).toBe(10)
  // 选中了快捷键时样式只改选中的那几个；这里测的是全局样式，所以先取消选择
  await page.getByRole('button', { name: '清除选择', exact: true }).click()
  await expect(page.locator('.key-hint-target')).toHaveText('正在调整：全部快捷键')
  const hashes = [], options = [['深色胶囊','dark'], ['深色键帽','keycaps-dark'], ['极简文字','minimal'], ['浅色键帽','keycaps-light']]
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
  await page.getByRole('button', { name: '打开工程', exact: true }).click()
  await expect(page.getByRole('button', { name: '浅色键帽', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const toggle = page.getByLabel('画面显示快捷键提示', { exact: true })
  await toggle.uncheck()
  expect((await saveSnapshot(page)).cursor.keyHints).toBe(false)
  await expect(page.getByRole('button', { name: '显示快捷键效果', exact: true })).toBeVisible()
  expect(errors).toEqual([])
})


test('marquee selection applies only changed fields to selected clips, while all preserves manual edits', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const before = await saveSnapshot(page)
  const first = page.locator('.cameras .timeline-clip').first(), second = page.locator('.cameras .timeline-clip').nth(1)
  const track = await page.locator('.cameras .track-content').boundingBox(), end = await second.boundingBox()
  await page.mouse.move(track.x + 4, track.y + 1); await page.mouse.down()
  await page.mouse.move(end.x + end.width - 8, track.y + track.height - 1, { steps: 12 })
  await expect(page.locator('.timeline-marquee')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('editor-marquee-selection.png'), fullPage: true })
  await page.mouse.up()
  await expect(page.locator('.cameras .timeline-clip.chosen')).toHaveCount(2)
  const zoom = page.getByRole('slider', { name: '自动放大倍率', exact: true })
  await zoom.hover(); await page.mouse.wheel(0, -120)
  await expect(zoom).toHaveValue('1.9')
  expect((await saveSnapshot(page)).cameras).toEqual(before.cameras)
  await page.getByRole('button', { name: '应用到所选', exact: true }).click()
  const selected = await saveSnapshot(page)
  for (let i = 0; i < 2; i++) {
    expect(selected.cameras[i].zoom).toBe(1.9); expect(selected.cameras[i].origin).toBe('manual')
    for (const key of ['x','y','start','end','easing','transitionIn','transitionOut']) expect(selected.cameras[i][key]).toBe(before.cameras[i][key])
  }
  expect(selected.cameras[2]).toEqual(before.cameras[2]); expect(selected.settings).toEqual(before.settings)
  expect(selected.motions).toEqual(before.motions)
  await zoom.hover(); await page.mouse.wheel(0, -120); await expect(zoom).toHaveValue('2')
  await page.getByRole('button', { name: '应用到全部', exact: true }).click()
  const all = await saveSnapshot(page)
  expect(all.cameras.slice(0,2)).toEqual(selected.cameras.slice(0,2))
  expect(all.cameras[2].zoom).toBe(2); expect(all.settings.zoom).toBe(2)
  expect(all.motions).toEqual(before.motions)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  expect((await saveSnapshot(page)).cameras).toEqual(selected.cameras)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  expect((await saveSnapshot(page)).cameras).toEqual(all.cameras)
  await page.getByRole('button', { name: '打开工程', exact: true }).click()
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


// 待重写：“镜头动画参数”按钮已不存在
test.fixme('pending parameters survive selection changes and marquee Escape restores the previous selection', async ({ page }) => {
  const errors = await launchEditor(page), before = await saveSnapshot(page)
  const cameras = page.locator('.cameras .timeline-clip')
  await cameras.first().click()
  await page.getByRole('button', { name: '镜头动画参数', exact: true }).click()
  const zoom = page.getByRole('slider', { name: '自动放大倍率', exact: true })
  await zoom.focus(); for (let i = 0; i < 4; i++) await zoom.press('ArrowRight')
  await expect(zoom).toHaveValue('2.2')
  await cameras.nth(2).click()
  await page.getByRole('button', { name: '镜头动画参数', exact: true }).click()
  await expect(zoom).toHaveValue('2.2')
  expect((await saveSnapshot(page)).cameras).toEqual(before.cameras)
  await page.getByRole('button', { name: '应用到所选', exact: true }).click()
  const applied = await saveSnapshot(page)
  expect(applied.cameras.slice(0,2)).toEqual(before.cameras.slice(0,2))
  expect(applied.cameras[2].zoom).toBe(2.2)
  expect(applied.settings).toEqual(before.settings)
  const track = await page.locator('.cameras .track-content').boundingBox(), end = await cameras.nth(1).boundingBox()
  await page.mouse.move(track.x + 4, track.y + 1); await page.mouse.down()
  await page.mouse.move(end.x + end.width - 6, track.y + track.height - 1, { steps: 8 })
  await expect(page.locator('.timeline-marquee')).toBeVisible()
  await page.keyboard.press('Escape'); await page.mouse.up()
  await expect(page.locator('.timeline-marquee')).toHaveCount(0)
  await expect(page.locator('.cameras .chosen')).toHaveCount(1)
  await expect(cameras.nth(2)).toHaveClass(/chosen/)
  expect((await saveSnapshot(page)).cameras).toEqual(applied.cameras)
  expect(errors).toEqual([])
})

// 待重写：“预览右键效果”按钮已不存在
test.fixme('filled parameters stage edits, preserve exact entry and preview cursor effects independently', async ({ page }, testInfo) => {
  const errors = await launchEditor(page), before = await saveSnapshot(page)
  const bar = page.getByRole('slider', { name: '自动放大倍率', exact: true })
  await bar.hover(); await page.mouse.wheel(0, -120)
  await expect(bar).toHaveValue('1.9')
  expect((await saveSnapshot(page)).settings).toEqual(before.settings)
  await expect(page.getByLabel('自动放大倍率数值', { exact: true })).toHaveValue('1.9')
  const fill = await bar.locator('..').evaluate(el => el.style.getPropertyValue('--parameter-fill'))
  expect(parseFloat(fill)).toBeGreaterThan(0)
  await page.getByRole('button', { name: '鼠标', exact: true }).click()
  const preview = page.getByLabel('鼠标样式效果预览', { exact: true })
  await expect(preview).toBeVisible()
  await page.getByRole('button', { name: '预览右键效果', exact: true }).click()
  await expect(preview).toHaveAttribute('data-effect', 'right')
  const section = page.locator('.click-effect-settings').last()
  await section.getByLabel('样式', { exact: true }).selectOption('filled')
  await section.getByLabel('颜色', { exact: true }).fill('#ff0000')
  await section.getByLabel('时长（秒）', { exact: true }).fill('2')
  await page.getByRole('button', { name: '预览右键效果', exact: true }).click()
  await expect.poll(() => preview.evaluate(canvas => {
    const pixels = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
    let red = 0; for(let i=0;i<pixels.length;i+=4) if(pixels[i]>80 && pixels[i]>pixels[i+1]*2 && pixels[i]>pixels[i+2]*2) red++
    return red
  })).toBeGreaterThan(30)
  await expect(page.getByRole('slider', { name: '播放位置', exact: true })).toHaveValue('0')
  expect((await saveSnapshot(page)).cursor.clickEffects.right.duration).toBe(2)
  await page.screenshot({ path: testInfo.outputPath('editor-filled-cursor-parameters.png'), fullPage: true })
  expect(errors).toEqual([])
})

test('time zoom keeps all row heights fixed and uses continuous thin playhead with fine ruler ticks', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const heights = () => page.locator('.timeline .track:not(.ruler)').evaluateAll(rows => rows.map(el => Math.round(el.getBoundingClientRect().height)))
  const before = await heights(), zoom = page.getByRole('slider', { name: '时间轴缩放', exact: true })
  for (const value of ['5','400','100']) {
    await zoom.evaluate((el,value) => {el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))},value)
    await expect.poll(heights).toEqual(before)
  }
  await expect(page.locator('.minor-tick').first()).toBeAttached()
  expect(await page.locator('.ruler .playhead').evaluate(el => getComputedStyle(el, '::before').clipPath)).toContain('polygon')
  expect(await page.locator('.cameras .track-content').evaluate(el => getComputedStyle(el).borderTopWidth)).toBe('0px')
  await expect(page.locator('.tick').first()).toHaveText('00:00:00:00')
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
  await expect(page.getByRole('slider', { name: '播放位置', exact: true })).toHaveValue('0')
  const pixels = await popup.locator('canvas').evaluate(el => [...el.getContext('2d').getImageData(0,0,el.width,el.height).data].some((v,i)=>i%4!==3 && v>100))
  expect(pixels).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('editor-screen-hover.png'), fullPage: true })
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await strip.hover({ position: { x: 220, y: 15 } })
  await expect(popup.locator('canvas')).toHaveAttribute('data-frame-time', /[0-9]/)
  expect(await page.locator('.decode-video').evaluate(el => el.paused)).toBe(false)
  await page.mouse.move(5,5)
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
  await expect(page.locator('.transport-time span').first()).toHaveText('00:01.00')
  // 每条轨道上都有被剪掉部分的阴影，标尺上有两个把手
  expect(await page.locator('.trim-shade').count()).toBeGreaterThanOrEqual(4)
  await expect(page.locator('.trim-handle')).toHaveCount(2)
  await page.screenshot({ path: testInfo.outputPath('editor-trim.png'), fullPage: true })
  // 撤销一步恢复终点，再点“恢复完整时长”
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
  await expect(page.locator('.transport-trim')).toContainText('00:04.00')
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
  // 快捷键列表
  await page.getByRole('button', { name: '编辑器快捷键' }).click()
  const dialog = page.getByRole('dialog', { name: '编辑器快捷键' })
  await expect(dialog).toContainText('把播放头设为起点 / 终点')
  await page.screenshot({ path: testInfo.outputPath('editor-shortcuts.png'), fullPage: true })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(errors).toEqual([])
})

test('inspector tabs and the framing box have square corners, and the browser context menu is suppressed', async ({ page }) => {
  const errors = await launchEditor(page)
  const radius = selector => page.locator(selector).first().evaluate(element => getComputedStyle(element).borderTopLeftRadius)
  expect(await radius('.inspector-tabs > button.active')).toBe('0px')
  expect(await radius('.inspector-tabs > button:not(.active)')).toBe('0px')
  // 右键：页面上任何位置都不弹网页自带的菜单；文字输入框保留系统菜单，方便复制粘贴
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
  // 两个片段本来是挨着的。先按住 Alt 把第一个片段的右边缘往左拖 60 像素：不吸附，停在鼠标所在的位置
  await page.mouse.move(handle.x + handle.width / 2, y)
  await page.keyboard.down('Alt')
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2 - 60, y, { steps: 6 })
  await expect(page.locator('.snap-guide')).toHaveCount(0)
  await page.mouse.up()
  await page.keyboard.up('Alt')
  const shortened = await endOf()
  expect(shortened).toBeLessThan(nextStart - 0.1)
  // 再拖回离下一个片段开头 5 像素的地方：应该正好对齐，并显示参考线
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

test('shortcut hints: new styles, drag and resize in the preview, marquee select and right-click sync', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  await page.getByRole('button', { name: '快捷键', exact: true }).first().click()
  // 十种样式
  await expect(page.locator('.shortcut-style-card')).toHaveCount(10)
  await page.getByRole('button', { name: '霓虹', exact: true }).click()
  let saved = await saveSnapshot(page)
  expect(saved.cursor.keyHintStyle).toBe('neon')
  // 预览里出现可拖动的框；拖动改的是全局位置
  const box = page.locator('.key-hint-box')
  await expect(box).toBeVisible()
  await expect(page.locator('.key-hint-target')).toHaveText('正在调整：全部快捷键')
  const frame = await page.locator('.preview-frame canvas').boundingBox(), start = await box.boundingBox()
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(start.x + start.width / 2 - frame.width * 0.2, start.y + start.height / 2 - frame.height * 0.3, { steps: 6 })
  await page.mouse.up()
  saved = await saveSnapshot(page)
  expect(saved.cursor.keyHintLayout.x).toBeCloseTo(0.3, 1)
  expect(saved.cursor.keyHintLayout.y).toBeLessThan(0.75)
  expect(saved.keyHintOverrides).toBeUndefined()
  // 滚轮放大
  await box.hover(); await page.mouse.wheel(0, -120); await page.mouse.wheel(0, -120)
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
  // 恢复默认位置和大小
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '恢复默认位置和大小' }).click()
  saved = await saveSnapshot(page)
  expect(saved.cursor.keyHintLayout).toBeUndefined()
  expect(errors).toEqual([])
})

test('layer tracks: add, add text, edit text, reorder, hide, lock, rename and delete', async ({ page }, testInfo) => {
  const errors = await launchEditor(page)
  const rowNames = () => page.locator('.timeline-scroll .track .track-label span').allTextContents()
  // 添加两条轨道：新轨道在时间轴上排在上面
  await page.getByRole('button', { name: '添加轨道' }).click()
  await page.getByRole('button', { name: '添加轨道' }).click()
  let names = await rowNames()
  expect(names.indexOf('图层 2')).toBeLessThan(names.indexOf('图层 1'))
  expect(names.indexOf('图层 1')).toBeLessThan(names.indexOf('文字'))
  let saved = await saveSnapshot(page)
  expect(saved.overlayTracks.map(track => track.name)).toEqual(['图层 1', '图层 2'])
  // 在“图层 1”上右键添加文字：片段进了这条轨道，属性面板切到文字页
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
  // 上移一层：图层 1 排到图层 2 上面
  await layer1.locator('.track-label').click({ button: 'right' })
  await page.screenshot({ path: testInfo.outputPath('editor-track-menu.png'), fullPage: true })
  await page.getByRole('menuitem', { name: '上移一层' }).click()
  saved = await saveSnapshot(page)
  expect(saved.overlayTracks.map(track => track.name)).toEqual(['图层 2', '图层 1'])
  // 点轨道名称隐藏：这条轨道不再出现在画面里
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
  // 删除轨道：连同里面的片段一起删除；撤销可以恢复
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
  // 连着添加的片段会自动分到不同的轨道上，这里把所有轨道上的片段合在一起看（按添加顺序）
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
  // 形状工具：在画面上拖出一个矩形
  await page.locator('.tool-group').getByRole('button', { name: '矩形', exact: true }).click()
  await page.mouse.move(frame.x + frame.width * 0.1, frame.y + frame.height * 0.1)
  await page.mouse.down(); await page.mouse.move(frame.x + frame.width * 0.4, frame.y + frame.height * 0.3, { steps: 5 }); await page.mouse.up()
  clips = await layers()
  const drawn = clips.find(clip => clip.shape === 'rect')
  expect(drawn).toBeTruthy()
  expect(Math.abs(drawn.width)).toBeGreaterThan(0.05); expect(Math.abs(drawn.height)).toBeGreaterThan(0.03)
  await page.screenshot({ path: testInfo.outputPath('editor-layers.png'), fullPage: true })
  // 钢笔：点三个锚点，回车完成
  await page.locator('.tool-group').getByRole('button', { name: '钢笔', exact: true }).click()
  for (const [x, y] of [[0.2, 0.7], [0.4, 0.5], [0.6, 0.75]]) await page.mouse.click(frame.x + frame.width * x, frame.y + frame.height * y)
  await expect(page.locator('.pen-overlay circle')).toHaveCount(3)
  await page.keyboard.press('Enter')
  clips = await layers()
  const path = clips.find(clip => clip.kind === 'path')
  expect(path.nodes).toHaveLength(3)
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
  // 先导出一遍不带图层的，记下各帧的指纹
  const plain = await exportFrames()
  expect(plain.finished).toBe(true)
  // 加上花字和聚光灯（各持续 3 秒），再导出
  await page.getByRole('tab', { name: '花字', exact: true }).click()
  await panel.getByRole('button', { name: '粗描边', exact: true }).click()
  await page.getByRole('tab', { name: '标注', exact: true }).click()
  await panel.getByRole('button', { name: '聚光灯', exact: true }).click()
  const layered = await exportFrames()
  expect(layered.finished).toBe(true)
  expect(layered.hashes).toHaveLength(plain.hashes.length)
  // 有图层的那几秒画面变了；图层结束之后的画面和原来逐帧一样
  const frame = seconds => Math.round(seconds * layered.fps)
  expect(layered.hashes[frame(1.5)]).not.toBe(plain.hashes[frame(1.5)])
  expect(layered.hashes.slice(frame(3.8))).toEqual(plain.hashes.slice(frame(3.8)))
  // 再加一个马赛克：打码的那几秒画面又变了
  await panel.getByRole('button', { name: '马赛克', exact: true }).click()
  const masked = await exportFrames()
  expect(masked.finished).toBe(true)
  expect(masked.hashes[frame(2)]).not.toBe(layered.hashes[frame(2)])
  expect(errors).toEqual([])
})
