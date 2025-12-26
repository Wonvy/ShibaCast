import { createApp } from 'vue'
import RegionSelectorView from './views/RegionSelectorView.vue'

// 不导入全局样式，避免影响区域选择器的透明背景
createApp(RegionSelectorView).mount('#app')

