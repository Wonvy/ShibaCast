// 构建安装包。配置了更新签名时，同时生成在线更新用的更新包和签名文件。
//
// 在线更新需要两样东西：
//   1. src-tauri/tauri.conf.json 里的 plugins.updater.pubkey（公钥，可以公开）
//   2. 环境变量 TAURI_SIGNING_PRIVATE_KEY（私钥，只放在 GitHub 的 Secrets 里）
// 两样都有才生成更新包；缺任何一样就只构建普通安装包，和以前一样。
// 用法: node scripts/build-installers.mjs [传给 tauri build 的其它参数]
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync } from 'node:fs'

const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const pubkey = String(config.plugins?.updater?.pubkey ?? '').trim()
const privateKey = String(process.env.TAURI_SIGNING_PRIVATE_KEY ?? '').trim()
const extra = process.argv.slice(2)
const override = 'src-tauri/tauri.updater.conf.json'

let args = ['run', 'tauri', '--', 'build', ...extra]
if (pubkey && privateKey) {
  writeFileSync(override, JSON.stringify({ bundle: { createUpdaterArtifacts: true } }))
  args = [...args, '--config', override]
  console.log('已配置更新签名：同时生成在线更新包')
} else {
  console.log(`没有生成在线更新包：${pubkey ? '缺少环境变量 TAURI_SIGNING_PRIVATE_KEY' : 'tauri.conf.json 里还没有填更新公钥'}`)
}
// Windows 上 npm 是 .cmd，需要经过 shell 才能运行；参数里没有空格和引号，直接拼接即可
const result = spawnSync(`npm ${args.join(' ')}`, { stdio: 'inherit', shell: true })
rmSync(override, { force: true })
process.exit(result.status ?? 1)
