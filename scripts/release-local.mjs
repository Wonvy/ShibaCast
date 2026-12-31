// 本机一键编译并打包新版本发布产物（安装包 + .sig 签名 + latest.json 在线更新清单 + SHA256SUMS.txt）。
//
// 用法:
//   npm run release:local
//   node scripts/release-local.mjs [--bundles nsis,msi] [--skip-build]
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { buildManifest } from './make-update-manifest.mjs'

const REPO = process.env.SHIBACAST_REPO || 'Wonvy/ShibaCast'
const rawArgs = process.argv.slice(2)
const skipBuild = rawArgs.includes('--skip-build')
const buildArgs = rawArgs.filter(arg => arg !== '--skip-build')

const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const version = String(config.version).trim()
const tag = `v${version}`
const outDir = path.resolve('release', tag)

console.log(`=== ShibaCast 本机发布构建 ${tag} ===`)

if (!skipBuild) {
  const build = spawnSync(process.execPath, ['scripts/build-installers.mjs', ...buildArgs], {
    stdio: 'inherit',
  })
  if (build.status !== 0) {
    process.exit(build.status ?? 1)
  }
}

rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

const bundleRoot = path.resolve('src-tauri', 'target', 'release', 'bundle')
const subdirs = ['nsis', 'msi', 'dmg', 'macos']
const allowedExts = ['.exe', '.msi', '.dmg', '.gz', '.sig']
const collected = []
const signatures = {}

for (const sub of subdirs) {
  const dir = path.join(bundleRoot, sub)
  if (!existsSync(dir)) continue
  for (const name of readdirSync(dir)) {
    const lower = name.toLowerCase()
    if (!allowedExts.some(ext => lower.endsWith(ext))) continue
    // 只收集当前版本的产物，避免旧版本残留混入本次发布目录
    if (!name.includes(version) && !lower.endsWith('.app.tar.gz') && !lower.endsWith('.app.tar.gz.sig')) continue
    const full = path.join(dir, name)
    if (!statSync(full).isFile()) continue
    const dest = path.join(outDir, name)
    copyFileSync(full, dest)
    collected.push(name)
    if (name.endsWith('.sig')) {
      signatures[name] = readFileSync(full, 'utf8')
    }
  }
}

if (!collected.length) {
  console.error(`未在 ${bundleRoot} 中找到 ${tag} 的安装包产物`)
  process.exit(1)
}

const notes = process.env.SHIBACAST_RELEASE_NOTES || `ShibaCast ${tag}`
const manifest = buildManifest({
  tag,
  repo: REPO,
  notes,
  date: new Date().toISOString(),
  signatures,
})

if (manifest) {
  const manifestPath = path.join(outDir, 'latest.json')
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  collected.push('latest.json')
  console.log(`已生成在线更新清单: ${manifestPath} (${Object.keys(manifest.platforms).join(', ')})`)
} else {
  console.warn('警告: 未检测到 .sig 签名文件，未能生成 latest.json')
}

const checksumLines = []
for (const name of collected.filter(n => !n.endsWith('.sig')).sort()) {
  const filePath = path.join(outDir, name)
  const bytes = readFileSync(filePath)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const sizeMb = (bytes.length / (1024 * 1024)).toFixed(2)
  checksumLines.push(`${sha256}  ${name}`)
  console.log(`  - ${name} (${sizeMb} MB, sha256:${sha256.slice(0, 12)}…)`)
}
writeFileSync(path.join(outDir, 'SHA256SUMS.txt'), checksumLines.join('\n') + '\n', 'utf8')

console.log(`=== 发布产物已就绪: ${outDir} ===`)
