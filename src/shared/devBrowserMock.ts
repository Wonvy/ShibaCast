// 仅在纯浏览器开发预览（非 Tauri 桌面容器）中提供轻量 IPC 兜底，方便在浏览器面板直接调试主界面 UI。
export function installDevBrowserMock(): void {
  if (typeof window === 'undefined') return
  const win = window as unknown as Record<string, unknown>
  if ('__TAURI_INTERNALS__' in win) return
  win.__SHIBACAST_BROWSER_MOCK__ = true

  let callbackId = 1
  const callbacks = new Map<number, (payload: unknown) => void>()
  const eventListeners = new Map<string, Set<number>>()
  const emitMockEvent = (event: string, payload: unknown) => {
    const handlers = eventListeners.get(event)
    if (!handlers) return
    for (const id of handlers) {
      callbacks.get(id)?.({ event, payload, id })
    }
  }
  // 供界面测试模拟后端主动发来的事件（例如全局快捷键）
  win.__shibacastMockEmit = emitMockEvent

  let mockRecording = false
  let mockPaused = false
  let mockOutputPath: string | null = null
  const mockVideos = [
    {
      path: 'recordings/demo_showcase.mp4',
      name: 'demo_showcase.mp4',
      size: 14_820_352,
      modified: Date.now() - 15 * 60 * 1000,
      hasMouseData: true,
      mouseDataPath: 'recordings/demo_showcase.mouse.json',
    },
    {
      path: 'recordings/product_walkthrough.mp4',
      name: 'product_walkthrough.mp4',
      size: 28_410_112,
      modified: Date.now() - 26 * 3600 * 1000,
      hasMouseData: true,
      mouseDataPath: 'recordings/product_walkthrough.mouse.json',
    },
  ]

  win.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener(event: string, id: number) {
      eventListeners.get(event)?.delete(id)
    },
  }

  const mockPresets = [
    {
      preset_id: 'system-default',
      name: '系统通用快捷键',
      app_name: 'Windows / macOS',
      exe_path: '',
      enabled: true,
      mappings: [
        { keys: 'Ctrl+C', label: '复制', description: '复制所选内容' },
        { keys: 'Ctrl+V', label: '粘贴', description: '粘贴剪贴板内容' },
        { keys: 'Ctrl+S', label: '保存', description: '保存当前文件' },
        { keys: 'Ctrl+Z', label: '撤销', description: '撤销上一步操作' },
      ],
    },
    {
      preset_id: 'vscode-preset',
      name: 'VS Code / Cursor',
      app_name: 'Code Editor',
      exe_path: 'cursor.exe',
      enabled: true,
      mappings: [
        { keys: 'Ctrl+P', label: '快速打开文件' },
        { keys: 'Ctrl+Shift+P', label: '命令面板' },
      ],
    },
  ]

  let mockSettings: Record<string, unknown> = {
    show_overlay: false,
    show_screencast_keys: false,
    display_duration_ms: 1500,
    fade_out_duration_ms: 300,
    max_display_count: 3,
    style: 'default',
    mouse_style: 'dark',
  }

  win.__TAURI_INTERNALS__ = {
    convertFileSrc: (filePath: string) => {
      if (!filePath || filePath.endsWith('.mp4')) return `${location.origin}/__debug-preview.mp4`
      return filePath
    },
    transformCallback: (fn: (payload: unknown) => void) => {
      const id = callbackId++
      callbacks.set(id, fn)
      return id
    },
    unregisterCallback: (id: number) => {
      callbacks.delete(id)
    },
    async invoke(command: string, args: Record<string, unknown> = {}) {
      if (command === 'plugin:event|listen') {
        const event = String(args.event || '')
        const handler = Number(args.handler)
        if (event && Number.isFinite(handler)) {
          let set = eventListeners.get(event)
          if (!set) {
            set = new Set<number>()
            eventListeners.set(event, set)
          }
          set.add(handler)
        }
        return handler || 1
      }
      if (command === 'plugin:event|unlisten') {
        const event = String(args.event || '')
        const id = Number(args.eventId ?? args.id)
        if (event && Number.isFinite(id)) eventListeners.get(event)?.delete(id)
        return null
      }
      if (command.startsWith('plugin:event|')) return 1
      if (command === 'plugin:app|version') return '0.4.12'
      if (command === 'plugin:window|is_maximized' || command.startsWith('plugin:window|')) return false
      if (command === 'plugin:updater|check') return null
      if (command === 'update_supported') return true
      if (command === 'update_check') return null
      if (command === 'plugin:dialog|open' || command === 'plugin:dialog|save') return null

      switch (command) {
        case 'get_recording_status':
          return { recording: mockRecording, paused: mockPaused, output_path: mockOutputPath, capture_rect: null, busy: false }
        case 'start_recording': {
          const req = (args.request || {}) as { output_path?: string }
          mockRecording = true
          mockPaused = false
          mockOutputPath = req.output_path || `recordings/recording_${Date.now()}.mp4`
          emitMockEvent('recording-state-changed', { recording: true, paused: false })
          return null
        }
        case 'stop_recording': {
          const finishedPath = mockOutputPath || `recordings/recording_${Date.now()}.mp4`
          mockRecording = false
          mockPaused = false
          mockOutputPath = null
          const normalized = finishedPath.replace(/\\/g, '/')
          const name = normalized.slice(normalized.lastIndexOf('/') + 1)
          mockVideos.unshift({
            path: finishedPath,
            name,
            size: 9_642_180,
            modified: Date.now(),
            hasMouseData: true,
            mouseDataPath: `${finishedPath}.mouse.json`,
          })
          emitMockEvent('recording-state-changed', { recording: false, paused: false })
          emitMockEvent('recording-stopped', { output_path: finishedPath })
          return null
        }
        case 'set_recording_ui_state': {
          mockPaused = Boolean(args.paused)
          emitMockEvent('recording-state-changed', { recording: mockRecording, paused: mockPaused })
          return null
        }
        case 'load_editor_source': {
          const videoPath = String(args.videoPath || args.path || mockVideos[0]?.path || 'recordings/demo_showcase.mp4')
          return {
            videoPath,
            width: 1920,
            height: 1080,
            duration: 6,
            fps: 30,
            cursorBaked: false,
            mouseEvents: [],
            keyboardEvents: [],
          }
        }
        case 'save_editor_project':
          return String(args.path || '')
        case 'get_setup_status':
          return {
            platform: 'windows',
            tools: [{ name: 'ffmpeg', available: true, path: 'ffmpeg', version: '7.0' }],
            permissions: [],
            audio: { system: true, microphone: true },
            ready: true,
          }
        case 'detect_hardware_encoder':
          return 'h264_nvenc'
        case 'resolve_output_folder':
          return String(args.path || 'D:/Videos/ShibaCast')
        case 'get_screens':
          return [
            { id: 1, name: '显示器 1', x: 0, y: 0, width: 2560, height: 1440, is_primary: true },
            { id: 2, name: '显示器 2', x: 2560, y: 0, width: 1920, height: 1080, is_primary: false },
          ]
        case 'get_windows': {
          const mockSvgIcon = (bg: string, fg: string, glyph: string) =>
            `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="${bg}"/><text x="12" y="16" text-anchor="middle" font-family="Segoe UI,sans-serif" font-size="12" font-weight="700" fill="${fg}">${glyph}</text></svg>`)}`
          return [
            {
              id: 'win-1',
              title: 'ShibaCast — UI Preview',
              rect: { x: 120, y: 80, width: 1440, height: 900 },
              is_minimized: false,
              is_maximized: false,
              is_visible: true,
              process_name: 'shibacast.exe',
              icon: mockSvgIcon('#f29a38', '#1a1106', 'S'),
            },
            {
              id: 'win-2',
              title: 'Visual Studio Code',
              rect: { x: 180, y: 100, width: 1600, height: 960 },
              is_minimized: false,
              is_maximized: false,
              is_visible: true,
              process_name: 'Code.exe',
              icon: mockSvgIcon('#007acc', '#ffffff', 'C'),
            },
          ]
        }
        case 'get_apps': {
          const mockSvgIcon = (bg: string, fg: string, glyph: string) =>
            `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="${bg}"/><text x="12" y="16" text-anchor="middle" font-family="Segoe UI,sans-serif" font-size="12" font-weight="700" fill="${fg}">${glyph}</text></svg>`)}`
          return [
            {
              name: 'Visual Studio Code',
              icon: mockSvgIcon('#007acc', '#ffffff', 'C'),
              window_count: 1,
              windows: [{ id: 'win-2', title: 'Visual Studio Code', rect: { x: 180, y: 100, width: 1600, height: 960 }, is_minimized: false, is_maximized: false, is_visible: true }],
            },
            {
              name: 'Google Chrome',
              icon: mockSvgIcon('#22c55e', '#ffffff', 'G'),
              window_count: 2,
              windows: [{ id: 'win-3', title: 'Google Chrome', rect: { x: 140, y: 90, width: 1280, height: 800 }, is_minimized: false, is_maximized: false, is_visible: true }],
            },
          ]
        }
        case 'get_video_list':
          return [...mockVideos]
        case 'open_video_player':
          window.open('/editor-preview.html', '_blank')
          return
        case 'list_presets':
          return mockPresets
        case 'get_active_preset':
          return mockPresets[0]
        case 'get_settings':
          return mockSettings
        case 'update_settings':
          mockSettings = { ...mockSettings, ...((args.patch as Record<string, unknown>) || {}) }
          return
        case 'get_active_app':
          return { app_id: 'shibacast.exe', app_name: 'ShibaCast Preview' }
        case 'get_global_mouse_position':
          return [640, 360]
        default:
          return null
      }
    },
  }
}
