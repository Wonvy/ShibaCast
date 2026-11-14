<template>
  <section v-if="status && !status.ready" class="setup-guide" role="alert">
    <header class="setup-header">
      <TriangleAlert class="setup-icon" :size="16" />
      <strong>还差 {{ issues }} 步就能开始录制</strong>
      <button class="link" :disabled="checking" @click="refresh">{{ checking ? '检查中…' : '重新检查' }}</button>
    </header>

    <ul class="setup-list">
      <li v-for="tool in missingTools" :key="tool.name" class="setup-item">
        <div class="setup-text">
          <span class="setup-name">未找到 {{ tool.name }}</span>
          <span class="setup-hint">{{ toolHint }}</span>
        </div>
      </li>
      <li v-for="permission in missingPermissions" :key="permission.id" class="setup-item">
        <div class="setup-text">
          <span class="setup-name">需要“{{ permission.label }}”权限</span>
          <span class="setup-hint">{{ permission.description }}。在系统设置里打开 ShibaCast 的开关后，重启应用生效。</span>
        </div>
        <button class="action" @click="grant(permission.id)">去设置</button>
      </li>
    </ul>

    <footer v-if="missingPermissions.length" class="setup-footer">
      <span>已经在系统设置里打开了开关？</span>
      <button class="action secondary" @click="ipc.restartApp()">重启 ShibaCast</button>
    </footer>
    <p v-if="error" class="setup-error">{{ error }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { TriangleAlert } from '@lucide/vue'
import * as ipc from '@/shared/ipc'

const status = ref<ipc.SetupStatus | null>(null)
const checking = ref(false)
const error = ref('')
let poll: ReturnType<typeof setInterval> | null = null

const missingTools = computed(() => status.value?.tools.filter(tool => !tool.available) ?? [])
const missingPermissions = computed(() => status.value?.permissions.filter(permission => !permission.granted) ?? [])
const issues = computed(() => missingTools.value.length + missingPermissions.value.length)
const toolHint = computed(() => {
  switch (status.value?.platform) {
    case 'macos': return '录制和导出都需要它。可在终端运行 brew install ffmpeg 安装，然后点“重新检查”。'
    case 'windows': return '录制和导出都需要它。请安装 FFmpeg 并把它的 bin 目录加入系统 PATH，然后点“重新检查”。'
    default: return '录制和导出都需要它。请用系统的软件包管理器安装 FFmpeg，然后点“重新检查”。'
  }
})

const refresh = async () => {
  if (checking.value) return
  checking.value = true
  try { status.value = await ipc.getSetupStatus(); error.value = '' }
  catch (e) { error.value = `环境检查失败：${String(e)}` }
  finally { checking.value = false }
  // 条件都满足后就不用再轮询了。
  if (status.value?.ready && poll) { clearInterval(poll); poll = null }
}

const grant = async (id: string) => {
  try { await ipc.requestSystemPermission(id) }
  catch (e) { error.value = `无法打开系统设置：${String(e)}` }
}

onMounted(async () => {
  await refresh()
  // 用户去安装 FFmpeg 或授权期间，定时刷新状态。
  if (!status.value?.ready) poll = setInterval(refresh, 4000)
})
onUnmounted(() => { if (poll) clearInterval(poll) })
</script>

<style scoped>
.setup-guide { flex-shrink: 0; padding: 10px 16px 12px; background: #33291a; border-bottom: 1px solid #5c4a24; color: #f0dcae; font-size: 12px; }
.setup-header { display: flex; align-items: center; gap: 8px; }
.setup-header strong { font-size: 13px; font-weight: 600; }
.setup-icon { color: #f2b84b; flex-shrink: 0; }
.link { margin-left: auto; background: none; border: 0; padding: 2px 0; color: #f2c97a; cursor: pointer; font-size: 12px; text-decoration: underline; }
.link:disabled { opacity: .6; cursor: wait; text-decoration: none; }
.setup-list { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.setup-item { display: flex; align-items: center; gap: 12px; padding: 8px 10px; background: rgba(0, 0, 0, .22); border-radius: 6px; }
.setup-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.setup-name { color: #fff3d6; font-weight: 600; }
.setup-hint { color: #d6c08e; line-height: 1.5; }
.action { flex-shrink: 0; background: #b9862b; color: #1c1508; border: 0; border-radius: 5px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.action:hover { background: #d19a35; }
.action.secondary { background: transparent; color: #f2c97a; border: 1px solid #8a6c2c; }
.action.secondary:hover { background: rgba(242, 201, 122, .12); }
.setup-footer { display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-top: 8px; color: #d6c08e; }
.setup-error { margin: 8px 0 0; color: #ffb4a8; }
</style>
