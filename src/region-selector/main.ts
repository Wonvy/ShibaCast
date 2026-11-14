import { createApp } from 'vue'
import { installErrorLogging, logToFile } from '../shared/diagnostics'
import RegionSelectorView from './views/RegionSelectorView.vue'

// 不导入全局样式，避免影响区域选择器的透明背景
// 这个窗口里未处理的报错写进日志文件，方便排查
installErrorLogging()

createApp(RegionSelectorView).mount('#app')

// 这个窗口应该是全透明的。把实际算出来的背景色记进日志：出现“整屏变白 / 变黑”时，
// 可以分清是页面本身不透明，还是窗口或网页内核没有按透明处理。
requestAnimationFrame(() => {
  const background = (element: Element | null) => (element ? getComputedStyle(element).backgroundColor : '(无)')
  logToFile('info', `透明检查: html=${background(document.documentElement)} body=${background(document.body)} app=${background(document.getElementById('app'))} 根元素=${background(document.querySelector('.region-selector-view'))}`)
})

