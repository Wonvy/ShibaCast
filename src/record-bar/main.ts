import { createApp } from 'vue'
import { installErrorLogging } from '../shared/diagnostics'
import RecordBar from './RecordBar.vue'

// 这个窗口里未处理的报错写进日志文件，方便排查
installErrorLogging()

createApp(RecordBar).mount('#app')
