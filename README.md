# ShibaCast

跨平台教学录屏/直播辅助工具

## 功能特性

- ✅ 快捷键可视化（动画显示）
- ✅ 快捷键功能说明（基于预设库）
- ✅ 输入事件时间线记录
- ✅ 字幕导出（SRT/ASS）
- ✅ 摄像头画中画（可拖拽、缩放、裁剪、改变形状）

## 技术栈

- **Desktop Shell**: Tauri v2
- **UI**: Vue 3 + TypeScript + Vite
- **Backend**: Rust
- **状态管理**: Pinia
- **路由**: Vue Router

## 项目结构

```
ShibaCast/
├── src/                    # 前端代码
│   ├── app/               # 主窗口应用
│   ├── overlay/           # Overlay 窗口
│   ├── shared/            # 共享代码
│   │   ├── types/         # TypeScript 类型定义
│   │   ├── ipc/           # IPC 通信封装
│   │   └── stores/        # Pinia stores
│   └── router/            # 路由配置
├── src-tauri/             # Rust 后端
│   ├── src/
│   │   ├── core/          # 核心模块
│   │   │   ├── app_state.rs
│   │   │   ├── event_bus.rs
│   │   │   ├── timeline/  # 时间线模块
│   │   │   └── preset/    # 预设库模块
│   │   ├── platform/      # 平台相关
│   │   │   ├── keyboard_hook/  # 键盘监听
│   │   │   ├── active_app/     # 前台应用识别
│   │   │   ├── permissions/   # 权限管理
│   │   │   └── window_ext/     # 窗口扩展
│   │   ├── services/      # 业务服务
│   │   │   ├── session_service.rs
│   │   │   ├── overlay_service.rs
│   │   │   └── export_service.rs
│   │   └── commands/      # Tauri commands
│   └── Cargo.toml
├── presets/               # 预设库文件
├── sessions/              # 会话数据（自动生成）
└── exports/                # 导出文件（自动生成）
```

## 开发

### 前置要求

- Node.js 18+
- Rust 1.70+
- Tauri CLI: `npm install -g @tauri-apps/cli`

### 安装依赖

```bash
npm install
```

### 开发模式

```bash
npm run tauri:dev
```

### 构建

```bash
npm run tauri:build
```

## 使用说明

### 1. 启动监听

点击"开始监听"按钮，ShibaCast 将开始记录键盘事件。

### 2. 显示 Overlay

点击"显示 Overlay"按钮，将显示透明置顶的键显窗口。

### 3. 导入预设

在"预设管理"面板中，点击"导入预设"选择预设 JSON 文件。

### 4. 导出字幕

在"导出"面板中，输入会话 ID 并点击"导出 SRT"。

## 预设文件格式

预设文件为 JSON 格式，示例：

```json
{
  "preset_id": "vscode-default",
  "name": "Visual Studio Code 默认快捷键",
  "app_id": "com.microsoft.VSCode",
  "platform": "macos",
  "mappings": [
    {
      "keys": "Ctrl+K",
      "label": "Toggle Comment",
      "action_id": "editor.action.commentLine",
      "tags": ["editor", "comment"]
    }
  ]
}
```

## 数据文件

- `settings.json`: 用户设置
- `presets/*.json`: 预设库
- `sessions/<date>/timeline.jsonl`: 事件时间线
- `exports/<session>/subtitles.srt`: 导出字幕

## 平台支持

- ✅ Windows
- ✅ macOS
- ⚠️ Linux (X11 支持，Wayland 可能有限制)

## 许可证

MIT

