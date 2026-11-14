<div align="center">

<img src="docs/images/icon.png" width="112" alt="ShibaCast">

# ShibaCast

**录屏时自动记下每一次点击和快捷键，录完直接得到带镜头缩放的教学视频。**

[English](README.en.md) · 简体中文

[下载安装包](https://github.com/Wonvy/ShibaCast/releases) · [技术说明](docs/technical-notes.md)

![ShibaCast 录屏编辑器](docs/images/editor.png)

</div>

## ShibaCast 是什么

ShibaCast 是一款面向教程、课程和产品演示的录屏工具，支持 Windows 和 macOS。

普通录屏只保存画面。ShibaCast 在录制的同时，把鼠标位置、点击和快捷键单独记录下来。停止录制后，它会根据这些操作自动生成一份可编辑的工程：画面在你点击的地方放大，鼠标沿平滑的轨迹移动，按过的快捷键显示在画面上。你可以在时间轴上逐项调整，再导出成 MP4。

## 界面一览

| 录屏 | 视频库 |
|:---:|:---:|
| ![录屏面板](docs/images/recording.png) | ![视频库](docs/images/library.png) |
| 选择全屏、区域或窗口，设置分辨率、帧率和音频源 | 录好的视频集中管理，点击即可进入编辑器 |

| 录屏编辑器 | 首次启动的环境检查 |
|:---:|:---:|
| ![录屏编辑器](docs/images/editor.png) | ![环境检查](docs/images/setup.png) |
| 缩放、鼠标、快捷键、文字、音频各占一条轨道 | 缺少权限或 FFmpeg 时，逐项告诉你怎么解决 |

| 英文界面 · 亮色主题 | |
|:---:|:---:|
| ![英文亮色的录制页](docs/images/recording-en-light.png) | ![英文亮色的视频库](docs/images/library-en-light.png) |
| 在“设置 > 通用”里切换语言和主题 | 也可以导入自己翻译的语言文件 |

> 截图由 `scripts/capture-screenshots.mjs` 生成：加载应用的真实界面，数据为示例数据。

## 主要功能

### 录制

- **三种范围**：全屏、自定义区域、指定窗口。
- **画质**：原始尺寸、1080p、1440p、2160p，最高 60 帧；实际帧率取决于电脑性能。
- **鼠标与画面分离**：鼠标不烧进视频，后期可以换外观、调大小、加点击效果。
- **操作记录**：鼠标移动、左右键点击和快捷键都带时间戳保存。
- **音频**：系统声音和麦克风都可以录，各自保存为独立音轨。macOS 上录系统声音需要 macOS 13 及以上。
- **倒计时、暂停与计时**：开始前可以倒数 3、5 或 10 秒；录制中可以暂停和继续，已录时长显示在主窗口，macOS 上还显示在菜单栏。Windows 上有一个不会被录进画面的悬浮控制条。
- **摄像头画中画**：录制时在屏幕上显示一个摄像头小窗（圆形或方形，可拖动），它会和屏幕一起录进视频。

### 编辑

- **自动镜头**：根据点击位置自动生成放大、停留和平滑过渡，连续点击在同一区域时合并为一段。
- **时间轴**：缩放、鼠标、快捷键、文字、音频分轨显示，拖动片段调整时间，拖动两端调整长度。
- **鼠标效果**：统一箭头、圆点或十字外观，点击波纹可分别设置左右键的样式、颜色和大小。
- **快捷键提示**：按下的组合键显示在画面上，例如 `Ctrl + C`。
- **文字与手动放大**：在画面上框选放大区域，或添加文字说明。
- **导出**：导出 MP4 或 GIF，有高质量、均衡、小文件等预设，导出时显示预计剩余时间。预览和导出使用同一个渲染器，所见即所得；不会覆盖原始录屏。

### 视频库

- **缩略图网格或列表**，按时间分组，支持搜索和按时间、名称、大小排序。
- **重命名和批量删除**：重命名时鼠标、键盘记录和工程文件会一起改名；删除时一并清理。

### 语言与主题

- **中文 / 英文**：在“设置 > 通用”里切换，主窗口、编辑器、悬浮窗、托盘菜单和报错提示都会跟着变。
- **翻译成其它语言**：导出语言文件（XML，格式与 Android 的 `strings.xml` 相同），翻译后再导入，就能在语言列表里选择。没翻译的条目显示英文。
- **亮色 / 暗色主题**：可跟随系统，也可固定为浅色或深色。编辑器和悬浮窗始终是深色。

### 问题反馈

- **导出诊断信息**：“设置 > 通用 > 问题反馈”里可以把软件版本、系统和显示器信息、各窗口状态和最近的日志导出成一个文本文件。界面显示不正常时，也可以从系统托盘菜单的“导出诊断信息到桌面”导出，或者带参数 `--export-diagnostics` 启动程序。
- 文件里不包含录制的视频内容。

### 其它

- **按键显示悬浮窗**：演示或直播时实时显示当前按键。
- **快捷键预设**：为不同软件导入快捷键说明，按键时显示对应的功能名称。

## 下载与安装

到 [Releases](https://github.com/Wonvy/ShibaCast/releases) 页面下载对应系统的安装包。安装包自带 FFmpeg，不需要另外安装。

| 系统 | 安装包 | 说明 |
|---|---|---|
| Windows 10/11（64 位） | `ShibaCast_x.y.z_x64-setup.exe` | 双击安装 |
| macOS（Apple 芯片） | `ShibaCast_x.y.z_aarch64.dmg` | 打开后把 ShibaCast 拖到“应用程序” |

**macOS 首次打开**

1. 安装包没有 Apple 签名。如果系统提示“已损坏”或“无法验证开发者”，在终端运行一次：
   ```bash
   xattr -cr /Applications/ShibaCast.app
   ```
2. 打开 ShibaCast，按窗口顶部“环境检查”的提示，在系统设置里打开“屏幕录制”和“输入监控”两个开关。
3. 点“重启 ShibaCast”，权限生效后就可以录制。

## 快速上手

1. 打开 ShibaCast，在“录制”页选择录制范围和音频源。
2. 点“开始录制”，照常操作电脑。
3. 点“停止并保存”。ShibaCast 会自动分析点击并生成编辑工程。
4. 在“视频库”里点开这段录屏，进入编辑器调整镜头、鼠标效果和快捷键提示。
5. 点“导出”，得到最终的 MP4 或 GIF。

## 平台支持

| 功能 | Windows | macOS |
|---|:---:|:---:|
| 全屏 / 区域 / 窗口录制 | ✅ | ✅ |
| 鼠标、快捷键记录 | ✅ | ✅ |
| 编辑与导出 | ✅ | ✅ |
| 麦克风 | ✅ | ✅ |
| 系统声音 | ✅ | ✅ 需要 macOS 13 及以上 |
| 多显示器同时录制 | ✅ | ❌ 一次一台 |
| 窗口录制跟随窗口移动 | ✅ | ❌ |
| 采集真实鼠标指针图像 | ✅ | ✅ |

录制中可以暂停和继续，暂停的时间不会进入视频。Linux 目前不支持录屏。

## 从源码构建

需要 Node.js 20+ 和 Rust（stable）。

```bash
npm install
```

准备 FFmpeg：

- macOS（Apple 芯片）：运行 `scripts/fetch-ffmpeg-macos.sh`，或 `brew install ffmpeg`。
- Windows：把 [FFmpeg 8.0.1 essentials](https://github.com/GyanD/codexffmpeg/releases/tag/8.0.1) 解压到 `ffmpeg/ffmpeg-8.0.1-essentials_build/`。

开发运行：

```bash
npm run tauri:dev
```

打包安装包：

```bash
npm run tauri:build
```

测试：

```bash
npm run test:editor
cargo test --manifest-path src-tauri/Cargo.toml
```

### 自动构建

仓库带有 GitHub Actions 流程（`.github/workflows/build.yml`）：

- 推送以 `v` 开头的标签（例如 `v0.2.0`）：自动构建 Windows 和 macOS 安装包，并发布一个附带安装包的 Release。
- 在 Actions 页面手动运行 “Build installers”：只构建，安装包可在该次运行的 Artifacts 里下载。

## 技术栈

Tauri 2 · Rust · Vue 3 · TypeScript · Vite · FFmpeg

更多实现细节见 [技术说明](docs/technical-notes.md)。

## 许可证

MIT
