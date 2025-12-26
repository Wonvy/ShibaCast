import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { KeyDisplayStyle, KeyDisplaySettings } from '../types'

export const useSettingsStore = defineStore('settings', () => {
  const keyDisplayStyle = ref<KeyDisplayStyle>(
    (localStorage.getItem('keyDisplayStyle') as KeyDisplayStyle) || 'default'
  )
  // 默认允许移动（未锁定）
  const overlayLocked = ref<boolean>(
    localStorage.getItem('overlayLocked') === 'true'
  )

  const setKeyDisplayStyle = (style: KeyDisplayStyle) => {
    keyDisplayStyle.value = style
    localStorage.setItem('keyDisplayStyle', style)
  }

  const setOverlayLocked = (locked: boolean) => {
    overlayLocked.value = locked
    localStorage.setItem('overlayLocked', String(locked))
  }

  const getSettings = (): KeyDisplaySettings => ({
    style: keyDisplayStyle.value,
    overlayLocked: overlayLocked.value,
  })

  return {
    keyDisplayStyle,
    overlayLocked,
    setKeyDisplayStyle,
    setOverlayLocked,
    getSettings,
  }
})

