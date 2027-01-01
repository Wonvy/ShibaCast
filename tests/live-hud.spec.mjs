import { test, expect } from '@playwright/test'

// 桌面悬浮窗：按键提示和鼠标小窗。后端换成可以手动发事件的模拟。
async function openWindow(page, url, settings) {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(settings => {
    for (const [key, value] of Object.entries(settings)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
    const callbacks = new Map(), listeners = new Map()
    let next = 0
    window.__emit = (event, payload) => (listeners.get(event) || []).forEach(id => callbacks.get(id)?.({ event, payload, id: 0 }))
    window.__listening = event => listeners.has(event)
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'hud' }, currentWebview: { label: 'hud' } },
      transformCallback(callback) { callbacks.set(++next, callback); return next },
      unregisterCallback() {},
      async invoke(command, args = {}) {
        if (command === 'plugin:event|listen') { listeners.set(args.event, [...(listeners.get(args.event) || []), args.handler]); return args.handler }
        return null
      },
    }
  }, settings)
  await page.goto(url)
  return errors
}
const emit = (page, event, ...payloads) => page.evaluate(([event, payloads]) => payloads.forEach(payload => window.__emit(event, payload)), [event, payloads])
const down = (...keys) => ({ type: keys.length > 1 ? 'chord' : 'keyDown', keys, t: 0 })
const up = key => ({ type: 'keyUp', keys: [key], t: 0 })

test('overlay keycaps follow the real keys: down while held, each key rises on its own', async ({ page }) => {
  const errors = await openWindow(page, '/overlay.html', { keyDisplayStyle: 'mech', keyDisplayDuration: '5000' })
  await expect.poll(() => page.evaluate(() => window.__listening('key-event'))).toBe(true)
  await emit(page, 'key-event', down('ControlLeft'), down('S', 'ControlLeft'))
  const caps = page.locator('.kd-key'), pressed = page.locator('.kd-key.is-down')
  await expect(caps).toHaveText(['Ctrl', 'S'])
  await expect(pressed).toHaveCount(2)
  // 长按不会自己弹起
  await page.waitForTimeout(1800)
  await expect(pressed).toHaveCount(2)
  await emit(page, 'key-event', up('S'))
  await expect(pressed).toHaveText(['Ctrl'])
  await emit(page, 'key-event', up('ControlLeft'))
  await expect(pressed).toHaveCount(0)
  await expect(caps).toHaveText(['Ctrl', 'S'])
  expect(errors).toEqual([])
})

test('overlay shows symbol keys as printed on the keyboard', async ({ page }) => {
  const errors = await openWindow(page, '/overlay.html', { keyDisplayStyle: 'mech', keyDisplayDuration: '5000', keyMaxDisplayCount: '1' })
  await expect.poll(() => page.evaluate(() => window.__listening('key-event'))).toBe(true)
  const caps = page.locator('.kd-key')
  for (const [code, symbol] of [['BracketLeft', '['], ['BracketRight', ']'], ['Equal', '='], ['Comma', ','], ['+', '+'], ['ArrowUp', '↑']]) {
    await emit(page, 'key-event', down('ControlLeft'), down(code, 'ControlLeft'))
    await expect(caps).toHaveText(['Ctrl', symbol])
    await emit(page, 'key-event', up(code), up('ControlLeft'))
  }
  expect(errors).toEqual([])
})

test('overlay keycaps never get stuck down when animation frames arrive late', async ({ page }) => {
  // 电脑忙或窗口被隐藏时，动画帧会比定时器晚到
  await page.addInitScript(() => { window.requestAnimationFrame = callback => window.setTimeout(() => callback(performance.now()), 400) })
  const errors = await openWindow(page, '/overlay.html', { keyDisplayStyle: 'keycap-pbt', keyDisplayDuration: '5000' })
  await expect.poll(() => page.evaluate(() => window.__listening('key-event'))).toBe(true)
  await emit(page, 'key-event', down('A'), up('A'))
  await expect(page.locator('.kd-key')).toHaveText(['A'])
  await page.waitForTimeout(1100)
  await expect(page.locator('.kd-key.is-down')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('mouse window uses the saved style, presses the clicked button and switches style live', async ({ page }) => {
  const errors = await openWindow(page, '/screencast-keys.html', { mouseDisplayStyle: 'ceramic', showScreencastKeys: 'true' })
  await expect.poll(() => page.evaluate(() => window.__listening('mouse-event') && window.__listening('mouse-style-changed'))).toBe(true)
  await expect(page.locator('.mouse-figure')).toBeVisible()
  await expect(page.locator('.keys-container')).toHaveClass(/light-theme/)
  await emit(page, 'mouse-event', { event_type: 'Click', button: 'left', x: 1, y: 1, timestamp: 0 })
  await expect(page.locator('.mouse-figure .part.down')).toHaveCount(1)
  await emit(page, 'mouse-event', { event_type: 'DragEnd', button: 'left', x: 1, y: 1, timestamp: 1 })
  await expect(page.locator('.mouse-figure .part.down')).toHaveCount(0)
  await emit(page, 'mouse-style-changed', { style: 'dark' })
  await expect(page.locator('.mouse-figure')).toHaveCount(0)
  await expect(page.locator('.keys-container')).not.toHaveClass(/light-theme/)
  expect(errors).toEqual([])
})

test('mouse style picked in settings is pressable in the preview and survives a restart', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: '直播模式' }).click()
  await page.getByRole('button', { name: '外观与位置' }).click()
  const styles = page.getByRole('radiogroup', { name: '鼠标窗口' })
  await expect(styles.getByRole('radio')).toHaveCount(8)
  await styles.getByRole('radio', { name: '复古米色' }).click()
  const stage = page.locator('.mouse-window-panel .preview-stage')
  await stage.hover()
  await page.mouse.down({ button: 'right' })
  await expect(stage.locator('.part.down')).toHaveCount(1)
  await page.mouse.up({ button: 'right' })
  await expect(stage.locator('.part.down')).toHaveCount(0)
  await page.reload()
  await page.getByRole('tab', { name: '直播模式' }).click()
  await page.getByRole('button', { name: '外观与位置' }).click()
  await expect(styles.getByRole('radio', { name: '复古米色' })).toHaveAttribute('aria-checked', 'true')
})
