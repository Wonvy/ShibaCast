/** 符号键和方向键：录制时记的是英文键名，画面和界面上统一显示键盘上印的符号。 */
export const KEY_SYMBOLS: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
}

/** 把 “ControlLeft+C” 拆成一个个键。小键盘的加号本身就叫 “+”，所以 “ControlLeft++” 是 Ctrl 和 +。 */
export function splitShortcut(key: string): string[] {
  const text = key.trim(), plus = /(^|\+\s*)\+$/.test(text)
  const tokens = (plus ? text.replace(/(^|\s*\+\s*)\+$/, '') : text).split(/\s*\+\s*/).filter(Boolean)
  return plus ? [...tokens, '+'] : tokens
}
