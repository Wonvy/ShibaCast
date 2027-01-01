// 生成 src/shared/editor/musicShapes.ts：内置音乐的缩略波形，曲库里不用等曲子生成就能显示。
// 改了 musicLibrary.ts 的编曲或音色后运行一次：先启动 `npm run dev`，再运行 `node scripts/make-music-shapes.mjs`。
import { writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const COLUMNS = 90
const browser = await chromium.launch({ channel: 'msedge' })
try {
  // 几个页面同时各算一部分
  const pages = await Promise.all([0, 1, 2].map(async () => { const page = await browser.newPage(); await page.goto('http://127.0.0.1:16543/video-player.html'); return page }))
  const parts = await Promise.all(pages.map((page, index) => page.evaluate(async ({ index, total, columns }) => {
    const { MUSIC_TRACKS, renderTrack } = await import('/src/shared/editor/musicLibrary.ts'), shapes = {}
    for (const track of MUSIC_TRACKS.filter((_, i) => i % total === index)) {
      const { left, right } = await renderTrack(track), size = left.length / columns, levels = []
      for (let i = 0; i < columns; i++) {
        // 看整体起伏用平均响度，比只看最大值更有层次
        let sum = 0
        for (let k = Math.floor(i * size); k < Math.floor((i + 1) * size); k++) sum += left[k] ** 2 + right[k] ** 2
        levels.push(Math.sqrt(sum / size / 2))
      }
      const top = Math.max(...levels)
      shapes[track.id] = levels.map(level => Math.round((level / top) ** 1.4 * 35).toString(36)).join('')
    }
    return shapes
  }, { index, total: pages.length, columns: COLUMNS })))
  const shapes = Object.assign({}, ...parts)
  const body = Object.keys(shapes).sort().map(id => `  '${id}': '${shapes[id]}',`).join('\n')
  await writeFile(new URL('../src/shared/editor/musicShapes.ts', import.meta.url), `// 由 scripts/make-music-shapes.mjs 生成，不要手改。每个字符是一格响度（36 进制，0 ~ z）。\nexport const TRACK_SHAPES: Record<string, string> = {\n${body}\n}\n`)
  console.log(`${Object.keys(shapes).length} 首`)
} finally { await browser.close() }
