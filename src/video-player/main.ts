import { createApp } from 'vue'
import { installErrorLogging } from '../shared/diagnostics'
import { createPinia } from 'pinia'
import VideoPlayer from './VideoPlayer.vue'
import '../style.css'

// 这个窗口里未处理的报错写进日志文件，方便排查
installErrorLogging()

const app = createApp(VideoPlayer)
app.use(createPinia())
app.mount('#app')

