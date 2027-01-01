// 字幕文件的读取和导出：SRT、WebVTT、ASS / SSA、LRC 歌词。只处理文字和时间，不含界面。

export interface Cue { start: number; end: number; text: string }
export const SUBTITLE_EXTENSIONS = ['srt', 'vtt', 'ass', 'ssa', 'lrc']
/** 一次最多导入这么多条 */
export const MAX_CUES = 20000

/** 字幕文件常见的编码不止 UTF-8：老的中文字幕多半是 GBK，有的是 UTF-16。 */
export function decodeSubtitle(bytes: Uint8Array): string {
  const decode = (encoding: string, fatal = false) => new TextDecoder(encoding, { fatal }).decode(bytes)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decode('utf-16le')
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode('utf-16be')
  try { return decode('utf-8', true) } catch { return decode('gb18030') }
}

const TIME = String.raw`(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,:](\d{1,3}))?`
const seconds = (h: string | undefined, m: string, s: string, fraction = '') =>
  Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + (fraction ? Number(fraction) / 10 ** fraction.length : 0)
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', lrm: '', rlm: '' }
/** 去掉样式标记，只留文字 */
const plain = (text: string) => text
  .replace(/\{[^}]*\}/g, '')
  .replace(/<\/?[a-zA-Z0-9:][^>]*>/g, '')
  .replace(/&(amp|lt|gt|nbsp|quot|lrm|rlm);/g, (_, name: string) => ENTITIES[name])
  .split('\n').map(line => line.trim()).filter(Boolean).join('\n')

function parseBlocks(lines: string[]): Cue[] {
  const arrow = new RegExp(String.raw`^\s*${TIME}\s*-->\s*${TIME}`), cues: Cue[] = []
  for (let i = 0; i < lines.length; i++) {
    const match = arrow.exec(lines[i])
    if (!match) continue
    const text: string[] = []
    let next = i + 1
    for (; next < lines.length && lines[next].trim(); next++) {
      if (!arrow.test(lines[next])) { text.push(lines[next]); continue }
      // 两条之间没有空行：上一行是下一条的序号，不是字幕
      if (/^\s*\d+\s*$/.test(text[text.length - 1] ?? '')) text.pop()
      break
    }
    cues.push({ start: seconds(match[1], match[2], match[3], match[4]), end: seconds(match[5], match[6], match[7], match[8]), text: plain(text.join('\n')) })
    i = next - 1
  }
  return cues
}

function parseAss(lines: string[]): Cue[] {
  const time = new RegExp(`^\\s*${TIME}\\s*$`), cues: Cue[] = []
  // 事件区的列顺序由 Format 行决定；文字总在最后一列，里面可以有逗号
  let columns = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'], events = false
  for (const line of lines) {
    if (/^\s*\[/.test(line)) { events = /^\s*\[events\]/i.test(line); continue }
    if (events && /^\s*format\s*:/i.test(line)) { columns = line.slice(line.indexOf(':') + 1).split(',').map(name => name.trim().toLowerCase()); continue }
    if (!/^\s*dialogue\s*:/i.test(line)) continue
    const parts = line.slice(line.indexOf(':') + 1).split(','), last = columns.length - 1
    const start = time.exec(parts[columns.indexOf('start')] ?? ''), end = time.exec(parts[columns.indexOf('end')] ?? '')
    if (!start || !end) continue
    // {\p1} 之后是画图形的指令，不是文字
    const raw = parts.slice(last).join(',')
    if (/\{[^}]*\\p[1-9]/.test(raw)) continue
    cues.push({ start: seconds(start[1], start[2], start[3], start[4]), end: seconds(end[1], end[2], end[3], end[4]), text: plain(raw.replace(/\\N/gi, '\n').replace(/\\h/g, ' ')) })
  }
  return cues
}

function parseLrc(lines: string[]): Cue[] {
  const tag = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g, found: { start: number; text: string }[] = []
  for (const line of lines) {
    const times = [...line.matchAll(tag)], text = plain(line.replace(tag, '').replace(/<\d{1,3}:\d{1,2}(?:\.\d{1,3})?>/g, ''))
    for (const match of times) found.push({ start: seconds(undefined, match[1], match[2], match[3]), text })
  }
  found.sort((a, b) => a.start - b.start)
  // 歌词只有开始时间：显示到下一句为止，最长 6 秒；空行只用来结束上一句
  return found.map(({ start, text }, index) => ({ start, text, end: Math.min(start + 6, found.slice(index + 1).find(next => next.start > start)?.start ?? start + 4) }))
}

/** 读出字幕文件里的每一条（按时间排好）。空的、时间不对的会跳过；一条都没有时返回空数组。 */
export function parseSubtitles(content: string): Cue[] {
  const lines = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  const cues = lines.some(line => line.includes('-->')) ? parseBlocks(lines)
    : lines.some(line => /^\s*dialogue\s*:/i.test(line)) ? parseAss(lines) : parseLrc(lines)
  return cues.filter(cue => cue.text && Number.isFinite(cue.start) && cue.end > cue.start).sort((a, b) => a.start - b.start).slice(0, MAX_CUES)
}

const stamp = (time: number, separator: string) => {
  const total = Math.max(0, Math.round(time * 1000)), pad = (value: number, size = 2) => String(value).padStart(size, '0')
  return `${pad(Math.floor(total / 3600000))}:${pad(Math.floor(total / 60000) % 60)}:${pad(Math.floor(total / 1000) % 60)}${separator}${pad(total % 1000, 3)}`
}
export function formatSrt(cues: Cue[]): string {
  // 空行在 SRT 里表示一条结束，文字里不能有
  return cues.map((cue, index) => `${index + 1}\n${stamp(cue.start, ',')} --> ${stamp(cue.end, ',')}\n${cue.text.split('\n').filter(line => line.trim()).join('\n')}\n`).join('\n')
}
