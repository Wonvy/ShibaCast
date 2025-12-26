import { defineStore } from 'pinia'
import { ref } from 'vue'
import * as ipc from '../ipc'
import type { TimelineEvent } from '../types'

export const useSessionStore = defineStore('session', () => {
  const isActive = ref(false)
  const isPaused = ref(false)
  const currentSessionId = ref<string | null>(null)
  const recentEvents = ref<TimelineEvent[]>([])

  const start = async () => {
    await ipc.startListening()
    isActive.value = true
    isPaused.value = false
    currentSessionId.value = new Date().toISOString().replace(/[:.]/g, '-')
  }

  const stop = async () => {
    await ipc.stopListening()
    isActive.value = false
    isPaused.value = false
  }

  const pause = async () => {
    await ipc.pauseListening()
    isPaused.value = true
  }

  const resume = async () => {
    await ipc.resumeListening()
    isPaused.value = false
  }

  const addEvent = (event: TimelineEvent) => {
    recentEvents.value.unshift(event)
    if (recentEvents.value.length > 100) {
      recentEvents.value.pop()
    }
  }

  return {
    isActive,
    isPaused,
    currentSessionId,
    recentEvents,
    start,
    stop,
    pause,
    resume,
    addEvent,
  }
})

