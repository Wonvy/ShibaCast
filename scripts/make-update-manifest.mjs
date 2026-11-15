// 生成在线更新用的清单 latest.json。
//
// 软件检查更新时会读取发布页上的 latest.json：里面写着最新版本号、更新说明，以及各系统更新包的下载地址和签名。
// 构建流程在安装包都上传之后运行这个脚本：
//   node scripts/make-update-manifest.mjs <放签名文件的目录> <标签，如 v0.3.5> <仓库，如 Wonvy/ShibaCast> [更新说明文件]
// 目录里是随安装包一起生成的 .sig 签名文件。一个签名文件都没有时（还没配置签名密钥）不生成清单。
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * @param {{ tag: string, repo: string, notes?: string, date?: string, signatures: Record<string, string> }} input
 *   signatures 的键是签名文件名（例如 ShibaCast_0.3.5_x64-setup.exe.sig），值是文件内容。
 * @returns {object | null} 清单内容；没有任何可用的更新包时返回 null。
 */
export function buildManifest({ tag, repo, notes = '', date = new Date().toISOString(), signatures }) {
  const url = name => `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(name)}`
  const entry = suffix => {
    const sig = Object.keys(signatures).find(name => name.endsWith(`${suffix}.sig`))
    return sig ? { signature: signatures[sig].trim(), url: url(sig.slice(0, -'.sig'.length)) } : null
  }
  const mac = entry('.app.tar.gz'), nsis = entry('-setup.exe'), msi = entry('.msi')
  const platforms = {}
  if (mac) platforms['darwin-aarch64'] = mac
  // Windows：安装程序版（NSIS）和 MSI 版各自更新成同一种安装包；没有区分时用安装程序版
  if (nsis) { platforms['windows-x86_64'] = nsis; platforms['windows-x86_64-nsis'] = nsis }
  if (msi) { platforms['windows-x86_64-msi'] = msi; platforms['windows-x86_64'] ??= msi }
  if (!Object.keys(platforms).length) return null
  return { version: tag.replace(/^v/, ''), notes, pub_date: date, platforms }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [dir, tag, repo, notesFile] = process.argv.slice(2)
  if (!dir || !tag || !repo) { console.error('用法: make-update-manifest.mjs <签名目录> <标签> <仓库> [更新说明文件]'); process.exit(2) }
  const signatures = {}
  for (const name of await readdir(dir)) if (name.endsWith('.sig')) signatures[name] = await readFile(join(dir, name), 'utf8')
  const notes = notesFile ? await readFile(notesFile, 'utf8').catch(() => '') : ''
  const manifest = buildManifest({ tag, repo, notes, signatures })
  if (!manifest) { console.log('没有找到签名文件：还没有配置更新签名密钥，不生成 latest.json'); process.exit(0) }
  await writeFile(join(dir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n')
  console.log(`已生成 ${join(dir, 'latest.json')}：${Object.keys(manifest.platforms).join(', ')}`)
}
