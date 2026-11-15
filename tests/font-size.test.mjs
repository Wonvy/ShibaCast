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

test('update manifest lists each platform with its signature and download address', async () => {
  const { buildManifest } = await import('../scripts/make-update-manifest.mjs')
  assert.equal(buildManifest({ tag: 'v0.3.5', repo: 'Wonvy/ShibaCast', signatures: {} }), null)
  const manifest = buildManifest({ tag: 'v0.3.5', repo: 'Wonvy/ShibaCast', notes: '修复', date: '2026-01-01T00:00:00Z', signatures: {
    'ShibaCast.app.tar.gz.sig': 'MAC\n', 'ShibaCast_0.3.5_x64-setup.exe.sig': 'NSIS', 'ShibaCast_0.3.5_x64_zh-CN.msi.sig': 'MSI',
  } })
  assert.equal(manifest.version, '0.3.5'); assert.equal(manifest.notes, '修复')
  assert.deepEqual(manifest.platforms['darwin-aarch64'], { signature: 'MAC', url: 'https://github.com/Wonvy/ShibaCast/releases/download/v0.3.5/ShibaCast.app.tar.gz' })
  assert.equal(manifest.platforms['windows-x86_64'].url, 'https://github.com/Wonvy/ShibaCast/releases/download/v0.3.5/ShibaCast_0.3.5_x64-setup.exe')
  assert.equal(manifest.platforms['windows-x86_64-nsis'].signature, 'NSIS')
  assert.equal(manifest.platforms['windows-x86_64-msi'].signature, 'MSI')
})
