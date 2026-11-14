/// <reference types="vite/client" />
// Development-only browser shell. The editor is the production Vue component;
// native recording/export is deliberately unavailable in this preview.
import { createApp, h } from 'vue'
import '../shared/ui/controls.css'
import RecordingEditor from '../app/components/RecordingEditor.vue'

if (!import.meta.env.DEV) throw new Error('界面调试页仅在开发服务器中提供')
const sourcePath = '界面调试示例.mp4'
const projectPath = '界面调试示例.shibacast.json'
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const events = [
  { event_type: 'move', x: 80, y: 180, timestamp: 0, cursor_state: 'arrow' },
  { event_type: 'click', button: 'left', x: 128, y: 108, timestamp: 700 },
  { event_type: 'move', x: 165, y: 130, timestamp: 900 },
  { event_type: 'move', x: 170, y: 175, timestamp: 1050 },
  { event_type: 'drag_end', button: 'left', x: 220, y: 190, timestamp: 1200 },
  { event_type: 'click', button: 'left', x: 512, y: 108, timestamp: 2000, cursor_state: 'hand' },
  { event_type: 'drag_end', button: 'left', x: 512, y: 108, timestamp: 2100 },
  { event_type: 'right_click', button: 'right', x: 320, y: 252, timestamp: 3500, cursor_state: 'arrow' },
  { event_type: 'drag_end', button: 'right', x: 320, y: 252, timestamp: 3600 },
]
const keys = [
  { key: 'ControlLeft', is_down: true, timestamp_ms: 2050 },
  { key: 'ControlLeft', is_down: false, timestamp_ms: 3450 },
  { key: 'ShiftLeft', is_down: true, timestamp_ms: 3700 },
  { key: 'ShiftLeft', is_down: false, timestamp_ms: 4600 },
  { key: 'AltLeft', is_down: true, timestamp_ms: 1200 },
  { key: 'AltLeft', is_down: false, timestamp_ms: 1650 },
  { key: 'ControlLeft+C', is_down: true, timestamp_ms: 2150 },
  { key: 'ControlLeft+C', is_down: false, timestamp_ms: 3350 },
  { key: 'ShiftLeft+R', is_down: true, timestamp_ms: 3800 },
  { key: 'ShiftLeft+R', is_down: false, timestamp_ms: 4500 },
]
let callback = 1
const browserWindow = window as unknown as Record<string, unknown>
browserWindow.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
browserWindow.__TAURI_INTERNALS__ = {
  convertFileSrc: () => `${location.origin}/__debug-preview.mp4`,
  transformCallback: () => callback++, unregisterCallback() {},
  async invoke(command: string, args: Record<string, any> = {}) {
    if (command.startsWith('plugin:event|')) return 1
    if (command === 'load_editor_source') return { videoPath: sourcePath, width: 640, height: 360, duration: 5, fps: 30,
      cursorBaked: false, mouseEvents: copy(events), keyboardEvents: copy(keys), capture: null, audioTracks: 0 }
    if (command === 'plugin:dialog|open') return args.options.title.includes('工程') ? projectPath : sourcePath
    if (command === 'plugin:dialog|save') {
      if (args.options.title.includes('导出')) throw new Error('浏览器预览不导出视频，请在桌面应用中导出。')
      return projectPath
    }
    if (command === 'save_editor_project') { localStorage.setItem(`editor-preview:${args.path}`, JSON.stringify(args.project)); return args.path }
    if (command === 'load_editor_project') {
      const saved = localStorage.getItem(`editor-preview:${args.path}`)
      if (!saved) throw new Error('尚无已保存的浏览器调试工程')
      return JSON.parse(saved)
    }
    throw new Error('此功能需要在 ShibaCast 桌面应用中使用。')
  },
}
createApp({ render: () => h('div', { class: 'preview-shell' }, [
  h('div', { class: 'preview-banner', title: '浏览器界面预览，使用示例录屏。更改保存在此浏览器；实际录屏和导出请使用桌面应用。' }, '界面预览 · 示例录屏'),
  h(RecordingEditor, { videoPath: sourcePath }),
]) }).mount('#app')
const style = document.createElement('style')
style.textContent = 'html,body,#app{margin:0;width:100%;height:100%;overflow:hidden}.preview-shell{height:100%;display:flex;flex-direction:column}.preview-banner{padding:5px 12px;background:#293747;color:#b6cde6;font:12px/1.5 "Segoe UI",sans-serif;flex-shrink:0}.preview-shell>.recording-editor{flex:1;min-height:0;height:auto}'
document.head.append(style)
