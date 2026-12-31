// 录制用的全局快捷键：保存用户的设置、交给后端注册，并把“按快捷键开始录制”转给录制页。
// 停止和暂停由后端直接处理（见 src-tauri/src/commands/hotkeys.rs）。
import { reactive, ref } from 'vue'
import { setRecordingHotkeys } from './ipc'
import { isMac } from './platform'

export type HotkeyAction = 'toggle' | 'pause'
/** 'taken'：被其他程序占用；'invalid'：系统不支持这个组合。 */
export type HotkeyError = 'taken' | 'invalid' | null

export const HOTKEYS_KEY = 'recording_hotkeys'
export const DEFAULT_HOTKEYS: Readonly<Record<HotkeyAction, string>> = { toggle: 'Ctrl+Alt+F9', pause: 'Ctrl+Alt+F10' }

/** 本机保存的快捷键；null 表示用户主动清空、不使用。 */
export function storedHotkeys(): Record<HotkeyAction, string | null> {
  let stored: Partial<Record<HotkeyAction, unknown>> = {}
  try { stored = JSON.parse(localStorage.getItem(HOTKEYS_KEY) || '{}') ?? {} } catch { /* 内容损坏时用默认值 */ }
  const read = (action: HotkeyAction) => {
    const value = stored[action]
    return value === null ? null : typeof value === 'string' && value ? value : DEFAULT_HOTKEYS[action]
  }
  return { toggle: read('toggle'), pause: read('pause') }
}

export const hotkeys = reactive(storedHotkeys())
export const hotkeyErrors = reactive<Record<HotkeyAction, HotkeyError>>({ toggle: null, pause: null })

let queue: Promise<unknown> = Promise.resolve()
const send = (toggle: string | null, pause: string | null) => {
  const next = queue.then(() => setRecordingHotkeys(toggle, pause))
  queue = next.catch(() => {})
  return next
}

/** 把当前设置交给系统。注册不成功的原因写进 hotkeyErrors。 */
export async function applyHotkeys(): Promise<void> {
  const result = await send(hotkeys.toggle, hotkeys.pause)
  hotkeyErrors.toggle = result?.toggle ?? null
  hotkeyErrors.pause = result?.pause ?? null
}

/** 设置新快捷键时先停用现有的，否则按下的瞬间就会真的开始录制。 */
export const suspendHotkeys = () => send(null, null)

export async function setHotkey(action: HotkeyAction, value: string | null): Promise<void> {
  hotkeys[action] = value
  localStorage.setItem(HOTKEYS_KEY, JSON.stringify(hotkeys))
  await applyHotkeys()
}

export async function resetHotkeys(): Promise<void> {
  Object.assign(hotkeys, DEFAULT_HOTKEYS)
  localStorage.removeItem(HOTKEYS_KEY)
  await applyHotkeys()
}

const KEY_CODE = /^(Key[A-Z]|Digit\d|F([1-9]|1\d|2[0-4])|Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown|Insert|Delete|Space|Pause|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash)$/

type PressedKey = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>
/** 把一次按键换成快捷键写法。只按着修饰键时返回 null；单个普通键会影响打字，返回 'needs-modifier'。 */
export function hotkeyFromEvent(event: PressedKey): string | 'needs-modifier' | null {
  if (!KEY_CODE.test(event.code)) return null
  if (!event.ctrlKey && !event.altKey && !event.metaKey && !/^F\d/.test(event.code)) return 'needs-modifier'
  return [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Super', event.code].filter(Boolean).join('+')
}

const NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
}
/** 界面上显示的写法，例如 Ctrl+Alt+F9。 */
export function formatHotkey(value: string | null, mac = isMac): string {
  if (!value) return ''
  const modifiers: Record<string, string> = mac ? { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Super: '⌘' } : { Super: 'Win' }
  return value.split('+').map(part => modifiers[part] ?? NAMES[part] ?? part.replace(/^(Key|Digit)/, '')).join(mac ? '' : '+')
}

/** 能用的快捷键才显示在按钮旁边；没设置或被占用时返回空字符串。 */
export const activeHotkeyLabel = (action: HotkeyAction) => hotkeyErrors[action] ? '' : formatHotkey(hotkeys[action])

/** 按了快捷键、还没开始录制。录制页不一定正开着，先记下来，等它就绪后取走（取走即清除）。 */
export const hotkeyStartPending = ref(false)
