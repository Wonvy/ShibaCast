// 构建安装包。配置了更新签名时，同时生成在线更新用的更新包和签名文件（.sig）。
//
// 在线更新需要两样东西：
//   1. src-tauri/tauri.conf.json 里的 plugins.updater.pubkey（公钥，可以公开）
//   2. 环境变量 TAURI_SIGNING_PRIVATE_KEY，或本机 ~/.tauri/shibacast.key（私钥，绝不提交到仓库）
// 两样都有才生成签名更新包；缺任何一样就只构建普通安装包。
// 用法: node scripts/build-installers.mjs [传给 tauri build 的其它参数]
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const pubkey = String(config.plugins?.updater?.pubkey ?? '').trim()
const localKeyPath = path.join(os.homedir(), '.tauri', 'shibacast.key')
const localPassPath = path.join(os.homedir(), '.tauri', 'shibacast.pass')
let privateKey = String(process.env.TAURI_SIGNING_PRIVATE_KEY ?? '').trim()
let keyPassword = String(process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? '').trim()
if (!privateKey && existsSync(localKeyPath)) {
  privateKey = readFileSync(localKeyPath, 'utf8').trim()
  if (!keyPassword && existsSync(localPassPath)) {
    keyPassword = readFileSync(localPassPath, 'utf8').trim()
  }
}

const extra = process.argv.slice(2)
const override = 'src-tauri/tauri.updater.conf.json'
const env = { ...process.env }

let tauriArgs = ['node_modules/@tauri-apps/cli/tauri.js', 'build', ...extra]
if (pubkey && privateKey) {
  env.TAURI_SIGNING_PRIVATE_KEY = privateKey
  if (keyPassword) {
    env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = keyPassword
  } else {
    delete env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD
  }
  writeFileSync(override, JSON.stringify({ bundle: { createUpdaterArtifacts: true } }))
  tauriArgs = [...tauriArgs, '--config', override]
  console.log('已启用在线更新签名：同时生成安装包与 .sig 更新签名文件')
} else {
  console.log(`没有生成在线更新签名包：${pubkey ? '未找到 TAURI_SIGNING_PRIVATE_KEY 或 ~/.tauri/shibacast.key' : 'tauri.conf.json 尚未配置更新公钥'}`)
}

const result = spawnSync(process.execPath, tauriArgs, { stdio: 'inherit', env })
rmSync(override, { force: true })
process.exit(result.status ?? 1)
