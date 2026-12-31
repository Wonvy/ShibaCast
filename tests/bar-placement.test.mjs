import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const source = await readFile(new URL('../src/shared/barPlacement.ts', import.meta.url), 'utf8')
const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } }).outputText
const { placeBar, resizeHandles, intersects } = await import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`)

const bar = { width: 172, height: 40 }
const screen = (x, y, width, height, taskbar = 48) => ({ bounds: { x, y, width, height }, work: { x, y, width, height: height - taskbar } })
const main = screen(0, 0, 1920, 1080)
const inside = (box, area) => box.x >= area.x && box.y >= area.y && box.x + box.width <= area.x + area.width && box.y + box.height <= area.y + area.height

test('the bar goes above, below, right, then left of the captured area', () => {
  const at = capture => { const p = placeBar(capture, bar, [main]); assert.equal(p.overlaps, false); assert.ok(!intersects({ ...p, ...bar }, capture)); assert.ok(inside({ ...p, ...bar }, main.work)); return p }
  assert.ok(at({ x: 400, y: 300, width: 800, height: 400 }).y < 300)
  assert.ok(at({ x: 400, y: 10, width: 800, height: 600 }).y >= 610)
  assert.ok(at({ x: 100, y: 0, width: 1200, height: 1030 }).x >= 1300)
  assert.ok(at({ x: 700, y: 0, width: 1220, height: 1030 }).x + bar.width <= 700)
})

test('a full-screen capture docks above the taskbar, never at the top edge', () => {
  const p = placeBar(main.bounds, bar, [main])
  assert.equal(p.overlaps, true)
  assert.ok(p.y > 900 && p.y + bar.height <= 1032)
})

test('an unrecorded second screen is preferred for a full-screen capture when allowed', () => {
  const second = screen(-1280, 200, 1280, 720)
  const p = placeBar(main.bounds, bar, [main, second], { otherScreens: true })
  assert.equal(p.overlaps, false)
  assert.ok(inside({ ...p, ...bar }, second.work))
  assert.equal(placeBar(main.bounds, bar, [main, second]).overlaps, true)
})

test('the bar stays on the screen being recorded when screens differ in height', () => {
  // 右边的屏幕更矮、位置更低：以前按整个虚拟桌面计算，会把工具条放到看不见的地方
  const small = screen(1920, 300, 1280, 720)
  const p = placeBar({ x: 2000, y: 310, width: 600, height: 500 }, bar, [main, small])
  assert.ok(inside({ ...p, ...bar }, small.work))
})

test('resize handles leave most of the border free and skip screen corners', () => {
  const free = resizeHandles({ x: 300, y: 200, width: 800, height: 600 }, main.bounds)
  assert.equal(free.length, 8)
  const covered = free.filter(h => h.dir.length === 1).reduce((sum, h) => sum + Math.max(h.width, h.height), 0)
  assert.ok(covered < 2 * (800 + 600) * 0.1)
  // 占满屏幕：四个角都不放手柄（右上角是关闭按钮），边上的手柄全部在屏幕以内
  const full = resizeHandles(main.bounds, main.bounds)
  assert.deepEqual(full.map(h => h.dir).sort(), ['e', 'n', 's', 'w'])
  assert.ok(full.every(h => inside(h, main.bounds)))
})
