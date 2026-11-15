import { createApp } from 'vue'
import { installErrorLogging, logToFile } from '../shared/diagnostics'
import RegionSelectorView from './views/RegionSelectorView.vue'

// 不导入全局样式，避免影响区域选择器的透明背景
// 这个窗口里未处理的报错写进日志文件，方便排查
installErrorLogging()

createApp(RegionSelectorView).mount('#app')

// 透明窗口靠显卡合成。把显卡加速的状态记进日志：整屏变白通常发生在显卡加速不可用或中途丢失的时候。
try {
  const probe = document.createElement('canvas')
  const gl = probe.getContext('webgl', { failIfMajorPerformanceCaveat: true }) as WebGLRenderingContext | null
  if (!gl) logToFile('warn', '显卡加速不可用（网页内核在用软件渲染）：透明窗口可能显示成不透明的白色')
  else {
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    logToFile('info', `显卡加速可用: ${info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '(未知显卡)'}`)
    probe.addEventListener('webglcontextlost', () => logToFile('warn', '显卡连接丢失（驱动重置、远程连接或切换显示模式）：透明窗口可能暂时变白'))
    probe.addEventListener('webglcontextrestored', () => logToFile('info', '显卡连接已恢复'))
    // 留着这个画布，才能收到之后的丢失 / 恢复通知
    ;(window as unknown as { __gpuProbe?: HTMLCanvasElement }).__gpuProbe = probe
  }
} catch (error) { logToFile('warn', `检查显卡加速时出错: ${String(error)}`) }

// 这个窗口应该是全透明的。把实际算出来的背景色记进日志：出现“整屏变白 / 变黑”时，
// 可以分清是页面本身不透明，还是窗口或网页内核没有按透明处理。
requestAnimationFrame(() => {
  const background = (element: Element | null) => (element ? getComputedStyle(element).backgroundColor : '(无)')
  logToFile('info', `透明检查: html=${background(document.documentElement)} body=${background(document.body)} app=${background(document.getElementById('app'))} 根元素=${background(document.querySelector('.region-selector-view'))}`)
})

