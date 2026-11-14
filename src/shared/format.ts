// 界面上常用的显示格式。
import { t, locale } from './i18n'

/** 文件大小：1536 → “1.5 KB”。 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** index
  return `${value >= 100 || index === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`
}

/** 录制计时：75 → “1:15”，3725 → “1:02:05”。 */
export function formatElapsed(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds)), pad = (value: number) => String(value).padStart(2, '0')
  return total >= 3600 ? `${Math.floor(total / 3600)}:${pad(Math.floor(total % 3600 / 60))}:${pad(total % 60)}` : `${Math.floor(total / 60)}:${pad(total % 60)}`
}

/** 相对时间：刚刚、5 分钟前、今天 14:02、昨天 09:30、3 天前，更早的显示日期。timestamp 为毫秒。 */
export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  const date = new Date(timestamp)
  const minutes = Math.floor((now - timestamp) / 60000)
  if (minutes < 1) return t('time.justNow')
  if (minutes < 60) return t('time.minutesAgo', { count: minutes })
  const clock = date.toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' })
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0)
  const days = Math.floor((startOfToday.getTime() - new Date(timestamp).setHours(0, 0, 0, 0)) / 86400000)
  if (days <= 0) return minutes < 180 ? t('time.hoursAgo', { count: Math.floor(minutes / 60) }) : t('library.today', { time: clock })
  if (days === 1) return t('library.yesterday', { time: clock })
  if (days < 7) return t('library.daysAgo', { count: days })
  return date.toLocaleDateString(locale.value, { year: 'numeric', month: '2-digit', day: '2-digit' })
}
