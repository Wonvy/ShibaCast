import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'path'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  clearScreen: false,
  server: {
    port: 16543,
    strictPort: true, // 严格使用指定端口，确保与 Tauri 配置一致
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        'region-selector': path.resolve(__dirname, 'region-selector.html'),
        overlay: path.resolve(__dirname, 'overlay.html'),
        'screencast-keys': path.resolve(__dirname, 'screencast-keys.html'),
        'video-player': path.resolve(__dirname, 'video-player.html'),
        'record-bar': path.resolve(__dirname, 'record-bar.html'),
        camera: path.resolve(__dirname, 'camera.html'),
        countdown: path.resolve(__dirname, 'countdown.html'),
      },
    },
  },
  optimizeDeps: {
    include: ['monaco-editor'],
  },
})

