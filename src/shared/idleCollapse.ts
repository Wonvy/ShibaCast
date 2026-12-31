import { ref, watch, type Ref } from 'vue'

export const COLLAPSE_DELAY_MS = 2500

/**
 * 控制条压在录制画面上时，鼠标离开一会儿就缩成小标签，移上去再展开。
 * 到点时用全局鼠标位置再确认一次：窗口切换成点击穿透后，网页不一定收得到 mouseleave。
 */
export function useIdleCollapse(enabled: Ref<boolean>, isPointerInside: () => Promise<boolean>) {
  const collapsed = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  const schedule = () => {
    clearTimeout(timer)
    if (!enabled.value) return
    timer = setTimeout(async () => {
      const inside = await isPointerInside().catch(() => false)
      if (!enabled.value) return
      if (inside) schedule()
      else collapsed.value = true
    }, COLLAPSE_DELAY_MS)
  }
  const expand = () => { collapsed.value = false; schedule() }
  watch(enabled, expand, { immediate: true })
  return { collapsed, expand, dispose: () => clearTimeout(timer) }
}
