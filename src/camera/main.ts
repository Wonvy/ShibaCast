import { createApp } from 'vue'
import { installErrorLogging } from '../shared/diagnostics'
import CameraView from './CameraView.vue'

// 这个窗口里未处理的报错写进日志文件，方便排查
installErrorLogging()

createApp(CameraView).mount('#app')
