import { test, expect } from '@playwright/test'

async function launchPanel(page, initiallyRecording = false) {
  const errors = [], dialogs = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', async dialog => { dialogs.push(dialog.message()); await dialog.dismiss() })
  await page.addInitScript(initiallyRecording => {
    // 这些测试关心开始/停止的状态流转：关掉开始前的倒计时，并展开高级设置
    localStorage.setItem('recording_countdown', '0'); localStorage.setItem('recording_show_advanced', 'true')
    const callbacks = new Map(), listeners = new Map()
    let nextCallback = 0
    const mock = window.__recordingMock = { recording: initiallyRecording, startCalls: 0, stopCalls: 0,
      rects: [], statusCalls: 0, failNextStart: false, holdStart: false, releaseStart: null, requests: [], cameraCalls: [],
      liveCalls: [],
      // 模拟后端发来的事件
      emit(event, payload) { callbacks.get(listeners.get(event))?.({ event, payload, id: 0 }) } }
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' } },
      transformCallback(callback) { callbacks.set(++nextCallback, callback); return nextCallback },
      unregisterCallback(id) { callbacks.delete(id) },
      async invoke(command, args = {}) {
        if (command === 'plugin:event|listen') { listeners.set(args.event, args.handler); return args.handler }
        if (command.startsWith('plugin:event|') || command.startsWith('plugin:window|')) return null
        if (command === 'get_recording_status') {
          mock.statusCalls++
          // 模拟“忙”：几个窗口同时查询时后端拿不到录制服务，会回报 recording: true, busy: true
          if (mock.busy) return { recording: true, paused: false, output_path: null, capture_rect: null, busy: true }
          return { recording: mock.recording, paused: false, output_path: mock.recording ? 'demo.mp4' : null,
            capture_rect: mock.recording ? { x: 0, y: 0, width: 1920, height: 1080 } : null, busy: false }
        }
        if (command === 'get_screens') return [{ id: 1, name: 'Primary', x: 0, y: 0, width: 1920, height: 1080, is_primary: true }]
        if (command === 'get_windows') return []
        if (command === 'start_recording') {
          mock.startCalls++; mock.requests.push(args.request)
          if (mock.failNextStart) { mock.failNextStart = false; throw new Error('录制区域超出屏幕范围') }
          if (mock.holdStart) await new Promise(resolve => { mock.releaseStart = resolve })
          mock.recording = true
          return null
        }
        if (command === 'stop_recording') { mock.stopCalls++; mock.recording = false; return null }
        if (command === 'set_region_selector_rect') { mock.rects.push(args.rect); return null }
        if (['show_region_selector', 'close_region_selector', 'set_region_selector_rect', 'set_recording_ui_state'].includes(command)) return null
        if (command === 'get_video_list') return []
        if (command === 'get_setup_status') return { platform: 'windows', tools: [], permissions: [], audio: { system: true, microphone: true }, ready: true }
        if (command === 'camera_window_show') { mock.cameraCalls.push({ size: args.size, shape: args.shape }); return null }
        if (command === 'camera_window_hide') { mock.cameraCalls.push('hide'); return null }
        if (['start_listening', 'stop_listening', 'pause_listening', 'resume_listening', 'overlay_show', 'overlay_hide', 'screencast_keys_show', 'screencast_keys_hide'].includes(command)) {
          mock.liveCalls.push(command)
          return null
        }
        if (['log_frontend', 'open_folder', 'resolve_output_folder'].includes(command)) return null
        throw new Error(`未处理的测试命令 ${command}`)
      },
    }
  }, initiallyRecording)
  await page.goto('/tests/harness/recording-panel.html')
  await expect(page.locator('.recording-panel')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.__recordingMock.statusCalls)).toBeGreaterThan(0)
  return { errors, dialogs }
}

test('startup restores backend recording and STOP handles an already-ended process', async ({ page }) => {
  const { errors } = await launchPanel(page, true)
  await expect(page.locator('.stop-btn')).toBeVisible()
  await expect(page.getByRole('button', { name: '开始录制', exact: true })).toHaveCount(0)
  await page.evaluate(() => { window.__recordingMock.recording = false })
  await page.locator('.stop-btn').click()
  await expect(page.getByRole('button', { name: '开始录制', exact: true })).toBeEnabled()
  expect(await page.evaluate(() => window.__recordingMock.stopCalls)).toBe(1)
  expect(errors).toEqual([])
})

test('two start clicks produce one request and successful stop restores start', async ({ page }) => {
  const { errors } = await launchPanel(page)
  await page.evaluate(() => { window.__recordingMock.holdStart = true })
  await page.getByRole('button', { name: '开始录制', exact: true }).evaluate(button => { button.click(); button.click() })
  await expect.poll(() => page.evaluate(() => window.__recordingMock.startCalls)).toBe(1)
  await expect(page.locator('.stop-btn')).toBeVisible()
  await page.evaluate(() => window.__recordingMock.releaseStart())
  await expect.poll(() => page.evaluate(() => window.__recordingMock.recording)).toBe(true)
  await page.locator('.stop-btn').click()
  await expect(page.getByRole('button', { name: '开始录制', exact: true })).toBeEnabled()
  const request = await page.evaluate(() => window.__recordingMock.requests[0])
  expect(request.encoder).toBe('libx264')
  expect(request.output_path).toMatch(/\.mp4$/)
  expect(request.record_mouse).toBe(true)
  expect(request.show_cursor).toBe(false)
  expect(errors).toEqual([])
})

test('failed start returns to retry and highest quality stays H264 MP4', async ({ page }) => {
  const { errors } = await launchPanel(page)
  await page.locator('.fine-tune-details summary').click()
  await page.locator('.option-field').filter({ hasText: '清晰度' }).locator('select').selectOption('highest')
  await page.evaluate(() => { window.__recordingMock.failNextStart = true })
  await page.getByRole('button', { name: '开始录制', exact: true }).click()
  // 失败原因显示在提示条里，不再弹出系统对话框
  await expect(page.locator('.toast.error')).toContainText('录制区域超出屏幕范围')
  await expect(page.getByRole('button', { name: '开始录制', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: '开始录制', exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__recordingMock.startCalls)).toBe(2)
  await expect(page.locator('.stop-btn')).toBeVisible()
  const request = await page.evaluate(() => window.__recordingMock.requests[1])
  expect(request).toMatchObject({ quality: 'highest', encoder: 'libx264' })
  expect(request.output_path).toMatch(/\.mp4$/)
  expect(errors).toEqual([])
})

test('polling corrects externally-ended recording without a state event', async ({ page }) => {
  const { errors } = await launchPanel(page, true)
  await expect(page.locator('.stop-btn')).toBeVisible()
  await page.evaluate(() => { window.__recordingMock.recording = false })
  await expect(page.getByRole('button', { name: '开始录制', exact: true })).toBeEnabled({ timeout: 3500 })
  expect(errors).toEqual([])
})


test('fullscreen startup publishes full desktop bounds before recording', async ({ page }) => {
  await launchPanel(page)
  await expect.poll(() => page.evaluate(() => window.__recordingMock.rects)).toContainEqual({ x: 0, y: 0, width: 1920, height: 1080 })
  await page.getByRole('button', { name: '开始录制', exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__recordingMock.requests[0]?.mode)).toBe('fullscreen')
})

test('selector toolbar is opaque and starts using the selected recording mode', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('region_selector_mode', 'fullscreen'); localStorage.setItem('recording_screen_id', 'null'); localStorage.setItem('recording_countdown', '0')
    const mock = window.__selectorMock = { requests: [], recording: false, rect: null }
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'region-selector' } }, transformCallback: () => 1, unregisterCallback() {},
      async invoke(command,args={}) {
        if(command==='get_screens') return [{id:1,x:0,y:0,width:1920,height:1080,is_primary:true,name:'Primary'}]
        if(command==='get_windows') return []
        if(command==='get_recording_status') return {recording:mock.recording,paused:false}
        if(command==='region_selected') { mock.rect=args.rect; return null }
        if(command==='start_recording') {mock.requests.push(args.request);mock.recording=true;return null}
        if(command==='stop_recording') {mock.recording=false;return null}
        if(command.includes('scale_factor')) return 1
        if(command.includes('position')) return {x:0,y:0}
        return null
      }
    }
  })
  await page.goto('/region-selector.html')
  await expect.poll(() => page.evaluate(() => window.__selectorMock.rect?.width)).toBe(1920)
  expect(await page.locator('.selection-toolbar').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(32, 32, 36)')
  // 全屏时工具条压在画面上，闲置会缩成小标签：先移上去展开再点
  await page.locator('.selection-toolbar').hover()
  await page.locator('.record-btn').click()
  await expect.poll(() => page.evaluate(() => window.__selectorMock.requests[0]?.mode)).toBe('fullscreen')
  await page.locator('.selection-toolbar').hover()
  await page.locator('.stop-btn').click()
  await expect.poll(() => page.evaluate(() => window.__selectorMock.recording)).toBe(false)
  await page.evaluate(() => localStorage.setItem('region_selector_mode','region'))
  await page.locator('.selection-toolbar').hover()
  await page.locator('.record-btn').click()
  await expect.poll(() => page.evaluate(() => window.__selectorMock.requests[1]?.mode)).toBe('region')
})

test('selector window is shaped to the border ring and toolbar so a lost transparency cannot cover the desktop', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('region_selector_mode', 'region'); localStorage.setItem('recording_countdown', '0')
    // 测试跑在 macOS 的浏览器里：强制打开这个只在 Windows 上默认启用的功能
    localStorage.setItem('region_selector_shaped', '1')
    const mock = window.__selectorMock = { shapes: [], toolbarRects: [], hitRects: [], rect: null }
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'region-selector' } }, transformCallback: () => 1, unregisterCallback() {},
      async invoke(command, args = {}) {
        if (command === 'get_screens') return [{ id: 1, x: 0, y: 0, width: 1920, height: 1080, is_primary: true, name: 'Primary' }]
        if (command === 'get_windows') return []
        if (command === 'get_recording_status') return { recording: false, paused: false }
        if (command === 'region_selected') { mock.rect = args.rect; return null }
        if (command === 'set_region_selector_shape') {
          mock.shapes.push(args.rects)
          mock.toolbarRects.push(args.toolbarRects || [])
          mock.hitRects.push(args.hitRects || [])
          return null
        }
        if (command.includes('scale_factor')) return 1
        if (command.includes('position')) return { x: 0, y: 0 }
        return null
      }
    }
  })
  await page.goto('/region-selector.html')
  await expect(page.locator('.selection-toolbar')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.__selectorMock.shapes.at(-1)?.length || 0)).toBeGreaterThanOrEqual(5)
  const { rects, toolbarRects, toolbar, selection, viewport } = await page.evaluate(() => {
    const box = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } }
    return {
      rects: window.__selectorMock.shapes.at(-1),
      toolbarRects: window.__selectorMock.toolbarRects.at(-1),
      toolbar: box('.selection-toolbar'),
      selection: box('.selection-rect'),
      viewport: { w: innerWidth, h: innerHeight },
    }
  })
  const scale = await page.evaluate(() => devicePixelRatio)
  const covers = (px, py) => rects.some(([x, y, w, h]) => px * scale >= x && px * scale < x + w && py * scale >= y && py * scale < y + h)
  const toolbarCovers = (px, py) => toolbarRects.some(([x, y, w, h]) => px * scale >= x && px * scale < x + w && py * scale >= y && py * scale < y + h)
  // 工具栏四角和中心都在窗口形状与点击穿透豁免热区之内
  expect(covers(toolbar.x + 1, toolbar.y + 1)).toBe(true)
  expect(covers(toolbar.x + toolbar.w - 1, toolbar.y + toolbar.h - 1)).toBe(true)
  expect(toolbarCovers(toolbar.x + toolbar.w / 2, toolbar.y + toolbar.h / 2)).toBe(true)
  expect(covers(selection.x, selection.y + selection.h / 2)).toBe(true)
  expect(covers(selection.x + selection.w / 2, selection.y + selection.h)).toBe(true)
  // 保留的面积只占窗口的一小部分：即使全部发白，也盖不住桌面
  const area = rects.reduce((sum, [, , w, h]) => sum + w * h, 0)
  expect(area).toBeLessThan(viewport.w * viewport.h * scale * scale * 0.25)
})

test('camera window menu and Ctrl+wheel events change shape and size, and closing turns the camera off', async ({ page }) => {
  const { errors } = await launchPanel(page)
  const calls = () => page.evaluate(() => window.__recordingMock.cameraCalls)
  const emit = (action, value) => page.evaluate(([action, value]) => window.__recordingMock.emit('camera-menu', { action, value }), [action, value])
  const cameraToggle = page.getByRole('button', { name: '摄像头', exact: true })
  await expect(cameraToggle).toHaveAttribute('aria-pressed', 'false')
  await cameraToggle.click()
  await expect(cameraToggle).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(calls).toContainEqual({ size: 240, shape: 'circle' })
  // 小窗右键菜单：改成圆角
  await emit('shape', 'rounded')
  await expect.poll(calls).toContainEqual({ size: 240, shape: 'rounded' })
  await expect(page.getByRole('radio', { name: '圆角', exact: true })).toHaveAttribute('aria-checked', 'true')
  // Ctrl + 滚轮：任意大小，自动同步到摄像头窗口并记住在本机
  await emit('size', '272')
  await expect.poll(calls).toContainEqual({ size: 272, shape: 'rounded' })
  expect(await page.evaluate(() => localStorage.getItem('camera_size'))).toBe('272')
  // 超出范围的大小不接受
  await emit('size', '5000')
  expect(await page.evaluate(() => localStorage.getItem('camera_size'))).toBe('272')
  // 菜单里的“关闭摄像头”
  await emit('close', '')
  await expect.poll(async () => (await calls()).at(-1)).toBe('hide')
  await expect(cameraToggle).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('radio', { name: '圆角', exact: true })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('main window has bottom navigation, a draggable status bar, mode tabs in content area, bottom CTA, and collapsed parameter groups', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 620, height: 840 })
  await page.goto('/tests/harness/screenshots.html?view=recording')
  // 三大主导航（录制 / 视频库 / 设置）贴在窗口最底部
  const bottomNav = page.locator('.tabs-footer')
  await expect(bottomNav).toBeVisible()
  const navBox = await bottomNav.boundingBox()
  expect(Math.round(navBox.y + navBox.height)).toBe(840)
  // 录屏模式 / 直播模式在内容区顶部，不在标题栏中
  await expect(page.locator('header .work-mode-switch')).toHaveCount(0)
  await expect(page.locator('.recording-panel .mode-header .work-mode-switch')).toBeVisible()
  // 开始录制停靠在录制页底部，次要参数分组默认折叠
  const startBox = await page.getByRole('button', { name: '开始录制', exact: true }).boundingBox()
  const modeBox = await page.locator('.recording-panel .mode-header').boundingBox()
  expect(startBox.y).toBeGreaterThan(modeBox.y + 200)
  const groups = page.locator('.recording-panel details.param-group')
  await expect(groups).toHaveCount(2)
  await expect(groups.nth(0)).not.toHaveAttribute('open', '')
  await expect(groups.nth(1)).not.toHaveAttribute('open', '')
  // 状态栏位于底部导航上方，可向上拖动展开
  const bar = page.locator('.status-bar')
  await expect(bar).toBeVisible()
  await expect(bar.getByRole('status')).toHaveText('就绪')
  const collapsed = await bar.boundingBox()
  expect(Math.round(collapsed.y + collapsed.height)).toBe(Math.round(navBox.y))
  expect(collapsed.height).toBeLessThan(40)
  // 录制页底部不再有“最近录制”
  await expect(page.getByText('最近录制')).toHaveCount(0)
  // 向上拖动顶边：变高并显示提示记录，高度记在本机
  const handle = await page.getByRole('separator', { name: '调整状态栏高度' }).boundingBox()
  await page.mouse.move(handle.x + 200, handle.y + handle.height / 2)
  await page.mouse.down(); await page.mouse.move(handle.x + 200, handle.y - 140, { steps: 5 }); await page.mouse.up()
  const expanded = await bar.boundingBox()
  expect(expanded.height).toBeGreaterThan(150)
  expect(Math.round(expanded.y + expanded.height)).toBe(Math.round(navBox.y))
  await expect(page.getByRole('list', { name: '之前的提示' })).toBeVisible()
  expect(Number(await page.evaluate(() => localStorage.getItem('main_statusbar_height')))).toBeGreaterThan(150)
  // 最高不超过窗口的一半
  await page.mouse.move(handle.x + 200, expanded.y + 1)
  await page.mouse.down(); await page.mouse.move(handle.x + 200, 20, { steps: 5 }); await page.mouse.up()
  expect((await bar.boundingBox()).height).toBeLessThanOrEqual(420)
  // 双击顶边收起
  const top = await bar.boundingBox()
  await page.mouse.dblclick(top.x + 200, top.y + 1)
  expect((await bar.boundingBox()).height).toBeLessThan(40)
  expect(errors).toEqual([])
})

test('a busy status answer is not mistaken for a real recording', async ({ page }) => {
  const { errors } = await launchPanel(page)
  await expect(page.getByRole('button', { name: '开始录制', exact: true })).toBeVisible()
  // 接下来几次状态查询都回答“忙”（窗口从任务栏恢复时，几个定时查询挤在一起就会这样）
  const before = await page.evaluate(() => { window.__recordingMock.busy = true; return window.__recordingMock.statusCalls })
  await expect.poll(() => page.evaluate(() => window.__recordingMock.statusCalls)).toBeGreaterThan(before + 1)
  // 界面不能因此变成“正在录制”
  await expect(page.getByRole('button', { name: '开始录制', exact: true })).toBeVisible()
  await expect(page.locator('.stop-btn')).toHaveCount(0)
  await page.evaluate(() => { window.__recordingMock.busy = false })
  expect(errors).toEqual([])
})

test('the move handle is a perfect circle in the toolbar and nothing sits inside the selection', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('region_selector_mode', 'region'); localStorage.setItem('recording_countdown', '0')
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'region-selector' } }, transformCallback: () => 1, unregisterCallback() {},
      async invoke(command) {
        if (command === 'get_screens') return [{ id: 1, x: 0, y: 0, width: 1920, height: 1080, is_primary: true, name: 'Primary' }]
        if (command === 'get_windows') return []
        if (command === 'get_recording_status') return { recording: false, paused: false }
        if (command.includes('scale_factor')) return 1
        if (command.includes('position')) return { x: 0, y: 0 }
        return null
      }
    }
  })
  await page.goto('/region-selector.html')
  const icon = page.locator('.move-icon')
  await expect(icon).toBeVisible()
  const box = await icon.boundingBox()
  expect(Math.abs(box.width - box.height)).toBeLessThan(0.5)
  expect(await icon.evaluate(element => getComputedStyle(element).borderTopLeftRadius)).toBe('50%')
  // 选区中央没有任何会挡住内容的控件
  const selection = await page.locator('.selection-rect').boundingBox()
  expect(box.y + box.height <= selection.y || box.y >= selection.y + selection.height).toBe(true)
})

test('checking for updates downloads and installs a new version automatically, with a progress bar', async ({ page }, testInfo) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    // 测试页面自己会装一套模拟的后端：在它装上去的时候，把在线更新相关的命令换成这里的
    const mock = window.__updateMock = { installs: 0, checks: 0, available: true }
    let internals
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, get: () => internals, set(value) {
      const original = value.invoke
      value.invoke = async (command, args) => {
        if (command === 'update_supported') return true
        if (command === 'update_check') { mock.checks++; return mock.available ? { version: '9.9.9', currentVersion: '0.3.5', notes: '修复了若干问题', date: '2026-01-01' } : null }
        // 真实的安装会在完成后重启软件，这里让它一直“下载中”
        if (command === 'update_install') { mock.installs++; return new Promise(() => {}) }
        return original(command, args)
      }
      internals = value
    } })
  })
  await page.setViewportSize({ width: 620, height: 1100 })
  await page.goto('/tests/harness/screenshots.html?view=general')
  // 已经是最新：只提示，不安装
  await page.evaluate(() => { window.__updateMock.available = false })
  await page.getByRole('button', { name: '检查更新', exact: true }).click()
  await expect(page.getByText('已经是最新版本')).toBeVisible()
  expect(await page.evaluate(() => window.__updateMock.installs)).toBe(0)
  // 有新版本：点一次“检查更新”就直接开始下载安装，并显示进度条
  await page.evaluate(() => { window.__updateMock.available = true })
  await page.getByRole('button', { name: '检查更新', exact: true }).click()
  await expect(page.getByText('发现新版本 9.9.9')).toBeVisible()
  await expect(page.getByText('修复了若干问题')).toBeVisible()
  await expect(page.locator('.update-progress')).toBeVisible()
  await expect(page.getByText('下载完成后会自动安装并重新启动软件。')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.__updateMock.installs)).toBe(1)
  // 下载过程中不能再点检查
  await expect(page.getByRole('button', { name: '检查更新', exact: true })).toBeDisabled()
  await page.locator('.update-box').scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('update-progress.png') })
  expect(errors).toEqual([])
})

test('the version next to the title checks for updates, and never installs by itself', async ({ page }, testInfo) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    const mock = window.__updateMock = { result: 'latest', checks: 0, installs: 0, opened: 0, supported: true }
    localStorage.setItem('update_auto_check', '0')
    let internals
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, get: () => internals, set(value) {
      const original = value.invoke
      value.invoke = async (command, args) => {
        if (command === 'plugin:app|version') return '0.4.8'
        if (command === 'update_supported') return mock.supported
        if (command === 'open_releases_page') { mock.opened++; return null }
        if (command === 'update_install') { mock.installs++; return null }
        if (command === 'update_check') {
          mock.checks++
          await new Promise(resolve => setTimeout(resolve, 300))
          if (mock.result === 'error') throw '无法连接发布页'
          return mock.result === 'new' ? { version: '9.9.9', currentVersion: '0.4.8', notes: null, date: null } : null
        }
        return original(command, args)
      }
      internals = value
    } })
  })
  await page.setViewportSize({ width: 456, height: 600 })
  await page.goto('/tests/harness/screenshots.html?view=recording')
  const version = page.locator('.version-button')
  const status = page.locator('.status-row')
  await expect(version).toHaveText('v0.4.8')
  await expect(version).toHaveAttribute('title', '当前版本 0.4.8，点击检查更新')
  await page.screenshot({ path: testInfo.outputPath('version.png') })
  // 检查期间连点只查一次
  await version.click()
  await expect(status).toContainText('正在检查…')
  await version.click()
  await expect(status).toContainText('已经是最新版本')
  expect(await page.evaluate(() => window.__updateMock.checks)).toBe(1)
  // 出错时说明原因，可以再点一次重试
  await page.evaluate(() => { window.__updateMock.result = 'error' })
  await version.click()
  await expect(status).toContainText('无法连接发布页')
  // 有新版本：只提示，不自动安装；再点进入设置页
  await page.evaluate(() => { window.__updateMock.result = 'new' })
  await version.click()
  await expect(status).toContainText('发现新版本 9.9.9')
  await expect(version).toHaveClass(/has-update/)
  await page.screenshot({ path: testInfo.outputPath('version-update.png') })
  await version.click()
  await expect(page.getByRole('button', { name: '下载并安装', exact: true })).toBeVisible()
  expect(await page.evaluate(() => [window.__updateMock.checks, window.__updateMock.installs])).toEqual([3, 0])
  // 这个系统不能在线更新：打开下载页面
  await page.addInitScript(() => { window.__updateMock.supported = false })
  await page.reload()
  await version.click()
  await expect.poll(() => page.evaluate(() => window.__updateMock.opened)).toBe(1)
  expect(errors).toEqual([])
})

test('dual workspace modes: Live Mode shows real-time shortcut/mouse HUDs and supports simultaneous recording, while Record Mode suspends live HUDs', async ({ page }) => {
  const { errors } = await launchPanel(page)
  const recordTab = page.getByRole('tab', { name: '录屏模式', exact: true })
  const liveTab = page.getByRole('tab', { name: '直播模式', exact: true })
  await expect(recordTab).toHaveAttribute('aria-selected', 'true')

  // 切换到直播模式：底部主按钮即为“开启直播显示”，一键开启桌面实时快捷键与鼠标信息浮窗（不录屏）
  await liveTab.click()
  await expect(liveTab).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: '开启直播显示', exact: true }).click()
  await expect(page.getByText('直播显示已开启')).toBeVisible()
  const callsAfterLive = await page.evaluate(() => window.__recordingMock.liveCalls)
  expect(callsAfterLive).toEqual(expect.arrayContaining(['start_listening', 'overlay_show', 'screencast_keys_show']))

  // 直播模式下“同步录屏”默认折叠，展开后支持“直播同步录屏”且不会关闭正在运行的直播浮窗
  await page.locator('.sync-record-toggle').click()
  await page.getByRole('button', { name: '直播同步录屏', exact: true }).click()
  await expect(page.locator('.stop-btn')).toBeVisible()
  await page.locator('.stop-btn').click()

  // 切回纯净录屏模式时自动结束并收起桌面直播浮窗，防止污染后期原片
  await recordTab.click()
  await expect.poll(() => page.evaluate(() => window.__recordingMock.liveCalls)).toEqual(
    expect.arrayContaining(['stop_listening', 'overlay_hide', 'screencast_keys_hide']),
  )
  expect(errors).toEqual([])
})

test('window dropdown shows application icons and region selector displays prominent green frame with app icon dropdown', async ({ page }) => {
  const png1x1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

  // 1. 主面板“窗口”模式下的程序下拉列表显示程序图标并支持选择
  await page.addInitScript(icon => {
    localStorage.setItem('recording_countdown', '0')
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' } },
      transformCallback: () => 1,
      unregisterCallback() {},
      async invoke(command) {
        if (command === 'get_recording_status') return { recording: false, paused: false, output_path: null, capture_rect: null, busy: false }
        if (command === 'get_screens') return [{ id: 1, name: 'Primary', x: 0, y: 0, width: 1920, height: 1080, is_primary: true }]
        if (command === 'get_windows') return [
          { id: '101', title: 'Visual Studio Code', rect: { x: 0, y: 0, width: 1280, height: 800 }, is_minimized: false, is_maximized: false, is_visible: true, process_name: 'Code.exe', icon },
          { id: '102', title: 'Google Chrome', rect: { x: 100, y: 100, width: 1200, height: 760 }, is_minimized: false, is_maximized: false, is_visible: true, process_name: 'chrome.exe', icon },
        ]
        if (command === 'get_setup_status') return { platform: 'windows', tools: [], permissions: [], audio: { system: true, microphone: true }, ready: true }
        return null
      },
    }
  }, png1x1)
  await page.goto('/tests/harness/recording-panel.html')
  await page.getByRole('radio', { name: '窗口', exact: true }).click()
  const trigger = page.locator('.window-select-trigger')
  await expect(trigger).toBeVisible()
  await trigger.click()
  const options = page.locator('.window-dropdown-option')
  await expect(options).toHaveCount(2)
  await expect(options.first().locator('img.win-app-icon')).toBeVisible()
  await options.first().click()
  await expect(trigger.locator('img.win-app-icon')).toBeVisible()
  await expect(trigger).toContainText('Visual Studio Code')

  // 2. 区域选框使用醒目绿色边框，悬浮工具栏程序下拉按钮美化且显示应用图标
  await page.addInitScript(icon => {
    localStorage.setItem('region_selector_mode', 'region')
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'region-selector' } },
      transformCallback: () => 1,
      unregisterCallback() {},
      async invoke(command) {
        if (command === 'get_screens') return [{ id: 1, x: 0, y: 0, width: 1920, height: 1080, is_primary: true, name: 'Primary' }]
        if (command === 'get_apps') return [
          { name: 'Visual Studio Code', icon, window_count: 2, windows: [{ id: '101', title: 'VS Code', rect: { x: 80, y: 60, width: 1000, height: 700 }, is_minimized: false, is_maximized: false, is_visible: true }] },
        ]
        if (command === 'get_recording_status') return { recording: false, paused: false }
        if (command.includes('scale_factor')) return 1
        if (command.includes('position')) return { x: 0, y: 0 }
        return null
      },
    }
  }, png1x1)
  await page.goto('/region-selector.html')
  const rect = page.locator('.selection-rect')
  await expect(rect).toBeVisible()
  expect(await rect.evaluate(el => getComputedStyle(el).borderTopColor)).toBe('rgb(34, 197, 94)')
  const appTrigger = page.locator('.app-dropdown-trigger')
  await expect(appTrigger).toBeVisible()
  await appTrigger.click()
  const appOpt = page.locator('.app-option').first()
  await expect(appOpt.locator('img.app-icon')).toBeVisible()
  await appOpt.click()
  await expect(appTrigger.locator('img.app-icon')).toBeVisible()
  await expect(appTrigger).toContainText('Visual Studio Code')
})

test('stopping a recording jumps to the library and selects the newly recorded video', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    localStorage.setItem('recording_countdown', '0')
    localStorage.setItem('recording_after', 'stay')
  })
  await page.goto('/')
  await expect(page.locator('.recording-panel')).toBeVisible()

  // 1. 从录制页开始并停止录制 -> 自动跳转到视频库并选中新录制的视频
  await page.getByRole('button', { name: '开始录制', exact: true }).click()
  await expect(page.locator('.stop-btn')).toBeVisible()
  await page.locator('.stop-btn').click()

  await expect(page.locator('.video-list')).toBeVisible()
  const selectedCard = page.locator('.video-card.selected, .video-list-item.selected')
  await expect(selectedCard).toHaveCount(1)
  await expect(selectedCard).toHaveAttribute('aria-selected', 'true')
  await expect(selectedCard).toContainText(/recording_\d+\.mp4/)
  await expect(selectedCard.locator('input[type="checkbox"]')).toBeChecked()
  await expect(page.locator('.selection-bar')).toContainText('已选 1 个')
  await expect(page.locator('.selection-bar')).toContainText('编辑 / 播放')

  // 2. 手动切回录制页后再切到视频库，不会重复残留旧的自动选中状态
  await page.locator('.tab-button').filter({ hasText: '录制' }).click()
  await expect(page.locator('.recording-panel')).toBeVisible()
  await page.locator('.tab-button').filter({ hasText: '视频库' }).click()
  await expect(page.locator('.video-list')).toBeVisible()
  await expect(page.locator('.video-card.selected, .video-list-item.selected')).toHaveCount(0)

  expect(errors).toEqual([])
})

async function launchSelector(page, mode, { screens, mouse = { x: -500, y: -500 }, apps = [], appsDelay = 0 } = {}) {
  await page.addInitScript(({ mode, screens, mouse, apps, appsDelay }) => {
    localStorage.setItem('region_selector_mode', mode); localStorage.setItem('recording_screen_id', 'null'); localStorage.setItem('recording_countdown', '0')
    const mock = window.__selectorMock = { recording: false, toolbarRects: [], hitRects: [], mouse }
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'region-selector' } }, transformCallback: () => 1, unregisterCallback() {},
      async invoke(command, args = {}) {
        if (command === 'get_screens') return screens
        if (command === 'get_apps') { if (appsDelay) await new Promise(done => setTimeout(done, appsDelay)); return apps }
        if (command === 'get_recording_status') return { recording: mock.recording, paused: false }
        if (command === 'get_global_mouse_position') return [mock.mouse.x, mock.mouse.y]
        if (command === 'set_region_selector_shape') { mock.toolbarRects = args.toolbarRects; mock.hitRects = args.hitRects; return null }
        if (command.includes('scale_factor')) return 1
        if (command.includes('position')) return { x: 0, y: 0 }
        return null
      },
    }
  }, { mode, mouse, apps, appsDelay, screens: screens ?? [{ id: 1, x: 0, y: 0, width: 1280, height: 900, is_primary: true, name: 'Primary', work_area: { x: 0, y: 0, width: 1280, height: 852 }, scale: 1 }] })
  await page.goto('/region-selector.html')
  await expect(page.locator('.selection-toolbar')).toBeVisible()
}
const blocks = (page, x, y) => page.evaluate(([x, y]) => [...window.__selectorMock.toolbarRects, ...window.__selectorMock.hitRects]
  .some(([left, top, w, h]) => x >= left && x < left + w && y >= top && y < top + h), [x, y])

test('fullscreen toolbar stays off the top edge and the taskbar, then shrinks to a small tag until hovered', async ({ page }) => {
  await launchSelector(page, 'fullscreen')
  const toolbar = page.locator('.selection-toolbar')
  await expect.poll(async () => { const b = await toolbar.boundingBox(); return b.y > 700 && b.y + b.height <= 852 }).toBe(true)
  // 屏幕顶边（标签页、标题栏、关闭按钮）全部点得到
  for (const x of [5, 300, 640, 900, 1275]) expect(await blocks(page, x, 10)).toBe(false)
  await expect(toolbar).toHaveClass(/collapsed/, { timeout: 6000 })
  const small = await toolbar.boundingBox()
  expect(small.width * small.height).toBeLessThan(60 * 30)
  expect(small.y + small.height).toBeLessThanOrEqual(852)
  await toolbar.hover()
  await expect(toolbar).not.toHaveClass(/collapsed/)
  await expect(page.locator('.record-btn')).toBeVisible()
})

test('region selector lets clicks through everywhere except the toolbar and eight small handles', async ({ page }) => {
  await launchSelector(page, 'region')
  await expect(page.locator('.resize-handle')).toHaveCount(8)
  await expect.poll(() => page.evaluate(() => window.__selectorMock.hitRects.length)).toBe(8)
  const s = await page.locator('.selection-rect').boundingBox()
  // 选区中央、边框的大部分位置都穿透
  expect(await blocks(page, s.x + s.width / 2, s.y + s.height / 2)).toBe(false)
  expect(await blocks(page, s.x + s.width - 6, s.y + s.height * 0.25)).toBe(false)
  expect(await blocks(page, s.x + s.width * 0.25, s.y + s.height)).toBe(false)
  // 手柄可以拖动改大小
  const handle = await page.locator('.resize-handle.e').boundingBox()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down(); await page.mouse.move(handle.x + 60, handle.y + 10, { steps: 4 })
  // 拖动时整个窗口接收鼠标，光标离开手柄也不会断
  await expect.poll(() => blocks(page, 5, 5)).toBe(true)
  await page.mouse.up()
  expect((await page.locator('.selection-rect').boundingBox()).width).toBeGreaterThan(s.width + 40)
  await expect.poll(() => blocks(page, 5, 5)).toBe(false)
  // 拖工具条空白处只移动工具条，不动选区
  const before = await page.locator('.selection-rect').boundingBox(), label = await page.locator('.coords-size').boundingBox()
  await page.mouse.move(label.x + 5, label.y + 5)
  await page.mouse.down(); await page.mouse.move(label.x + 5, label.y + 305, { steps: 4 }); await page.mouse.up()
  expect(await page.locator('.selection-rect').boundingBox()).toEqual(before)
  expect((await page.locator('.coords-size').boundingBox()).y).toBeGreaterThan(label.y + 250)
})

test('window dropdown opens on the first click even while windows are still loading, and never jumps off screen', async ({ page }) => {
  const app = (name, rect) => ({ name, icon: null, window_count: 1, windows: [{ id: name, title: name, rect }] })
  await launchSelector(page, 'region', { appsDelay: 1200, apps: [app('Editor', { x: 200, y: 150, width: 600, height: 400 }), app('Hidden', { x: -32000, y: -32000, width: 160, height: 64 })] })
  const trigger = page.locator('.app-dropdown-trigger'), list = page.locator('.app-dropdown-list')
  await trigger.click()
  await expect(list).toBeVisible({ timeout: 500 })
  await expect(list).toContainText('正在读取窗口')
  // 列表读完后菜单还开着
  await expect(list.getByRole('option')).toHaveCount(2)
  await list.getByRole('option', { name: 'Editor' }).click()
  await expect(list).toHaveCount(0)
  await expect.poll(async () => Math.round((await page.locator('.selection-rect').boundingBox()).x)).toBe(200)
  // 已经最小化的窗口在屏幕外：选区留在原处，工具条不会跟着消失
  await trigger.click()
  await list.getByRole('option', { name: 'Hidden' }).click()
  await expect(list).toHaveCount(0)
  await page.waitForTimeout(200)
  expect(Math.round((await page.locator('.selection-rect').boundingBox()).x)).toBe(200)
  await expect(page.locator('.selection-toolbar')).toBeInViewport()
})

test('floating record bar sits outside the captured area, or docks above the taskbar and collapses', async ({ page }) => {
  const launch = async capture => {
    await page.addInitScript(capture => {
      localStorage.clear()
      window.__places = []
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'record-bar' } }, transformCallback: () => 1, unregisterCallback() {},
        async invoke(command, args = {}) {
          if (command === 'get_screens') return [{ id: 1, x: 0, y: 0, width: 1920, height: 1080, is_primary: true, name: 'Primary', work_area: { x: 0, y: 0, width: 1920, height: 1032 }, scale: 1 }]
          if (command === 'get_recording_status') return { recording: true, paused: false, output_path: 'a.mp4', capture_rect: capture, busy: false }
          if (command === 'get_global_mouse_position') return [0, 0]
          if (command === 'record_bar_place') { window.__places.push(args); return null }
          return null
        },
      }
    }, capture)
    await page.goto('/record-bar.html')
    await expect.poll(() => page.evaluate(() => window.__places.length)).toBeGreaterThan(0)
    return page.evaluate(() => window.__places.at(-1))
  }
  const region = await launch({ x: 200, y: 200, width: 800, height: 500 })
  expect(region.y + region.height).toBeLessThanOrEqual(200)
  await page.waitForTimeout(3000)
  await expect(page.locator('.record-bar')).not.toHaveClass(/collapsed/)

  const full = await launch({ x: 0, y: 0, width: 1920, height: 1080 })
  expect(full.y).toBeGreaterThan(900); expect(full.y + full.height).toBeLessThanOrEqual(1032)
  await expect(page.locator('.record-bar')).toHaveClass(/collapsed/, { timeout: 6000 })
  await expect.poll(() => page.evaluate(() => window.__places.at(-1).width)).toBeLessThan(100)
  const small = await page.evaluate(() => window.__places.at(-1))
  expect(small.y + small.height).toBe(full.y + full.height)
  await page.locator('.record-bar').hover()
  await expect(page.getByRole('button', { name: '停止并保存' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.__places.at(-1).width)).toBe(full.width)
})

// 主窗口 + 可控的后端：记录调用，并能模拟系统发来的全局快捷键
async function launchMain(page, { countdown = 0, taken = null } = {}) {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(({ countdown }) => { localStorage.setItem('recording_countdown', String(countdown)); localStorage.setItem('recording_after', 'stay') }, { countdown })
  await page.goto('/')
  await expect(page.locator('.recording-panel')).toBeVisible()
  await page.evaluate(taken => {
    const internals = window.__TAURI_INTERNALS__, invoke = internals.invoke
    window.__calls = []; window.__taken = taken
    internals.invoke = (command, args) => {
      window.__calls.push({ command, args })
      if (command === 'set_recording_hotkeys') return Promise.resolve({ toggle: window.__taken && args.toggle === window.__taken ? 'taken' : null, pause: null })
      return invoke(command, args)
    }
  }, taken)
  return errors
}
const pressHotkey = (page, action) => page.evaluate(action => window.__shibacastMockEmit('recording-hotkey', action), action)
const countCalls = (page, command) => page.evaluate(command => window.__calls.filter(call => call.command === command).length, command)

test('the global hotkey starts a recording from any page and is not replayed when coming back', async ({ page }) => {
  const errors = await launchMain(page)
  await expect(page.locator('.start-btn .hotkey-chip')).toHaveText('Ctrl+Alt+F9')
  await page.locator('.tab-button').filter({ hasText: '视频库' }).click()
  await expect(page.locator('.video-list')).toBeVisible()
  await pressHotkey(page, 'start')
  await expect(page.locator('.stop-btn')).toBeVisible()
  expect(await countCalls(page, 'start_recording')).toBe(1)
  await page.locator('.stop-btn').click()
  await expect(page.locator('.video-list')).toBeVisible()
  // 回到录制页不能把刚才那次按键再执行一遍
  await page.locator('.tab-button').filter({ hasText: '录制' }).click()
  await expect(page.getByRole('button', { name: '开始录制', exact: true })).toBeVisible()
  await page.waitForTimeout(1500)
  expect(await countCalls(page, 'start_recording')).toBe(1)
  expect(errors).toEqual([])
})

test('pressing the hotkey again during the countdown cancels it without showing the main window', async ({ page }) => {
  const errors = await launchMain(page, { countdown: 5 })
  await pressHotkey(page, 'start')
  await expect(page.locator('.countdown-number')).toBeVisible()
  await pressHotkey(page, 'cancel')
  await expect(page.locator('.countdown-number')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '开始录制', exact: true })).toBeEnabled()
  expect(await countCalls(page, 'start_recording')).toBe(0)
  expect(await page.evaluate(() => window.__calls.filter(call => call.command === 'set_main_window_visible' && call.args.visible).length)).toBe(0)
  expect(errors).toEqual([])
})

test('a hotkey start that cannot begin brings the main window back with the reason', async ({ page }) => {
  await launchMain(page)
  await page.getByRole('radio', { name: '窗口', exact: true }).click()
  await pressHotkey(page, 'start')
  await expect(page.locator('.toast')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.__calls.some(call => call.command === 'set_main_window_visible' && call.args.visible))).toBe(true)
  expect(await countCalls(page, 'start_recording')).toBe(0)
})

test('recording shortcuts can be changed, cleared and restored, and conflicts are explained', async ({ page }) => {
  const errors = await launchMain(page, { taken: 'Ctrl+Shift+KeyR' })
  const last = () => page.evaluate(() => window.__calls.filter(call => call.command === 'set_recording_hotkeys').at(-1)?.args)
  await page.locator('.tab-button').filter({ hasText: '设置' }).click()
  const card = page.locator('.hotkey-settings'), toggle = card.getByRole('button', { name: '修改“开始 / 停止录制”的快捷键' })
  await expect(toggle).toHaveText('Ctrl+Alt+F9')
  // 设置期间先停用现有快捷键，单个字母不接受，和另一个操作重复也不接受
  await toggle.click()
  await expect.poll(last).toEqual({ toggle: null, pause: null })
  await page.keyboard.press('r')
  await expect(card.getByRole('alert')).toContainText('请加上 Ctrl')
  await page.keyboard.press('Control+Alt+F10')
  await expect(card.getByRole('alert')).toContainText('另一个操作')
  await page.keyboard.press('Control+Shift+R')
  await expect(toggle).toHaveText('Ctrl+Shift+R')
  await expect(card.getByRole('alert')).toContainText('已被其他程序占用')
  // Esc 放弃修改，原来的设置重新生效
  await toggle.click(); await page.keyboard.press('Escape')
  await expect(toggle).toHaveText('Ctrl+Shift+R')
  await expect.poll(last).toEqual({ toggle: 'Ctrl+Shift+KeyR', pause: 'Ctrl+Alt+F10' })
  await toggle.click(); await page.keyboard.press('F8')
  await expect(toggle).toHaveText('F8')
  await expect(card.getByRole('alert')).toHaveCount(0)
  await card.getByRole('button', { name: '清除“暂停 / 继续”的快捷键' }).click()
  await expect.poll(last).toEqual({ toggle: 'F8', pause: null })
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('recording_hotkeys')))).toEqual({ toggle: 'F8', pause: null })
  await card.getByRole('button', { name: '恢复默认' }).click()
  await expect.poll(last).toEqual({ toggle: 'Ctrl+Alt+F9', pause: 'Ctrl+Alt+F10' })
  expect(errors).toEqual([])
})
