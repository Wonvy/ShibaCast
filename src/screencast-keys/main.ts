import { createApp } from 'vue'
import { installErrorLogging } from '../shared/diagnostics'
import { createPinia } from 'pinia'
import ScreencastKeysWindow from './views/ScreencastKeysWindow.vue'

// Screencast Keys 独立入口：透明背景 + 小窗口用于交互
// 这个窗口里未处理的报错写进日志文件，方便排查
installErrorLogging()

const app = createApp(ScreencastKeysWindow)
app.use(createPinia())
app.mount('#app')


