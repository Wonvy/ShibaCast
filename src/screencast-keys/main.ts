import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ScreencastKeysWindow from './views/ScreencastKeysWindow.vue'

// Screencast Keys 独立入口：透明背景 + 小窗口用于交互
const app = createApp(ScreencastKeysWindow)
app.use(createPinia())
app.mount('#app')


