import { createApp } from 'vue'
import { installDevBrowserMock } from './shared/devBrowserMock'
import { installErrorLogging, logToFile } from './shared/diagnostics'

if (import.meta.env.DEV) {
  installDevBrowserMock()
}
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './style.css'
import { initTheme } from './shared/theme'

// 主窗口支持亮色 / 暗色主题（编辑器和悬浮窗始终是深色）
initTheme()

// 全局错误处理，防止未捕获的错误导致窗口关闭
window.addEventListener('error', (event) => {
  console.error('Global error:', event.error)
  event.preventDefault() // 阻止默认的错误处理
})

window.addEventListener('unhandledrejection', (event) => {
  console.error('Unhandled promise rejection:', event.reason)
  event.preventDefault() // 阻止默认的错误处理
})

// 这个窗口里未处理的报错写进日志文件，方便排查
installErrorLogging()

const app = createApp(App)

// Vue 错误处理
app.config.errorHandler = (err, instance, info) => {
  console.error('Vue error:', err, info)
  logToFile('error', `Vue 错误 (${info}): ${err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err)}`)
  // 不抛出错误，只记录
}

app.use(createPinia())
app.use(router)

app.mount('#app')

