// 系统自带的壁纸：列出来给舞台背景挑选。图片还在系统文件夹里，工程只记录位置，不会复制。
import { ref } from 'vue'
import { convertFileSrc, invoke } from '@tauri-apps/api/core'

export interface SystemWallpaper { path: string; name: string; current: boolean }

export const systemWallpapers = ref<SystemWallpaper[] | null>(null)
let loading: Promise<void> | null = null
/** 读一次就够了；读不到时当作没有。 */
export function loadSystemWallpapers(): Promise<void> {
  return loading ??= invoke<SystemWallpaper[]>('list_system_wallpapers').then(list => { systemWallpapers.value = list ?? [] }, () => { systemWallpapers.value = [] })
}
export const isSystemWallpaper = (path: string) => Boolean(systemWallpapers.value?.some(item => item.path === path))

const THUMB_WIDTH = 144, THUMB_HEIGHT = 90
const thumbs = new Map<string, HTMLCanvasElement | null>()
let queue: Promise<unknown> = Promise.resolve()

/** 系统壁纸大多是 4K 图：一张张解码成小图再放掉，同时解码几十张会占掉很多内存。 */
function thumbnail(path: string): Promise<HTMLCanvasElement | null> {
  const task = queue.then(async () => {
    const known = thumbs.get(path)
    if (known !== undefined) return known
    let small: HTMLCanvasElement | null = null
    try {
      const image = new Image()
      image.src = convertFileSrc(path)
      await image.decode()
      small = document.createElement('canvas'); small.width = THUMB_WIDTH; small.height = THUMB_HEIGHT
      const ctx = small.getContext('2d')!, scale = Math.max(THUMB_WIDTH / image.naturalWidth, THUMB_HEIGHT / image.naturalHeight)
      const width = image.naturalWidth * scale, height = image.naturalHeight * scale
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, (THUMB_WIDTH - width) / 2, (THUMB_HEIGHT - height) / 2, width, height)
      image.src = ''
    } catch { small = null }
    thumbs.set(path, small)
    return small
  })
  queue = task.catch(() => null)
  return task
}

/** 用法：`<canvas :ref="el => drawWallpaperThumb(el, path)">` */
export async function drawWallpaperThumb(element: unknown, path: string) {
  if (!(element instanceof HTMLCanvasElement) || element.dataset.path === path) return
  element.dataset.path = path
  const small = thumbs.get(path) ?? await thumbnail(path)
  if (!small || element.dataset.path !== path) return
  element.width = THUMB_WIDTH; element.height = THUMB_HEIGHT
  element.getContext('2d')?.drawImage(small, 0, 0)
}
