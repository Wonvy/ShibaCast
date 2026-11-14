import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

const dir = await mkdtemp(join(tmpdir(), 'shibacast-frame-clock-'))
const source = await readFile(new URL('../src/shared/editor/video-clock.ts', import.meta.url), 'utf8')
await writeFile(join(dir, 'clock.mjs'), ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText)
const { bindVideoFrameClock, sourceFrameTime } = await import(pathToFileURL(join(dir, 'clock.mjs')))
test.after(async () => {
  assert.ok(resolve(dir).startsWith(resolve(tmpdir()) + sep))
  await rm(dir, { recursive: true, force: true })
})

function fakeVideo() {
  let id = 0
  const callbacks = new Map(), cancelled = []
  return { currentTime: 4.2, seeking: false, callbacks, cancelled,
    requestVideoFrameCallback(fn) { callbacks.set(++id, fn); return id },
    cancelVideoFrameCallback(id) { cancelled.push(id); callbacks.delete(id) },
    present(time) { const [id, fn] = callbacks.entries().next().value; callbacks.delete(id); fn(100, { mediaTime: time }) },
  }
}
test('uses the displayed frame PTS when playback clock is ahead of the decoded picture', () => {
  const video = fakeVideo(), times = []
  const stop = bindVideoFrameClock(video, time => times.push(time), 30)
  video.present(2.1); video.present(2.133333)
  assert.deepEqual(times, [2.1, 2.133333])
  const stale = [...video.callbacks.values()][0]
  stop(); stale(100, { mediaTime: 9 })
  assert.equal(times.length, 2)
  assert.equal(video.callbacks.size, 0)
})
test('does not composite an old decoded picture with the requested seek position', () => {
  const video = fakeVideo(), times = []
  const stop = bindVideoFrameClock(video, time => times.push(time), 30)
  video.seeking = true; video.present(1)
  assert.deepEqual(times, [])
  video.seeking = false; video.present(3.2)
  assert.deepEqual(times, [3.2]); stop()
})
test('fallback time is aligned to the source frame rather than between two frames', () => {
  assert.equal(sourceFrameTime(1.049, 30), 31 / 30)
  assert.equal(sourceFrameTime(1.05, 60), 1.05)
  assert.equal(sourceFrameTime(0, 30), 0)
})
