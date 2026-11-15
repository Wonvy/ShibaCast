import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join, extname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

// 界面里所有字号不得小于 12px。这里扫描样式源码，覆盖那些界面测试打不开的页面
//（比如按键显示设置、预设编辑器、屏幕上的按键浮层）。
const root = fileURLToPath(new URL('..', import.meta.url))

async function* sourceFiles(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* sourceFiles(path)
    else if (['.vue', '.css', '.scss', '.ts', '.html'].includes(extname(entry.name))) yield path
  }
}

test('no font size in the interface source is below 12px', async () => {
  const declaration = /(?:font-size\s*:\s*|fontSize\s*:\s*['"`]?|font\s*:\s*[^;{}]*?)(\d*\.?\d+)(px|rem|em)\b/g
  const small = []
  const files = []
  for await (const file of sourceFiles(join(root, 'src'))) files.push(file)
  for (const entry of await readdir(root)) if (entry.endsWith('.html')) files.push(join(root, entry))
  for (const file of files) {
    const text = await readFile(file, 'utf8')
    for (const match of text.matchAll(declaration)) {
      const value = Number(match[1]), unit = match[2]
      // em 相对父级字号：只拦明显缩小的
      const tooSmall = unit === 'px' ? value < 12 : unit === 'rem' ? value * 16 < 12 : value < 0.75
      if (tooSmall) small.push(`${relative(root, file)}:${text.slice(0, match.index).split('\n').length} ${match[0].trim().slice(-30)}`)
    }
  }
  assert.deepEqual(small, [])
})
