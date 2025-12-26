import { defineStore } from 'pinia'
import { ref } from 'vue'
import * as ipc from '../ipc'
import type { Preset } from '../types'

export const usePresetStore = defineStore('preset', () => {
  const presets = ref<Preset[]>([])
  const activePreset = ref<Preset | null>(null)

  const loadPresets = async () => {
    presets.value = await ipc.listPresets()
  }

  const setActive = async (presetId: string | null) => {
    await ipc.setActivePreset(presetId)
    if (presetId) {
      activePreset.value = presets.value.find(p => p.preset_id === presetId) || null
    } else {
      activePreset.value = null
    }
  }

  const importPreset = async (filePath: string) => {
    const preset = await ipc.importPreset(filePath)
    presets.value.push(preset)
    return preset
  }

  return {
    presets,
    activePreset,
    loadPresets,
    setActive,
    importPreset,
  }
})

