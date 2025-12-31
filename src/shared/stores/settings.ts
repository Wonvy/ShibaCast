import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import type { KeyDisplayStyle, KeyDisplaySettings, CustomStyle } from '../types'
import * as ipc from '../ipc'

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
  
  // Screencast Keys 显示设置
  const showScreencastKeys = ref<boolean>(
    localStorage.getItem('showScreencastKeys') !== null
      ? localStorage.getItem('showScreencastKeys') === 'true'
      : true  // 默认开启
  )

  // 悬浮快捷键窗口（overlay）显示设置
  const showOverlayWindow = ref<boolean>(
    localStorage.getItem('showOverlayWindow') !== null
      ? localStorage.getItem('showOverlayWindow') === 'true'
      : true  // 默认开启
  )

  // 自定义样式默认值
  const DEFAULT_HTML = '<div class="custom-key-bubble">\n  <div class="keys">{{keys}}</div>\n  <div class="label">{{label}}</div>\n</div>'
  const DEFAULT_CSS = '.custom-key-bubble {\n  background: rgba(0,0,0,0.85);\n  color: white;\n  padding: 12px 20px;\n  border-radius: 12px;\n  border: 2px solid #5e6ad2;\n  box-shadow: 0 8px 24px rgba(0,0,0,0.2);\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n}\n.keys {\n  font-family: ui-monospace, monospace;\n  font-weight: 800;\n  font-size: 1.4rem;\n  color: #5e6ad2;\n}\n.label {\n  font-size: 0.9rem;\n  opacity: 0.8;\n}'

  const customHtml = ref<string>(
    localStorage.getItem('keyCustomHtml') || DEFAULT_HTML
  )
  const customCss = ref<string>(
    localStorage.getItem('keyCustomCss') || DEFAULT_CSS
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

  const setShowScreencastKeys = (show: boolean) => {
    showScreencastKeys.value = show
    localStorage.setItem('showScreencastKeys', String(show))
    // 窗口的显示/隐藏由 watch 统一管理，这里只更新值
    // watch 会自动响应变化并调用相应的 IPC 方法
  }

  const setShowOverlayWindow = (show: boolean) => {
    console.log('[settings] setShowOverlayWindow called:', showOverlayWindow.value, '->', show)
    const oldValue = showOverlayWindow.value
    showOverlayWindow.value = show
    localStorage.setItem('showOverlayWindow', String(show))
    console.log('[settings] showOverlayWindow.value updated:', oldValue, '->', showOverlayWindow.value)
    // 窗口的显示/隐藏由 watch 统一管理，这里只更新值
    // watch 会自动响应变化并调用相应的 IPC 方法
  }

  // 初始化/跨窗口同步：根据当前开关立即显示/隐藏独立窗口
  watch(
    showScreencastKeys,
    (show) => {
      try {
        if (show) {
          // 延迟显示，确保窗口已创建完成
          setTimeout(() => {
            ipc.screencastKeysShow().catch((e) => {
              console.warn('[settings] Failed to show screencast-keys window:', e)
            })
          }, 100)
        } else {
          ipc.screencastKeysHide()
        }
      } catch (e) {
        console.warn('[settings] Failed to sync screencast-keys window visibility:', e)
      }
    },
    { immediate: true }
  )

  // 初始化/跨窗口同步：根据当前开关立即显示/隐藏 overlay 窗口
  watch(
    showOverlayWindow,
    (show, oldShow) => {
      console.log('[settings] showOverlayWindow changed:', oldShow, '->', show)
      try {
        if (show) {
          // 延迟显示，确保窗口已创建完成和后端已初始化
          // 使用更长的延迟，确保应用完全启动
          const attemptShow = (retryCount = 0) => {
            setTimeout(() => {
              console.log(`[settings] Attempting to show overlay window (attempt ${retryCount + 1})...`)
              ipc.overlayShow()
                .then(() => {
                  console.log('[settings] Overlay window shown successfully')
                })
                .catch((e) => {
                  const errorMsg = typeof e === 'string' ? e : e?.message || String(e)
                  console.error(`[settings] Failed to show overlay window (attempt ${retryCount + 1}):`, errorMsg)
                  
                  // 如果是初始化错误，重试（最多3次）
                  if (errorMsg.includes('not initialized') && retryCount < 3) {
                    console.log(`[settings] Retrying in ${(retryCount + 1) * 500}ms...`)
                    attemptShow(retryCount + 1)
                  } else {
                    console.error('[settings] Max retries reached or unknown error')
                  }
                })
            }, retryCount === 0 ? 500 : (retryCount + 1) * 500)
          }
          attemptShow()
        } else {
          console.log('[settings] Hiding overlay window...')
          ipc.overlayHide()
            .then(() => {
              console.log('[settings] Overlay window hidden successfully')
            })
            .catch((e) => {
              console.error('[settings] Failed to hide overlay window:', e)
            })
        }
      } catch (e) {
        console.warn('[settings] Failed to sync overlay window visibility:', e)
      }
    },
    { immediate: true }
  )

  const setCustomHtml = (html: string) => {
    customHtml.value = html
    localStorage.setItem('keyCustomHtml', html)
  }

  const setCustomCss = (css: string) => {
    customCss.value = css
    localStorage.setItem('keyCustomCss', css)
  }

  const resetCustomStyle = () => {
    setCustomHtml(DEFAULT_HTML)
    setCustomCss(DEFAULT_CSS)
  }

  // 自定义风格列表管理
  const loadCustomStyles = (): CustomStyle[] => {
    try {
      const stored = localStorage.getItem('customStyles')
      return stored ? JSON.parse(stored) : []
    } catch {
      return []
    }
  }

  const saveCustomStyles = (styles: CustomStyle[]) => {
    localStorage.setItem('customStyles', JSON.stringify(styles))
  }

  const customStyles = ref<CustomStyle[]>(loadCustomStyles())
  const currentCustomStyleId = ref<string | null>(
    localStorage.getItem('currentCustomStyleId')
  )

  const saveCustomStyle = (name: string, html: string, css: string, id?: string): CustomStyle => {
    const now = Date.now()
    let style: CustomStyle

    if (id) {
      // 更新现有风格
      const index = customStyles.value.findIndex(s => s.id === id)
      if (index !== -1) {
        style = {
          ...customStyles.value[index],
          name,
          html,
          css,
          updatedAt: now
        }
        customStyles.value[index] = style
      } else {
        // ID 不存在，创建新的
        style = {
          id: `custom-${now}`,
          name,
          html,
          css,
          createdAt: now,
          updatedAt: now
        }
        customStyles.value.push(style)
      }
    } else {
      // 创建新风格
      style = {
        id: `custom-${now}`,
        name,
        html,
        css,
        createdAt: now,
        updatedAt: now
      }
      customStyles.value.push(style)
    }

    saveCustomStyles(customStyles.value)
    return style
  }

  const deleteCustomStyle = (id: string) => {
    const index = customStyles.value.findIndex(s => s.id === id)
    if (index !== -1) {
      customStyles.value.splice(index, 1)
      saveCustomStyles(customStyles.value)
      // 如果删除的是当前使用的风格，清除当前选择
      if (currentCustomStyleId.value === id) {
        currentCustomStyleId.value = null
        localStorage.removeItem('currentCustomStyleId')
        setCustomHtml(DEFAULT_HTML)
        setCustomCss(DEFAULT_CSS)
      }
    }
  }

  const loadCustomStyle = (id: string) => {
    const style = customStyles.value.find(s => s.id === id)
    if (style) {
      setCustomHtml(style.html)
      setCustomCss(style.css)
      currentCustomStyleId.value = id
      if (id) {
        localStorage.setItem('currentCustomStyleId', id)
      } else {
        localStorage.removeItem('currentCustomStyleId')
      }
      return style
    }
    return null
  }

  // 监听 currentCustomStyleId 变化，同步到 localStorage
  watch(currentCustomStyleId, (newId) => {
    if (newId) {
      localStorage.setItem('currentCustomStyleId', newId)
    } else {
      localStorage.removeItem('currentCustomStyleId')
    }
  })

  const getCurrentCustomStyle = computed(() => {
    if (!currentCustomStyleId.value) return null
    return customStyles.value.find(s => s.id === currentCustomStyleId.value) || null
  })

  const getSettings = (): KeyDisplaySettings => ({
    style: keyDisplayStyle.value,
    overlayLocked: overlayLocked.value,
    displayDuration: displayDuration.value,
    maxDisplayCount: maxDisplayCount.value,
    fadeOutDuration: fadeOutDuration.value,
    fontSize: fontSize.value,
    opacity: opacity.value,
    customHtml: customHtml.value,
    customCss: customCss.value,
    showScreencastKeys: showScreencastKeys.value,
    showOverlayWindow: showOverlayWindow.value,
  })

  return {
    keyDisplayStyle,
    overlayLocked,
    displayDuration,
    maxDisplayCount,
    fadeOutDuration,
    fontSize,
    opacity,
    customHtml,
    customCss,
    showScreencastKeys,
    showOverlayWindow,
    setKeyDisplayStyle,
    setOverlayLocked,
    setDisplayDuration,
    setMaxDisplayCount,
    setFadeOutDuration,
    setFontSize,
    setOpacity,
    setCustomHtml,
    setCustomCss,
    setShowScreencastKeys,
    setShowOverlayWindow,
    resetCustomStyle,
    customStyles,
    currentCustomStyleId,
    getCurrentCustomStyle,
    saveCustomStyle,
    deleteCustomStyle,
    loadCustomStyle,
    getSettings,
  }
})

