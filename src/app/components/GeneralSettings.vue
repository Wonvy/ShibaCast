<template>
  <div class="general-settings">
    <section class="card">
      <h3 class="card-title"><Languages :size="16" /> {{ t('general.language') }}</h3>
      <p class="card-hint">{{ t('general.languageHint') }}</p>
      <div class="row">
        <select class="language-select" :value="locale" @change="setLocale(($event.target as HTMLSelectElement).value)">
          <option v-for="language in languages" :key="language.code" :value="language.code">
            {{ language.name }}{{ language.builtIn ? '' : t('general.customLanguage') }}
          </option>
        </select>
        <button v-if="currentIsCustom" type="button" class="btn subtle" @click="removeCurrent">{{ t('general.removeLanguage') }}</button>
      </div>

      <div class="translate">
        <strong>{{ t('general.translateTitle') }}</strong>
        <p class="card-hint">{{ t('general.translateHint') }}</p>
        <div class="row">
          <button type="button" class="btn" @click="exportLanguage"><Download :size="15" /> {{ t('general.exportLanguage') }}</button>
          <button type="button" class="btn" @click="importLanguage"><Upload :size="15" /> {{ t('general.importLanguage') }}</button>
        </div>
        <p v-if="message" class="message" :class="{ error: messageIsError }" role="status">{{ message }}</p>
      </div>
    </section>

    <section class="card">
      <h3 class="card-title"><Palette :size="16" /> {{ t('general.theme') }}</h3>
      <p class="card-hint">{{ t('general.themeHint') }}</p>
      <div class="segmented" role="radiogroup" :aria-label="t('general.theme')">
        <button
          v-for="option in themeOptions" :key="option.value" type="button" role="radio"
          :aria-checked="themeMode === option.value" :class="['segment', { active: themeMode === option.value }]"
          @click="setThemeMode(option.value)"
        ><component :is="option.icon" :size="15" /> {{ t(option.label) }}</button>
      </div>
    </section>

    <HotkeySettings />

    <section class="card">
      <h3 class="card-title"><LifeBuoy :size="16" /> {{ t('general.feedback') }}</h3>
      <p class="card-hint">{{ t('general.feedbackHint') }}</p>
      <div class="row">
        <button type="button" class="btn" :disabled="exportingDiagnostics" @click="exportDiagnostics"><FileText :size="15" /> {{ t('general.exportDiagnostics') }}</button>
        <button type="button" class="btn" @click="openLogFolder"><FolderOpen :size="15" /> {{ t('general.openLogFolder') }}</button>
      </div>
      <p v-if="diagnosticsMessage" class="message" :class="{ error: diagnosticsIsError }" role="status">{{ diagnosticsMessage }}</p>
    </section>

    <section class="card">
      <h3 class="card-title"><Info :size="16" /> {{ t('settings.about') }}</h3>
      <p class="card-hint">ShibaCast · {{ t('settings.version', { version: appVersion || '…' }) }}</p>
      <template v-if="updateState.supported">
        <div class="row">
          <button type="button" class="btn" :disabled="updateState.checking || updateState.installing" @click="checkAndInstall()"><RefreshCw :size="15" :class="{ spinning: updateState.checking }" /> {{ updateState.checking ? t('update.checking') : t('update.check') }}</button>
          <button type="button" class="btn subtle" @click="openReleases"><ExternalLink :size="15" /> {{ t('update.openPage') }}</button>
        </div>
        <p v-if="updateState.upToDate" class="message" role="status">{{ t('update.upToDate') }}</p>
        <div v-if="updateState.available" class="update-box" role="status">
          <strong>{{ t('update.available', { version: updateState.available.version }) }}</strong>
          <template v-if="updateState.available.notes"><span class="update-notes-title">{{ t('update.notes') }}</span><pre class="update-notes">{{ updateState.available.notes }}</pre></template>
          <template v-if="updateState.installing">
            <progress class="update-progress" :value="updateState.total ? updateState.downloaded / updateState.total : undefined" max="1" :aria-label="updatePercent"></progress>
            <span>{{ updateState.downloaded ? t('update.installing', { percent: updatePercent }) : t('update.preparing') }}</span>
            <span class="update-note">{{ t('update.installingHint') }}</span>
          </template>
          <template v-else>
            <div class="row"><button type="button" class="btn primary" @click="installUpdate()"><Download :size="15" /> {{ updateState.error ? t('update.retry') : t('update.install') }}</button></div>
            <span v-if="isMac" class="update-note">{{ t('update.macNote') }}</span>
          </template>
        </div>
        <p v-if="updateState.error" class="message error" role="alert">{{ updateState.error }}</p>
        <p v-if="!updateState.available && !updateState.upToDate && !updateState.error" class="card-hint update-hint">{{ t('update.checkHint') }}</p>
        <label class="update-auto"><input type="checkbox" v-model="autoCheck"> {{ t('update.auto') }}</label>
      </template>
      <template v-else>
        <div class="row">
          <button type="button" class="btn" @click="openReleases"><ExternalLink :size="15" /> {{ t('settings.checkUpdates') }}</button>
        </div>
        <p class="card-hint">{{ t('update.unsupported') }}</p>
      </template>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { getVersion } from '@tauri-apps/api/app'
import { showToast } from '@/shared/toast'
import { open, save } from '@tauri-apps/plugin-dialog'
import { RefreshCw, Download, ExternalLink, FileText, Info, FolderOpen, Languages, LifeBuoy, Monitor, Moon, Palette, Sun, Upload } from '@lucide/vue'
import { t, locale, languages, setLocale, exportLanguageXml, importLanguageXml, removeLanguage } from '@/shared/i18n'
import { themeMode, setThemeMode, type ThemeMode } from '@/shared/theme'
import * as ipc from '@/shared/ipc'
import { collectFrontendInfo } from '@/shared/diagnostics'
import { AUTO_CHECK_KEY, autoCheckEnabled, checkAndInstall, initUpdater, installUpdate, updateState } from '@/shared/updater'
import { isMac } from '@/shared/platform'
import HotkeySettings from './HotkeySettings.vue'

// 关于：当前版本，以及打开下载页面查看新版本
const appVersion = ref('')
onMounted(async () => { appVersion.value = await getVersion().catch(() => '') })
const openReleases = () => ipc.openReleasesPage().catch(error => showToast(String(error)))
// 在线更新：检查、下载并安装。没有启用时只显示下载页面的入口。
const autoCheck = ref(autoCheckEnabled())
watch(autoCheck, value => localStorage.setItem(AUTO_CHECK_KEY, value ? '1' : '0'))
const updatePercent = computed(() => updateState.total ? `${Math.floor(updateState.downloaded / updateState.total * 100)}%` : `${(updateState.downloaded / 1048576).toFixed(1)} MB`)
onMounted(() => { void initUpdater() })

const themeOptions: Array<{ value: ThemeMode; label: string; icon: unknown }> = [
  { value: 'system', label: 'general.themeSystem', icon: Monitor },
  { value: 'light', label: 'general.themeLight', icon: Sun },
  { value: 'dark', label: 'general.themeDark', icon: Moon },
]

const message = ref('')
const messageIsError = ref(false)
const notify = (text: string, isError = false) => { message.value = text; messageIsError.value = isError }
const currentIsCustom = computed(() => languages.value.some(language => language.code === locale.value && !language.builtIn))

// 导出当前语言：翻译者在这份文件的基础上改写文字，并把 code / name 改成自己的语言。
async function exportLanguage() {
  try {
    const path = await save({ title: t('general.exportDialogTitle'), defaultPath: `shibacast-${locale.value}.xml`, filters: [{ name: t('general.xmlFilter'), extensions: ['xml'] }] })
    if (typeof path !== 'string') return
    await ipc.saveTextFile(path, exportLanguageXml(locale.value))
    notify(t('general.exported', { path }))
  } catch (error) { notify(t('general.exportFailed', { error: String(error) }), true) }
}

async function importLanguage() {
  try {
    const path = await open({ title: t('general.importDialogTitle'), multiple: false, filters: [{ name: t('general.xmlFilter'), extensions: ['xml'] }] })
    if (typeof path !== 'string') return
    const result = importLanguageXml(await ipc.readTextFile(path))
    setLocale(result.language.code)
    notify(t('general.imported', { name: result.language.name, translated: result.translated, total: result.total }))
  } catch (error) { notify(t('general.importFailed', { error: error instanceof Error ? error.message : String(error) }), true) }
}

// ---------- 问题反馈 ----------
const diagnosticsMessage = ref('')
const diagnosticsIsError = ref(false)
const exportingDiagnostics = ref(false)

async function exportDiagnostics() {
  if (exportingDiagnostics.value) return
  try {
    const now = new Date()
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`
    const path = await save({ title: t('general.diagnosticsDialogTitle'), defaultPath: `shibacast-diagnostics-${stamp}.txt`, filters: [{ name: t('general.textFilter'), extensions: ['txt'] }] })
    if (typeof path !== 'string') return
    exportingDiagnostics.value = true
    const saved = await ipc.exportDiagnostics(path, collectFrontendInfo({ 界面语言: locale.value, 主题设置: themeMode.value }))
    diagnosticsMessage.value = t('general.diagnosticsExported', { path: saved }); diagnosticsIsError.value = false
  } catch (error) {
    diagnosticsMessage.value = t('general.diagnosticsFailed', { error: String(error) }); diagnosticsIsError.value = true
  } finally { exportingDiagnostics.value = false }
}

async function openLogFolder() {
  try { await ipc.openLogFolder() }
  catch (error) { diagnosticsMessage.value = t('general.openLogFolderFailed', { error: String(error) }); diagnosticsIsError.value = true }
}

function removeCurrent() {
  const current = languages.value.find(language => language.code === locale.value)
  if (!current || current.builtIn) return
  removeLanguage(current.code)
  notify(t('general.removed', { name: current.name }))
}
</script>

<style scoped>
.general-settings, .general-settings * { box-sizing: border-box; }
.general-settings { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px 20px; max-width: 680px; width: 100%; margin: 0 auto; }
.card { padding: 14px 16px; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-lg); }
.card-title { display: flex; align-items: center; gap: 0.45rem; margin: 0 0 0.25rem; font-size: 0.875rem; font-weight: 600; color: var(--text-primary); }
.card-title :deep(svg) { color: var(--text-tertiary); }
.card-hint { margin: 0 0 0.75rem; font-size: 0.78rem; line-height: 1.55; color: var(--text-secondary); }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
.language-select { flex: 1; min-width: 180px; width: 100%; }
.translate { margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--border); }
.translate strong { display: block; margin-bottom: 0.25rem; font-size: 0.8125rem; font-weight: 500; color: var(--text-primary); }
.btn { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.45rem 0.8rem; background: var(--bg-tertiary); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.8125rem; font-weight: 500; cursor: pointer; transition: background 0.15s, border-color 0.15s; }
.btn:hover { border-color: var(--border-hover); background: var(--bg-elevated); }
.btn:disabled { opacity: 0.5; cursor: wait; }
.btn.subtle { color: var(--text-secondary); background: transparent; }
.message { margin: 0.75rem 0 0; font-size: 0.78rem; line-height: 1.6; color: var(--text-secondary); word-break: break-all; }
.message.error { color: var(--record); }
.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-contrast); font-weight: 600; }
.btn.primary:hover { filter: brightness(1.06); background: var(--accent); border-color: var(--accent); }
.spinning { animation: update-spin 1s linear infinite; }
@keyframes update-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinning { animation: none; } }
.update-box { display: flex; flex-direction: column; gap: 0.5rem; margin-top: 0.75rem; padding: 0.875rem; background: var(--bg-primary); border: 1px solid var(--border); border-radius: var(--radius-md); font-size: 0.8125rem; color: var(--text-primary); }
.update-notes-title { color: var(--text-secondary); font-size: 0.78rem; }
.update-notes { margin: 0; max-height: 9rem; overflow-y: auto; white-space: pre-wrap; word-break: break-word; font: inherit; font-size: 0.78rem; line-height: 1.6; color: var(--text-secondary); }
.update-note { color: var(--text-secondary); font-size: 0.78rem; line-height: 1.6; }
.update-progress { width: 100%; height: 6px; accent-color: var(--accent); }
.update-hint { margin: 0.75rem 0 0; }
.update-auto { display: flex; align-items: center; gap: 0.5rem; margin-top: 0.875rem; font-size: 0.8125rem; color: var(--text-secondary); cursor: pointer; }
.segmented { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 3px; padding: 3px; width: 100%; background: var(--bg-primary); border: 1px solid var(--border); border-radius: var(--radius-md); }
.segment { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 0.375rem; padding: 0.42rem 0.25rem; background: transparent; border: 0; border-radius: var(--radius-sm); color: var(--text-secondary); font-size: 0.8125rem; font-weight: 500; cursor: pointer; white-space: nowrap; transition: color 0.15s, background 0.15s; }
.segment:hover { color: var(--text-primary); }
.segment.active { background: var(--bg-elevated); color: var(--text-primary); box-shadow: var(--shadow-sm); }
</style>
