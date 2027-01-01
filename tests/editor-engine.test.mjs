import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

// Run the production TypeScript without adding a test framework or bundler to the application.
const dir = await mkdtemp(join(tmpdir(), 'shibacast-editor-test-'))
for (const name of ['inputLooks', 'keyNames', 'pointerImage', 'wallpapers', 'musicShapes', 'musicLibrary', 'subtitles', 'model', 'layers', 'scene3d', 'sfx', 'engine']) {
  const source = await readFile(new URL(`../src/shared/editor/${name}.ts`, import.meta.url), 'utf8')
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } }).outputText
  await writeFile(
    join(dir, `${name}.mjs`),
    output
      .replaceAll("'./inputLooks'", "'./inputLooks.mjs'")
      .replaceAll("'./keyNames'", "'./keyNames.mjs'")
      .replaceAll("'./pointerImage'", "'./pointerImage.mjs'")
      .replaceAll("'./wallpapers'", "'./wallpapers.mjs'")
      .replaceAll("'./model'", "'./model.mjs'")
      .replaceAll("'./layers'", "'./layers.mjs'")
      .replaceAll("'./scene3d'", "'./scene3d.mjs'")
      .replaceAll("'./sfx'", "'./sfx.mjs'"),
  )
}
const { createProject, regenerate, sampleFrame, validateProject, cameraForRect, renderFrame, formatShortcut, clickLabel, mouseTrackEvents, mouseTrackColor, keyIntervals, cameraCropRect, adjustCameraCrop, drawShortcutHint, applyAnimationPatch, resolveKeyHint, applyScene3DPreset, resolvePose3D, createProjector3D, sourceToDisplayNormalized, displayToSourceNormalized, frameProjector3D, stageCropRect, adjustStageCrop, createScene3DClip, layerSurface, sourceBoxOfStageRect, keyPressDepth, cursorPressDepth } = await import(pathToFileURL(join(dir, 'engine.mjs')))
const { SHORTCUT_STYLES, CURSOR_SHAPES, keptSegments, segmentsDuration, outputToSourceTime, audioVolumes, allAnnotations, findAnnotation, sourceToOutputTime, musicPlayLength, musicGain, resolveCanvasDimensions, computeVideoContentRect } = await import(pathToFileURL(join(dir, 'model.mjs')))
test.after(() => rm(dir, { recursive: true, force: true }))

test('kept segments subtract trim and overlapping cuts, and map output time back to source time', () => {
  assert.deepEqual(keptSegments(10), [{ start: 0, end: 10 }])
  assert.deepEqual(keptSegments(10, { start: 1, end: 9 }), [{ start: 1, end: 9 }])
  // 重叠、乱序、超出裁剪范围的片段都能处理
  const segments = keptSegments(10, { start: 1, end: 9 }, [{ start: 5, end: 6 }, { start: 2, end: 3 }, { start: 2.5, end: 3.5 }, { start: 8.5, end: 12 }, { start: 0, end: 1.5 }])
  assert.deepEqual(segments, [{ start: 1.5, end: 2 }, { start: 3.5, end: 5 }, { start: 6, end: 8.5 }])
  assert.equal(segmentsDuration(segments), 4.5)
  assert.equal(outputToSourceTime(segments, 0), 1.5)
  assert.equal(outputToSourceTime(segments, 0.25), 1.75)
  assert.equal(outputToSourceTime(segments, 0.5), 3.5)
  assert.equal(outputToSourceTime(segments, 2.5), 6.5)
  assert.equal(outputToSourceTime(segments, 99), 8.5)
  // 全部剪光时退回整个裁剪范围
  assert.deepEqual(keptSegments(10, { start: 1, end: 9 }, [{ start: 0, end: 10 }]), [{ start: 1, end: 9 }])
})

test('background music follows output time, loops or stops, fades at both ends and is validated', () => {
  const segments = [{ start: 1.5, end: 2 }, { start: 3.5, end: 5 }, { start: 6, end: 8.5 }]
  // 源时间 → 成片时间；落在剪掉的部分时停在前一段的结尾
  assert.equal(sourceToOutputTime(segments, 0), 0)
  assert.equal(sourceToOutputTime(segments, 1.75), 0.25)
  assert.equal(sourceToOutputTime(segments, 3), 0.5)
  assert.equal(sourceToOutputTime(segments, 6.5), 2.5)
  assert.equal(sourceToOutputTime(segments, 99), 4.5)
  for (const time of [0, 0.3, 1.2, 4.4]) assert.ok(Math.abs(sourceToOutputTime(segments, outputToSourceTime(segments, time)) - time) < 1e-9)
  const music = { path: '/m.mp3', name: 'm.mp3', duration: 6, volume: 0.5, offset: 1, fadeIn: 1, fadeOut: 2, loop: true }
  // 循环：铺满成片；不循环：放到音乐结束（从 offset 算起）
  assert.equal(musicPlayLength(music, 20), 20)
  assert.equal(musicPlayLength({ ...music, loop: false }, 20), 5)
  assert.equal(musicPlayLength({ ...music, loop: false }, 3), 3)
  // 淡入、平稳、淡出、范围之外
  assert.equal(musicGain(music, 0, 20), 0)
  assert.equal(musicGain(music, 0.5, 20), 0.25)
  assert.equal(musicGain(music, 10, 20), 0.5)
  assert.equal(musicGain(music, 19, 20), 0.25)
  assert.equal(musicGain(music, 20, 20), 0)
  assert.equal(musicGain({ ...music, loop: false }, 5.5, 20), 0)
  assert.equal(musicGain({ ...music, fadeIn: 0, fadeOut: 0 }, 0, 20), 0.5)
  const project = createProject(media, mouse, [])
  project.music = music
  assert.doesNotThrow(() => validateProject(project))
  for (const bad of [{ volume: 3 }, { duration: 0 }, { offset: -1 }, { loop: 'yes' }, { path: 5 }, { fadeIn: Number.NaN }]) {
    project.music = { ...music, ...bad }
    assert.throws(() => validateProject(project), JSON.stringify(bad))
  }
})

test('audio volumes default to full, honour mute and reject bad project values', () => {
  assert.deepEqual(audioVolumes(3, { 0: { volume: 0.5, muted: false }, 2: { volume: 1.5, muted: true } }), [0.5, 1, 0])
  assert.deepEqual(audioVolumes(0), [])
  const project = createProject(media, mouse, [])
  assert.doesNotThrow(() => validateProject({ ...project, cuts: [{ id: 'a', start: 1, end: 2 }], audio: { 0: { volume: 1.2, muted: false } } }))
  assert.throws(() => validateProject({ ...project, cuts: [{ id: 'a', start: 2, end: 1 }] }))
  assert.throws(() => validateProject({ ...project, audio: { 0: { volume: 9, muted: false } } }))
})

const media = { path: 'D:/capture.mp4', width: 1920, height: 1080, duration: 10, fps: 60, cursorBaked: false }
const mouse = [
  { event_type: 'click', timestamp: 1000, x: 384, y: 324 },
  { event_type: 'move', timestamp: 2000, x: 1900, y: 10 },
  { event_type: 'move', timestamp: 3000, x: 20, y: 1060 },
  { event_type: 'click', timestamp: 5000, x: 1344, y: 756 },
]
const approximately = (a, b, epsilon = 1e-7) => assert.ok(Math.abs(a - b) <= epsilon, `${a} ≈ ${b}`)

test('left and right held drawing preserves every sampled path point and leaves from its release position', () => {
  for (const button of ['left', 'right']) {
    const p = createProject(media, [
      { event_type: button === 'left' ? 'click' : 'right_click', button, timestamp: 1000, x: 192, y: 108 },
      { event_type: 'move', timestamp: 1500, x: 900, y: 108 },
      { event_type: 'move', timestamp: 2000, x: 900, y: 800 },
      { event_type: 'drag_end', button, timestamp: 2500, x: 1500, y: 800 },
      { event_type: 'click', button: 'left', timestamp: 5000, x: 1000, y: 200 },
      { event_type: 'drag_end', button: 'left', timestamp: 5100, x: 1000, y: 200 },
    ])
    for (const [time, x, y] of [[1.5, 900, 108], [2, 900, 800], [2.5, 1500, 800], [3, 1500, 800]]) {
      const at = sampleFrame(p, time).cursor; approximately(at.x, x / 1920); approximately(at.y, y / 1080)
    }
    assert.ok(!p.motions.some(m => m.start < 2.5 && m.end > 1))
    const after = p.motions.find(m => m.end === 5)
    approximately(after.from.x, 1500 / 1920); approximately(after.from.y, 800 / 1080)
    assert.equal(p.clicks[0].button, button)
    assert.equal(clickLabel(p.clicks[0]), button === 'left' ? '左键单击' : '右键单击')
  }
})

test('recording that ends while a button is held still preserves the original path', () => {
  const p = createProject(media, [{ event_type: 'click', button: 'left', timestamp: 1000, x: 100, y: 100 }, { event_type: 'move', timestamp: 2000, x: 1400, y: 600 }])
  approximately(sampleFrame(p, 2).cursor.x, 1400 / 1920)
})

test('click styles are independent, persist through save and validate all effect values', () => {
  const p = createProject(media, [{ event_type: 'right_click', timestamp: 1000, x: 100, y: 100 }])
  p.cursor.clickEffects.right.duration = 2
  p.cursor.clickEffects.right.color = '#ff0000'
  assert.equal(sampleFrame(p, 2).clicks.length, 1)
  assert.equal(validateProject(p).cursor.clickEffects.right.color, '#ff0000')
  assert.equal(p.cursor.clickEffects.left.duration, 0.5)
  p.cursor.clickEffects.right.duration = -1
  assert.throws(() => validateProject(p), /时长/)
})

test('shortcut formatting uses canonical labels and spaced separators', () => {
  assert.equal(formatShortcut('ControlLeft+KeyC'), 'Ctrl + C')
  assert.equal(formatShortcut('ctrl+shiftRight+Digit1'), 'Ctrl + Shift + 1')
  assert.equal(formatShortcut('Ctrl+C'), 'Ctrl + C')
})

test('recorded pointer images switch by time even at a stationary hover, including hidden state', () => {
  const snapshot = (visible = true) => ({ image_data: '', width: 32, height: 32, hotspot_x: 3, hotspot_y: 4, visible })
  const p = createProject(media, [
    { event_type: 'move', timestamp: 0, x: 100, y: 100, cursor_state: 'arrow', cursor_image: snapshot() },
    { event_type: 'move', timestamp: 1000, x: 100, y: 100, cursor_state: 'hand', cursor_image: snapshot() },
    { event_type: 'move', timestamp: 2000, x: 100, y: 100, cursor_state: 'i_beam', cursor_image: snapshot() },
    { event_type: 'move', timestamp: 3000, x: 100, y: 100, cursor_image: snapshot(false) },
  ])
  assert.equal(p.cursor.shape, 'system')
  assert.equal(sampleFrame(p, 0.9).cursor.state, 'arrow')
  assert.equal(sampleFrame(p, 1).cursor.state, 'hand')
  assert.equal(sampleFrame(p, 2).cursor.state, 'i_beam')
  assert.equal(sampleFrame(p, 3).cursor.visible, false)
  p.cursor.shape = 'arrow'
  assert.equal(sampleFrame(p, 3).cursor.visible, true)
})

test('straight pointer holds at A, travels only on A→B and reaches B exactly at its click', () => {
  const p = createProject(media, mouse)
  const hold = sampleFrame(p, 3).cursor
  approximately(hold.x, 0.2); approximately(hold.y, 0.3)
  const midpoint = sampleFrame(p, 4.8).cursor
  approximately((midpoint.x - 0.2) / 0.5, (midpoint.y - 0.3) / 0.4)
  approximately(midpoint.x, 0.45); approximately(midpoint.y, 0.5)
  const end = sampleFrame(p, 5).cursor
  approximately(end.x, 0.7); approximately(end.y, 0.7)
})

test('original trajectory remains recoverable and includes original wandering', () => {
  const p = createProject(media, mouse)
  const before = JSON.stringify(p.originalEvents)
  p.settings.preserveOriginal = true
  approximately(sampleFrame(p, 2).cursor.x, 1900 / 1920)
  approximately(sampleFrame(p, 3).cursor.y, 1060 / 1080)
  regenerate(p)
  assert.equal(JSON.stringify(p.originalEvents), before)
})

test('hold camera ignores intervening pointer moves and switches smoothly only after the next click', () => {
  const p = createProject(media, mouse)
  p.settings.cameraMode = 'hold'
  const edited = regenerate(p)
  const a = sampleFrame(edited, 2).camera
  assert.deepEqual(sampleFrame(edited, 3).camera, a)
  assert.deepEqual(sampleFrame(edited, 4.999).camera, a)
  const atClick = sampleFrame(edited, 5).camera
  approximately(atClick.x, a.x); approximately(atClick.y, a.y)
  const moving = sampleFrame(edited, 5.2).camera
  assert.ok(moving.x > a.x && moving.x < 0.7)
  approximately(sampleFrame(edited, 6).camera.x, 0.7)
  approximately(sampleFrame(edited, 9).camera.zoom, edited.settings.zoom)
})

test('auto-return camera restores full frame, without edge blackout during zoom', () => {
  const initial = createProject(media, [{ event_type: 'click', timestamp: 1000, x: 0, y: 0 }])
  initial.settings.cameraMode = 'auto-return'
  const p = regenerate(initial)
  assert.deepEqual(sampleFrame(p, 5).camera, { x: 0.5, y: 0.5, zoom: 1 })
  for (let t = 1; t < 3.4; t += 0.05) {
    const c = sampleFrame(p, t).camera
    assert.ok(c.x >= 0.5 / c.zoom - 1e-9 && c.y >= 0.5 / c.zoom - 1e-9)
  }
})

test('continuous clicking keeps magnification steady instead of squeezing a return into each interval', () => {
  const p = createProject(media, [1000, 1800, 2600, 3400, 4200].map((timestamp, i) => ({
    event_type: 'click', timestamp, x: i % 2 ? 1344 : 384, y: 540,
  })))
  assert.equal(p.settings.cameraMode, 'hold')
  p.settings.cameraMode = 'auto-return'
  const edited = regenerate(p)
  assert.ok(edited.cameras.slice(0, -1).every(c => c.transitionOut === 0))
  for (let t = 1.5; t < 4.5; t += 0.01) approximately(sampleFrame(edited, t).camera.zoom, p.settings.zoom)
  assert.equal(sampleFrame(edited, 9).camera.zoom, 1)
})

test('lively camera entrance is monotonic without spring zoom overshoot or reversal', () => {
  const p = createProject(media, [{ event_type: 'click', timestamp: 1000, x: 960, y: 540 }])
  p.settings.style = 'lively'; p.settings.easing = 'spring'
  const edited = regenerate(p)
  let last = 1
  for (let t = 1; t <= 2; t += 0.002) {
    const zoom = sampleFrame(edited, t).camera.zoom
    assert.ok(zoom >= last - 1e-8 && zoom <= p.settings.zoom + 1e-8)
    last = zoom
  }
})

test('regeneration respects click deletion, preserves custom clips and never edits the source', () => {
  const p = createProject(media, mouse)
  const raw = JSON.stringify(p.originalEvents)
  const manual = { ...p.motions[0], id: 'custom-motion', origin: 'manual', from: { x: 0.1, y: 0.1 }, to: { x: 0.8, y: 0.8 } }
  p.motions.push(manual)
  p.cameras.push({ ...p.cameras[0], id: 'custom-camera', origin: 'manual' })
  p.clicks[1].enabled = false
  const edited = regenerate(p)
  assert.equal(edited.motions.filter(c => c.origin === 'auto').length, 0)
  assert.deepEqual(edited.motions.find(c => c.id === 'custom-motion'), manual)
  assert.ok(edited.cameras.find(c => c.id === 'custom-camera'))
  assert.equal(JSON.stringify(edited.originalEvents), raw)
  assert.notEqual(edited, p)
})

test('editing an automatic clip then regenerating retains one unique manual replacement', () => {
  const p = createProject(media, mouse)
  p.motions[0].origin = 'manual'; p.motions[0].to = { x: 0.6, y: 0.4 }
  p.cameras[0].origin = 'manual'; p.cameras[0].zoom = 3
  const motionId = p.motions[0].id, cameraId = p.cameras[0].id
  const edited = regenerate(p)
  assert.equal(edited.motions.filter(c => c.id === motionId).length, 1)
  assert.equal(edited.cameras.filter(c => c.id === cameraId).length, 1)
  assert.deepEqual(edited.motions.find(c => c.id === motionId).to, { x: 0.6, y: 0.4 })
  assert.equal(edited.cameras.find(c => c.id === cameraId).zoom, 3)
  validateProject(edited)
})

test('overlapping manual cameras win by latest start and smoothly restore underlying cameras', () => {
  const p = createProject(media, mouse)
  p.cameras = [
    { id: 'underlying', start: 1, end: 10, x: 0.3, y: 0.5, zoom: 2, transitionIn: 0.5, transitionOut: 0, easing: 'easeInOut', origin: 'auto', enabled: true },
    { id: 'manual-a', start: 2, end: 6, x: 0.75, y: 0.5, zoom: 2, transitionIn: 0.5, transitionOut: 0.5, easing: 'easeInOut', origin: 'manual', enabled: true },
    { id: 'manual-b', start: 3, end: 4.5, x: 0.6, y: 0.5, zoom: 3, transitionIn: 0.25, transitionOut: 0.25, easing: 'easeInOut', origin: 'manual', enabled: true },
  ]
  approximately(sampleFrame(p, 3.5).camera.zoom, 3)
  approximately(sampleFrame(p, 4.5).camera.zoom, 1)
  approximately(sampleFrame(p, 5.1).camera.x, 0.75)
  approximately(sampleFrame(p, 6).camera.zoom, 1)
  approximately(sampleFrame(p, 6.6).camera.x, 0.3)
  for (const boundary of [3, 4.5, 6]) {
    const before = sampleFrame(p, boundary - 0.000001).camera, at = sampleFrame(p, boundary).camera
    approximately(before.x, at.x, 0.0001); approximately(before.zoom, at.zoom, 0.0001)
  }
})

test('an automatic camera that starts under a manual override resumes smoothly when the override ends', () => {
  const p = createProject(media, mouse)
  p.settings.cameraMode = 'hold'
  const edited = regenerate(p)
  edited.cameras.push({ id: 'override', start: 2, end: 6, x: 0.3, y: 0.5, zoom: 3,
    transitionIn: 0.5, transitionOut: 0, easing: 'easeInOut', origin: 'manual', enabled: true })
  approximately(sampleFrame(edited, 5.5).camera.x, 0.3)
  approximately(sampleFrame(edited, 6).camera.x, 0.3)
  const resumed = sampleFrame(edited, 6.2).camera
  assert.ok(resumed.x > 0.3 && resumed.x < 0.7)
  approximately(sampleFrame(edited, 6.6).camera.x, 0.7)
})

test('camera plan detects live in-place changes, toggles and array reorder without stale cache data', () => {
  const p = createProject(media, mouse)
  p.settings.cameraMode = 'hold'
  const edited = regenerate(p)
  approximately(sampleFrame(edited, 6).camera.zoom, 1.8)
  edited.cameras[1].zoom = 3
  approximately(sampleFrame(edited, 6).camera.zoom, 3)
  edited.cameras[1].enabled = false
  approximately(sampleFrame(edited, 6).camera.zoom, 1)
  edited.cameras[1].enabled = true
  edited.cameras.reverse()
  approximately(sampleFrame(edited, 6).camera.zoom, 3)
  edited.cameras[0].x = 0.4
  approximately(sampleFrame(edited, 6).camera.x, 0.4)
})

test('rapid click boundaries keep camera position and zoom continuous', () => {
  const p = createProject(media, [
    { event_type: 'click', timestamp: 1000, x: 384, y: 324 },
    { event_type: 'click', timestamp: 1010, x: 1344, y: 756 },
    { event_type: 'click', timestamp: 1020, x: 960, y: 540 },
  ])
  for (const mode of ['hold', 'auto-return']) {
    p.settings.cameraMode = mode
    const edited = regenerate(p)
    validateProject(edited)
    for (const boundary of [1.01, 1.02]) {
      const before = sampleFrame(edited, boundary - 1e-8).camera, at = sampleFrame(edited, boundary).camera
      approximately(before.x, at.x, 1e-5); approximately(before.zoom, at.zoom, 1e-5)
    }
  }
})

test('speed duration is bounded by click spacing, including rapid consecutive clicks', () => {
  const p = createProject(media, mouse)
  p.settings.movementSpeed = 100
  const edited = regenerate(p)
  approximately(edited.motions[0].start, 1)
  p.clicks[1].time = 1.05
  const rapid = regenerate(p)
  approximately(rapid.motions[0].start, 1)
  approximately(sampleFrame(rapid, 1.05).cursor.x, 0.7)
  validateProject(rapid)
})

test('rectangle selection fits both dimensions and respects manual animation timing', () => {
  const clip = cameraForRect({ x: 0.2, y: 0.1, width: 0.2, height: 0.5 }, 2, 3)
  approximately(clip.zoom, 2); approximately(clip.x, 0.3); approximately(clip.y, 0.35)
  assert.equal(clip.origin, 'manual'); assert.equal(clip.start, 2); assert.equal(clip.end, 5)
  assert.throws(() => cameraForRect({ x: 0, y: 0, width: 0, height: 1 }, 0, 1))
})

test('shortcut hints use independent recorded key timing and disappear after release grace', () => {
  const p = createProject(media, mouse, [
    { key: 'ControlLeft', is_down: true, timestamp_ms: 1000 },
    { key: 'KeyC', is_down: true, timestamp_ms: 1100 },
    { key: 'KeyC', is_down: false, timestamp_ms: 1200 },
    { key: 'ControlLeft', is_down: false, timestamp_ms: 1300 },
  ])
  assert.deepEqual(sampleFrame(p, 1.15).keys, ['ControlLeft', 'KeyC'])
  assert.deepEqual(sampleFrame(p, 2).keys, [])
})

test('a compound shortcut keydown is correctly cleared by a physical key release', () => {
  const p = createProject(media, [], [
    { key: 'ControlLeft+KeyC', is_down: true, timestamp_ms: 1000 },
    { key: 'KeyC', is_down: false, timestamp_ms: 1200 },
  ])
  assert.deepEqual(sampleFrame(p, 1.1).keys, ['ControlLeft+KeyC'])
  assert.deepEqual(sampleFrame(p, 2).keys, [])
})

test('project validation rejects corrupt values before rendering and returns detached data', () => {
  const p = createProject(media, mouse)
  const imported = validateProject(p)
  imported.cursor.size = 99
  assert.equal(p.cursor.size, 28)
  for (const mutate of [
    p => { p.source.duration = Infinity }, p => { p.cursor.color = 'url(javascript:bad)' },
    p => { p.motions[0].end = -1 }, p => { p.cameras[0].zoom = NaN },
    p => { p.clicks[0].x = 2 }, p => { p.cameras[0].transitionIn = 100 },
    p => { p.schemaVersion = 2 }, p => { p.clicks[1].id = p.clicks[0].id },
  ]) {
    const corrupt = JSON.parse(JSON.stringify(p)); mutate(corrupt)
    assert.throws(() => validateProject(corrupt))
  }
})

test('frame composition uses the sampled camera crop, pointer, annotations and shortcut overlay', () => {
  const p = createProject(media, mouse)
  p.annotations.push({ id: 'caption', start: 0, end: 5, x: 0.5, y: 0.8, text: '说明', color: '#ffffff', fontSize: 32, origin: 'manual', enabled: true })
  const calls = []
  const ctx = new Proxy({ canvas: { width: 1920, height: 1080 }, measureText: text => ({ width: text.length * 20 }) },
    { get: (target, key) => key in target ? target[key] : (...args) => calls.push([key, ...args]) })
  const fakeVideo = {}
  renderFrame(ctx, fakeVideo, p, 2)
  const draw = calls.find(c => c[0] === 'drawImage')
  const camera = sampleFrame(p, 2).camera
  approximately(draw[4], media.width / camera.zoom)
  assert.ok(calls.some(c => c[0] === 'fillText' && c[1] === '说明'))
})

test('text annotation position follows source coordinates through the camera transform', () => {
  const p = createProject(media, mouse)
  p.annotations.push({ id: 'caption', start: 0, end: 5, x: 0.4, y: 0.7, text: '位置', color: '#ffffff', fontSize: 32, origin: 'manual', enabled: true })
  const calls = []
  const ctx = new Proxy({ canvas: { width: 1920, height: 1080 }, measureText: text => ({ width: text.length * 20 }) },
    { get: (target, key) => key in target ? target[key] : (...args) => calls.push([key, ...args]) })
  renderFrame(ctx, {}, p, 2)
  // 文字画在“移到片段中心之后”的原点上：位置由它前面那次 translate 决定
  const index = calls.findIndex(c => c[0] === 'fillText' && c[1] === '位置'), camera = sampleFrame(p, 2).camera
  const text = calls[index], move = calls.slice(0, index).reverse().find(c => c[0] === 'translate')
  approximately(move[1] + text[2], ((0.4 - camera.x) * camera.zoom + 0.5) * media.width)
  approximately(move[2] + text[3], ((0.7 - camera.y) * camera.zoom + 0.5) * media.height)
})


test('safe region holds nearby clicks without restarting entrance and moves after cumulative travel', () => {
  const events = [[1000, .5, .5], [1100, .55, .52], [2000, .62, .5], [3000, .72, .5]].map(([timestamp, x, y]) => ({ event_type: 'click', timestamp, x: x * media.width, y: y * media.height }))
  const p = createProject(media, events)
  p.settings.zoom = 2; p.settings.transitionDuration = .4
  const result = regenerate(p)
  assert.equal(result.cameras.length, 2)
  assert.equal(result.cameras[0].start, 1)
  assert.equal(result.cameras[0].end, 3)
  approximately(sampleFrame(result, 1.2).camera.zoom, 1.5)
  for (const t of [1.5, 2, 2.5, 2.99]) assert.deepEqual(sampleFrame(result, t).camera, { x: .5, y: .5, zoom: 2 })
  approximately(sampleFrame(result, 3.5).camera.x, .72)
  p.settings.cameraSafeZone = 0
  assert.equal(regenerate(p).cameras.length, events.length)
})

test('safe region uses the bounded viewport and both axes, resets after idle, and preserves manual cameras', () => {
  const events = [[1000, .01, .01], [1100, .01, .01], [2000, .2, .2], [3000, .2, .55], [8000, .2, .55]].map(([timestamp, x, y]) => ({ event_type: 'click', timestamp, x: x * media.width, y: y * media.height }))
  const p = createProject(media, events)
  p.settings.zoom = 2; p.settings.cameraMode = 'auto-return'; p.settings.holdDuration = .6; p.settings.transitionDuration = .2
  const result = regenerate(p)
  assert.equal(result.cameras.length, 3)
  assert.equal(result.cameras[0].end, 3)
  assert.deepEqual(sampleFrame(result, 6).camera, { x: .5, y: .5, zoom: 1 })
  assert.ok(sampleFrame(result, 8.3).camera.zoom > 1)
  const manual = { ...result.cameras[0], id: 'manual-safe-test', origin: 'manual', start: 1.5, end: 2.5, transitionIn: .1, transitionOut: .1 }
  p.cameras.push(manual)
  assert.deepEqual(regenerate(p).cameras.find(c => c.id === manual.id), manual)
})

test('camera smoothing milliseconds are exact across styles and safe-zone data validates', () => {
  const p = createProject(media, mouse)
  for (const style of ['conservative', 'natural', 'lively']) {
    p.settings.style = style; p.settings.transitionDuration = .35
    approximately(regenerate(p).cameras[0].transitionIn, .35)
  }
  for (const invalid of [-.1, 1, NaN]) {
    p.settings.cameraSafeZone = invalid
    assert.throws(() => validateProject(p), /安全区/)
  }
})


test('keyboard intervals preserve hold duration, pair physical releases, ignore repeats and close at recording end', () => {
  const raw = [
    ['ControlLeft', true, 1], ['Ctrl+C', true, 1.2], ['Ctrl+C', true, 1.5],
    ['ControlLeft', false, 2], ['C', false, 3.7], ['Shift+R', true, 4],
    ['Shift+R', false, 4.05], ['AltLeft', true, 5], ['Alt+X', true, 5.1],
    ['Ctrl+C', false, 7], ['Q', true, 11],
  ].map(([key, isDown, time], i) => ({ id: `key-${i}`, key, isDown, time }))
  const original = JSON.stringify(raw), intervals = keyIntervals(raw, 10)
  assert.deepEqual(intervals.map(e => [e.key, e.time, e.end]), [
    ['ControlLeft', 1, 2], ['Ctrl+C', 1.2, 3.7], ['Shift+R', 4, 4.05], ['AltLeft', 5, 10], ['Alt+X', 5.1, 10],
  ])
  assert.equal(JSON.stringify(raw), original)
})


test('crop handles move within source bounds and resize with a fixed opposite corner and source aspect', () => {
  const initial = { x: .5, y: .5, zoom: 2 }, before = cameraCropRect(initial)
  assert.deepEqual(cameraCropRect(adjustCameraCrop(initial, 'move', { x: 2, y: -2 })), { x: .5, y: 0, width: .5, height: .5 })
  for (const handle of ['nw', 'ne', 'sw', 'se']) {
    const east = handle.includes('e'), south = handle.includes('s')
    const next = adjustCameraCrop(initial, handle, { x: east ? .1 : -.1, y: south ? .1 : -.1 })
    const rect = cameraCropRect(next)
    approximately(rect.width, .6); approximately(rect.height, .6)
    approximately(east ? rect.x : rect.x + rect.width, east ? before.x : before.x + before.width)
    approximately(south ? rect.y : rect.y + rect.height, south ? before.y : before.y + before.height)
    for (const delta of [{ x: 100, y: 100 }, { x: -100, y: -100 }]) {
      const bounded = adjustCameraCrop(next, handle, delta), crop = cameraCropRect(bounded)
      assert.ok(bounded.zoom >= 1 && bounded.zoom <= 20)
      assert.ok(crop.x >= -1e-8 && crop.y >= -1e-8 && crop.x + crop.width <= 1 + 1e-8 && crop.y + crop.height <= 1 + 1e-8)
    }
  }
})


test('track visibility suppresses preview/export effects without altering editable clips', () => {
  const p = createProject({ ...media, audioTracks: [{ index: 0, label: '系统音频' }, { index: 1, label: '麦克风' }] }, mouse,
    [{ key: 'Ctrl+C', is_down: true, timestamp_ms: 1500 }, { key: 'Ctrl+C', is_down: false, timestamp_ms: 2500 }])
  p.annotations.push({ id: 'track-text', start: 1, end: 4, x: .5, y: .5, text: 'test', color: '#ffffff', fontSize: 36, origin: 'manual', enabled: true })
  const before = JSON.stringify([p.cameras, p.motions, p.clicks, p.annotations])
  assert.ok(sampleFrame(p, 2).camera.zoom > 1); assert.ok(sampleFrame(p, 2).keys.length)
  p.trackVisibility = { cameras: false, clicks: false, motions: false, annotations: false }; p.cursor.keyHints = false
  const hidden = sampleFrame(p, 2)
  assert.deepEqual(hidden.camera, { x: .5, y: .5, zoom: 1 })
  assert.deepEqual(hidden.keys, []); assert.deepEqual(hidden.annotations, []); assert.deepEqual(sampleFrame(p, 1.1).clicks, [])
  approximately(hidden.cursor.x, 1900 / 1920); approximately(hidden.cursor.y, 10 / 1080)
  const reopened = validateProject(JSON.parse(JSON.stringify(regenerate(p))))
  assert.equal(reopened.trackVisibility.cameras, false); assert.equal(reopened.cursor.keyHints, false)
  assert.equal(reopened.source.audioTracks.length, 2)
  assert.equal(JSON.stringify([p.cameras, p.motions, p.clicks, p.annotations]), before)
  reopened.trackVisibility = {}; reopened.cursor.keyHints = true
  assert.ok(sampleFrame(reopened, 2).camera.zoom > 1); assert.ok(sampleFrame(reopened, 2).keys.length)
  assert.throws(() => validateProject({ ...p, trackVisibility: { cameras: 'false' } }), /轨道显示/)
})


test('shortcut styles render distinctly and persist without changing recorded key timing', () => {
  const p = createProject(media, [], [{ key: 'Ctrl+C', is_down: true, timestamp_ms: 1000 }, { key: 'Ctrl+C', is_down: false, timestamp_ms: 1800 }])
  p.cursor.visible = false
  const original = JSON.stringify(p.originalKeys)
  const render = style => {
    const calls = [], target = { canvas: { width: 1920, height: 1080 }, measureText: text => ({ width: text.length * 12 }), createLinearGradient: () => ({ addColorStop() {} }) }
    const ctx = new Proxy(target, { get(object, key) {
      if (key in object) return object[key]
      return (...args) => calls.push([key, ...args, object.fillStyle])
    } })
    p.cursor.keyHintStyle = style
    renderFrame(ctx, {}, p, 1.2)
    return calls
  }
  const dark = render('dark'), keycaps = render('keycaps-dark'), light = render('keycaps-light'), minimal = render('minimal')
  assert.ok(dark.some(c => c[0] === 'fillText' && c[1] === 'Ctrl + C'))
  // 胶囊是一整块，键帽是每个键一块；每一块都有厚度层、顶面和高光，所以不止一次 roundRect
  const blocks = calls => calls.filter(c => c[0] === 'fillText').length
  assert.equal(blocks(dark), 1)
  assert.equal(blocks(keycaps), 3)
  assert.ok(keycaps.filter(c => c[0] === 'roundRect').length > dark.filter(c => c[0] === 'roundRect').length)
  assert.ok(keycaps.some(c => c[0] === 'fillText' && c[1] === 'Ctrl'))
  assert.ok(keycaps.some(c => c[0] === 'fill' && c.at(-1) === '#252b35'))
  assert.ok(light.some(c => c[0] === 'fill' && c.at(-1) === '#f4f6f9'))
  assert.equal(minimal.filter(c => c[0] === 'roundRect').length, 0)
  assert.ok(minimal.some(c => c[0] === 'fillText' && c[1] === 'Ctrl + C'))
  const reopened = validateProject(JSON.parse(JSON.stringify(regenerate(p))))
  assert.equal(reopened.cursor.keyHintStyle, 'minimal')
  assert.equal(JSON.stringify(reopened.originalKeys), original)
  p.cursor.keyHints = false
  assert.ok(!render('keycaps-light').some(c => c[0] === 'fillText'))
  assert.throws(() => validateProject({ ...p, cursor: { ...p.cursor, keyHintStyle: 'invalid' } }), /快捷键风格/)
})


test('selected animation patches only change explicitly edited parameters and never update global defaults', () => {
  const p = createProject(media, mouse), before = JSON.parse(JSON.stringify(p))
  p.cameras[0].transitionOut = .2
  const selected = applyAnimationPatch(p, 'cameras', { zoom: 2.5 }, [p.cameras[0].id])
  assert.equal(selected.cameras[0].zoom, 2.5)
  assert.equal(selected.cameras[0].origin, 'manual')
  for (const key of ['x', 'y', 'start', 'end', 'easing', 'transitionIn', 'transitionOut']) assert.equal(selected.cameras[0][key], p.cameras[0][key])
  assert.deepEqual(selected.cameras.slice(1), p.cameras.slice(1))
  assert.deepEqual(selected.settings, before.settings)
  assert.deepEqual(selected.motions, before.motions)
  assert.deepEqual(selected.originalEvents, before.originalEvents)
  assert.throws(() => applyAnimationPatch(p, 'cameras', { zoom: 3 }, []), /选择/)
  const rulesOnly = applyAnimationPatch(p, 'cameras', { cameraSafeZone: .9 }, [p.cameras[0].id])
  assert.deepEqual(rulesOnly, p)
})

test('all animation patches regenerate only the requested type and keep manual clips and other tracks exact', () => {
  const p = createProject(media, mouse)
  p.cameras[0].origin = 'manual'; p.cameras[0].zoom = 3
  p.motions.push({ ...p.motions[0], id: 'manual-motion-safe', start: 6, end: 6.5, origin: 'manual' })
  const original = JSON.parse(JSON.stringify(p)), all = applyAnimationPatch(p, 'cameras', { zoom: 2.2 })
  assert.deepEqual(all.cameras.find(c => c.id === p.cameras[0].id), original.cameras[0])
  assert.ok(all.cameras.filter(c => c.origin === 'auto').every(c => c.zoom === 2.2))
  assert.deepEqual(all.motions, original.motions)
  assert.deepEqual(all.clicks, original.clicks)
  assert.equal(all.settings.zoom, 2.2)
  const changedMotion = applyAnimationPatch(p, 'motions', { movementDuration: .1 }, [p.motions[1].id])
  assert.deepEqual(changedMotion.cameras, p.cameras)
  assert.deepEqual(changedMotion.motions.filter(c => c.id !== p.motions[1].id), p.motions.filter(c => c.id !== p.motions[1].id))
  assert.equal(changedMotion.motions[1].end, p.motions[1].end)
  assert.equal(changedMotion.motions[1].from.x, p.motions[1].from.x)
  assert.equal(changedMotion.settings.movementDuration, p.settings.movementDuration)
  validateProject(changedMotion)
})


test('selected mouse duration cannot start before a drawing release', () => {
  const p = createProject(media, [
    { event_type: 'click', button: 'left', timestamp: 1000, x: 100, y: 100 },
    { event_type: 'move', timestamp: 2000, x: 1000, y: 500 },
    { event_type: 'drag_end', button: 'left', timestamp: 2500, x: 1200, y: 600 },
    { event_type: 'click', button: 'left', timestamp: 5000, x: 1600, y: 600 },
    { event_type: 'drag_end', button: 'left', timestamp: 5100, x: 1600, y: 600 },
  ])
  const motion = p.motions.find(c => c.end === 5)
  const changed = applyAnimationPatch(p, 'motions', { movementDuration: 4 }, [motion.id])
  assert.equal(changed.motions.find(c => c.id === motion.id).start, 2.5)
  approximately(sampleFrame(changed, 2).cursor.x, 1000 / 1920)
  approximately(sampleFrame(changed, 2.5).cursor.x, 1200 / 1920)
})


test('selected and all scopes use the same literal movement duration for every preset', () => {
  const p = createProject(media, mouse), motion = p.motions[0]
  for (const style of ['conservative', 'natural', 'lively']) {
    const patch = { style, movementDuration: .6, movementSpeed: 0 }
    const all = applyAnimationPatch(p, 'motions', patch), selected = applyAnimationPatch(p, 'motions', patch, [motion.id])
    approximately(all.motions.find(c => c.id === motion.id).end - all.motions.find(c => c.id === motion.id).start, .6)
    approximately(selected.motions.find(c => c.id === motion.id).end - selected.motions.find(c => c.id === motion.id).start, .6)
  }
})

test('mouse track distinguishes double clicks, holds and wheel direction without changing source clicks', () => {
  const events = [
    { event_type: 'click', button: 'left', timestamp: 1000, x: 100, y: 100 },
    { event_type: 'drag_end', button: 'left', timestamp: 1080, x: 100, y: 100 },
    { event_type: 'click', button: 'left', timestamp: 1200, x: 100, y: 100 },
    { event_type: 'drag_end', button: 'left', timestamp: 1280, x: 100, y: 100 },
    { event_type: 'right_click', button: 'right', timestamp: 2000, x: 200, y: 200 },
    { event_type: 'drag_end', button: 'right', timestamp: 2800, x: 250, y: 250 },
    { event_type: 'wheel', timestamp: 3000, x: 100, y: 100, delta: 120 },
    { event_type: 'wheel', timestamp: 3200, x: 100, y: 100, delta: -120 },
  ]
  const project = createProject(media, events)
  const original = JSON.stringify(project)
  const track = mouseTrackEvents(project)
  assert.deepEqual(track.map(x => x.gesture), ['double', 'hold', 'wheel-up', 'wheel-down'])
  assert.equal(clickLabel(track[0]), '左键双击')
  assert.equal(clickLabel(track[1]), '右键长按')
  assert.equal(track[1].end, 2.8)
  assert.equal(track[2].delta, 120)
  assert.notEqual(mouseTrackColor(track[0]), mouseTrackColor(track[1]))
  assert.equal(JSON.stringify(project), original)
})
test('mouse track does not combine distant clicks or clicks separated by another button', () => {
  const raw = (button, timestamp, x, event_type = button === 'left' ? 'click' : 'right_click') => ({ button, timestamp, x, y: 100, event_type })
  const project = createProject(media, [raw('left', 1000, 100), raw('left', 1050, 100, 'drag_end'), raw('left', 1200, 200), raw('left', 1250, 200, 'drag_end'), raw('right', 1300, 200), raw('right', 1350, 200, 'drag_end'), raw('left', 1400, 200), raw('left', 1450, 200, 'drag_end')])
  assert.deepEqual(mouseTrackEvents(project).map(x => x.gesture), ['single', 'single', 'single', 'single'])
})

test('camera advance starts before clicks without moving source events and stays contiguous', () => {
  const source = createProject(media, mouse)
  const p = applyAnimationPatch(source, 'cameras', { cameraAdvance: .45 })
  approximately(p.cameras[0].start, .55)
  approximately(p.cameras[0].end, 4.55)
  approximately(p.cameras[1].start, 4.55)
  assert.ok(sampleFrame(p, .8).camera.zoom > 1)
  assert.deepEqual(p.clicks, source.clicks)
  assert.deepEqual(p.motions, source.motions)
  validateProject(p)
})

test('selected camera advance is repeatable and does not overwrite other clips', () => {
  const source = createProject(media, mouse), id = source.cameras[0].id
  const p = applyAnimationPatch(source, 'cameras', { cameraAdvance: .4 }, [id])
  approximately(p.cameras[0].start, .6)
  const again = applyAnimationPatch(p, 'cameras', { cameraAdvance: .4 }, [id])
  approximately(again.cameras[0].start, .6)
  assert.deepEqual(again.cameras[1], source.cameras[1])
  const reset = applyAnimationPatch(again, 'cameras', { cameraAdvance: 0 }, [id])
  approximately(reset.cameras[0].start, 1)
  const beginning = applyAnimationPatch(source, 'cameras', { cameraAdvance: 5 })
  assert.ok(beginning.cameras.every(c => c.start >= 0))
  validateProject(beginning)
  assert.throws(() => applyAnimationPatch(source, 'cameras', { cameraAdvance: -1 }))
})

test('shortcut labels follow the platform the recording was made on', async () => {
  const { setShortcutPlatform } = await import(pathToFileURL(join(dir, 'engine.mjs')).href)
  assert.equal(formatShortcut('MetaLeft+C'), 'Win + C')
  assert.equal(formatShortcut('AltLeft+Tab'), 'Alt + Tab')
  setShortcutPlatform('macos')
  try {
    // macOS 用键盘上印的符号
    assert.equal(formatShortcut('MetaLeft+C'), '⌘ + C')
    assert.equal(formatShortcut('AltRight+ShiftLeft+K'), '⌥ + ⇧ + K')
    assert.equal(formatShortcut('ControlLeft+A'), '⌃ + A')
    assert.equal(formatShortcut('Meta+Enter'), '⌘ + ↩')
    assert.equal(formatShortcut('Backspace'), '⌫')
  } finally { setShortcutPlatform(null) }
  assert.equal(formatShortcut('MetaLeft+C'), 'Win + C')
})

test('shortcut hints can be moved and scaled globally, and single key presses can override position, size and style', () => {
  const p = createProject(media, [], [
    { key: 'Ctrl+C', is_down: true, timestamp_ms: 1000 }, { key: 'Ctrl+C', is_down: false, timestamp_ms: 1800 },
    { key: 'Ctrl+V', is_down: true, timestamp_ms: 4000 }, { key: 'Ctrl+V', is_down: false, timestamp_ms: 4500 },
  ])
  const ctx = new Proxy({ canvas: { width: 1920, height: 1080 }, measureText: text => ({ width: text.length * 12 }) }, { get(object, key) { return key in object ? object[key] : () => {} } })
  // 默认位置：底部居中；没有按键时不占位置
  const normal = drawShortcutHint(ctx, ['Ctrl+C'], 'dark', 1920, 1080, undefined, true)
  assert.equal(drawShortcutHint(ctx, [], 'dark', 1920, 1080, undefined, true), null)
  approximately(normal.x + normal.width / 2, 960); approximately(normal.y + normal.height, 1080 - 24)
  // 自定义位置：x 是水平中心，y 是底边；放大后尺寸成比例变大
  const moved = drawShortcutHint(ctx, ['Ctrl+C'], 'dark', 1920, 1080, { x: 0.25, y: 0.5, scale: 2 }, true)
  approximately(moved.x + moved.width / 2, 480); approximately(moved.y + moved.height, 540)
  approximately(moved.height, normal.height * 2)
  // 拖到画面外时整块留在画面里
  const corner = drawShortcutHint(ctx, ['Ctrl+C'], 'dark', 1920, 1080, { x: 0, y: 0, scale: 1 }, true)
  assert.ok(corner.x >= 0 && corner.y >= 0)
  // 每次按键认得出自己：1.2 秒是第一次，4.2 秒是第二次
  const first = sampleFrame(p, 1.2).keyOwner, second = sampleFrame(p, 4.2).keyOwner
  assert.ok(first && second && first !== second)
  assert.equal(sampleFrame(p, 3).keyOwner, undefined)
  // 全局设置对所有按键生效；单个按键的设置只影响它自己，没填的项沿用全局
  assert.deepEqual(resolveKeyHint(p, first), { style: 'dark' })
  p.cursor.keyHintLayout = { x: 0.5, y: 0.9, scale: 1.5 }
  p.keyHintOverrides = { [second]: { x: 0.2, style: 'neon' } }
  assert.deepEqual(resolveKeyHint(p, first), { style: 'dark', layout: { x: 0.5, y: 0.9, scale: 1.5 } })
  assert.deepEqual(resolveKeyHint(p, second), { style: 'neon', layout: { x: 0.2, y: 0.9, scale: 1.5 } })
  assert.doesNotThrow(() => validateProject(JSON.parse(JSON.stringify(p))))
  assert.throws(() => validateProject({ ...p, keyHintOverrides: { [second]: { scale: 99 } } }), /快捷键位置/)
  // 新样式都能画出来，并且各不相同
  const looks = ['glass', 'gradient', 'neon', 'keycaps-3d', 'keycaps-accent', 'outline'].map(style => {
    const calls = []
    const recorder = new Proxy({ canvas: { width: 1920, height: 1080 }, measureText: text => ({ width: text.length * 12 }), createLinearGradient: () => ({ addColorStop() {} }) }, { get(object, key) {
      if (key in object) return object[key]
      return (...args) => calls.push([key, object.fillStyle, object.strokeStyle, object.shadowColor].join('|'))
    } })
    assert.ok(drawShortcutHint(recorder, ['Ctrl+C'], style, 1920, 1080))
    assert.doesNotThrow(() => validateProject({ ...p, cursor: { ...p.cursor, keyHintStyle: style } }))
    return calls.join(';')
  })
  assert.equal(new Set(looks).size, looks.length)
})

test('layer tracks stack above the built-in text track, respect visibility, and are validated', () => {
  const p = createProject(media, [], [])
  const text = (id, start, end) => ({ id, start, end, x: 0.5, y: 0.5, text: id, color: '#ffffff', fontSize: 36, origin: 'manual', enabled: true })
  p.annotations.push(text('base', 0, 5))
  p.overlayTracks = [
    { id: 't1', name: '图层 1', visible: true, locked: false, clips: [text('lower', 1, 4)] },
    { id: 't2', name: '图层 2', visible: true, locked: true, clips: [text('upper', 2, 3), text('later', 6, 7)] },
  ]
  // 绘制顺序：内置文字在最下面，图层轨道从下到上
  assert.deepEqual(sampleFrame(p, 2.5).annotations.map(a => a.id), ['base', 'lower', 'upper'])
  assert.deepEqual(sampleFrame(p, 0.5).annotations.map(a => a.id), ['base'])
  // 隐藏一条轨道：只有它的片段消失；内置文字轨道的显示开关互不影响
  p.overlayTracks[0].visible = false
  assert.deepEqual(sampleFrame(p, 2.5).annotations.map(a => a.id), ['base', 'upper'])
  p.trackVisibility = { annotations: false }
  assert.deepEqual(sampleFrame(p, 2.5).annotations.map(a => a.id), ['upper'])
  // 查找片段在哪条轨道
  assert.deepEqual(allAnnotations(p).map(a => a.id), ['base', 'lower', 'upper', 'later'])
  assert.equal(findAnnotation(p, 'base').track, undefined)
  assert.equal(findAnnotation(p, 'later').track.id, 't2')
  assert.equal(findAnnotation(p, 'missing'), null)
  // 保存再打开后结构不变；不合法的轨道被拒绝
  const reopened = validateProject(JSON.parse(JSON.stringify(p)))
  assert.equal(reopened.overlayTracks[1].clips.length, 2)
  assert.throws(() => validateProject({ ...p, overlayTracks: [p.overlayTracks[0], { ...p.overlayTracks[1], id: 't1' }] }), /图层轨道/)
  assert.throws(() => validateProject({ ...p, overlayTracks: [{ ...p.overlayTracks[0], clips: [{ ...text('bad', 3, 2) }] }] }))
  assert.throws(() => validateProject({ ...p, overlayTracks: Array.from({ length: 33 }, (_, i) => ({ id: `x${i}`, name: 'x', visible: true, locked: false, clips: [] })) }), /图层轨道/)
})

test('layer clips: styled text, shapes, pen paths and images report bounds and animate in and out', async () => {
  const { drawLayerClip, clipAnimationState } = await import(pathToFileURL(join(dir, 'layers.mjs')).href)
  const recorder = () => {
    const calls = []
    const ctx = new Proxy({ canvas: { width: 1920, height: 1080 }, measureText: text => ({ width: text.length * 20 }), createLinearGradient: () => ({ addColorStop() {} }) },
      { get: (target, key) => key in target ? target[key] : (...args) => { calls.push([key, ...args]); return undefined } })
    return { ctx, calls }
  }
  const env = (extra = {}) => ({ width: 1920, height: 1080, zoom: 1, time: 1, display: p => ({ x: p.x * 1920, y: p.y * 1080 }), ...extra })
  const base = { id: 'c', start: 0, end: 4, x: 0.5, y: 0.5, text: '标题', color: '#ffffff', fontSize: 60, origin: 'manual', enabled: true }
  // 花字：底板、描边、渐变都画出来，范围比纯文字大一圈
  const plain = recorder(), styled = recorder()
  const plainBounds = drawLayerClip(plain.ctx, base, env())
  const styledBounds = drawLayerClip(styled.ctx, { ...base, style: { background: '#000000', backgroundPadding: 20, strokeColor: '#ff0000', strokeWidth: 4, gradientTo: '#ffcc00' } }, env())
  assert.ok(styledBounds.width > plainBounds.width && styledBounds.height > plainBounds.height)
  assert.ok(styled.calls.some(c => c[0] === 'roundRect') && styled.calls.some(c => c[0] === 'strokeText'))
  assert.ok(!plain.calls.some(c => c[0] === 'strokeText'))
  // 跟着录屏内容走的形状随镜头放大；固定在画面上的不变
  const rect = { ...base, kind: 'shape', shape: 'rect', width: 0.2, height: 0.1 }
  assert.equal(drawLayerClip(recorder().ctx, rect, env({ zoom: 2 }), true).width, 0.2 * 1920 * 2)
  assert.equal(drawLayerClip(recorder().ctx, { ...rect, space: 'screen' }, env({ zoom: 2 }), true).width, 0.2 * 1920)
  // 箭头画了线和三角形箭头；聚光灯把整幅画面压暗
  const arrow = recorder()
  drawLayerClip(arrow.ctx, { ...rect, shape: 'arrow', width: 0.2, height: -0.1 }, env())
  assert.ok(arrow.calls.filter(c => c[0] === 'lineTo').length >= 3 && arrow.calls.some(c => c[0] === 'closePath'))
  const spot = recorder()
  drawLayerClip(spot.ctx, { ...rect, shape: 'spotlight' }, env())
  assert.ok(spot.calls.some(c => c[0] === 'rect' && c[3] === 1920 && c[4] === 1080) && spot.calls.some(c => c[0] === 'fill' && c[1] === 'evenodd'))
  // 钢笔路径：用贝塞尔曲线连起来，闭合时填充
  const path = { ...base, kind: 'path', nodes: [{ x: -0.1, y: 0 }, { x: 0, y: -0.1, inX: -0.05, inY: -0.1 }, { x: 0.1, y: 0 }], closed: true, fill: '#00ff00', strokeWidth: 6 }
  const pen = recorder(), penBounds = drawLayerClip(pen.ctx, path, env())
  assert.equal(pen.calls.filter(c => c[0] === 'bezierCurveTo').length, 3)
  assert.ok(pen.calls.some(c => c[0] === 'closePath') && pen.calls.some(c => c[0] === 'fill'))
  approximately(penBounds.width, 0.2 * 1920 + 6)
  assert.equal(drawLayerClip(recorder().ctx, { ...path, nodes: [{ x: 0, y: 0 }] }, env()), null)
  // 图片：加载好了就画图，没加载好画一个占位框
  const image = { ...base, kind: 'image', asset: 'a1', width: 0.3, height: 0.3 }
  const ready = recorder(), missing = recorder()
  drawLayerClip(ready.ctx, image, env({ images: new Map([['a1', {}]]) })); drawLayerClip(missing.ctx, image, env())
  assert.ok(ready.calls.some(c => c[0] === 'drawImage') && missing.calls.some(c => c[0] === 'strokeRect'))
  // 动画：入场从透明到完全显示，出场反过来；打字机按进度显示
  const fade = { ...base, animation: { in: 'fade', out: 'fade', duration: 1 } }
  assert.equal(clipAnimationState(fade, 0).alpha, 0); assert.equal(clipAnimationState(fade, 0.5).alpha, 0.5)
  assert.equal(clipAnimationState(fade, 2).alpha, 1); assert.equal(clipAnimationState(fade, 3.5).alpha, 0.5)
  assert.equal(clipAnimationState({ ...base, animation: { in: 'typewriter', duration: 1 } }, 0.5).reveal, 0.5)
  const typing = recorder()
  drawLayerClip(typing.ctx, { ...base, text: 'abcdefgh', animation: { in: 'typewriter', duration: 1 } }, env({ time: 0.5 }))
  assert.deepEqual(typing.calls.find(c => c[0] === 'fillText')[1], 'abcd')
  // 动画时长不会超过片段的一半
  assert.equal(clipAnimationState({ ...base, end: 1, animation: { in: 'fade', duration: 5 } }, 0.25).alpha, 0.5)
  // 这些新字段都能通过工程校验，不合法的被拒绝
  const p = createProject(media, mouse, [])
  p.annotations.push({ ...base, style: { font: 'rounded', strokeColor: '#000000', strokeWidth: 6 }, animation: { in: 'pop', out: 'fade', duration: 0.4 } }, { ...rect, id: 'r', fill: '', stroke: '#ff0000' }, { ...path, id: 'p' })
  assert.doesNotThrow(() => validateProject(JSON.parse(JSON.stringify(p))))
  assert.throws(() => validateProject({ ...p, annotations: [{ ...rect, shape: 'star' }] }), /形状类型/)
  assert.throws(() => validateProject({ ...p, annotations: [{ ...base, animation: { in: 'spin' } }] }), /图层动画/)
})

test('3D showcase: perspective foreshortening, exact ray-plane inverse, zoom auto-flatten and validation', () => {
  const p = createProject(media, mouse, [])
  p.scene3d = applyScene3DPreset(undefined, 'left')
  assert.equal(p.scene3d.enabled, true)
  assert.equal(p.scene3d.rotateY, 18)

  // 正向透视与闭合反投影往返精度达到浮点机器精度
  const pose = resolvePose3D(p.scene3d, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 })
  assert.ok(pose)
  const projector = createProjector3D(pose, 1920, 1080)
  // rotateY > 0（左近右远）：左边高度视觉更大（w < 1），右边更远（w > 1）
  const leftTop = projector.projectPoint(0, 0)
  const leftBottom = projector.projectPoint(0, 1)
  const rightTop = projector.projectPoint(1, 0)
  const rightBottom = projector.projectPoint(1, 1)
  assert.ok(leftBottom.y - leftTop.y > rightBottom.y - rightTop.y)

  for (const sample of [{ u: 0.12, v: 0.24 }, { u: 0.5, v: 0.5 }, { u: 0.87, v: 0.73 }]) {
    const px = projector.projectPoint(sample.u, sample.v)
    const back = projector.unprojectPixel(px.x, px.y)
    approximately(back.x, sample.u, 1e-9)
    approximately(back.y, sample.v, 1e-9)
  }

  // 结合镜头缩放的源坐标 ↔ 屏幕坐标往返一致
  for (const t of [0.2, 0.75, 2.0]) {
    const pt = { x: 0.34, y: 0.61 }
    const disp = sourceToDisplayNormalized(p, t, pt)
    const restored = displayToSourceNormalized(p, t, disp)
    approximately(restored.x, pt.x, 1e-9)
    approximately(restored.y, pt.y, 1e-9)
  }

  // 放大时默认保持三维角度；打开“放大时自动转正”后才减缓倾角
  const keptPose = resolvePose3D(p.scene3d, { x: 0.5, y: 0.5, zoom: 2.2 }, { x: 0.5, y: 0.5 })
  assert.deepEqual([keptPose.rotateX, keptPose.rotateY, keptPose.scale], [pose.rotateX, pose.rotateY, pose.scale])
  const zoomedPose = resolvePose3D({ ...p.scene3d, straightenOnZoom: true }, { x: 0.5, y: 0.5, zoom: 2.2 }, { x: 0.5, y: 0.5 })
  assert.ok(Math.abs(zoomedPose.rotateY) < Math.abs(pose.rotateY) * 0.5)
  assert.ok(zoomedPose.scale > pose.scale)

  // 灵动跟随：焦点左右移动改变偏航角
  const followScene = applyScene3DPreset(undefined, 'follow')
  const focusLeft = resolvePose3D(followScene, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.1, y: 0.5 })
  const focusRight = resolvePose3D(followScene, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.9, y: 0.5 })
  assert.ok(focusLeft.rotateY > 0 && focusRight.rotateY < 0)

  // 无 WebGL 桩环境下 renderFrame 仍正常走三维管线并输出点击椭圆与画面绘制
  const calls = []
  const ctx = new Proxy(
    {
      canvas: { width: 1920, height: 1080 },
      measureText: text => ({ width: text.length * 16 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
    },
    { get: (target, key) => (key in target ? target[key] : (...args) => { calls.push([key, ...args]); return undefined }) },
  )
  renderFrame(ctx, {}, p, 0.75, 1920, 1080)
  assert.ok(calls.some(c => c[0] === 'drawImage'))
  assert.ok(calls.some(c => c[0] === 'lineTo'))

  // 工程校验支持保存打开并拒绝越界三维参数
  const validated = validateProject(JSON.parse(JSON.stringify(p)))
  assert.equal(validated.scene3d.rotateY, 18)
  assert.throws(() => validateProject({ ...p, scene3d: { ...p.scene3d, rotateY: 95 } }), /三维角度/)
  assert.throws(() => validateProject({ ...p, scene3d: { ...p.scene3d, perspective: 50 } }), /透视景深/)
  assert.throws(() => validateProject({ ...p, scene3d: { ...p.scene3d, backdrop: 'rainbow' } }), /舞台背景/)
})

test('3D motion presets and timeline 3D clips animate deterministically and lift off from flat 2D', async () => {
  const { createScene3DClip, applyScene3DClipPreset } = await import(pathToFileURL(join(dir, 'engine.mjs')).href)
  const p = createProject(media, mouse, [])

  // 1. 零调参“立体开场”预设：0s 处于立体倾角，开场结束后平滑回正到 0° 方便阅读
  const introScene = applyScene3DPreset(undefined, 'intro')
  assert.equal(introScene.motion, 'intro')
  const introStart = resolvePose3D(introScene, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 }, { time: 0, duration: 6 })
  const introSettled = resolvePose3D(introScene, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 }, { time: 3.5, duration: 6 })
  assert.ok(Math.abs(introStart.rotateX) > 15 && Math.abs(introStart.rotateY) > 12)
  approximately(introSettled.rotateX, 0, 1e-6)
  approximately(introSettled.rotateY, 0, 1e-6)

  // 2. “智能运镜”与“轻柔环绕”预设：随时间平滑变化，且乱序随机跳帧 100% 确定性无状态
  for (const presetId of ['cinema', 'orbit', 'swing']) {
    const animated = applyScene3DPreset(undefined, presetId)
    const poseA = resolvePose3D(animated, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 }, { time: 0.4, duration: 6, clicks: p.clicks })
    const poseB = resolvePose3D(animated, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 }, { time: 2.1, duration: 6, clicks: p.clicks })
    const poseARepeat = resolvePose3D(animated, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 }, { time: 0.4, duration: 6, clicks: p.clicks })
    assert.ok(Math.abs(poseA.rotateY - poseB.rotateY) > 1 || Math.abs(poseA.rotateX - poseB.rotateX) > 1)
    assert.deepEqual(poseA, poseARepeat)
  }

  // 3. 时间轴局部三维片段：基础画面保持 2D 平面（enabled: false）时，片段区间内平滑升起进入 3D，区间外退回 2D（null）
  p.scene3d = applyScene3DPreset(undefined, 'off')
  const clip = applyScene3DClipPreset(createScene3DClip(1.0, 2.0, 'left'), 'isometric')
  p.scene3dClips = [clip]
  assert.equal(resolvePose3D(p.scene3d, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 }, { time: 0.3, duration: 5, clips: p.scene3dClips }), null)
  const midIn = resolvePose3D(p.scene3d, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 }, { time: 1.2, duration: 5, clips: p.scene3dClips })
  const holdPose = resolvePose3D(p.scene3d, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 }, { time: 2.0, duration: 5, clips: p.scene3dClips })
  assert.ok(midIn && holdPose)
  assert.ok(Math.abs(midIn.rotateX) > 1 && Math.abs(midIn.rotateX) < Math.abs(holdPose.rotateX))
  approximately(holdPose.rotateX, 22, 2)
  assert.equal(resolvePose3D(p.scene3d, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 }, { time: 3.5, duration: 5, clips: p.scene3dClips }), null)

  // 4. 正交等轴测投影（点击三维立方体顶点）：左右对边严格平行等高（无透视近大远小），且反投影精确吻合
  const orthoPose = resolvePose3D(
    { ...applyScene3DPreset(undefined, 'left'), rotateX: -22, rotateY: 26, orthographic: true },
    { x: 0.5, y: 0.5, zoom: 1 },
    { x: 0.5, y: 0.5 },
  )
  assert.equal(orthoPose.orthographic, true)
  const orthoProj = createProjector3D(orthoPose, 1920, 1080)
  const oLT = orthoProj.projectPoint(0, 0)
  const oLB = orthoProj.projectPoint(0, 1)
  const oRT = orthoProj.projectPoint(1, 0)
  const oRB = orthoProj.projectPoint(1, 1)
  assert.equal(oLT.w, 1)
  assert.equal(oRT.w, 1)
  approximately(oLB.y - oLT.y, oRB.y - oRT.y, 1e-9)
  approximately(oRT.x - oLT.x, oRB.x - oLB.x, 1e-9)
  for (const pt of [{ u: 0.18, v: 0.27 }, { u: 0.79, v: 0.84 }]) {
    const px = orthoProj.projectPoint(pt.u, pt.v)
    const inv = orthoProj.unprojectPixel(px.x, px.y)
    approximately(inv.x, pt.u, 1e-9)
    approximately(inv.y, pt.v, 1e-9)
  }

  // 5. 录屏画面舞台位置偏移（offsetX / offsetY）：中心平移后透视与正交反投影依旧精确吻合
  for (const orthographic of [false, true]) {
    const shiftedPose = resolvePose3D(
      { ...applyScene3DPreset(undefined, 'left'), offsetX: 0.24, offsetY: -0.18, orthographic },
      { x: 0.5, y: 0.5, zoom: 1 },
      { x: 0.5, y: 0.5 },
    )
    approximately(shiftedPose.offsetX, 0.24, 1e-6)
    approximately(shiftedPose.offsetY, -0.18, 1e-6)
    const shiftedProj = createProjector3D(shiftedPose, 1920, 1080)
    const centerPx = shiftedProj.projectPoint(0.5, 0.5)
    approximately(centerPx.x, 1920 * (0.5 + 0.24), 1e-6)
    approximately(centerPx.y, 1080 * (0.5 - 0.18), 1e-6)
    for (const pt of [{ u: 0.15, v: 0.22 }, { u: 0.5, v: 0.5 }, { u: 0.85, v: 0.78 }]) {
      const px = shiftedProj.projectPoint(pt.u, pt.v)
      const inv = shiftedProj.unprojectPixel(px.x, px.y)
      approximately(inv.x, pt.u, 1e-9)
      approximately(inv.y, pt.v, 1e-9)
    }
  }

  // 工程校验通过且拒绝非法三维片段或位置越界
  p.scene3d.orthographic = true
  p.scene3d.offsetX = 0.2
  p.scene3d.offsetY = -0.15
  assert.doesNotThrow(() => validateProject(JSON.parse(JSON.stringify(p))))
  assert.throws(() => validateProject({ ...p, scene3d: { ...p.scene3d, offsetX: 2.5 } }), /画面位置/)
  assert.throws(() => validateProject({ ...p, scene3dClips: [{ ...clip, transitionIn: 1.5, transitionOut: 1.5 }] }), /三维过渡/)
})

test('silky 3D choreography: cross-clip continuous bridge, critically damped spring, banking roll, and custom gradient/image backdrops', async () => {
  const {
    createScene3DClip,
    drawStageBackdrop,
    frameProjector3D,
    setLayerImage,
    smootherstep,
    stepCriticallyDampedSpring,
  } = await import(pathToFileURL(join(dir, 'engine.mjs')).href)

  // 1. C² smootherstep 起止一阶与二阶导数平滑趋零；临界阻尼弹簧追赶阶跃目标零超调
  approximately(smootherstep(0), 0, 1e-12)
  approximately(smootherstep(0.5), 0.5, 1e-12)
  approximately(smootherstep(1), 1, 1e-12)
  let val = 0, vel = 0
  for (let i = 0; i < 240; i++) {
    ;[val, vel] = stepCriticallyDampedSpring(val, vel, 10, 12, 1 / 120)
    assert.ok(val <= 10 + 1e-9, 'critically damped spring never overshoots')
  }
  approximately(val, 10, 1e-5)

  // 2. 跨片段连续姿态状态机：相邻与重叠片段（左倾 -> 右倾，同 rotateX=7, scale=0.84）无缝衔接，不跌回 2D 平面
  const flatBase = applyScene3DPreset(undefined, 'off')
  const clipLeft = { ...createScene3DClip(1.0, 2.0, 'left'), transitionIn: 0.5, transitionOut: 0.5 }
  const clipRight = { ...createScene3DClip(3.0, 2.0, 'right'), transitionIn: 0.5, transitionOut: 0.5 }
  const midBridge = resolvePose3D(
    flatBase,
    { x: 0.5, y: 0.5, zoom: 1 },
    { x: 0.5, y: 0.5 },
    { time: 3.0, duration: 6, clips: [clipLeft, clipRight] },
  )
  assert.ok(midBridge, 'adjacent 3D clips remain continuously active across the cut')
  approximately(midBridge.rotateX, 7, 1e-4)
  approximately(midBridge.scale, 0.84, 1e-4)
  approximately(midBridge.rotateY, 0, 1e-4)
  // 快速转向中段自动产生自然微倾侧（Banking Roll）与微运动模糊矢量，静止段则严格归零
  assert.ok(Math.abs(midBridge.rotateZ) > 0.2, 'yaw sweep injects subtle banking roll')
  assert.ok(midBridge.motionBlur && Math.abs(midBridge.motionBlur.x) > 0.001)
  const settledRight = resolvePose3D(
    flatBase,
    { x: 0.5, y: 0.5, zoom: 1 },
    { x: 0.5, y: 0.5 },
    { time: 4.0, duration: 6, clips: [clipLeft, clipRight] },
  )
  approximately(settledRight.rotateZ, 0, 1e-6)
  assert.equal(settledRight.motionBlur, undefined)

  // 重叠片段在切入点无突变跳帧
  const overlapRight = { ...createScene3DClip(2.4, 2.2, 'right'), transitionIn: 0.6, transitionOut: 0.5 }
  const beforeCut = resolvePose3D(flatBase, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 }, { time: 2.395, duration: 6, clips: [clipLeft, overlapRight] })
  const afterCut = resolvePose3D(flatBase, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 }, { time: 2.405, duration: 6, clips: [clipLeft, overlapRight] })
  assert.ok(Math.abs(afterCut.rotateY - beforeCut.rotateY) < 0.5, 'no discontinuous jump at overlapping clip boundary')

  // 3. 错峰缩放回正（frameProjector3D）：镜头缩回全景时三维透视滞后柔顺恢复
  const p = createProject(media, mouse, [])
  p.scene3d = { ...applyScene3DPreset(undefined, 'left'), straightenOnZoom: true }
  p.cameras = [{ id: 'cam-1', start: 1.0, end: 2.4, x: 0.5, y: 0.5, zoom: 2.2, transitionIn: 0.35, transitionOut: 0.35, easing: 'easeInOut', origin: 'manual', enabled: true }]
  const atZoomEnd = frameProjector3D(p, 2.4, 1920, 1080)
  const afterSettled = frameProjector3D(p, 3.3, 1920, 1080)
  // 2.4s 镜头刚回到 1.0× 时三维倾角仍在柔顺恢复途中，到 3.3s 完全展开到目标倾角
  assert.ok(Math.abs(atZoomEnd.pose.rotateY) < Math.abs(afterSettled.pose.rotateY) - 1.5)

  // 4. 自定义双色渐变与自定义背景图片（含模糊外扩与压暗遮罩）绘制与工程校验
  const gradScene = {
    ...applyScene3DPreset(undefined, 'left'),
    backdrop: 'gradient',
    backgroundColor: '#0f172a',
    backgroundColorEnd: '#4338ca',
    backgroundAngle: 120,
  }
  const gradPose = resolvePose3D(gradScene, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 })
  const stops = []
  const gradCtx = {
    fillStyle: '',
    createLinearGradient: () => ({ addColorStop: (pos, col) => stops.push([pos, col]) }),
    fillRect() {},
  }
  drawStageBackdrop(gradCtx, gradPose, 1920, 1080)
  assert.deepEqual(stops, [[0, '#0f172a'], [1, '#4338ca']])

  const imgAssetId = 'wallpaper-1'
  const fakeWallpaper = { naturalWidth: 1600, naturalHeight: 1200 }
  setLayerImage(imgAssetId, fakeWallpaper)
  try {
    const imgCalls = []
    const imgCtx = {
      fillStyle: '',
      filter: 'none',
      save() {},
      restore() { this.filter = 'none' },
      fillRect(...args) { imgCalls.push(['fillRect', this.fillStyle, ...args]) },
      drawImage(...args) { imgCalls.push(['drawImage', this.filter, ...args]) },
    }
    const imgScene = {
      ...applyScene3DPreset(undefined, 'left'),
      backdrop: 'image',
      backgroundImage: imgAssetId,
      backgroundBlur: 18,
      backgroundDim: 0.35,
    }
    const imgPose = resolvePose3D(imgScene, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 })
    drawStageBackdrop(imgCtx, imgPose, 1920, 1080, new Map([[imgAssetId, fakeWallpaper]]))
    const drawn = imgCalls.find(c => c[0] === 'drawImage')
    assert.ok(drawn && drawn[1].startsWith('blur('), 'applies scaled backdrop blur')
    assert.ok(drawn[5] > 1920 && drawn[6] > 1080, 'overscans blurred cover image to prevent dark edges')
    assert.ok(imgCalls.some(c => c[0] === 'fillRect' && String(c[1]).includes('0.350')), 'applies dim tint overlay')

    p.assets = [{ id: imgAssetId, kind: 'image', name: 'aurora.png', path: 'D:/wallpapers/aurora.png', width: 1600, height: 1200 }]
    p.scene3d = imgScene
    assert.doesNotThrow(() => validateProject(JSON.parse(JSON.stringify(p))))
    assert.throws(() => validateProject({ ...p, scene3d: { ...imgScene, backgroundAngle: 720 } }), /背景渐变/)
    assert.throws(() => validateProject({ ...p, scene3d: { ...imgScene, backgroundBlur: 99 } }), /背景图片/)
  } finally {
    setLayerImage(imgAssetId, null)
  }
})

test('showcase suite: frosted focus card, speed ramps, auto SFX WAV synthesis, light stage, 3D window frame and 3D stack outro', async () => {
  const { expandTimedSegments, playbackSpeedAt } = await import(pathToFileURL(join(dir, 'model.mjs')).href)
  const { drawLayerClip } = await import(pathToFileURL(join(dir, 'layers.mjs')).href)
  const { isLightStageBackdrop, renderOutroFrame } = await import(pathToFileURL(join(dir, 'engine.mjs')).href)
  const { collectProjectSfxEvents, buildExportSfxWavBase64 } = await import(pathToFileURL(join(dir, 'sfx.mjs')).href)

  // 1. 区间变速快进：时长精确压缩且源时间 ↔ 成片时间双向映射闭合
  const kept = keptSegments(10, undefined, [{ start: 2, end: 4 }]) // [0..2], [4..10] -> 原长 8s
  const speeds = [
    { id: 'sp-1', start: 5, end: 9, speed: 4, motionBlur: true, origin: 'manual', enabled: true },
  ]
  // [0..2]@1x (2s) + [4..5]@1x (1s) + [5..9]@4x (1s) + [9..10]@1x (1s) = 5s (+ 片尾 3s = 8s)
  const timed = expandTimedSegments(kept, speeds)
  assert.equal(timed.length, 4)
  approximately(segmentsDuration(kept, speeds, 0), 5, 1e-6)
  approximately(segmentsDuration(kept, speeds, 3), 8, 1e-6)
  assert.equal(playbackSpeedAt(6.5, speeds).speed, 4)
  for (const srcT of [0.4, 1.8, 4.5, 5.4, 7.8, 9.6]) {
    const outT = sourceToOutputTime(kept, srcT, speeds)
    const backT = outputToSourceTime(kept, outT, speeds)
    approximately(backT, srcT, 1e-6)
  }

  // 2. 亮色冰蓝舞台预设 + 3D 窗口顶栏套壳 + 3D 卡片散落汇聚片尾
  const p = createProject(media, mouse, [
    { key: 'KeyA', is_down: true, timestamp_ms: 600 },
    { key: 'KeyA', is_down: false, timestamp_ms: 680 },
    { key: 'KeyB', is_down: true, timestamp_ms: 950 },
    { key: 'KeyB', is_down: false, timestamp_ms: 1020 },
  ])
  p.scene3d = {
    ...applyScene3DPreset(undefined, 'left'),
    backdrop: 'ice',
    windowFrame: 'macos-light',
  }
  const icePose = resolvePose3D(p.scene3d, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 })
  assert.equal(isLightStageBackdrop(icePose), true)
  assert.equal(icePose.windowFrame, 'macos-light')

  p.outroCard = {
    enabled: true,
    style: 'stack',
    duration: 3,
    badge: 'Skill',
    title: '国创赛网评材料诊断',
    subtitle: '理清项目事实，让修改有依据',
  }
  const outroCalls = []
  const recorder = new Proxy(
    {
      canvas: { width: 1920, height: 1080 },
      measureText: text => ({ width: text.length * 22 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
    },
    { get: (target, key) => (key in target ? target[key] : (...args) => { outroCalls.push([key, ...args]); return undefined }) },
  )
  renderOutroFrame(recorder, p, 0.25, 1920, 1080)
  renderOutroFrame(recorder, p, 0.9, 1920, 1080)
  assert.ok(outroCalls.some(c => c[0] === 'fillText' && c[1] === 'Skill'))
  assert.ok(outroCalls.some(c => c[0] === 'fillText' && c[1] === '国创赛网评材料诊断'))
  assert.ok(outroCalls.some(c => c[0] === 'fillText' && c[1] === '理清项目事实，让修改有依据'))

  // 3. 毛玻璃景深浮卡标注（shape === 'card'）
  const cardCalls = []
  const cardCtx = new Proxy(
    { measureText: () => ({ width: 20 }) },
    { get: (target, key) => (key in target ? target[key] : (...args) => { cardCalls.push([key, ...args]); return undefined }) },
  )
  const cardClip = {
    id: 'card-1',
    start: 0.5,
    end: 2.5,
    x: 0.5,
    y: 0.72,
    width: 0.6,
    height: 0.16,
    kind: 'shape',
    shape: 'card',
    zoom: 1.32,
    blur: 20,
    radius: 26,
    text: '',
    color: '#ffffff',
    fontSize: 36,
    origin: 'manual',
    enabled: true,
  }
  const cardBounds = drawLayerClip(cardCtx, cardClip, {
    width: 1920,
    height: 1080,
    zoom: 1,
    time: 1.2,
    display: pt => ({ x: pt.x * 1920, y: pt.y * 1080 }),
  })
  assert.ok(cardBounds && cardBounds.width > 1000)
  assert.ok(cardCalls.some(c => c[0] === 'roundRect'))

  // 4. 键鼠与运镜自动配音效（过滤掉被剪除区间的按键，输出合法 16-bit PCM RIFF WAV）
  p.sfx = { enabled: true, typing: true, clicks: true, whoosh: true, volume: 0.7 }
  p.speedClips = [{ id: 'sp-a', start: 2.0, end: 3.6, speed: 3, motionBlur: true, origin: 'manual', enabled: true }]
  p.cutTransition = 'slide'
  p.annotations.push(cardClip)
  const sfxEvents = collectProjectSfxEvents(p)
  assert.ok(sfxEvents.some(e => e.kind === 'key'), 'synthesizes typing events')
  assert.ok(sfxEvents.some(e => e.kind === 'click-left'), 'synthesizes mouse click events')
  assert.ok(sfxEvents.some(e => e.kind === 'whoosh'), 'synthesizes camera/speed/outro whoosh events')

  const wavB64 = buildExportSfxWavBase64(p, 5.5)
  assert.ok(wavB64 && wavB64.length > 200)
  const wavBytes = Buffer.from(wavB64, 'base64')
  assert.equal(wavBytes.subarray(0, 4).toString('ascii'), 'RIFF')
  assert.equal(wavBytes.subarray(8, 12).toString('ascii'), 'WAVE')
  let peak = 0
  for (let offset = 44; offset + 1 < wavBytes.length; offset += 2) {
    peak = Math.max(peak, Math.abs(wavBytes.readInt16LE(offset)))
  }
  assert.ok(peak > 1500, 'synthesized WAV contains audible non-zero foley transients')

  // 5. 全部新字段均通过工程校验且越界报错清晰
  assert.doesNotThrow(() => validateProject(JSON.parse(JSON.stringify(p))))
  assert.throws(() => validateProject({ ...p, speedClips: [{ ...p.speedClips[0], speed: 99 }] }), /倍速/)
  assert.throws(() => validateProject({ ...p, cutTransition: 'starwipe' }), /剪切转场/)
  assert.throws(() => validateProject({ ...p, sfx: { ...p.sfx, volume: 9 } }), /自动音效/)
  assert.throws(() => validateProject({ ...p, outroCard: { ...p.outroCard, duration: 50 } }), /片尾品牌卡/)
})

test('editor canvas size presets, aspect-preserving content rect, 2D/3D portrait coordinate inverse and validation', () => {
  const p = createProject(media, mouse, [])
  assert.deepEqual(resolveCanvasDimensions(p), {
    width: 1920,
    height: 1080,
    aspect: 1920 / 1080,
    isCustomAspect: false,
    fit: 'contain',
  })

  // 16:9 源视频放进 9:16 竖屏画布：contain 居中不拉伸，cover 铺满不拉伸
  const containRect = computeVideoContentRect(1080, 1920, 16 / 9, 'contain')
  approximately(containRect.w, 1080, 1e-6)
  approximately(containRect.h, 607.5, 1e-6)
  approximately(containRect.x, 0, 1e-6)
  approximately(containRect.y, (1920 - 607.5) / 2, 1e-6)

  const coverRect = computeVideoContentRect(1080, 1920, 16 / 9, 'cover')
  approximately(coverRect.h, 1920, 1e-6)
  approximately(coverRect.w, 1920 * (16 / 9), 1e-6)
  assert.ok(coverRect.x < 0)
  approximately(coverRect.y, 0, 1e-6)

  // 2D 平面竖屏坐标正反变换严格闭合，且 renderFrame 按等比矩形绘制而非铺满拉伸
  p.canvas = { preset: '9:16', width: 1080, height: 1920, fit: 'contain' }
  assert.equal(resolveCanvasDimensions(p).isCustomAspect, true)
  const pt = { x: 0.25, y: 0.75 }
  const disp2d = sourceToDisplayNormalized(p, 0, pt)
  const back2d = displayToSourceNormalized(p, 0, disp2d)
  approximately(back2d.x, pt.x, 1e-6)
  approximately(back2d.y, pt.y, 1e-6)

  const draws = []
  const grad = { addColorStop() {} }
  const stubCtx = new Proxy(
    { canvas: { width: 1080, height: 1920 }, measureText: () => ({ width: 10 }), createLinearGradient: () => grad, createRadialGradient: () => grad },
    { get: (target, key) => (key in target ? target[key] : (...args) => { if (key === 'drawImage') draws.push(args); return undefined }) },
  )
  renderFrame(stubCtx, {}, p, 0, 1080, 1920)
  assert.equal(draws.length, 1)
  const [, , , , , dx, dy, dw, dh] = draws[0]
  approximately(dx, 0, 1e-6)
  approximately(dy, (1920 - 607.5) / 2, 1e-6)
  approximately(dw, 1080, 1e-6)
  approximately(dh, 607.5, 1e-6)

  // 3D 舞台在竖屏画布中也保持 16:9 录屏比例且射线-平面反解严格闭合
  p.scene3d = applyScene3DPreset(p.scene3d, 'left')
  const disp3d = sourceToDisplayNormalized(p, 0, pt)
  const back3d = displayToSourceNormalized(p, 0, disp3d)
  approximately(back3d.x, pt.x, 1e-5)
  approximately(back3d.y, pt.y, 1e-5)

  const pose = resolvePose3D(p.scene3d, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 })
  const proj = createProjector3D(pose, 1080, 1920, 16 / 9, 'contain')
  approximately(proj.quadW / proj.quadH, 16 / 9, 1e-6)

  // 工程校验支持 canvas 字段并拦截非法预设/尺寸/适配模式
  assert.doesNotThrow(() => validateProject(p))
  assert.throws(() => validateProject({ ...p, canvas: { preset: 'bad', width: 1080, height: 1920 } }), /画布尺寸/)
  assert.throws(() => validateProject({ ...p, canvas: { preset: 'custom', width: 100, height: 1920 } }), /画布尺寸/)
  assert.throws(() => validateProject({ ...p, canvas: { preset: '9:16', width: 1080, height: 1920, fit: 'stretch' } }), /画布适配/)
})

test('3D looks: one amount scales the tilt without changing its direction, and flat keeps decorations', async () => {
  const { applyScene3DPreset, activeLook3D, flattenScene3D, tiltPercent, tiltTo } = await import(pathToFileURL(join(dir, 'scene3d.mjs')).href)
  const right = applyScene3DPreset(undefined, 'right')
  assert.equal(tiltPercent(right), 50)
  assert.deepEqual(tiltTo(right, 100), { rotateX: 12, rotateY: -36, rotateZ: 0 })
  assert.equal(tiltPercent(tiltTo(right, 25)), 25)
  assert.equal(tiltPercent(tiltTo({ rotateX: 0, rotateY: 0, rotateZ: 0 }, 40)), 40)
  assert.equal(activeLook3D(undefined), 'off')
  assert.equal(activeLook3D(right), 'right')
  assert.equal(activeLook3D({ ...right, preset: 'custom' }), 'custom')
  assert.equal(activeLook3D({ ...right, preset: 'custom', motion: 'orbit' }), 'orbit')
  assert.equal(flattenScene3D(right).enabled, false)
  const framed = flattenScene3D({ ...right, windowFrame: 'macos-dark' })
  assert.deepEqual([framed.enabled, framed.windowFrame, framed.rotateY, activeLook3D(framed)], [true, 'macos-dark', 0, 'off'])
})

const stageProject = () => {
  const p = createProject(media, mouse, [])
  p.scene3d = { ...applyScene3DPreset(undefined, 'left'), followIntensity: 0, offsetX: 0.08 }
  p.cameras = [{ id: 'cam', start: 2, end: 8, x: 0.62, y: 0.4, zoom: 2, transitionIn: 0.4, transitionOut: 0.4, easing: 'easeInOut', origin: 'manual', enabled: true }]
  return p
}

test('zooming in 3D magnifies the whole tilted screen around the focus instead of cropping inside it', () => {
  const p = stageProject()
  const wide = frameProjector3D({ ...p, cameras: [] }, 5, 1920, 1080), close = frameProjector3D(p, 5, 1920, 1080)
  assert.equal(close.zoom, 2)
  assert.equal(close.pose.rotateY, wide.pose.rotateY)
  // 镜头焦点落在舞台中心；其余每一点（包括屏幕四角）到焦点的距离都正好放大 2 倍，立体形状不变
  const focus = wide.projectPoint(0.62, 0.4), center = close.projectPoint(0.62, 0.4)
  approximately(center.x, close.centerX); approximately(center.y, close.centerY)
  for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1], [0.3, 0.8]]) {
    const a = wide.projectPoint(u, v), b = close.projectPoint(u, v)
    approximately(b.x - center.x, (a.x - focus.x) * 2, 1e-6)
    approximately(b.y - center.y, (a.y - focus.y) * 2, 1e-6)
    const back = close.unprojectPixel(b.x, b.y)
    approximately(back.x, u, 1e-9); approximately(back.y, v, 1e-9)
  }
})

test('the framing box on the 3D stage shows exactly what fills the picture after zooming', () => {
  const p = stageProject(), camera = p.cameras[0]
  const wide = frameProjector3D({ ...p, cameras: [] }, 5, 1920, 1080), close = frameProjector3D(p, 5, 1920, 1080)
  const box = stageCropRect(wide, camera)
  for (const [cx, cy] of [[0, 0], [1, 1]]) {
    const framed = wide.unprojectPixel((box.x + cx * box.width) * 1920, (box.y + cy * box.height) * 1080)
    const shown = close.unprojectPixel(cx * 1920, cy * 1080)
    approximately(framed.x, shown.x, 1e-9); approximately(framed.y, shown.y, 1e-9)
  }
  // 拖动时框跟着指针走；拖右下角时左上角不动
  const moved = stageCropRect(wide, adjustStageCrop(wide, camera, 'move', { x: -0.05, y: 0.04 }))
  approximately(moved.x, box.x - 0.05, 1e-9); approximately(moved.y, box.y + 0.04, 1e-9); approximately(moved.width, box.width, 1e-9)
  const resized = stageCropRect(wide, adjustStageCrop(wide, camera, 'se', { x: -0.1, y: -0.1 }))
  approximately(resized.x, box.x, 1e-9); approximately(resized.y, box.y, 1e-9); approximately(resized.width, box.width - 0.1, 1e-9)
  // 怎么拖都不会超出录屏范围
  const far = adjustStageCrop(wide, camera, 'move', { x: 5, y: -5 })
  approximately(far.x, 0.75); approximately(far.y, 0.25)
})

test('a 3D clip starting during a zoom does not jump when the canvas and recording shapes differ', () => {
  const p = stageProject()
  p.canvas = { preset: '9:16', width: 1080, height: 1920, fit: 'contain' }
  p.scene3d = applyScene3DPreset(undefined, 'off')
  p.scene3dClips = [createScene3DClip(4, 3, 'left')]
  const clips = []
  const gradient = { addColorStop() {} }
  const ctx = new Proxy({ canvas: { width: 1080, height: 1920 }, createLinearGradient: () => gradient, createRadialGradient: () => gradient },
    { get: (target, key) => key in target ? target[key] : (...args) => { if (key === 'rect') clips.push(args) } })
  const rect = computeVideoContentRect(1080, 1920, 16 / 9, 'contain')
  renderFrame(ctx, {}, p, 4.05, 1080, 1920)
  assert.equal(clips.length, 1)
  assert.ok(Math.abs(clips[0][1] - rect.y) < 12 && Math.abs(clips[0][3] - rect.h) < 24)
  renderFrame(ctx, {}, p, 5.5, 1080, 1920)
  assert.equal(clips.length, 1, 'fully risen stage is not clipped')
})

test('moving a zoom frame reuses the pointer path and still updates the 3D focus', () => {
  const p = stageProject()
  p.scene3d.followIntensity = 0.8
  let passes = 0
  p.originalEvents.map = function (...args) { passes++; return Array.prototype.map.apply(this, args) }
  const before = frameProjector3D(p, 5, 1920, 1080).pose.rotateY
  for (let i = 0; i < 5; i++) {
    p.cameras[0].x = 0.3 + i * 0.02
    frameProjector3D(p, 5, 1920, 1080)
    frameProjector3D({ ...p, cameras: [] }, 5, 1920, 1080)
  }
  assert.equal(passes, 1)
  assert.ok(Math.abs(frameProjector3D(p, 5, 1920, 1080).pose.rotateY - before) > 0.5)
  // 改了光标移动或关掉光标轨道后轨迹要更新
  p.motions[0].to.x = 0.9
  frameProjector3D(p, 5, 1920, 1080)
  assert.equal(passes, 2)
})

const insideQuad = (quad, point) => quad.every((a, i) => {
  const b = quad[(i + 1) % 4]
  return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x) >= -1e-6
})

test('blur and mosaic tilt with the 3D stage and cover the whole recorded area', () => {
  // 只记录打码画到哪里：最后一次裁剪用的多边形，和贴回画面的矩形
  const paintMask = (project, time, width, height) => {
    let path = [], outline = null, target = null
    const own = {
      canvas: { width, height }, createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
      beginPath() { path = [] }, moveTo(x, y) { path.push({ x, y }) }, lineTo(x, y) { path.push({ x, y }) }, clip() { outline = path },
      drawImage(image, ...rest) { if (image.small) target = { image, rect: rest.slice(4) } },
    }
    const ctx = new Proxy(own, { get: (target, key) => key in target ? target[key] : () => undefined })
    const before = globalThis.document
    globalThis.document = { createElement: () => ({ small: true, getContext: type => type === '2d' ? { drawImage() {} } : null }) }
    try { renderFrame(ctx, {}, project, time, width, height) } finally { if (before === undefined) delete globalThis.document; else globalThis.document = before }
    return { outline, target }
  }
  const mask = { id: 'm', start: 0, end: 10, kind: 'shape', width: 0.2, height: 0.06, text: '', color: '#ffffff', fontSize: 36, origin: 'manual', enabled: true }
  for (const preset of ['left', 'right', 'isometric', 'float', 'cinema']) for (const zoomed of [false, true]) for (const [W, H] of [[1920, 1080], [1080, 1920]]) {
    for (const [shape, x, y] of [['mosaic', 0.15, 0.2], ['blur', 0.5, 0.5], ['mosaic', 0.85, 0.8]]) {
      const p = stageProject()
      p.scene3d = applyScene3DPreset(undefined, preset)
      p.canvas = { preset: 'custom', width: W, height: H, fit: 'contain' }
      if (!zoomed) p.cameras = []
      else Object.assign(p.cameras[0], { x, y, zoom: 1.4 })
      p.annotations = [{ ...mask, shape, x, y }]
      const { outline, target } = paintMask(p, 5, W, H), name = `${preset} ${zoomed} ${W} ${shape}`
      const stage = frameProjector3D(p, 5, W, H), rect = computeVideoContentRect(W, H, 16 / 9, 'contain')
      const w = 0.2 * W / rect.w, h = 0.06 * H / rect.h
      assert.equal(outline?.length, 4, name)
      for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
        const at = stage.projectPoint(x + w * (i / 10 - 0.5), y + h * (j / 10 - 0.5))
        assert.ok(insideQuad(outline, at), `${name} outline ${i} ${j}`)
        if (at.x < 0 || at.y < 0 || at.x > W || at.y > H) continue
        const [left, top, width, height] = target.rect
        assert.ok(at.x >= left && at.y >= top && at.x <= left + width && at.y <= top + height, `${name} pixels ${i} ${j}`)
      }
      // 只多盖一点点，不会把旁边的内容也盖掉一大片
      const far = stage.projectPoint(x, y - h * 0.5 - 0.05)
      assert.ok(!insideQuad(outline, far), `${name} overreach`)
    }
  }
  // 平面画面和固定在画面上的打码仍是正矩形
  const flat = stageProject(); flat.scene3d = applyScene3DPreset(undefined, 'off'); flat.cameras = []; flat.annotations = [{ ...mask, shape: 'mosaic', x: 0.5, y: 0.5 }]
  const plain = paintMask(flat, 5, 1920, 1080)
  assert.equal(plain.outline, null)
  approximately(plain.target.rect[0], 768, 1); approximately(plain.target.rect[2], 384, 2)
  const pinned = stageProject(); pinned.annotations = [{ ...mask, shape: 'mosaic', space: 'screen', x: 0.5, y: 0.5 }]
  approximately(paintMask(pinned, 5, 1920, 1080).target.rect[2], 384, 2)
})

test('a mask drawn on the tilted stage hides everything inside the drawn box', () => {
  const p = stageProject()
  p.scene3d = applyScene3DPreset(undefined, 'isometric')
  const stage = frameProjector3D(p, 5, 1920, 1080), surface = layerSurface(stage)
  approximately(surface.width, stage.quadW)
  const box = sourceBoxOfStageRect(stage, 500, 400, 900, 480)
  const quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => stage.projectPoint(box.x + x * box.width / 2, box.y + y * box.height / 2))
  for (const point of [{ x: 500, y: 400 }, { x: 900, y: 400 }, { x: 900, y: 480 }, { x: 500, y: 480 }]) assert.ok(insideQuad(quad, point))
  // 框到录屏外面的部分不算；整个框都在外面时没有结果
  const edge = stage.projectPoint(0, 0.5), partly = sourceBoxOfStageRect(stage, edge.x - 200, edge.y - 20, edge.x + 200, edge.y + 20)
  approximately(partly.x - partly.width / 2, 0, 1e-9)
  assert.equal(sourceBoxOfStageRect({ ...stage, unprojectPixel: () => ({ x: -0.4, y: 0.5 }) }, 0, 0, 10, 10), null)
})

test('shapes, arrows, spotlights, pen paths and images tilt with the 3D stage while text and badges keep facing the viewer', async () => {
  const { drawLayerClip } = await import(pathToFileURL(join(dir, 'layers.mjs')).href)
  const W = 1920, H = 1080
  const recorder = () => {
    const calls = []
    return { calls, ctx: new Proxy({ canvas: { width: W, height: H }, globalAlpha: 1, measureText: text => ({ width: text.length * 20 }) },
      { get: (target, key) => key in target ? target[key] : (...args) => { calls.push([key, ...args]) } }) }
  }
  const points = calls => calls.filter(c => c[0] === 'moveTo' || c[0] === 'lineTo').map(c => ({ x: c[1], y: c[2] }))
  const near = (a, b, name) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.01, `${name} ${JSON.stringify([a, b])}`)
  const base = { id: 's', start: 0, end: 10, x: 0.3, y: 0.35, width: 0.2, height: 0.1, kind: 'shape', text: '1', color: '#ffffff', fontSize: 36, origin: 'manual', enabled: true }
  for (const preset of ['left', 'isometric', 'float']) for (const zoomed of [false, true]) {
    const p = stageProject(); p.scene3d = applyScene3DPreset(undefined, preset); if (!zoomed) p.cameras = []
    const stage = frameProjector3D(p, 5, W, H), at = (dx, dy) => stage.projectPoint(base.x + dx, base.y + dy), name = `${preset} ${zoomed}`
    const env = { width: W, height: H, zoom: stage.zoom * stage.pose.scale, time: 5, surface: layerSurface(stage), display: point => stage.projectPoint(point.x, point.y) }
    const draw = extra => { const { ctx, calls } = recorder(), bounds = drawLayerClip(ctx, { ...base, ...extra }, env); return { bounds, calls, points: points(calls) } }
    const corners = [at(-0.1, -0.05), at(0.1, -0.05), at(0.1, 0.05), at(-0.1, 0.05)]
    for (const shape of ['rect', 'spotlight']) {
      const drawn = draw({ shape, radius: 0 })
      assert.equal(drawn.points.length, 4)
      corners.forEach((corner, i) => { near(drawn.points[i], corner, `${name} ${shape}`); near(drawn.bounds.quad[i], corner, `${name} ${shape} box`) })
    }
    assert.ok(draw({ shape: 'spotlight' }).calls.some(c => c[0] === 'fill' && c[1] === 'evenodd'))
    for (const shape of ['ellipse', 'highlight']) for (const point of draw({ shape, radius: 40 }).points) {
      const back = stage.unprojectPixel(point.x, point.y)
      assert.ok(Math.abs(back.x - base.x) <= 0.1 + 1e-6 && Math.abs(back.y - base.y) <= 0.05 + 1e-6, `${name} ${shape}`)
    }
    // 箭头：从起点指到终点，方向保留
    const arrow = draw({ shape: 'arrow', height: -0.1 }).points
    near(arrow[0], at(-0.1, 0.05), `${name} arrow tail`); near(arrow[2], at(0.1, -0.05), `${name} arrow tip`)
    // 旋转是在录屏画面上转的：转 90 度后宽高互换
    const turned = draw({ shape: 'rect', rotation: 90 }).points
    near(turned[0], at(0.05 * 9 / 16, -0.1 * 16 / 9), `${name} turned`)
    // 钢笔路径的锚点落在各自的位置上
    const pen = draw({ kind: 'path', nodes: [{ x: -0.1, y: 0 }, { x: 0, y: -0.1 }, { x: 0.1, y: 0.05 }] }).points
    near(pen[0], at(-0.1, 0), `${name} pen`); near(pen[24], at(0, -0.1), `${name} pen`); near(pen.at(-1), at(0.1, 0.05), `${name} pen`)
    // 图片：四个角贴在录屏上对应的位置；没加载好时画一个同样倾斜的占位框
    const picture = { kind: 'image', asset: 'pic' }, pasted = []
    drawLayerClip(recorder().ctx, { ...base, ...picture }, { ...env, images: new Map([['pic', {}]]), surface: { ...env.surface, drawImage: (_, image, spots) => pasted.push(spots) } })
    assert.equal(pasted.length, 1)
    pasted[0].forEach((spot, i) => near(stage.projectPoint(spot.x, spot.y), corners[i], `${name} image`))
    draw(picture).points.forEach((point, i) => near(point, corners[i], `${name} missing image`))
    // 文字、序号和固定在画面上的形状不倾斜
    for (const extra of [{ kind: 'text' }, { shape: 'badge' }, { shape: 'card' }, { shape: 'rect', space: 'screen' }, { ...picture, space: 'screen' }]) assert.equal(draw(extra).bounds.quad, undefined)
  }
})

test('keycaps sink while a key is held, stay down long enough to be seen, and rise after release', () => {
  const key = (name, is_down, timestamp_ms) => ({ key: name, is_down, timestamp_ms })
  const p = createProject(media, [], [
    key('ControlLeft', true, 1000), key('Ctrl+C', true, 1200), key('Ctrl+C', true, 1700), key('C', false, 2500), key('ControlLeft', false, 3000),
    // 旧录像没有单独的 Shift 记录；这一下只按了 10 毫秒
    key('Shift+R', true, 5000), key('Shift+R', false, 5010),
  ])
  assert.equal(keyPressDepth(p, 0.9, 'Ctrl'), 0)
  assert.ok(keyPressDepth(p, 1.03, 'Ctrl') > 0 && keyPressDepth(p, 1.03, 'Ctrl') < 1)
  assert.equal(keyPressDepth(p, 1.1, 'Ctrl'), 1)
  assert.equal(keyPressDepth(p, 1.1, 'C'), 0)
  // 长按的重复按下不会让键帽弹起再按下
  assert.equal(keyPressDepth(p, 1.71, 'C'), 1)
  const rising = keyPressDepth(p, 2.58, 'C')
  assert.ok(rising > 0 && rising < 1)
  assert.equal(keyPressDepth(p, 2.7, 'C'), 0)
  assert.equal(keyPressDepth(p, 2.7, 'Ctrl'), 1)
  // 敲得很快也至少按住一小会儿；组合键里的 Shift 跟着 R 一起动
  assert.equal(keyPressDepth(p, 5.1, 'R'), 1)
  assert.equal(keyPressDepth(p, 5.1, 'Shift'), 1)
  assert.equal(keyPressDepth(p, 5.4, 'R'), 0)
  assert.equal(keyPressDepth(p, 5.4, 'Shift'), 0)
  // 松开后提示再停留一会儿，弹起的过程看得见；之后只剩还按着的 Ctrl
  assert.deepEqual(sampleFrame(p, 2.6).keys, ['ControlLeft', 'Ctrl+C'])
  assert.deepEqual(sampleFrame(p, 2.9).keys, ['ControlLeft'])
  assert.deepEqual(sampleFrame(p, 3.1).keys, ['ControlLeft'])
  assert.deepEqual(sampleFrame(p, 3.4).keys, [])
})

test('a new shortcut replaces the lingering one instead of merging with it', () => {
  const key = (name, is_down, timestamp_ms) => ({ key: name, is_down, timestamp_ms })
  const p = createProject(media, [], [key('ControlLeft', true, 1000), key('Ctrl+C', true, 2000), key('C', false, 2100), key('Ctrl+V', true, 2200), key('V', false, 2300), key('ControlLeft', false, 4000)])
  assert.deepEqual(sampleFrame(p, 2.15).keys, ['ControlLeft', 'Ctrl+C'])
  assert.deepEqual(sampleFrame(p, 2.25).keys, ['ControlLeft', 'Ctrl+V'])
})

test('quick successive shortcuts stay separate after every key is released', () => {
  const key = (name, is_down, timestamp_ms) => ({ key: name, is_down, timestamp_ms })
  // 每次都把 Ctrl 一起松开
  const apart = createProject(media, [], [
    key('ControlLeft', true, 1000), key('ControlLeft+C', true, 1050), key('ControlLeft+C', false, 1100), key('ControlLeft', false, 1120),
    key('ControlLeft', true, 1300), key('ControlLeft+V', true, 1350), key('ControlLeft+V', false, 1400), key('ControlLeft', false, 1420),
  ])
  assert.deepEqual(sampleFrame(apart, 1.2).keys, ['ControlLeft', 'ControlLeft+C'])
  for (const time of [1.5, 2.1]) assert.deepEqual(sampleFrame(apart, time).keys, ['ControlLeft', 'ControlLeft+V'])
  assert.deepEqual(sampleFrame(apart, 2.2).keys, [])
  // 一直按住 Ctrl，连按 C、V
  const held = createProject(media, [], [
    key('ControlLeft', true, 1000), key('ControlLeft+C', true, 1100), key('ControlLeft+C', false, 1150),
    key('ControlLeft+V', true, 1300), key('ControlLeft+V', false, 1350), key('ControlLeft', false, 1400),
  ])
  assert.deepEqual(sampleFrame(held, 1.5).keys, ['ControlLeft', 'ControlLeft+V'])
})

test('symbol keys show what is printed on the keyboard, including the numpad plus', () => {
  const names = { BracketLeft: '[', BracketRight: ']', Equal: '=', Minus: '-', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", Backquote: '`', Backslash: '\\', ArrowLeft: '←' }
  for (const [name, symbol] of Object.entries(names)) assert.equal(formatShortcut(`ControlLeft+${name}`), `Ctrl + ${symbol}`)
  assert.equal(formatShortcut('+'), '+')
  assert.equal(formatShortcut('ControlLeft++'), 'Ctrl + +')
  assert.equal(formatShortcut('Ctrl + +'), 'Ctrl + +')
  const key = (name, is_down, timestamp_ms) => ({ key: name, is_down, timestamp_ms })
  const p = createProject(media, [], [key('ControlLeft', true, 1000), key('ControlLeft++', true, 1100), key('ControlLeft++', false, 1300), key('ControlLeft', false, 1400)])
  assert.equal(keyPressDepth(p, 1.25, '+'), 1)
  assert.equal(keyPressDepth(p, 1.25, 'Ctrl'), 1)
  assert.equal(keyPressDepth(p, 1.6, '+'), 0)
  assert.deepEqual(keyIntervals(p.originalKeys, 5).map(k => [k.key, k.end]), [['ControlLeft', 1.4], ['ControlLeft++', 1.3]])
})

test('cursor buttons press with real clicks and drags, and ignore disabled clicks', () => {
  const p = createProject(media, [
    { event_type: 'move', x: 10, y: 10, timestamp: 0 },
    { event_type: 'click', button: 'left', x: 100, y: 100, timestamp: 1000 }, { event_type: 'drag_end', button: 'left', x: 300, y: 100, timestamp: 2000 },
    { event_type: 'right_click', button: 'right', x: 300, y: 100, timestamp: 4000 }, { event_type: 'drag_end', button: 'right', x: 300, y: 100, timestamp: 4050 },
  ], [])
  assert.deepEqual(cursorPressDepth(p, 0.5), { left: 0, right: 0, middle: 0 })
  assert.deepEqual(cursorPressDepth(p, 1.5), { left: 1, right: 0, middle: 0 })
  assert.deepEqual(cursorPressDepth(p, 2.5), { left: 0, right: 0, middle: 0 })
  assert.deepEqual(cursorPressDepth(p, 4.1), { left: 0, right: 1, middle: 0 })
  p.clicks[0].enabled = false
  assert.equal(cursorPressDepth(p, 1.5).left, 0)
  p.trackVisibility = { clicks: false }
  assert.equal(cursorPressDepth(p, 4.1).right, 0)
})

test('every shortcut style and cursor shape validates, draws differently when pressed, and keeps the hint box in place', () => {
  const p = createProject(media, mouse)
  const record = draw => {
    const calls = [], stop = { addColorStop() {} }
    const ctx = new Proxy({ canvas: { width: 1920, height: 1080 }, measureText: text => ({ width: text.length * 12 }), createLinearGradient: () => stop, createRadialGradient: () => stop, globalAlpha: 1 }, { get(object, name) {
      if (name in object) return object[name]
      return (...args) => { calls.push([name, ...args.filter(a => typeof a !== 'object'), typeof object.fillStyle === 'string' ? object.fillStyle : ''].join(',')) }
    } })
    const result = draw(ctx)
    return { calls: calls.join(';'), result }
  }
  const resting = new Set()
  for (const style of SHORTCUT_STYLES) {
    const at = level => record(ctx => drawShortcutHint(ctx, ['Ctrl+C'], style, 1920, 1080, undefined, false, () => level))
    const up = at(0), down = at(1)
    assert.notEqual(up.calls, down.calls, `${style} 按下时应该有变化`)
    assert.deepEqual(up.result, down.result)
    resting.add(up.calls)
    assert.doesNotThrow(() => validateProject({ ...p, cursor: { ...p.cursor, keyHintStyle: style } }))
  }
  assert.ok(resting.size >= SHORTCUT_STYLES.length - 1)
  for (const shape of CURSOR_SHAPES) assert.doesNotThrow(() => validateProject({ ...p, cursor: { ...p.cursor, shape } }))
  assert.throws(() => validateProject({ ...p, cursor: { ...p.cursor, shape: 'banana' } }), /鼠标外观/)
  // 立体指针在点击时按下；点击位置不变，所以只比较画法
  const click = p.clicks[0].time
  for (const shape of CURSOR_SHAPES.slice(4)) {
    p.cursor.shape = shape; p.cursor.ripple = false
    const frame = time => record(ctx => renderFrame(ctx, {}, { ...p, cameras: [], motions: [], settings: { ...p.settings, preserveOriginal: true } }, time)).calls
    assert.notEqual(frame(click), frame(click + 0.08), `${shape} 点击时应该有变化`)
  }
})

const translations = Object.fromEntries(await Promise.all(['zh-CN', 'en'].map(async name => [name, await readFile(new URL(`../src/shared/i18n/${name}.ts`, import.meta.url), 'utf8')])))
const translated = key => Object.values(translations).every(text => text.includes(`"${key}":`))

test('camera whoosh is quiet by default, has its own volume and can be silenced', async () => {
  const { collectProjectSfxEvents, buildExportSfxWavBase64 } = await import(pathToFileURL(join(dir, 'sfx.mjs')))
  const p = createProject(media, mouse, [])
  p.cameras = [{ id: 'cam', start: 1, end: 4, x: 0.5, y: 0.5, zoom: 2, easing: 'easeInOut', transitionIn: 0.5, transitionOut: 0.5, origin: 'manual', enabled: true }]
  const loudest = sfx => { p.sfx = { enabled: true, typing: false, clicks: false, whoosh: true, volume: 1, ...sfx }; return Math.max(0, ...collectProjectSfxEvents(p).map(event => event.gain)) }
  const full = loudest({ whooshVolume: 1 })
  assert.ok(full > 0.5)
  // 旧工程没有这一项：按新的默认音量，明显更轻
  assert.ok(Math.abs(loudest({}) - full * 0.3) < 1e-9)
  assert.ok(Math.abs(loudest({ whooshVolume: 0.5 }) - full / 2) < 1e-9)
  assert.equal(loudest({ whooshVolume: 0 }), 0)
  assert.ok(!buildExportSfxWavBase64(p, 5))
  assert.throws(() => validateProject({ ...p, sfx: { ...p.sfx, whooshVolume: 2 } }), /自动音效/)
})

test('built-in wallpapers paint opaque, repeatable pictures whose brightness matches the stage shadow', async () => {
  const { WALLPAPERS, renderWallpaperPixels, wallpaperInfo } = await import(pathToFileURL(join(dir, 'wallpapers.mjs')))
  const { isLightStageBackdrop } = await import(pathToFileURL(join(dir, 'scene3d.mjs')))
  const seen = new Set()
  for (const item of WALLPAPERS) {
    const pixels = renderWallpaperPixels(item.id, 48, 30)
    let light = 0
    for (let i = 0; i < pixels.length; i += 4) { light += 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]; assert.equal(pixels[i + 3], 255) }
    light /= pixels.length / 4 * 255
    assert.ok(item.light ? light > 0.55 : light < 0.75, `${item.id} ${light}`)
    assert.deepEqual(renderWallpaperPixels(item.id, 48, 30), pixels)
    seen.add(Buffer.from(pixels).toString('base64'))
    assert.ok(translated(`editor.wallpaper.${item.id}`), item.id)
    assert.equal(isLightStageBackdrop({ backdrop: 'wallpaper', wallpaper: item.id }), item.light)
  }
  assert.equal(seen.size, WALLPAPERS.length)
  // 以后的版本删掉某张背景时，旧工程仍能打开
  assert.equal(wallpaperInfo('removed').id, WALLPAPERS[0].id)
  const p = createProject(media, mouse, [])
  p.scene3d = { ...applyScene3DPreset(undefined, 'left'), backdrop: 'wallpaper', wallpaper: 'tide' }
  assert.equal(validateProject(p).scene3d.wallpaper, 'tide')
  assert.equal(resolvePose3D(p.scene3d, { x: 0.5, y: 0.5, zoom: 1 }, { x: 0.5, y: 0.5 }).wallpaper, 'tide')
  assert.throws(() => validateProject({ ...p, scene3d: { ...p.scene3d, wallpaper: 7 } }), /舞台背景/)
})

test('small recorded pointers are enlarged with crisp edges and only swapped for the same picture', async () => {
  const { enlargePointer, samePointer } = await import(pathToFileURL(join(dir, 'pointerImage.mjs')))
  /** 抗锯齿的圆：n 是边长，里面 inner、边上 outer */
  const disc = (n, color, radius = 0.4) => {
    const data = new Uint8ClampedArray(n * n * 4)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const r = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2), cover = value => Math.max(0, Math.min(1, value * n - r + 0.5)), body = cover(radius - 0.06)
      color.forEach((value, c) => { data[(y * n + x) * 4 + c] = value * body })
      data[(y * n + x) * 4 + 3] = cover(radius) * 255
    }
    return { data, width: n, height: n }
  }
  const small = disc(32, [255, 255, 255]), large = enlargePointer(small)
  assert.deepEqual([large.width, large.height], [256, 256])
  const row = Array.from({ length: 256 }, (_, x) => large.data[(128 * 256 + x) * 4 + 3])
  // 外轮廓的过渡带：直接放大 8 倍会有 8 像素以上，这里收在 5 像素以内；位置不变
  const soft = row.slice(0, 128).filter(alpha => alpha > 12 && alpha < 243).length, firstSolid = row.findIndex(alpha => alpha > 127)
  assert.ok(soft <= 5, `soft ${soft}`)
  assert.ok(Math.abs(firstSolid - (128 - 0.4 * 256)) <= 3, `edge ${firstSolid}`)
  assert.deepEqual([...large.data.slice((128 * 256 + 128) * 4, (128 * 256 + 128) * 4 + 4)], [255, 255, 255, 255])
  // 彩色指针的颜色不变
  const blue = enlargePointer(disc(32, [40, 120, 240])), middle = (128 * 256 + 128) * 4
  for (const [c, value] of [40, 120, 240].entries()) assert.ok(Math.abs(blue.data[middle + c] - value) <= 2)
  assert.ok(samePointer(small, disc(128, [255, 255, 255])))
  assert.ok(!samePointer(small, disc(128, [255, 255, 255], 0.15)))
  assert.ok(!samePointer(small, disc(128, [220, 30, 30])))
  assert.ok(!samePointer(small, { ...disc(128, [255, 255, 255]), height: 64 }))
})

test('the built-in music library is complete, in key and encodes valid WAV files', async () => {
  const { MUSIC_TRACKS, MUSIC_CATEGORIES, parseChord, voiceChord, encodeStereoWav, wavePeaks, trackFileId, trackSeconds, PEAKS_PER_SECOND } = await import(pathToFileURL(join(dir, 'musicLibrary.mjs')))
  const { TRACK_SHAPES } = await import(pathToFileURL(join(dir, 'musicShapes.mjs')))
  for (const category of MUSIC_CATEGORIES) { assert.equal(MUSIC_TRACKS.filter(track => track.category === category).length, 3); assert.ok(translated(`media.category.${category}`)) }
  assert.equal(new Set(MUSIC_TRACKS.map(track => track.id)).size, MUSIC_TRACKS.length)
  for (const track of MUSIC_TRACKS) {
    assert.ok(translated(`media.track.${track.id}`), track.id)
    assert.match(TRACK_SHAPES[track.id] ?? '', /^[0-9a-z]{60,}$/, track.id)
    assert.match(trackFileId(track), /^[a-z0-9-]{1,64}$/)
    assert.equal(track.bars % track.chords.length, 0, `${track.id} 循环时和弦要接得上`)
    assert.ok(trackSeconds(track) > 35 && trackSeconds(track) < 60)
    // 旋律的音阶和每个和弦都合得来：至少有两个共同音
    const scale = (track.scale[1] === 'major' ? [0, 2, 4, 7, 9] : [0, 3, 5, 7, 10]).map(interval => (interval + track.scale[0]) % 12)
    if (track.lead) for (const name of track.chords) { const { root, intervals } = parseChord(name); assert.ok(intervals.filter(interval => scale.includes((root + interval) % 12)).length >= 2, `${track.id} ${name}`) }
  }
  assert.deepEqual(parseChord('Bbmaj7'), { root: 10, intervals: [0, 4, 7, 11] })
  assert.throws(() => parseChord('H7'))
  const first = voiceChord('C'), next = voiceChord('F', first)
  assert.deepEqual(first.map(note => note % 12).sort((a, b) => a - b), [0, 4, 7])
  assert.ok(next.every(note => Math.abs(note - first[1]) <= 9))

  const left = Float32Array.from({ length: 4000 }, (_, i) => i < 2000 ? 0 : 0.5), right = new Float32Array(4000).fill(-2)
  const wav = Buffer.from(encodeStereoWav({ left, right, sampleRate: 4000 }))
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF'); assert.equal(wav.subarray(8, 16).toString(), 'WAVEfmt ')
  assert.equal(wav.readUInt16LE(22), 2); assert.equal(wav.readUInt32LE(24), 4000); assert.equal(wav.readUInt32LE(40), 16000); assert.equal(wav.length, 16044)
  assert.equal(wav.readInt16LE(44 + 3000 * 4), 16383); assert.equal(wav.readInt16LE(46), -32767)
  const peaks = wavePeaks([left], 4000)
  assert.equal(peaks.length, PEAKS_PER_SECOND); assert.equal(peaks[5], 0); assert.equal(peaks[30], 0.5)
})

const { parseSubtitles, decodeSubtitle, formatSrt } = await import(pathToFileURL(join(dir, 'subtitles.mjs')))
const { wrapText } = await import(pathToFileURL(join(dir, 'layers.mjs')))
const { soundGain } = await import(pathToFileURL(join(dir, 'model.mjs')))

test('subtitle files: SRT, VTT, ASS and LRC are read, and an exported SRT reads back the same', () => {
  const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>你好</i>\r\n第二行\r\n\r\n2\r\n00:01:00,5 --> 00:01:02,000\r\nA &amp; B\r\n\r\n3\r\n00:00:09,000 --> 00:00:08,000\r\n时间反了\r\n'
  assert.deepEqual(parseSubtitles(srt), [{ start: 1, end: 2.5, text: '你好\n第二行' }, { start: 60.5, end: 62, text: 'A & B' }])
  assert.deepEqual(parseSubtitles('WEBVTT\n\nNOTE x\n\nintro\n00:01.000 --> 00:02.000 align:start\n<v Bob>Hi'), [{ start: 1, end: 2, text: 'Hi' }])
  assert.deepEqual(parseSubtitles('[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.50,0:00:03.00,Default,{\\an8}上,下\\N第二行'), [{ start: 1.5, end: 3, text: '上,下\n第二行' }])
  assert.deepEqual(parseSubtitles('[ti:x]\n[00:01.00]一\n[00:03.00]二\n[00:04.00]').map(cue => [cue.start, cue.end, cue.text]), [[1, 3, '一'], [3, 4, '二']])
  assert.deepEqual(parseSubtitles('随便一段文字'), [])
  const cues = parseSubtitles(srt)
  assert.deepEqual(parseSubtitles(formatSrt(cues)), cues)
  // 老的中文字幕多半是 GBK
  assert.equal(decodeSubtitle(Uint8Array.from([0xc4, 0xe3, 0xba, 0xc3])), '你好')
  assert.equal(decodeSubtitle(Uint8Array.from([0xff, 0xfe, 0x60, 0x4f])), '你')
})

test('long captions wrap to the given width without orphaned punctuation, and short ones stay as typed', () => {
  // 假设每个字宽 10
  const ctx = { measureText: text => ({ width: [...text].length * 10 }) }
  assert.deepEqual(wrapText(ctx, '短句\n第二行', 100), ['短句', '第二行'])
  assert.deepEqual(wrapText(ctx, '一二三四五，六七', 50), ['一二三四', '五，六七'])
  assert.deepEqual(wrapText(ctx, 'hello big world', 100), ['hello big', 'world'])
  assert.deepEqual(wrapText(ctx, 'abcdefghijkl', 50), ['abcde', 'fghij', 'kl'])
  for (const line of wrapText(ctx, '打开 Settings 面板，然后选择 https://example.com/very/long/path 这一项。', 120)) assert.ok([...line].length <= 12, line)
})

test('sound clips fade, stop at their length, and survive saving; broken ones are rejected', () => {
  const sound = { id: 's', path: 'C:/a.mp3', name: 'a.mp3', duration: 8, start: 1, offset: 2, length: 4, volume: 0.8, fadeIn: 1, fadeOut: 2 }
  assert.deepEqual([-0.1, 0, 0.5, 1, 3, 4].map(at => +soundGain(sound, at).toFixed(3)), [0, 0, 0.4, 0.8, 0.4, 0])
  const project = { ...createProject(media, mouse, []), sounds: [sound] }
  project.overlayTracks = [{ id: 't', name: '字幕', visible: true, locked: false, subtitle: true, clips: [{ id: 'c', start: 0, end: 1, x: 0.5, y: 0.9, text: '字', color: '#ffffff', fontSize: 42, origin: 'manual', enabled: true, maxWidth: 0.84 }] }]
  const saved = validateProject(JSON.parse(JSON.stringify(project)))
  assert.deepEqual(saved.sounds, [sound]); assert.equal(saved.overlayTracks[0].subtitle, true); assert.equal(saved.overlayTracks[0].clips[0].maxWidth, 0.84)
  assert.throws(() => validateProject({ ...project, sounds: [{ ...sound, volume: 9 }] }), /声音片段/)
  assert.throws(() => validateProject({ ...project, sounds: [sound, sound] }), /声音片段/)
})
