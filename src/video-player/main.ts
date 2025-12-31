import { createApp } from 'vue'
import { createPinia } from 'pinia'
import VideoPlayer from './VideoPlayer.vue'
import '../style.css'

const app = createApp(VideoPlayer)
app.use(createPinia())
app.mount('#app')

