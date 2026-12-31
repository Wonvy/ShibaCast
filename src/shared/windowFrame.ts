import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window'

export function hasNativeWindow(): boolean {
  if (typeof window === 'undefined') return false
  const w = window as unknown as {
    __SHIBACAST_BROWSER_MOCK__?: boolean
    __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } }
  }
  if (w.__SHIBACAST_BROWSER_MOCK__) return false
  return Boolean(w.__TAURI_INTERNALS__?.metadata?.currentWindow?.label)
}

const INTERACTIVE_SELECTOR =
  'button, input, select, textarea, a, label, [role="button"], [role="tab"], [role="menuitem"], [data-no-drag]'

export function startWindowDrag(event: MouseEvent): void {
  if (event.button !== 0 || event.detail > 1 || !hasNativeWindow()) return
  const target = event.target as HTMLElement | null
  if (target?.closest(INTERACTIVE_SELECTOR)) return
  try {
    void getCurrentWindow().startDragging().catch(() => {})
  } catch {
    // 非桌面环境静默忽略
  }
}

export function handleTitlebarDblClick(event: MouseEvent, allowMaximize = true): void {
  if (!allowMaximize || !hasNativeWindow()) return
  const target = event.target as HTMLElement | null
  if (target?.closest(INTERACTIVE_SELECTOR)) return
  void toggleWindowMaximize()
}

export async function minimizeWindow(): Promise<void> {
  if (!hasNativeWindow()) return
  try {
    await getCurrentWindow().minimize()
  } catch {
    // ignore
  }
}

export async function toggleWindowMaximize(): Promise<void> {
  if (!hasNativeWindow()) return
  try {
    await getCurrentWindow().toggleMaximize()
  } catch {
    // ignore
  }
}

export async function closeWindow(): Promise<void> {
  if (!hasNativeWindow()) return
  try {
    await getCurrentWindow().close()
  } catch {
    // ignore
  }
}

export async function resizeMainWindowLogical(width: number, height: number): Promise<void> {
  if (!hasNativeWindow()) return
  try {
    const win = getCurrentWindow()
    if (win.label !== 'main') return
    const maximized = await win.isMaximized().catch(() => false)
    if (maximized) return
    await win.setSize(new LogicalSize(width, height))
  } catch {
    // ignore
  }
}
