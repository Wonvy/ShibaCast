<template>
  <div class="session-control">
    <div class="session-status">
      <div class="status-indicator" :class="{ active: sessionStore.isActive, paused: sessionStore.isPaused }"></div>
      <span>{{ statusText }}</span>
    </div>
    <div v-if="sessionStore.currentSessionId" class="session-info">
      <div>会话 ID: {{ sessionStore.currentSessionId }}</div>
    </div>
    <div class="recent-events">
      <h3>最近事件</h3>
      <div class="event-list">
        <div 
          v-for="(event, index) in sessionStore.recentEvents.slice(0, 10)" 
          :key="index"
          class="event-item"
        >
          <span class="event-time">{{ formatTime(event.t) }}</span>
          <span class="event-keys">{{ event.keys.join('+') }}</span>
          <span v-if="event.label" class="event-label">{{ event.label }}</span>
        </div>
        <div v-if="sessionStore.recentEvents.length === 0" class="empty-state">
          暂无事件
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useSessionStore } from '@/shared/stores/session'

const sessionStore = useSessionStore()

const statusText = computed(() => {
  if (sessionStore.isActive) {
    return sessionStore.isPaused ? '已暂停' : '监听中'
  }
  return '未开始'
})

const formatTime = (seconds: number) => {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins}:${secs.toString().padStart(2, '0')}`
}
</script>

<style scoped>
.session-control {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.session-status {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.status-indicator {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #666;
}

.status-indicator.active {
  background: var(--success);
}

.status-indicator.paused {
  background: var(--warning);
}

.session-info {
  font-size: 0.9rem;
  color: var(--text-secondary);
}

.recent-events h3 {
  font-size: 1rem;
  margin-bottom: 0.5rem;
}

.event-list {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  max-height: 200px;
  overflow-y: auto;
}

.event-item {
  display: flex;
  gap: 0.5rem;
  padding: 0.25rem 0.5rem;
  background: var(--bg-tertiary);
  border-radius: 4px;
  font-size: 0.85rem;
}

.event-time {
  color: var(--text-secondary);
  min-width: 60px;
}

.event-keys {
  font-weight: 500;
}

.event-label {
  color: var(--accent);
  margin-left: auto;
}

.empty-state {
  padding: 1rem;
  text-align: center;
  color: var(--text-secondary);
}
</style>

