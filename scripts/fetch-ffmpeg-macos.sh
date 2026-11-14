#!/bin/bash
# 下载 macOS (Apple 芯片) 版 FFmpeg / FFprobe 到项目的 ffmpeg/bin/。
# 开发运行和打包安装包（tauri.macos.conf.json 的 resources）都从这里取。
# 来源是第三方构建站点 ffmpeg.martin-riedl.de；下载后按下面固定的 SHA256 校验。
set -euo pipefail

BASE="https://ffmpeg.martin-riedl.de/download/macos/arm64/1789931890_9.0.2"
SHA_FFMPEG="c8ed4c4e6978a03c485edbfe4e0a5dc2380f8a30bba5150531b31b094492d924"
SHA_FFPROBE="fcbe839537485eaee7a7a8bc5cbc0f90d53617e80943e8a5b2e31cb851197ea6"

if [ "$(uname -s)" != "Darwin" ] || [ "$(uname -m)" != "arm64" ]; then
  echo "这个脚本只适用于 Apple 芯片的 Mac。Intel Mac 请运行 brew install ffmpeg。" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/ffmpeg/bin"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$DEST"

fetch() {
  local name="$1" expected="$2"
  echo "下载 $name ..."
  curl -fsSL -o "$TMP/$name.zip" "$BASE/$name.zip"
  local actual
  actual="$(shasum -a 256 "$TMP/$name.zip" | cut -d' ' -f1)"
  if [ "$actual" != "$expected" ]; then
    echo "$name 校验失败：期望 $expected，实际 $actual" >&2
    exit 1
  fi
  unzip -o -q "$TMP/$name.zip" -d "$DEST"
  chmod +x "$DEST/$name"
}

fetch ffmpeg "$SHA_FFMPEG"
fetch ffprobe "$SHA_FFPROBE"
"$DEST/ffmpeg" -hide_banner -version | head -1
echo "已安装到 $DEST"
