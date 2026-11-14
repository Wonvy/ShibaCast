// 平台相关的显示文字。只影响界面显示，不改变按键事件和工程数据里的名称。
const platformText = typeof navigator === 'undefined' ? '' : `${navigator.platform || ''} ${navigator.userAgent || ''}`

export const isMac = /Mac/i.test(platformText)

/** Meta 键在界面上的名称：macOS 是 Cmd，其它系统是 Win。 */
export const metaKeyLabel = isMac ? 'Cmd' : 'Win'
/** Alt 键在界面上的名称：macOS 是 Option。 */
export const altKeyLabel = isMac ? 'Option' : 'Alt'
