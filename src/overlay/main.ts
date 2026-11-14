import { createApp } from 'vue'
import { installErrorLogging } from '../shared/diagnostics'
import { createPinia } from 'pinia'
import OverlayView from './views/OverlayView.vue'

// Overlay 作为独立入口，不导入全局样式，保持透明背景
// 这个窗口里未处理的报错写进日志文件，方便排查
installErrorLogging()

const app = createApp(OverlayView)
const pinia = createPinia()
app.use(pinia)
app.mount('#app')


