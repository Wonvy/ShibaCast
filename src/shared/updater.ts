// 在线更新的状态：设置页的“关于”和主窗口启动时的自动检查共用。
import { reactive } from 'vue'
import { listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'

export interface UpdateInfo { version: string; currentVersion: string; notes: string | null; date: string | null }

/** 是否在启动时自动检查更新（本机设置，默认开启）。 */
export const AUTO_CHECK_KEY = 'update_auto_check'
/** 上次自动检查的时间，避免每次打开都去问一遍。 */
const LAST_CHECK_KEY = 'update_last_check'
const AUTO_CHECK_INTERVAL = 20 * 60 * 60 * 1000

export const updateState = reactive({
  /** 这个版本是否启用了在线更新（配置了签名公钥）。没有启用时只能打开下载页面手动更新。 */
  supported: false,
  checking: false,
  /** 查到的新版本；没有新版本或还没查过时为 null。 */
  available: null as UpdateInfo | null,
  /** 最近一次检查的结果是“已经是最新” */
  upToDate: false,
  installing: false,
  /** 已下载的字节数和总大小（总大小未知时为 0） */
  downloaded: 0, total: 0,
  error: '',
})

export const autoCheckEnabled = () => localStorage.getItem(AUTO_CHECK_KEY) !== '0'

let ready: Promise<void> | null = null
/** 问一次后端在线更新有没有启用，并开始接收下载进度。可以重复调用。 */
export function initUpdater(): Promise<void> {
  ready ??= (async () => {
    updateState.supported = await invoke<boolean>('update_supported').catch(() => false)
    await listen<{ downloaded: number; total: number | null }>('update-progress', event => {
      updateState.downloaded = event.payload.downloaded; updateState.total = event.payload.total ?? 0
    }).catch(() => {})
  })()
  return ready
}

/** 检查更新。返回查到的新版本；没有新版本、没启用或出错时返回 null（出错原因在 updateState.error 里）。 */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  await initUpdater()
  if (!updateState.supported || updateState.checking || updateState.installing) return updateState.available
  updateState.checking = true; updateState.error = ''; updateState.upToDate = false
  try {
    updateState.available = await invoke<UpdateInfo | null>('update_check')
    updateState.upToDate = !updateState.available
    localStorage.setItem(LAST_CHECK_KEY, String(Date.now()))
  } catch (error) { updateState.available = null; updateState.error = String(error) }
  finally { updateState.checking = false }
  return updateState.available
}

/** 启动时的自动检查：用户没关掉、而且距离上次检查够久才去查。出错时不打扰用户。 */
export async function autoCheckForUpdate(): Promise<UpdateInfo | null> {
  await initUpdater()
  if (!updateState.supported || !autoCheckEnabled()) return null
  const last = Number(localStorage.getItem(LAST_CHECK_KEY)) || 0
  if (Date.now() - last < AUTO_CHECK_INTERVAL) return null
  const found = await checkForUpdate()
  updateState.error = ''
  return found
}

/** 用户点了“检查更新”：查到新版本就直接开始下载安装，不用再点一次。 */
export async function checkAndInstall(): Promise<void> {
  const found = await checkForUpdate()
  if (found) await installUpdate()
}

/** 下载并安装新版本；成功后软件会自己重新启动，这个函数不会返回。 */
export async function installUpdate(): Promise<void> {
  if (updateState.installing) return
  updateState.installing = true; updateState.error = ''; updateState.downloaded = 0; updateState.total = 0
  try { await invoke('update_install') }
  catch (error) { updateState.error = String(error) }
  finally { updateState.installing = false }
}
