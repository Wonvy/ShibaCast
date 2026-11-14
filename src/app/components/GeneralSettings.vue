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
      <div class="row">
        <button type="button" class="btn" @click="openReleases"><ExternalLink :size="15" /> {{ t('settings.checkUpdates') }}</button>
      </div>
      <p class="card-hint">{{ t('settings.checkUpdatesHint') }}</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { getVersion } from '@tauri-apps/api/app'
import { showToast } from '@/shared/toast'
import { open, save } from '@tauri-apps/plugin-dialog'
import { Download, ExternalLink, FileText, Info, FolderOpen, Languages, LifeBuoy, Monitor, Moon, Palette, Sun, Upload } from '@lucide/vue'
import { t, locale, languages, setLocale, exportLanguageXml, importLanguageXml, removeLanguage } from '@/shared/i18n'
import { themeMode, setThemeMode, type ThemeMode } from '@/shared/theme'
import * as ipc from '@/shared/ipc'
import { collectFrontendInfo } from '@/shared/diagnostics'

// 关于：当前版本，以及打开下载页面查看新版本
const appVersion = ref('')
onMounted(async () => { appVersion.value = await getVersion().catch(() => '') })
const openReleases = () => ipc.openReleasesPage().catch(error => showToast(String(error)))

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
.general-settings { display: flex; flex-direction: column; gap: 0.875rem; padding: 1.25rem; }
.card { padding: 1.25rem; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-lg); }
.card-title { display: flex; align-items: center; gap: 0.45rem; margin: 0 0 0.25rem; font-size: 0.9rem; font-weight: 600; color: var(--text-primary); }
.card-title :deep(svg) { color: var(--text-tertiary); }
.card-hint { margin: 0 0 0.875rem; font-size: 0.78rem; line-height: 1.6; color: var(--text-secondary); }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
.language-select { flex: 1; min-width: 180px; max-width: 320px; }
.translate { margin-top: 1.25rem; padding-top: 1.125rem; border-top: 1px solid var(--border); }
.translate strong { display: block; margin-bottom: 0.25rem; font-size: 0.8125rem; color: var(--text-primary); }
.btn { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.5rem 0.85rem; background: var(--bg-tertiary); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.8125rem; font-weight: 600; cursor: pointer; }
.btn:hover { border-color: var(--border-hover); background: var(--bg-elevated); }
.btn:disabled { opacity: 0.6; cursor: wait; }
.btn.subtle { color: var(--text-secondary); font-weight: 500; }
.message { margin: 0.75rem 0 0; font-size: 0.78rem; line-height: 1.6; color: var(--text-secondary); word-break: break-all; }
.message.error { color: var(--record); }
.segmented { display: flex; gap: 0.25rem; padding: 0.25rem; max-width: 420px; background: var(--bg-primary); border: 1px solid var(--border); border-radius: var(--radius-md); }
.segment { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; padding: 0.5rem 0.25rem; background: transparent; border: 0; border-radius: var(--radius-sm); color: var(--text-secondary); font-size: 0.8125rem; font-weight: 600; cursor: pointer; white-space: nowrap; }
.segment:hover { color: var(--text-primary); }
.segment.active { background: var(--bg-elevated); color: var(--accent); box-shadow: var(--shadow-sm); }
</style>
