// 亮色 / 暗色主题。设置保存在 localStorage，'system' 表示跟随系统。
import { ref } from 'vue'

export type ThemeMode = 'system' | 'light' | 'dark'
const THEME_KEY = 'shibacast_theme'

function savedMode(): ThemeMode {
  try {
    const value = localStorage.getItem(THEME_KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch { return 'system' }
}

export const themeMode = ref<ThemeMode>(savedMode())
const systemDark = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-color-scheme: dark)')

function apply(): void {
  const dark = themeMode.value === 'dark' || (themeMode.value === 'system' && (systemDark?.matches ?? true))
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

export function setThemeMode(mode: ThemeMode): void {
  themeMode.value = mode
  try { localStorage.setItem(THEME_KEY, mode) } catch { /* 无法保存时只在本次运行生效 */ }
  apply()
}

/** 在窗口启动时调用一次：应用主题，并跟随系统外观和其它窗口里的修改。 */
export function initTheme(): void {
  apply()
  systemDark?.addEventListener('change', apply)
  window.addEventListener('storage', event => {
    if (event.key === THEME_KEY) { themeMode.value = savedMode(); apply() }
  })
}
