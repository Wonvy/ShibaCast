// 本机发布包与在线更新端到端实测脚本：
// 1. 校验 release/v<version>/ 下的安装包、.sig 签名文件、latest.json 与 SHA256SUMS.txt 完整性；
// 2. 使用 tauri.conf.json 中的 plugins.updater.pubkey 对所有安装包的 Minisign (BLAKE2b-512 + Ed25519) 载荷签名与全局可信注释签名做真实密码学验签，并验证篡改拦截；
// 3. 启动真实编译出的 release 版可执行程序（--smoke-test=<path>），校验内置 FFmpeg / ffprobe、预设库、WebView 多窗口初始化，以及更新器对非加密 HTTP 源的强制拦截保护；
// 4. 使用默认生产配置实测真实 HTTPS 在线更新检查链路。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tauriConf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const version = String(tauriConf.version).trim()
const pubkeyB64 = String(tauriConf.plugins?.updater?.pubkey ?? '').trim()
assert.ok(pubkeyB64.length > 30, 'tauri.conf.json 必须配置非空的 plugins.updater.pubkey')

const tag = `v${version}`
const releaseDir = path.resolve('release', tag)
assert.ok(existsSync(releaseDir), `发布目录不存在: ${releaseDir}`)

const manifestPath = path.join(releaseDir, 'latest.json')
const sumsPath = path.join(releaseDir, 'SHA256SUMS.txt')
assert.ok(existsSync(manifestPath), '缺少 latest.json 在线更新清单')
assert.ok(existsSync(sumsPath), '缺少 SHA256SUMS.txt 校验文件')

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
assert.equal(manifest.version, version, 'latest.json 版本号必须与 tauri.conf.json 一致')
assert.ok(manifest.platforms && Object.keys(manifest.platforms).length > 0, 'latest.json 缺少平台条目')

// 1. 校验 SHA256SUMS.txt 中记录的所有文件大小与哈希完全一致
const sumLines = readFileSync(sumsPath, 'utf8').trim().split(/\r?\n/).filter(Boolean)
assert.ok(sumLines.length >= 2, 'SHA256SUMS.txt 条目过少')
for (const line of sumLines) {
  const [expectedHash, fileName] = line.trim().split(/\s+/)
  const fullPath = path.join(releaseDir, fileName)
  assert.ok(existsSync(fullPath), `SHA256SUMS.txt 引用的文件不存在: ${fileName}`)
  assert.ok(statSync(fullPath).size > 0, `发布产物为空文件: ${fileName}`)
  const actualHash = createHash('sha256').update(readFileSync(fullPath)).digest('hex')
  assert.equal(actualHash, expectedHash, `${fileName} 的 SHA-256 校验不一致`)
}
console.log(`[1/4] 发布产物与 SHA-256 清单完整性校验通过 (${releaseDir})`)

// 2. Minisign (Ed25519 + BLAKE2b-512) 真实密码学验签 + 1 字节篡改拒绝校验
const pubLines = Buffer.from(pubkeyB64, 'base64').toString('utf8').trim().split(/\r?\n/)
assert.ok(pubLines.length >= 2, 'pubkey 格式无效')
const pubRaw = Buffer.from(pubLines[1], 'base64')
assert.equal(pubRaw.subarray(0, 2).toString('utf8'), 'Ed', '公钥算法标识必须为 Ed25519 (Ed)')
const pubKeyId = pubRaw.subarray(2, 10)
const rawEdPub = pubRaw.subarray(10, 42)
const ed25519SpkiPrefix = Buffer.from('302a300506032b6570032100', 'hex')
const publicKeyObj = createPublicKey({
  key: Buffer.concat([ed25519SpkiPrefix, rawEdPub]),
  format: 'der',
  type: 'spki',
})

if (process.platform === 'win32') {
  for (const key of ['windows-x86_64', 'windows-x86_64-nsis', 'windows-x86_64-msi']) {
    assert.ok(manifest.platforms[key], `latest.json 缺少 ${key} 平台条目`)
  }
}

for (const [platformKey, item] of Object.entries(manifest.platforms)) {
  assert.ok(item && item.signature && item.url, `${platformKey} 缺少签名或下载地址`)
  const fileName = decodeURIComponent(item.url.split('/').pop())
  const installerPath = path.join(releaseDir, fileName)
  assert.ok(existsSync(installerPath), `latest.json 指向的安装包不存在: ${fileName}`)
  const fileBytes = readFileSync(installerPath)

  const sigLines = Buffer.from(item.signature, 'base64').toString('utf8').trim().split(/\r?\n/)
  assert.equal(sigLines.length, 4, `${platformKey} 的 minisign 签名行数异常`)
  const sigRaw = Buffer.from(sigLines[1], 'base64')
  const sigAlg = sigRaw.subarray(0, 2).toString('utf8')
  const sigKeyId = sigRaw.subarray(2, 10)
  const payloadSig = sigRaw.subarray(10, 74)
  const globalSig = Buffer.from(sigLines[3], 'base64')

  assert.ok(sigKeyId.equals(pubKeyId), `${platformKey} 签名 Key ID 与 tauri.conf.json 公钥不匹配`)
  const payload = sigAlg === 'ED' ? createHash('blake2b512').update(fileBytes).digest() : fileBytes
  assert.equal(verify(null, payload, publicKeyObj, payloadSig), true, `${platformKey} (${fileName}) 安装包签名验证失败`)

  const trustedComment = Buffer.from(sigLines[2].replace(/^trusted comment:\s*/, ''), 'utf8')
  assert.equal(
    verify(null, Buffer.concat([payloadSig, trustedComment]), publicKeyObj, globalSig),
    true,
    `${platformKey} 可信注释全局签名验证失败`,
  )

  const tampered = Buffer.from(payload)
  tampered[0] ^= 0xff
  assert.equal(verify(null, tampered, publicKeyObj, payloadSig), false, `${platformKey} 未能拦截篡改数据`)
}
console.log(`[2/4] Minisign (Ed25519 + BLAKE2b-512) 密码学签名与防篡改校验全部通过 (${Object.keys(manifest.platforms).join(', ')})`)

// 3 & 4. 原生 Release 程序启动自检 + HTTPS 安全策略与真实线上更新源联通性实测
const exeName = process.platform === 'win32' ? 'shibacast.exe' : 'shibacast'
const exePath = path.resolve('src-tauri', 'target', 'release', exeName)
assert.ok(existsSync(exePath), `找不到编译后的 release 程序: ${exePath}`)

const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'shibacast-release-smoke-'))
try {
  const runBinarySmoke = (label, extraEnv = {}) => {
    const reportFile = path.join(tmpDir, `${label}.json`)
    const env = { ...process.env, ...extraEnv }
    if (extraEnv.SHIBACAST_UPDATE_ENDPOINT === undefined) {
      delete env.SHIBACAST_UPDATE_ENDPOINT
    }
    const proc = spawnSync(exePath, [`--smoke-test=${reportFile}`], {
      env,
      timeout: 35000,
      encoding: 'utf8',
    })
    assert.equal(proc.status, 0, `原生程序自检 (${label}) 退出码异常: ${proc.status}\n${proc.stderr || ''}`)
    assert.ok(existsSync(reportFile), `原生程序自检未生成报告文件: ${reportFile}`)
    return JSON.parse(readFileSync(reportFile, 'utf8'))
  }

  // 实测 3：验证原生程序版本、内置 FFmpeg、预设库、多窗口初始化，并确认正式版强制拒绝非安全 HTTP 更新源
  const httpGateReport = runBinarySmoke('http-security-gate', {
    SHIBACAST_UPDATE_ENDPOINT: 'http://127.0.0.1:9/latest.json',
  })
  assert.equal(httpGateReport.version, version)
  assert.equal(httpGateReport.releaseBuild, true)
  assert.equal(httpGateReport.updateSupported, true)
  assert.equal(httpGateReport.setup?.ready, true, 'release 程序未能识别内置 FFmpeg / 录屏环境')
  assert.ok(httpGateReport.presetsCount >= 11, `内置快捷键预设数量异常: ${httpGateReport.presetsCount}`)
  for (const win of ['main', 'overlay', 'region-selector', 'screencast-keys', 'video-player']) {
    assert.ok(httpGateReport.windows.includes(win), `缺少核心窗口: ${win}`)
  }
  assert.equal(httpGateReport.updateCheck?.ok, false)
  assert.match(String(httpGateReport.updateCheck?.error), /https/i, '正式版更新器必须拒绝非 HTTPS 更新源')
  console.log(`[3/4] 原生 Release 程序运行环境与 HTTPS 安全更新策略校验通过 (v${httpGateReport.version}, FFmpeg 就绪, ${httpGateReport.presetsCount} 套预设, 5 大窗口初始化正常)`)

  // 实测 4：使用默认生产更新源检查线上 GitHub Releases（无崩溃、若线上暂未发布 0.4.4+ 则返回 null 或平稳提示）
  const prodReport = runBinarySmoke('prod-https-check')
  if (prodReport.updateCheck?.ok) {
    console.log(`[4/4] 生产环境 GitHub HTTPS 在线更新接口联通通过 (当前线上比对结果: ${JSON.stringify(prodReport.updateCheck.update)})`)
  } else {
    // 离线或受限网络环境下不得崩溃，且不得出现公钥/签名配置错误
    const errText = String(prodReport.updateCheck?.error ?? '')
    assert.doesNotMatch(errText, /pubkey|public key|signature|minisign/i, `更新器公钥配置异常: ${errText}`)
    console.log(`[4/4] 生产环境 HTTPS 更新链路异常兜底校验通过 (${errText})`)
  }
} finally {
  rmSync(tmpDir, { recursive: true, force: true })
}
