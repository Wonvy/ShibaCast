import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import * as ipc from '../ipc'
import type { Preset } from '../types'


export const usePresetStore = defineStore('preset', () => {
  const presets = ref<Preset[]>([])
  const activePreset = ref<Preset | null>(null)

  const syncEnabledPresetsWithRetry = async (presetIds: string[]) => {
    if (presetIds.length === 0) return

    // 后端启动早期可能尚未初始化 SessionService；做短暂重试避免 mounted 报错打断 UI
    const maxAttempts = 30
    const delayMs = 100

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await ipc.updateEnabledPresets(presetIds)
        return
      } catch (e: any) {
        const msg = String(e?.message ?? e ?? '')
        const canRetry = msg.includes('SessionService not initialized')
        if (!canRetry || attempt === maxAttempts) throw e
        await new Promise(resolve => setTimeout(resolve, delayMs))
      }
    }
  }

  const loadPresets = async () => {
    const loadedPresets = await ipc.listPresets()
    // 初始化 enabled 状态，从本地存储加载
    // 同时按点击次数对映射进行排序
    presets.value = loadedPresets.map(preset => {
      const stored = localStorage.getItem(`preset_enabled_${preset.preset_id}`)
      // 系统默认预设默认开启
      const defaultEnabled = preset.preset_id === 'system-default'
      
      // 对映射按点击次数排序（降序）
      const sortedMappings = [...(preset.mappings || [])].sort((a, b) => {
        const aCount = a.click_count || 0
        const bCount = b.click_count || 0
        return bCount - aCount
      })
      
      return {
        ...preset,
        mappings: sortedMappings,
        enabled: stored !== null ? stored === 'true' : defaultEnabled
      }
    })
    
    // 同步开启状态到后端
    await syncEnabledPresetsWithRetry(presets.value.filter(p => p.enabled).map(p => p.preset_id))
  }

  const setActive = async (presetId: string | null) => {
    await ipc.setActivePreset(presetId)
    if (presetId) {
      activePreset.value = presets.value.find(p => p.preset_id === presetId) || null
    } else {
      activePreset.value = null
    }
  }

  const toggleEnabled = async (presetId: string) => {
    const preset = presets.value.find(p => p.preset_id === presetId)
    if (preset) {
      preset.enabled = !preset.enabled
      localStorage.setItem(`preset_enabled_${presetId}`, String(preset.enabled))
      await syncEnabledPresetsWithRetry(presets.value.filter(p => p.enabled).map(p => p.preset_id))
    }
  }

  const importPreset = async (filePath: string) => {
    const preset = await ipc.importPreset(filePath)
    const newPreset = { ...preset, enabled: false }
    presets.value.push(newPreset)
    return newPreset
  }

  const enabledPresets = computed(() => presets.value.filter(p => p.enabled))

  return {
    presets,
    activePreset,
    enabledPresets,
    loadPresets,
    setActive,
    toggleEnabled,
    importPreset,
  }
})

