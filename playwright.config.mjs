import { defineConfig } from '@playwright/test'
import os from 'node:os'
import path from 'node:path'

export default defineConfig({
  testDir: './tests',
  testMatch: ['editor-ui.spec.mjs', 'recording-ui.spec.mjs', 'live-hud.spec.mjs', 'font-size.spec.mjs'],
  fullyParallel: false,
  workers: 1,
  timeout: 90000,
  expect: { timeout: 10000 },
  outputDir: process.env.EDITOR_UI_OUTPUT_DIR || path.join(os.tmpdir(), 'shibacast-editor-ui-results'),
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:16543',
    channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chromium'),
    headless: true,
    // 测试按中文按钮名查找；界面语言跟随浏览器语言，所以固定为中文
    locale: 'zh-CN',
    viewport: { width: 1280, height: 900 },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1',
    url: 'http://127.0.0.1:16543/video-player.html',
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
  },
})
