import { createApp } from 'vue'
import OverlayView from './views/OverlayView.vue'

// Overlay 作为独立入口，不导入全局样式，保持透明背景
createApp(OverlayView).mount('#app')


