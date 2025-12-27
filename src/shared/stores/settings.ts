import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { KeyDisplayStyle, KeyDisplaySettings } from '../types'

export const useSettingsStore = defineStore('settings', () => {
  const keyDisplayStyle = ref<KeyDisplayStyle>(
    (localStorage.getItem('keyDisplayStyle') as KeyDisplayStyle) || 'default'
  )
  // 默认锁定（允许穿透）
  const overlayLocked = ref<boolean>(
    localStorage.getItem('overlayLocked') !== null 
      ? localStorage.getItem('overlayLocked') === 'true' 
      : true
  )

  // 视觉参数
  const displayDuration = ref<number>(
    Number(localStorage.getItem('keyDisplayDuration')) || 2500
  )
  const maxDisplayCount = ref<number>(
    Number(localStorage.getItem('keyMaxDisplayCount')) || 4
  )
  const fadeOutDuration = ref<number>(
    Number(localStorage.getItem('keyFadeOutDuration')) || 300
  )
  const fontSize = ref<number>(
    Number(localStorage.getItem('keyFontSize')) || 16
  )
  const opacity = ref<number>(
    Number(localStorage.getItem('keyOpacity')) || 0.95
  )

  const setKeyDisplayStyle = (style: KeyDisplayStyle) => {
    keyDisplayStyle.value = style
    localStorage.setItem('keyDisplayStyle', style)
  }

  const setOverlayLocked = (locked: boolean) => {
    overlayLocked.value = locked
    localStorage.setItem('overlayLocked', String(locked))
  }

  // --- 视觉参数设置方法 ---
  const setDisplayDuration = (duration: number) => {
    displayDuration.value = duration
    localStorage.setItem('keyDisplayDuration', String(duration))
  }

  const setMaxDisplayCount = (count: number) => {
    maxDisplayCount.value = count
    localStorage.setItem('keyMaxDisplayCount', String(count))
  }

  const setFadeOutDuration = (duration: number) => {
    fadeOutDuration.value = duration
    localStorage.setItem('keyFadeOutDuration', String(duration))
  }

  const setFontSize = (size: number) => {
    fontSize.value = size
    localStorage.setItem('keyFontSize', String(size))
  }

  const setOpacity = (op: number) => {
    opacity.value = op
    localStorage.setItem('keyOpacity', String(op))
  }

  const getSettings = (): KeyDisplaySettings => ({
    style: keyDisplayStyle.value,
    overlayLocked: overlayLocked.value,
    displayDuration: displayDuration.value,
    maxDisplayCount: maxDisplayCount.value,
    fadeOutDuration: fadeOutDuration.value,
    fontSize: fontSize.value,
    opacity: opacity.value,
  })

  return {
    keyDisplayStyle,
    overlayLocked,
    displayDuration,
    maxDisplayCount,
    fadeOutDuration,
    fontSize,
    opacity,
    setKeyDisplayStyle,
    setOverlayLocked,
    setDisplayDuration,
    setMaxDisplayCount,
    setFadeOutDuration,
    setFontSize,
    setOpacity,
    getSettings,
  }
})

