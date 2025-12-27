import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import * as ipc from '../ipc'
import type { Preset } from '../types'


export const usePresetStore = defineStore('preset', () => {
  const presets = ref<Preset[]>([])
  const activePreset = ref<Preset | null>(null)

  const loadPresets = async () => {
    const loadedPresets = await ipc.listPresets()
    // 初始化 enabled 状态，从本地存储加载
    presets.value = loadedPresets.map(preset => {
      const stored = localStorage.getItem(`preset_enabled_${preset.preset_id}`)
      // 系统默认预设默认开启
      const defaultEnabled = preset.preset_id === 'system-default'
      return {
        ...preset,
        enabled: stored !== null ? stored === 'true' : defaultEnabled
      }
    })
    
    // 同步开启状态到后端
    await ipc.updateEnabledPresets(presets.value.filter(p => p.enabled).map(p => p.preset_id))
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
      await ipc.updateEnabledPresets(presets.value.filter(p => p.enabled).map(p => p.preset_id))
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

