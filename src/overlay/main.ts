import { createApp } from 'vue'
import { createPinia } from 'pinia'
import OverlayView from './views/OverlayView.vue'

// Overlay 作为独立入口，不导入全局样式，保持透明背景
const app = createApp(OverlayView)
const pinia = createPinia()
app.use(pinia)
app.mount('#app')


