// 界面多语言。
//
// - 内置简体中文和英文；用户可以导入自己翻译的 XML 语言文件。
// - 模板和脚本里统一用 t('键名', { 参数 }) 取文字；切换语言后界面自动刷新。
// - XML 格式与 Android 的 strings.xml 相同（<resources><string name="键名">文字</string></resources>），
//   常见的翻译工具都能直接打开。
import { computed, ref } from 'vue'
import zhCN from './zh-CN'
import en from './en'

export type Messages = Record<string, string>
export interface LanguageInfo { code: string; name: string; builtIn: boolean }
interface StoredLanguage { name: string; messages: Messages }

const LOCALE_KEY = 'shibacast_locale'
const CUSTOM_KEY = 'shibacast_custom_languages'
const BUILT_IN: Record<string, StoredLanguage> = {
  'zh-CN': { name: '简体中文', messages: zhCN },
  en: { name: 'English', messages: en },
}

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function loadCustom(): Record<string, StoredLanguage> {
  try {
    const parsed = JSON.parse(readStorage(CUSTOM_KEY) || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch { return {} }
}

const custom = ref<Record<string, StoredLanguage>>(loadCustom())
const has = (code: string | null): code is string => !!code && (code in BUILT_IN || code in custom.value)
function initialLocale(): string {
  const saved = readStorage(LOCALE_KEY)
  if (has(saved)) return saved
  const system = typeof navigator === 'undefined' ? 'zh-CN' : navigator.language || 'zh-CN'
  return /^zh/i.test(system) ? 'zh-CN' : 'en'
}

/** 当前界面语言的代码，例如 zh-CN、en。 */
export const locale = ref(initialLocale())

/** 可选的全部语言：内置的在前，用户导入的在后。 */
export const languages = computed<LanguageInfo[]>(() => [
  ...Object.entries(BUILT_IN).map(([code, language]) => ({ code, name: language.name, builtIn: true })),
  ...Object.entries(custom.value).map(([code, language]) => ({ code, name: language.name, builtIn: false })),
])

function messagesFor(code: string): Messages {
  return (BUILT_IN[code] || custom.value[code])?.messages || {}
}

/** 取一条界面文字。当前语言没有这一条时依次退回英文、中文，最后退回键名本身。 */
export function t(key: string, params?: Record<string, string | number>): string {
  const text = messagesFor(locale.value)[key] ?? (locale.value === 'zh-CN' ? undefined : en[key as keyof typeof en]) ?? (zhCN as Messages)[key] ?? key
  return params ? text.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match)) : text
}

export function setLocale(code: string): void {
  if (!has(code)) return
  locale.value = code
  try { localStorage.setItem(LOCALE_KEY, code) } catch { /* 无法保存时只在本次运行生效 */ }
  if (typeof document !== 'undefined') document.documentElement.lang = code
}

function persistCustom(): void {
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom.value)) } catch { /* 同上 */ }
}

const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** 把一种语言导出成 XML。键以中文为准；该语言缺少的条目用英文填上，方便对照翻译。 */
export function exportLanguageXml(code: string): string {
  const source = messagesFor(code)
  const name = (BUILT_IN[code] || custom.value[code])?.name || code
  const lines = Object.keys(zhCN).map(key => {
    const value = source[key] ?? (en as Messages)[key] ?? (zhCN as Messages)[key]
    return `  <string name="${escapeXml(key)}">${escapeXml(value)}</string>`
  })
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!--',
    '  ShibaCast language file / ShibaCast 语言文件',
    '  1. Change "code" (e.g. fr, ja, de, pt-BR) and "name" (shown in the language list) on the <resources> line.',
    '  2. Translate the text inside each <string>. Do not change the name="..." keys.',
    '  3. Keep placeholders such as {count} or {error} exactly as they are.',
    '  4. Import the file in ShibaCast: Settings > General > Language > Import language file.',
    '-->',
    `<resources app="ShibaCast" code="${escapeXml(code)}" name="${escapeXml(name)}">`,
    ...lines,
    '</resources>',
    '',
  ].join('\n')
}

export interface ImportResult { language: LanguageInfo; translated: number; total: number }

/** 导入用户翻译的 XML 语言文件。格式不对时抛出带说明的错误。 */
export function importLanguageXml(xml: string): ImportResult {
  if (xml.length > 2_000_000) throw new Error(t('i18n.importTooLarge'))
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  if (doc.querySelector('parsererror') || !root || root.nodeName !== 'resources') throw new Error(t('i18n.importInvalidXml'))
  const code = (root.getAttribute('code') || '').trim()
  const name = (root.getAttribute('name') || '').trim() || code
  if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(code)) throw new Error(t('i18n.importMissingCode'))
  if (code in BUILT_IN) throw new Error(t('i18n.importBuiltInCode', { code }))
  const known = zhCN as Messages
  const messages: Messages = {}
  for (const node of Array.from(root.getElementsByTagName('string'))) {
    const key = node.getAttribute('name') || ''
    const value = node.textContent ?? ''
    if (key in known && value.trim()) messages[key] = value
  }
  const translated = Object.keys(messages).length
  if (!translated) throw new Error(t('i18n.importEmpty'))
  custom.value = { ...custom.value, [code]: { name, messages } }
  persistCustom()
  return { language: { code, name, builtIn: false }, translated, total: Object.keys(known).length }
}

export function removeLanguage(code: string): void {
  if (!(code in custom.value)) return
  const next = { ...custom.value }
  delete next[code]
  custom.value = next
  persistCustom()
  if (locale.value === code) setLocale('zh-CN')
}

// 各个窗口（主窗口、编辑器、悬浮窗）共用同一份设置：其它窗口改了语言，这里跟着变。
if (typeof window !== 'undefined') {
  document.documentElement.lang = locale.value
  window.addEventListener('storage', event => {
    if (event.key === CUSTOM_KEY) custom.value = loadCustom()
    if (event.key === LOCALE_KEY && has(event.newValue)) { locale.value = event.newValue; document.documentElement.lang = event.newValue }
  })
}
