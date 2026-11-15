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
  await page.locator('.record-btn').click()
  await expect.poll(() => page.evaluate(() => window.__selectorMock.requests[0]?.mode)).toBe('fullscreen')
  await page.locator('.stop-btn').click()
  await expect.poll(() => page.evaluate(() => window.__selectorMock.recording)).toBe(false)
  await page.evaluate(() => localStorage.setItem('region_selector_mode','region'))
  await page.locator('.record-btn').click()
  await expect.poll(() => page.evaluate(() => window.__selectorMock.requests[1]?.mode)).toBe('region')
})

test('selector window is shaped to the border ring and toolbar so a lost transparency cannot cover the desktop', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('region_selector_mode', 'region'); localStorage.setItem('recording_countdown', '0')
    // 测试跑在 macOS 的浏览器里：强制打开这个只在 Windows 上默认启用的功能
    localStorage.setItem('region_selector_shaped', '1')
    const mock = window.__selectorMock = { shapes: [], rect: null }
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'region-selector' } }, transformCallback: () => 1, unregisterCallback() {},
      async invoke(command, args = {}) {
        if (command === 'get_screens') return [{ id: 1, x: 0, y: 0, width: 1920, height: 1080, is_primary: true, name: 'Primary' }]
        if (command === 'get_windows') return []
        if (command === 'get_recording_status') return { recording: false, paused: false }
        if (command === 'region_selected') { mock.rect = args.rect; return null }
        if (command === 'set_region_selector_shape') { mock.shapes.push(args.rects); return null }
        if (command.includes('scale_factor')) return 1
        if (command.includes('position')) return { x: 0, y: 0 }
        return null
      }
    }
  })
  await page.goto('/region-selector.html')
  await expect(page.locator('.selection-toolbar')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.__selectorMock.shapes.at(-1)?.length || 0)).toBeGreaterThanOrEqual(5)
  const { rects, toolbar, selection, viewport } = await page.evaluate(() => {
    const box = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } }
    return { rects: window.__selectorMock.shapes.at(-1), toolbar: box('.selection-toolbar'), selection: box('.selection-rect'), viewport: { w: innerWidth, h: innerHeight } }
  })
  const scale = await page.evaluate(() => devicePixelRatio)
  const covers = (px, py) => rects.some(([x, y, w, h]) => px * scale >= x && px * scale < x + w && py * scale >= y && py * scale < y + h)
  // 工具栏四角和选区边框上的点都在窗口形状之内
  expect(covers(toolbar.x + 1, toolbar.y + 1)).toBe(true)
  expect(covers(toolbar.x + toolbar.w - 1, toolbar.y + toolbar.h - 1)).toBe(true)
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
  await page.getByRole('radio', { name: '圆形', exact: true }).click()
  await expect.poll(calls).toContainEqual({ size: 240, shape: 'circle' })
  // 小窗右键菜单：改成圆角
  await emit('shape', 'rounded')
  await expect.poll(calls).toContainEqual({ size: 240, shape: 'rounded' })
  await expect(page.getByRole('radio', { name: '圆角', exact: true })).toHaveAttribute('aria-checked', 'true')
  // Ctrl + 滚轮：任意大小，下拉框里显示成自定义大小并记住
  await emit('size', '272')
  await expect.poll(calls).toContainEqual({ size: 272, shape: 'rounded' })
  await expect(page.getByLabel('摄像头画面大小')).toHaveValue('272')
  expect(await page.evaluate(() => localStorage.getItem('camera_size'))).toBe('272')
  // 超出范围的大小不接受
  await emit('size', '5000')
  await expect(page.getByLabel('摄像头画面大小')).toHaveValue('272')
  // 菜单里的“关闭摄像头”
  await emit('close', '')
  await expect.poll(async () => (await calls()).at(-1)).toBe('hide')
  await expect(page.getByRole('radio', { name: '关闭', exact: true })).toHaveAttribute('aria-checked', 'true')
  expect(errors).toEqual([])
})

test('main window has a fixed status bar that can be dragged taller, and the recording tab no longer lists recent recordings', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 620, height: 840 })
  await page.goto('/tests/harness/screenshots.html?view=recording')
  const bar = page.locator('.status-bar')
  await expect(bar).toBeVisible()
  await expect(bar.getByRole('status')).toHaveText('就绪')
  // 状态栏贴在窗口最底部
  const collapsed = await bar.boundingBox()
  expect(Math.round(collapsed.y + collapsed.height)).toBe(840)
  expect(collapsed.height).toBeLessThan(40)
  // 录制页底部不再有“最近录制”
  await expect(page.getByText('最近录制')).toHaveCount(0)
  // 向上拖动顶边：变高并显示提示记录，高度记在本机
  const handle = await page.getByRole('separator', { name: '调整状态栏高度' }).boundingBox()
  await page.mouse.move(handle.x + 200, handle.y + handle.height / 2)
  await page.mouse.down(); await page.mouse.move(handle.x + 200, handle.y - 140, { steps: 5 }); await page.mouse.up()
  const expanded = await bar.boundingBox()
  expect(expanded.height).toBeGreaterThan(150)
  expect(Math.round(expanded.y + expanded.height)).toBe(840)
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

test('the move handle in the middle of the selection is a perfect circle', async ({ page }) => {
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
