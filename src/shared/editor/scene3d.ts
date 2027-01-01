import {
  clamp,
  computeVideoContentRect,
  defaultScene3D,
  makeId,
  type CanvasFitMode,
  type ClickClip,
  type Easing,
  type OutroCardSettings,
  type Point,
  type Scene3DBackdrop,
  type Scene3DClip,
  type Scene3DClipPreset,
  type Scene3DPresetId,
  type Scene3DSettings,
  type Scene3DWindowFrame,
} from './model'
import { wallpaperCanvas, wallpaperInfo } from './wallpapers'

export interface ResolvedPose3D {
  rotateX: number
  rotateY: number
  rotateZ: number
  orthographic: boolean
  perspective: number
  scale: number
  offsetX: number
  offsetY: number
  cornerRadius: number
  shadow: number
  bezel: boolean
  windowFrame: Scene3DWindowFrame
  backdrop: Scene3DBackdrop
  backgroundColor: string
  backgroundColorEnd: string
  backgroundAngle: number
  backgroundImage?: string
  wallpaper?: string
  backgroundBlur: number
  backgroundDim: number
  /** 瞬时屏幕空间微运动模糊矢量（静止或慢速呼吸时为 undefined，保持文字 100% 锐利） */
  motionBlur?: { x: number; y: number; radial: number }
  /** 三维舞台的展开程度（0 ~ 1）：局部三维片段从平面画面升起 / 落回时小于 1，其余时候不填 */
  presence?: number
}

export interface Projector3D {
  pose: ResolvedPose3D
  width: number
  height: number
  /** 镜头放大倍数：整块三维屏幕（画面、边框、圆角、投影）一起放大 */
  zoom: number
  /** 舞台中心在画布上的像素位置，镜头焦点始终落在这里 */
  centerX: number
  centerY: number
  /** 放大之后整块屏幕的宽高（像素，未计透视） */
  quadW: number
  quadH: number
  focal: number
  /** 平面画面时录屏所在的矩形（像素） */
  contentRect: { x: number; y: number; w: number; h: number }
  /** 将录屏画面上的归一化坐标 [0,1]² 投影到画布像素坐标，同时返回透视齐次分量 w */
  projectPoint: (u: number, v: number) => { x: number; y: number; w: number; z: number }
  /** 将画布像素坐标反解回录屏画面上的归一化坐标 [0,1]²（精确射线-平面求交） */
  unprojectPixel: (px: number, py: number) => Point
}

export const SCENE3D_PRESET_CONFIGS: Record<Exclude<Scene3DPresetId, 'custom'>, Partial<Scene3DSettings>> = {
  off: { enabled: false, preset: 'off', motion: 'none' },
  cinema: {
    enabled: true,
    preset: 'cinema',
    motion: 'cinema',
    motionStrength: 0.65,
    motionSpeed: 1,
    rotateX: 6,
    rotateY: 15,
    rotateZ: 0,
    perspective: 1080,
    scale: 0.85,
    followIntensity: 0.25,
  },
  orbit: {
    enabled: true,
    preset: 'orbit',
    motion: 'orbit',
    motionStrength: 0.65,
    motionSpeed: 1,
    rotateX: 8,
    rotateY: 4,
    rotateZ: 0,
    perspective: 1080,
    scale: 0.84,
    followIntensity: 0.14,
  },
  intro: {
    enabled: true,
    preset: 'intro',
    motion: 'intro',
    motionStrength: 0.72,
    motionSpeed: 1,
    rotateX: 20,
    rotateY: 18,
    rotateZ: -2,
    perspective: 1050,
    scale: 0.82,
    followIntensity: 0.08,
  },
  swing: {
    enabled: true,
    preset: 'swing',
    motion: 'swing',
    motionStrength: 0.65,
    motionSpeed: 1,
    rotateX: 7,
    rotateY: 18,
    rotateZ: 0,
    perspective: 1080,
    scale: 0.84,
    followIntensity: 0.12,
  },
  left: {
    enabled: true,
    preset: 'left',
    motion: 'none',
    rotateX: 6,
    rotateY: 18,
    rotateZ: 0,
    perspective: 1100,
    scale: 0.84,
    followIntensity: 0.15,
  },
  right: {
    enabled: true,
    preset: 'right',
    motion: 'none',
    rotateX: 6,
    rotateY: -18,
    rotateZ: 0,
    perspective: 1100,
    scale: 0.84,
    followIntensity: 0.15,
  },
  isometric: {
    enabled: true,
    preset: 'isometric',
    motion: 'none',
    rotateX: 22,
    rotateY: -16,
    rotateZ: 3,
    perspective: 1050,
    scale: 0.8,
    followIntensity: 0.1,
  },
  float: {
    enabled: true,
    preset: 'float',
    motion: 'none',
    rotateX: 14,
    rotateY: 0,
    rotateZ: 0,
    perspective: 1000,
    scale: 0.85,
    followIntensity: 0.12,
  },
  follow: {
    enabled: true,
    preset: 'follow',
    motion: 'none',
    rotateX: 4,
    rotateY: 0,
    rotateZ: 0,
    perspective: 1050,
    scale: 0.85,
    followIntensity: 0.78,
  },
}

export const SCENE3D_CLIP_PRESET_POSES: Record<
  Exclude<Scene3DClipPreset, 'custom'>,
  { rotateX: number; rotateY: number; rotateZ: number; scale: number }
> = {
  left: { rotateX: 7, rotateY: 19, rotateZ: 0, scale: 0.84 },
  right: { rotateX: 7, rotateY: -19, rotateZ: 0, scale: 0.84 },
  isometric: { rotateX: 22, rotateY: -16, rotateZ: 3, scale: 0.8 },
  float: { rotateX: 16, rotateY: 0, rotateZ: 0, scale: 0.85 },
  flat: { rotateX: 0, rotateY: 0, rotateZ: 0, scale: 0.94 },
}

export function createScene3DClip(
  start: number,
  length: number,
  preset: Exclude<Scene3DClipPreset, 'custom'> = 'left',
): Scene3DClip {
  const safeStart = Math.max(0, start)
  const safeLength = Math.max(0.2, length)
  const trans = Math.min(0.55, safeLength * 0.34)
  const pose = SCENE3D_CLIP_PRESET_POSES[preset]
  return {
    id: makeId(),
    start: safeStart,
    end: safeStart + safeLength,
    preset,
    rotateX: pose.rotateX,
    rotateY: pose.rotateY,
    rotateZ: pose.rotateZ,
    scale: pose.scale,
    transitionIn: trans,
    transitionOut: trans,
    easing: 'easeInOut',
    origin: 'manual',
    enabled: true,
  }
}

export function applyScene3DClipPreset(
  clip: Scene3DClip,
  preset: Exclude<Scene3DClipPreset, 'custom'>,
): Scene3DClip {
  const pose = SCENE3D_CLIP_PRESET_POSES[preset]
  return {
    ...clip,
    preset,
    rotateX: pose.rotateX,
    rotateY: pose.rotateY,
    rotateZ: pose.rotateZ,
    scale: pose.scale,
    origin: 'manual',
  }
}

export function applyScene3DPreset(current: Scene3DSettings | undefined, presetId: Exclude<Scene3DPresetId, 'custom'>): Scene3DSettings {
  const base = { ...defaultScene3D(), ...(current ?? {}), orthographic: false }
  return { ...base, ...SCENE3D_PRESET_CONFIGS[presetId] }
}

/** 舞台保持正面、完全不倾斜（只加背景、边框或移动位置时用）。 */
export const FLAT_STAGE_POSE: Partial<Scene3DSettings> = { preset: 'custom', motion: 'none', rotateX: 0, rotateY: 0, rotateZ: 0, followIntensity: 0 }

/** 界面上应该点亮哪个效果：会动的按动画算，正对着的算“平面”，手动转过角度的是 custom。 */
export function activeLook3D(scene: Scene3DSettings | undefined): Scene3DPresetId {
  if (!scene?.enabled) return 'off'
  if (scene.motion && scene.motion !== 'none') return scene.motion === 'rise' ? 'intro' : scene.motion
  if (Math.max(Math.abs(scene.rotateX), Math.abs(scene.rotateY), Math.abs(scene.rotateZ)) < 0.5) return 'off'
  return scene.preset === 'off' ? 'custom' : scene.preset ?? 'custom'
}

/** 选“平面”：加过背景、边框或移动过位置时只把画面转正，装饰留着；否则回到原始画面。 */
export function flattenScene3D(scene: Scene3DSettings | undefined): Scene3DSettings {
  const base = scene ?? defaultScene3D()
  const decorated = base.enabled && (base.backdrop !== 'obsidian' || (base.windowFrame ?? 'none') !== 'none' || Boolean(base.offsetX) || Boolean(base.offsetY))
  return decorated ? { ...base, ...FLAT_STAGE_POSE, orthographic: false } : applyScene3DPreset(scene, 'off')
}

/** “倾斜程度” 100% 对应的角度。 */
const FULL_TILT = 36
export const tiltPercent = (pose: { rotateX: number; rotateY: number }) =>
  clamp(Math.round(Math.max(Math.abs(pose.rotateX), Math.abs(pose.rotateY)) / FULL_TILT * 100), 0, 100)
/** 保持倾斜方向不变，只改变程度。 */
export function tiltTo(pose: { rotateX: number; rotateY: number; rotateZ: number }, percent: number) {
  const current = Math.max(Math.abs(pose.rotateX), Math.abs(pose.rotateY))
  const from = current < 0.5 ? { rotateX: 6, rotateY: 18, rotateZ: 0 } : pose
  const factor = clamp(percent, 0, 100) / 100 * FULL_TILT / Math.max(Math.abs(from.rotateX), Math.abs(from.rotateY))
  const scaled = (value: number, limit: number) => clamp(Number((value * factor).toFixed(2)), -limit, limit)
  return { rotateX: scaled(from.rotateX, 45), rotateY: scaled(from.rotateY, 45), rotateZ: scaled(from.rotateZ, 30) }
}

/** C² 二阶连续五次平滑阶跃（6t⁵ - 15t⁴ + 10t³）：起止速度与加速度均为 0，消除启停顿挫。 */
export function smootherstep(t: number): number {
  const x = clamp(t, 0, 1)
  return x * x * x * (x * (x * 6 - 15) + 10)
}

/** 临界阻尼二阶弹簧（ζ = 1）解析时间步：无条件稳定、零超调，目标瞬变时速度保持 C¹ 连续。 */
export function stepCriticallyDampedSpring(
  value: number,
  velocity: number,
  target: number,
  omega: number,
  dt: number,
): [number, number] {
  if (dt <= 0 || omega <= 0) return [target, 0]
  const d0 = value - target
  const exp = Math.exp(-omega * dt)
  const c = velocity + omega * d0
  return [target + (d0 + c * dt) * exp, (velocity - c * omega * dt) * exp]
}

const easeCurve3D = (t: number, easing: Easing): number => {
  const x = clamp(t, 0, 1)
  if (easing === 'linear') return x
  if (easing === 'easeOut') return 1 - Math.pow(1 - x, 4)
  if (easing === 'spring') return x === 0 || x === 1 ? x : 1 - Math.pow(1 - x, 3) * Math.cos(x * Math.PI * 2.2)
  return smootherstep(x)
}

export interface Scene3DFrameContext {
  time?: number
  duration?: number
  clicks?: ReadonlyArray<Pick<ClickClip, 'time' | 'x' | 'y' | 'enabled'>>
  clips?: ReadonlyArray<Scene3DClip>
  clipsEnabled?: boolean
  /** 工程级错峰平滑后的特写回正强度（0 ~ 0.72）；未传时退回基于瞬时 camera.zoom 的无状态计算 */
  zoomFlatten?: number
  /** 焦点瞬时归一化速度（用于微运动模糊与倾侧预判） */
  focusVelocity?: Point
}

interface PoseAngles {
  rotateX: number
  rotateY: number
  rotateZ: number
  scale: number
  followFactor: number
}

// ---------- 智能运镜（cinema）120Hz 确定性临界阻尼弹簧轨迹缓存 ----------
interface CinemaSpringTrajectory {
  key: string
  dt: number
  steps: number
  xs: Float32Array
  ys: Float32Array
}

const cinemaTrajectoryCache: CinemaSpringTrajectory[] = []

function sampleCinemaSpring(
  scene: Scene3DSettings,
  time: number,
  duration: number,
  speed: number,
  clicks?: ReadonlyArray<Pick<ClickClip, 'time' | 'x' | 'y' | 'enabled'>>,
): { targetX: number; targetY: number } {
  const baseSign = scene.rotateY < 0 ? -1 : 1
  const initY = (Math.abs(scene.rotateY) || 14) * baseSign
  const initX = scene.rotateX || 6
  const enabledClicks = (clicks ?? []).filter(c => c.enabled).slice().sort((a, b) => a.time - b.time)
  if (!enabledClicks.length) return { targetX: initX, targetY: initY }

  const keyParts = [
    duration.toFixed(3),
    speed.toFixed(3),
    initX.toFixed(2),
    initY.toFixed(2),
    ...enabledClicks.map(c => `${c.time.toFixed(3)}:${c.x.toFixed(3)}:${c.y.toFixed(3)}`),
  ]
  const key = keyParts.join('|')
  let traj = cinemaTrajectoryCache.find(item => item.key === key)
  if (!traj) {
    // 提前 ~340ms 预判点击方向（比镜头缩放提前约 120ms 启动微侧向引导）
    const anchors = enabledClicks.map((c, idx) => {
      const dx = 0.5 - clamp(c.x, 0, 1)
      const yaw = Math.abs(dx) > 0.07 ? clamp(dx * 38, -20, 20) : (idx % 2 === 0 ? 14 : -14) * baseSign
      const pitch = 5 + (clamp(c.y, 0, 1) - 0.5) * 10
      return { time: Math.max(0, c.time - 0.34), yaw, pitch }
    })

    const dt = Math.max(1 / 120, duration / 18000)
    const steps = Math.max(2, Math.ceil(duration / dt) + 1)
    const xs = new Float32Array(steps)
    const ys = new Float32Array(steps)
    const omega = 5.4 * Math.sqrt(speed)

    let anchorIdx = 0
    let goalX = initX
    let goalY = initY
    while (anchorIdx < anchors.length && anchors[anchorIdx].time <= 0) {
      goalX = anchors[anchorIdx].pitch
      goalY = anchors[anchorIdx].yaw
      anchorIdx++
    }

    let curX = goalX
    let curY = goalY
    let velX = 0
    let velY = 0
    xs[0] = curX
    ys[0] = curY

    for (let i = 1; i < steps; i++) {
      const t = i * dt
      while (anchorIdx < anchors.length && anchors[anchorIdx].time <= t) {
        goalX = anchors[anchorIdx].pitch
        goalY = anchors[anchorIdx].yaw
        anchorIdx++
      }
      ;[curX, velX] = stepCriticallyDampedSpring(curX, velX, goalX, omega, dt)
      ;[curY, velY] = stepCriticallyDampedSpring(curY, velY, goalY, omega, dt)
      xs[i] = curX
      ys[i] = curY
    }

    traj = { key, dt, steps, xs, ys }
    cinemaTrajectoryCache.unshift(traj)
    if (cinemaTrajectoryCache.length > 8) cinemaTrajectoryCache.pop()
  }

  const pos = clamp(time / traj.dt, 0, traj.steps - 1)
  const idx = Math.min(traj.steps - 2, Math.floor(pos))
  const frac = pos - idx
  return {
    targetX: traj.xs[idx] + (traj.xs[idx + 1] - traj.xs[idx]) * frac,
    targetY: traj.ys[idx] + (traj.ys[idx + 1] - traj.ys[idx]) * frac,
  }
}

/** 纯函数计算自动三维运镜姿态（无状态，任意跳帧与逐帧导出完全一致）。 */
function computeAutoMotion3D(scene: Scene3DSettings, time: number, context?: Scene3DFrameContext): PoseAngles {
  const motion = scene.motion ?? 'none'
  const base: PoseAngles = {
    rotateX: scene.rotateX,
    rotateY: scene.rotateY,
    rotateZ: scene.rotateZ,
    scale: scene.scale,
    followFactor: 1,
  }
  if (motion === 'none') return base

  const duration = Math.max(0.5, Number.isFinite(context?.duration) ? (context!.duration as number) : 6)
  const amp = clamp(scene.motionStrength ?? 0.65, 0, 1) / 0.65
  const speed = clamp(scene.motionSpeed ?? 1, 0.2, 3)

  if (motion === 'orbit') {
    const omega = 1.15 * speed
    return {
      rotateX: scene.rotateX + 7.5 * amp * Math.cos(0.72 * omega * time),
      rotateY: scene.rotateY + 15 * amp * Math.sin(omega * time),
      rotateZ: scene.rotateZ + 2.2 * amp * Math.sin(0.5 * omega * time),
      scale: scene.scale + 0.022 * Math.min(1.2, amp) * Math.sin(0.5 * omega * time),
      followFactor: 1,
    }
  }

  if (motion === 'swing') {
    const yawAmp = Math.max(12, Math.abs(scene.rotateY) || 18) * amp
    const wave = Math.tanh(2.1 * Math.sin(0.85 * speed * time)) / Math.tanh(2.1)
    return {
      rotateX: scene.rotateX + 4.5 * amp * Math.cos(1.7 * speed * time),
      rotateY: yawAmp * wave,
      rotateZ: scene.rotateZ - 1.6 * amp * wave,
      scale: scene.scale + 0.015 * Math.min(1.2, amp) * Math.cos(0.85 * speed * time),
      followFactor: 1,
    }
  }

  if (motion === 'intro') {
    const introLen = clamp(1.5 / speed, 0.45, Math.max(0.5, duration * 0.42))
    const env = 1 - smootherstep(clamp(time / introLen, 0, 1))
    const k = clamp(amp, 0.25, 1.4)
    const startX = (scene.rotateX || 20) * k
    const startY = (scene.rotateY || 18) * k
    const startZ = (scene.rotateZ || -2) * k
    const startScale = Math.min(scene.scale, 0.82)
    const endScale = Math.max(scene.scale, 0.92)
    return {
      rotateX: startX * env,
      rotateY: startY * env,
      rotateZ: startZ * env,
      scale: endScale + (startScale - endScale) * env,
      followFactor: 0.2 + 0.8 * env,
    }
  }

  if (motion === 'rise') {
    const riseLen = clamp(1.6 / speed, 0.5, Math.max(0.55, duration * 0.45))
    const env = 1 - easeCurve3D(clamp(time / riseLen, 0, 1), 'easeOut')
    const floatWave = Math.sin(time * 0.95 * speed) * (1 - env * 0.5)
    return {
      rotateX: scene.rotateX + 20 * amp * env + 2.2 * amp * floatWave,
      rotateY: scene.rotateY * (0.55 + 0.45 * (1 - env)) + 3 * amp * Math.cos(time * 0.7 * speed),
      rotateZ: scene.rotateZ,
      scale: scene.scale - 0.08 * Math.min(1.15, amp) * env,
      followFactor: 1,
    }
  }

  // 'cinema'（智能运镜）：三维立入开场 + 临界阻尼弹簧预判点击平滑转向 + 结尾优雅微扬
  const introLen = duration > 0.7 ? Math.min(1.2 / speed, duration * 0.34) : 0
  const introEnv = introLen > 0 ? 1 - easeCurve3D(clamp(time / introLen, 0, 1), 'easeOut') : 0
  const outroLen = duration >= 2.4 ? Math.min(0.95 / speed, duration * 0.24) : 0
  const outroEnv = outroLen > 0 ? smootherstep(clamp((time - (duration - outroLen)) / outroLen, 0, 1)) : 0

  const baseSign = scene.rotateY < 0 ? -1 : 1
  const { targetX, targetY } = sampleCinemaSpring(scene, time, duration, speed, context?.clicks)
  const breathY = 2.4 * Math.sin(time * 1.05 * speed)
  const breathX = 1.5 * Math.cos(time * 0.8 * speed)

  return {
    rotateX: scene.rotateX + (targetX - scene.rotateX + breathX + 12 * introEnv + 7 * outroEnv) * amp,
    rotateY: scene.rotateY + (targetY - scene.rotateY + breathY + 12 * baseSign * introEnv - 6 * baseSign * outroEnv) * amp,
    rotateZ: scene.rotateZ - 1.5 * baseSign * amp * introEnv,
    scale: scene.scale - 0.06 * Math.min(1.15, amp) * introEnv - 0.03 * Math.min(1.15, amp) * outroEnv,
    followFactor: 1,
  }
}

// ---------- 连续跨片段三维姿态状态机（相邻 / 重叠 / 嵌套片段直接平滑衔接到下一姿态，不跌回平面） ----------
interface CompiledClipInterval {
  start: number
  end: number
  clip: Scene3DClip
  inDur: number
  outDur: number
  connectedPrev: boolean
  connectedNext: boolean
}

interface CompiledClipBridge {
  start: number
  end: number
  from: Scene3DClip
  to: Scene3DClip
  easing: Easing
}

interface CompiledScene3DPlan {
  signature: string
  intervals: CompiledClipInterval[]
  bridges: CompiledClipBridge[]
}

const clipPlanCache = new WeakMap<ReadonlyArray<Scene3DClip>, CompiledScene3DPlan>()
const CONNECT_CLIP_GAP = 0.12

function clipSignature(clips: ReadonlyArray<Scene3DClip>): string {
  return clips
    .map(
      c =>
        `${c.id}:${c.enabled ? 1 : 0}:${c.start}:${c.end}:${c.rotateX}:${c.rotateY}:${c.rotateZ}:${c.scale}:${c.offsetX ?? ''}:${c.offsetY ?? ''}:${c.orthographic ? 1 : 0}:${c.transitionIn}:${c.transitionOut}:${c.easing}`,
    )
    .join('|')
}

function compileScene3DPlan(clips: ReadonlyArray<Scene3DClip>): CompiledScene3DPlan {
  const sig = clipSignature(clips)
  const cached = clipPlanCache.get(clips)
  if (cached && cached.signature === sig) return cached

  const enabled = clips
    .map((clip, idx) => ({ clip, idx }))
    .filter(({ clip }) => clip.enabled && clip.end > clip.start + 1e-6)

  if (!enabled.length) {
    const empty: CompiledScene3DPlan = { signature: sig, intervals: [], bridges: [] }
    clipPlanCache.set(clips, empty)
    return empty
  }

  // 按所有起止边界切分为互不重叠的可见区间（重叠时后开始的片段优先，同起点后添加的优先）
  const bounds = Array.from(new Set(enabled.flatMap(({ clip }) => [clip.start, clip.end]))).sort((a, b) => a - b)
  const rawSpans: Array<{ start: number; end: number; clip: Scene3DClip }> = []
  for (let i = 0; i < bounds.length - 1; i++) {
    const s = bounds[i], e = bounds[i + 1]
    if (e - s <= 1e-6) continue
    const mid = (s + e) * 0.5
    let winner: { clip: Scene3DClip; idx: number } | null = null
    for (const item of enabled) {
      if (mid < item.clip.start || mid > item.clip.end) continue
      if (!winner || item.clip.start > winner.clip.start || (item.clip.start === winner.clip.start && item.idx > winner.idx)) {
        winner = item
      }
    }
    if (!winner) continue
    const prev = rawSpans[rawSpans.length - 1]
    if (prev && prev.clip === winner.clip && Math.abs(prev.end - s) <= 1e-6) {
      prev.end = e
    } else {
      rawSpans.push({ start: s, end: e, clip: winner.clip })
    }
  }

  const intervals: CompiledClipInterval[] = rawSpans.map((span, i) => {
    const len = span.end - span.start
    const connectedPrev = i > 0 && span.start - rawSpans[i - 1].end <= CONNECT_CLIP_GAP
    const connectedNext = i + 1 < rawSpans.length && rawSpans[i + 1].start - span.end <= CONNECT_CLIP_GAP
    const hasRightTrans = connectedNext || span.clip.transitionOut > 1e-6
    const inDur = clamp(span.clip.transitionIn, 0, len * (hasRightTrans ? 0.5 : 1))
    const outDur = clamp(span.clip.transitionOut, 0, Math.max(0, len - inDur))
    return {
      start: span.start,
      end: span.end,
      clip: span.clip,
      inDur,
      outDur,
      connectedPrev,
      connectedNext,
    }
  })

  const bridges: CompiledClipBridge[] = []
  for (let i = 0; i < intervals.length - 1; i++) {
    const left = intervals[i]
    const right = intervals[i + 1]
    if (!left.connectedNext) continue
    // 判断重叠覆盖方向：新片段切入（right.clip 在 left 尚未结束时开始） vs 内部片段结束恢复外层片段
    const interruptedByRight = right.clip.start > left.clip.start && right.clip.start < left.clip.end - 1e-6
    const resumingOuterRight = right.clip.start <= left.clip.start && Math.abs(left.end - left.clip.end) <= 1e-6
    const bStart = interruptedByRight ? right.start : left.end - left.outDur
    const bEnd = resumingOuterRight ? left.end : right.start + right.inDur
    bridges.push({
      start: bStart,
      end: Math.max(bStart, bEnd),
      from: left.clip,
      to: right.clip,
      easing: resumingOuterRight ? left.clip.easing : right.clip.easing,
    })
  }

  const plan: CompiledScene3DPlan = { signature: sig, intervals, bridges }
  clipPlanCache.set(clips, plan)
  return plan
}

interface EvaluatedClipPose {
  weight: number
  rotateX: number
  rotateY: number
  rotateZ: number
  scale: number
  offsetX?: number
  offsetY?: number
  orthographic?: boolean
}

function evaluateScene3DClipsContinuous(
  time: number,
  clips: ReadonlyArray<Scene3DClip> | undefined,
  defaultOffsetX: number,
  defaultOffsetY: number,
): EvaluatedClipPose | null {
  if (!clips?.length) return null
  const plan = compileScene3DPlan(clips)
  if (!plan.intervals.length) return null

  for (const bridge of plan.bridges) {
    if (time >= bridge.start && time <= bridge.end) {
      const span = bridge.end - bridge.start
      const u = span > 1e-6 ? easeCurve3D((time - bridge.start) / span, bridge.easing) : 1
      const hasOffsetX = bridge.from.offsetX !== undefined || bridge.to.offsetX !== undefined
      const hasOffsetY = bridge.from.offsetY !== undefined || bridge.to.offsetY !== undefined
      const fromOx = bridge.from.offsetX ?? defaultOffsetX
      const toOx = bridge.to.offsetX ?? defaultOffsetX
      const fromOy = bridge.from.offsetY ?? defaultOffsetY
      const toOy = bridge.to.offsetY ?? defaultOffsetY
      return {
        weight: 1,
        rotateX: bridge.from.rotateX + (bridge.to.rotateX - bridge.from.rotateX) * u,
        rotateY: bridge.from.rotateY + (bridge.to.rotateY - bridge.from.rotateY) * u,
        rotateZ: bridge.from.rotateZ + (bridge.to.rotateZ - bridge.from.rotateZ) * u,
        scale: bridge.from.scale + (bridge.to.scale - bridge.from.scale) * u,
        offsetX: hasOffsetX ? fromOx + (toOx - fromOx) * u : undefined,
        offsetY: hasOffsetY ? fromOy + (toOy - fromOy) * u : undefined,
        orthographic: u < 0.5 ? bridge.from.orthographic : bridge.to.orthographic,
      }
    }
  }

  for (const seg of plan.intervals) {
    if (time < seg.start || time > seg.end) continue
    let weight = 1
    if (!seg.connectedPrev && seg.inDur > 1e-6 && time < seg.start + seg.inDur) {
      weight = Math.min(weight, easeCurve3D((time - seg.start) / seg.inDur, seg.clip.easing))
    }
    if (!seg.connectedNext && seg.outDur > 1e-6 && time > seg.end - seg.outDur) {
      weight = Math.min(weight, 1 - easeCurve3D((time - (seg.end - seg.outDur)) / seg.outDur, seg.clip.easing))
    }
    if (weight <= 1e-4) return null
    return {
      weight: clamp(weight, 0, 1),
      rotateX: seg.clip.rotateX,
      rotateY: seg.clip.rotateY,
      rotateZ: seg.clip.rotateZ,
      scale: seg.clip.scale,
      offsetX: seg.clip.offsetX,
      offsetY: seg.clip.offsetY,
      orthographic: seg.clip.orthographic,
    }
  }

  return null
}

interface CorePoseSample {
  rotateX: number
  rotateY: number
  rotateZ: number
  scale: number
  offsetX: number
  offsetY: number
  cornerRadius: number
  shadow: number
  orthographic: boolean
  presence: number
}

function sampleCorePose3D(
  baseScene: Scene3DSettings,
  camera: Point & { zoom: number },
  focus: Point,
  time: number,
  damp: number,
  context?: Scene3DFrameContext,
): CorePoseSample | null {
  const baseOx = baseScene.offsetX ?? 0
  const baseOy = baseScene.offsetY ?? 0
  const clipHit =
    context?.clipsEnabled !== false
      ? evaluateScene3DClipsContinuous(time, context?.clips, baseOx, baseOy)
      : null

  if (!baseScene.enabled && !clipHit) return null

  let rawX: number
  let rawY: number
  let rawZ: number
  let rawScale: number
  let rawOffsetX = baseOx
  let rawOffsetY = baseOy
  let radius = baseScene.cornerRadius
  let shadow = baseScene.shadow
  let followFactor = 1
  let presence = 1

  if (baseScene.enabled) {
    const auto = computeAutoMotion3D(baseScene, time, context)
    rawX = auto.rotateX
    rawY = auto.rotateY
    rawZ = auto.rotateZ
    rawScale = auto.scale
    followFactor = auto.followFactor
    if (clipHit) {
      const w = clipHit.weight
      rawX = rawX + (clipHit.rotateX - rawX) * w
      rawY = rawY + (clipHit.rotateY - rawY) * w
      rawZ = rawZ + (clipHit.rotateZ - rawZ) * w
      rawScale = rawScale + (clipHit.scale - rawScale) * w
      if (clipHit.offsetX !== undefined) rawOffsetX = rawOffsetX + (clipHit.offsetX - rawOffsetX) * w
      if (clipHit.offsetY !== undefined) rawOffsetY = rawOffsetY + (clipHit.offsetY - rawOffsetY) * w
    }
  } else {
    const w = clipHit!.weight
    rawX = clipHit!.rotateX * w
    rawY = clipHit!.rotateY * w
    rawZ = clipHit!.rotateZ * w
    rawScale = 1 + (clipHit!.scale - 1) * w
    rawOffsetX = (clipHit!.offsetX ?? 0) * w
    rawOffsetY = (clipHit!.offsetY ?? 0) * w
    radius = (baseScene.cornerRadius || 18) * w
    shadow = (baseScene.shadow || 0.65) * w
    followFactor = w
    presence = w
  }

  const follow = clamp(baseScene.followIntensity, 0, 1) * followFactor
  const fx = clamp(focus.x, 0, 1) - 0.5
  const fy = clamp(focus.y, 0, 1) - 0.5
  const dynamicY = -fx * 26 * follow
  const dynamicX = fy * 18 * follow

  const rotateX = clamp((rawX + dynamicX) * damp, -45, 45)
  const rotateY = clamp((rawY + dynamicY) * damp, -45, 45)
  const rotateZ = clamp(rawZ * damp, -30, 30)
  const zoomScaleBoost =
    baseScene.straightenOnZoom && (1 - damp > 1e-4 || camera.zoom > 1.01)
      ? (1 - damp) * Math.max(0, Math.min(0.1, 0.94 - rawScale))
      : 0

  return {
    rotateX,
    rotateY,
    rotateZ,
    scale: clamp(rawScale + zoomScaleBoost, 0.4, 1.05),
    offsetX: clamp(rawOffsetX * damp, -0.75, 0.75),
    offsetY: clamp(rawOffsetY * damp, -0.75, 0.75),
    cornerRadius: clamp(radius, 0, 80),
    shadow: clamp(shadow, 0, 1),
    orthographic: Boolean(clipHit?.orthographic ?? baseScene.orthographic),
    presence,
  }
}

/** 计算某一帧实际生效的三维姿态（融合自动运镜、跨片段无缝状态机、错峰缩放回正、角速度倾侧与微运动模糊）。 */
export function resolvePose3D(
  scene: Scene3DSettings | undefined,
  camera: Point & { zoom: number },
  focus: Point,
  context?: Scene3DFrameContext,
): ResolvedPose3D | null {
  const baseScene = scene ?? defaultScene3D()
  const hasTime = Number.isFinite(context?.time)
  const time = Math.max(0, hasTime ? (context!.time as number) : 0)

  const flattenAmount =
    context?.zoomFlatten !== undefined
      ? clamp(context.zoomFlatten, 0, 0.85)
      : baseScene.straightenOnZoom && camera.zoom > 1.01
        ? 0.72 * smootherstep((camera.zoom - 1) / 1.35)
        : 0
  const damp = 1 - flattenAmount

  const core = sampleCorePose3D(baseScene, camera, focus, time, damp, context)
  if (!core) return null

  let bankRoll = 0
  let motionBlur: ResolvedPose3D['motionBlur']

  // 当存在时间轴运动时，用对称微分计算瞬时角速度，注入自然转弯微倾侧（Banking Roll）与速度自适应微运动模糊
  const hasAnimatedMotion =
    hasTime &&
    ((baseScene.motion && baseScene.motion !== 'none') ||
      (context?.clipsEnabled !== false && Boolean(context?.clips?.length)) ||
      Boolean(context?.focusVelocity))

  if (hasAnimatedMotion) {
    const duration = Math.max(time + 0.02, Number.isFinite(context?.duration) ? (context!.duration as number) : 6)
    const dt = 1 / 120
    const t0 = Math.max(0, time - dt)
    const t1 = Math.min(duration, time + dt)
    const span = t1 - t0
    if (span > 1e-5) {
      const fv = context?.focusVelocity ?? { x: 0, y: 0 }
      const f0 = { x: clamp(focus.x - fv.x * (time - t0)), y: clamp(focus.y - fv.y * (time - t0)) }
      const f1 = { x: clamp(focus.x + fv.x * (t1 - time)), y: clamp(focus.y + fv.y * (t1 - time)) }
      const c0 = sampleCorePose3D(baseScene, camera, f0, t0, damp, context)
      const c1 = sampleCorePose3D(baseScene, camera, f1, t1, damp, context)
      if (c0 && c1) {
        const velX = (c1.rotateX - c0.rotateX) / span
        const velY = (c1.rotateY - c0.rotateY) / span
        const velScale = (c1.scale - c0.scale) / span
        const velOx = (c1.offsetX - c0.offsetX) / span
        const velOy = (c1.offsetY - c0.offsetY) / span

        // 3.2° 死区阈值确保静止和轻柔呼吸不倾斜水平线，快速偏航转向时产生电影云台般的自然微倾侧
        if (!core.orthographic && Math.abs(velY) > 3.2) {
          const excess = velY - Math.sign(velY) * 3.2
          bankRoll = clamp(-0.045 * excess, -3.2, 3.2) * damp
        }

        const shutter = 1 / 135
        const blurX = clamp((velOx - velY * 0.011) * shutter, -0.0075, 0.0075)
        const blurY = clamp((velOy + velX * 0.011) * shutter, -0.0075, 0.0075)
        const blurRadial = clamp(-velScale * shutter * 0.85, -0.006, 0.006)
        if (Math.hypot(blurX, blurY) > 0.0012 || Math.abs(blurRadial) > 0.0012) {
          motionBlur = { x: blurX, y: blurY, radial: blurRadial }
        }
      }
    }
  }

  return {
    rotateX: core.rotateX,
    rotateY: core.rotateY,
    rotateZ: clamp(core.rotateZ + bankRoll, -30, 30),
    orthographic: core.orthographic,
    perspective: clamp(baseScene.perspective, 400, 3000),
    scale: core.scale,
    offsetX: core.offsetX,
    offsetY: core.offsetY,
    cornerRadius: core.cornerRadius,
    shadow: core.shadow,
    bezel: baseScene.bezel,
    windowFrame: baseScene.windowFrame ?? 'none',
    backdrop: baseScene.backdrop,
    backgroundColor: baseScene.backgroundColor || '#0c0d12',
    backgroundColorEnd: baseScene.backgroundColorEnd || '#1e293b',
    backgroundAngle: clamp(baseScene.backgroundAngle ?? 135, 0, 360),
    ...(baseScene.backgroundImage ? { backgroundImage: baseScene.backgroundImage } : {}),
    ...(baseScene.wallpaper ? { wallpaper: baseScene.wallpaper } : {}),
    backgroundBlur: clamp(baseScene.backgroundBlur ?? 0, 0, 60),
    backgroundDim: clamp(baseScene.backgroundDim ?? 0.2, 0, 0.9),
    ...(motionBlur ? { motionBlur } : {}),
    ...(core.presence < 1 ? { presence: core.presence } : {}),
  }
}

/**
 * 构造正交刚体三维旋转与精确透视投影器（以及闭合射线-平面反投影）。支持画布与录屏不同宽高比时保持源画面比例不变形。
 * 镜头放大作用在投影之后：先摆好整块三维屏幕，再以镜头焦点为中心整体放大，所以立体形状不随倍数改变。
 */
export function createProjector3D(
  pose: ResolvedPose3D,
  width: number,
  height: number,
  sourceAspect?: number,
  fit: CanvasFitMode = 'contain',
  camera: Point & { zoom: number } = { x: 0.5, y: 0.5, zoom: 1 },
): Projector3D {
  const contentRect = computeVideoContentRect(width, height, sourceAspect ?? width / Math.max(1, height), fit)
  const plateW = contentRect.w * pose.scale
  const plateH = contentRect.h * pose.scale
  const zoom = Math.max(1, camera.zoom)
  const focal = pose.perspective * (Math.max(width, height) / 1200)

  const a = (pose.rotateX * Math.PI) / 180
  const b = (pose.rotateY * Math.PI) / 180
  const g = (pose.rotateZ * Math.PI) / 180
  const ca = Math.cos(a), sa = Math.sin(a)
  const cb = Math.cos(b), sb = Math.sin(b)
  const cg = Math.cos(g), sg = Math.sin(g)

  // 正交单位基向量 c0（屏幕 +X 方向）、c1（屏幕 +Y 方向）和法向量 n = c0 × c1
  const c0x = cb * cg
  const c0y = cb * sg
  const c0z = sb

  const c1x = sa * sb * cg - ca * sg
  const c1y = sa * sb * sg + ca * cg
  const c1z = -sa * cb

  const nx = c0y * c1z - c0z * c1y
  const ny = c0z * c1x - c0x * c1z
  const nz = c0x * c1y - c0y * c1x

  const cx = width * (0.5 + (pose.offsetX || 0))
  const cy = height * (0.5 + (pose.offsetY || 0))

  /** 未放大时相对舞台中心的投影位置 */
  const projectPlate = (u: number, v: number) => {
    const x0 = (u - 0.5) * plateW
    const y0 = (v - 0.5) * plateH
    const X = c0x * x0 + c1x * y0
    const Y = c0y * x0 + c1y * y0
    const Z = c0z * x0 + c1z * y0
    const w = pose.orthographic ? 1 : Math.max(0.15, (focal + Z) / focal)
    return { x: X / w, y: Y / w, w, z: Z }
  }
  const focus = projectPlate(camera.x, camera.y)

  const projectPoint = (u: number, v: number) => {
    const p = projectPlate(u, v)
    return { x: cx + (p.x - focus.x) * zoom, y: cy + (p.y - focus.y) * zoom, w: p.w, z: p.z }
  }

  const unprojectPixel = (px: number, py: number): Point => {
    const sx = (px - cx) / zoom + focus.x
    const sy = (py - cy) / zoom + focus.y
    let Px = sx
    let Py = sy
    let Pz: number
    if (pose.orthographic) {
      Pz = Math.abs(nz) > 1e-9 ? -(nx * sx + ny * sy) / nz : 0
    } else {
      // 指针拖到画面外很远时会越过透视地平线：限制在地平线这一侧，方向不会反过来（屏幕上的点不受影响）
      const w = 1 / Math.max(0.02, (nx * sx + ny * sy) / (nz * focal) + 1)
      Px = w * sx
      Py = w * sy
      Pz = focal * (w - 1)
    }
    const x0 = Px * c0x + Py * c0y + Pz * c0z
    const y0 = Px * c1x + Py * c1y + Pz * c1z
    return {
      x: x0 / Math.max(1e-6, plateW) + 0.5,
      y: y0 / Math.max(1e-6, plateH) + 0.5,
    }
  }

  return {
    pose, width, height, zoom, centerX: cx, centerY: cy, quadW: plateW * zoom, quadH: plateH * zoom,
    focal, contentRect, projectPoint, unprojectPixel,
  }
}

/** 三维舞台上的标注和打码要用的画面尺寸，以及贴图片的方法。打码四周多盖约 2 个像素（边缘抗锯齿），画面带动态模糊时再加上拖影的长度。 */
export function layerSurface(projector: Projector3D) {
  const { quadW, quadH, zoom, pose: { motionBlur: blur } } = projector
  const smear = (value: number) => blur ? 0.9 * (Math.abs(value) + Math.abs(blur.radial) / 2) / zoom : 0
  return { width: quadW, height: quadH, bleedX: 2 / Math.max(1, quadW) + smear(blur?.x ?? 0), bleedY: 2 / Math.max(1, quadH) + smear(blur?.y ?? 0),
    drawImage: (ctx: CanvasRenderingContext2D, image: CanvasImageSource, corners: Point[]) => drawImageOnStage(ctx, image, projector, corners) }
}

/**
 * 在画面上框出的矩形（像素）对应录屏里的范围：中心和宽高（0–1）。倾斜时取能包住整个框的最小正矩形，框里的内容一点不漏。
 * 完全框在录屏外面时返回 null。
 */
export function sourceBoxOfStageRect(projector: Projector3D, left: number, top: number, right: number, bottom: number) {
  const corners = [projector.unprojectPixel(left, top), projector.unprojectPixel(right, top), projector.unprojectPixel(right, bottom), projector.unprojectPixel(left, bottom)]
  const xs = corners.map(point => clamp(point.x)), ys = corners.map(point => clamp(point.y))
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  return x1 - x0 < 1e-4 || y1 - y0 < 1e-4 ? null : { x: (x0 + x1) / 2, y: (y0 + y1) / 2, width: x1 - x0, height: y1 - y0 }
}

type PresetBackdropId = Exclude<Scene3DBackdrop, 'solid' | 'gradient' | 'image' | 'wallpaper'>
const BACKDROP_PALETTES: Record<
  PresetBackdropId,
  { base: string; edge: string; glowA: string; glowB: string; light?: boolean }
> = {
  obsidian: { base: '#121318', edge: '#07080a', glowA: 'rgba(242, 154, 56, 0.08)', glowB: 'rgba(99, 102, 241, 0.07)' },
  midnight: { base: '#0f172a', edge: '#060a14', glowA: 'rgba(56, 189, 248, 0.14)', glowB: 'rgba(99, 102, 241, 0.12)' },
  aurora: { base: '#151126', edge: '#080611', glowA: 'rgba(168, 85, 247, 0.16)', glowB: 'rgba(45, 212, 191, 0.11)' },
  slate: { base: '#1e2128', edge: '#101216', glowA: 'rgba(255, 255, 255, 0.07)', glowB: 'rgba(148, 163, 184, 0.08)' },
  warm: { base: '#1b1512', edge: '#0b0807', glowA: 'rgba(245, 158, 11, 0.14)', glowB: 'rgba(239, 68, 68, 0.08)' },
  ice: { base: '#cfe2ff', edge: '#eef6ff', glowA: 'rgba(96, 165, 250, 0.25)', glowB: 'rgba(191, 219, 254, 0.36)', light: true },
  cloud: { base: '#e8eef5', edge: '#f8fafc', glowA: 'rgba(148, 163, 184, 0.2)', glowB: 'rgba(255, 255, 255, 0.5)', light: true },
  sand: { base: '#fde68a', edge: '#fffbeb', glowA: 'rgba(251, 191, 36, 0.2)', glowB: 'rgba(254, 243, 199, 0.45)', light: true },
}

function hexLuminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return 0
  const n = Number.parseInt(m[1], 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  return 0.299 * r + 0.587 * g + 0.114 * b
}

export function isLightStageBackdrop(pose: Pick<ResolvedPose3D, 'backdrop' | 'backgroundColor' | 'backgroundColorEnd' | 'wallpaper'>): boolean {
  if (pose.backdrop === 'wallpaper') return wallpaperInfo(pose.wallpaper).light
  if (pose.backdrop === 'ice' || pose.backdrop === 'cloud' || pose.backdrop === 'sand') return true
  if (pose.backdrop === 'solid') return hexLuminance(pose.backgroundColor) > 0.58
  if (pose.backdrop === 'gradient') {
    return (hexLuminance(pose.backgroundColor) + hexLuminance(pose.backgroundColorEnd)) * 0.5 > 0.58
  }
  return false
}

function getImageSourceDimensions(source: CanvasImageSource, fallbackW: number, fallbackH: number): { w: number; h: number } {
  const anySrc = source as unknown as Record<string, number | undefined>
  const w = anySrc.naturalWidth || anySrc.videoWidth || anySrc.width || fallbackW
  const h = anySrc.naturalHeight || anySrc.videoHeight || anySrc.height || fallbackH
  return { w: Math.max(1, w), h: Math.max(1, h) }
}

export function drawStageBackdrop(
  ctx: CanvasRenderingContext2D,
  pose: ResolvedPose3D,
  width: number,
  height: number,
  images?: ReadonlyMap<string, CanvasImageSource>,
): void {
  if (pose.backdrop === 'solid') {
    ctx.fillStyle = pose.backgroundColor || '#0c0d12'
    ctx.fillRect(0, 0, width, height)
    return
  }

  if (pose.backdrop === 'gradient') {
    if (typeof ctx.createLinearGradient !== 'function') {
      ctx.fillStyle = pose.backgroundColor || '#0c0d12'
      ctx.fillRect(0, 0, width, height)
      return
    }
    const rad = ((pose.backgroundAngle ?? 135) * Math.PI) / 180
    const dx = Math.sin(rad)
    const dy = -Math.cos(rad)
    const halfLen = (Math.abs(width * dx) + Math.abs(height * dy)) * 0.5
    const cx = width * 0.5
    const cy = height * 0.5
    const grad = ctx.createLinearGradient(cx - dx * halfLen, cy - dy * halfLen, cx + dx * halfLen, cy + dy * halfLen)
    grad.addColorStop(0, pose.backgroundColor || '#0f172a')
    grad.addColorStop(1, pose.backgroundColorEnd || '#1e293b')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)
    return
  }

  if (pose.backdrop === 'wallpaper') {
    const painted = wallpaperCanvas(wallpaperInfo(pose.wallpaper).id, width, height)
    if (painted) {
      ctx.save()
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(painted, 0, 0, width, height)
      ctx.restore()
      return
    }
  }

  if (pose.backdrop === 'image') {
    const img = pose.backgroundImage ? images?.get(pose.backgroundImage) : undefined
    if (img) {
      ctx.fillStyle = '#0c0d12'
      ctx.fillRect(0, 0, width, height)
      const unit = width / 1920
      const blurPx = clamp(pose.backgroundBlur ?? 0, 0, 60) * unit
      // 模糊时适当外扩绘制边界，防止边缘渗入透明暗边
      const pad = blurPx >= 0.5 ? Math.ceil(blurPx * 2.2) : 0
      const targetW = width + pad * 2
      const targetH = height + pad * 2
      const { w: iw, h: ih } = getImageSourceDimensions(img, width, height)
      const coverScale = Math.max(targetW / iw, targetH / ih)
      const drawW = iw * coverScale
      const drawH = ih * coverScale
      const drawX = (width - drawW) * 0.5
      const drawY = (height - drawH) * 0.5

      ctx.save()
      if (blurPx >= 0.5 && 'filter' in ctx) {
        ctx.filter = `blur(${blurPx.toFixed(1)}px)`
      }
      ctx.drawImage(img, drawX, drawY, drawW, drawH)
      ctx.restore()

      const dim = clamp(pose.backgroundDim ?? 0.2, 0, 0.9)
      if (dim > 0.005) {
        ctx.fillStyle = `rgba(0, 0, 0, ${dim.toFixed(3)})`
        ctx.fillRect(0, 0, width, height)
      }
      return
    }
  }

  if (typeof ctx.createRadialGradient !== 'function' || typeof ctx.createLinearGradient !== 'function') {
    ctx.fillStyle = pose.backgroundColor || '#0c0d12'
    ctx.fillRect(0, 0, width, height)
    return
  }

  const palette = BACKDROP_PALETTES[pose.backdrop as PresetBackdropId] ?? BACKDROP_PALETTES.obsidian
  const bg = ctx.createLinearGradient(0, 0, 0, height)
  bg.addColorStop(0, palette.base)
  bg.addColorStop(1, palette.edge)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, width, height)

  const r = Math.max(width, height) * 0.65
  const glow1 = ctx.createRadialGradient(width * 0.26, height * 0.24, 0, width * 0.26, height * 0.24, r)
  glow1.addColorStop(0, palette.glowA)
  glow1.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = glow1
  ctx.fillRect(0, 0, width, height)

  const glow2 = ctx.createRadialGradient(width * 0.76, height * 0.78, 0, width * 0.76, height * 0.78, r)
  glow2.addColorStop(0, palette.glowB)
  glow2.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = glow2
  ctx.fillRect(0, 0, width, height)
}

/** 在三维屏幕下方绘制透视悬浮投影（自动适配亮色冰蓝与暗色深空舞台）。 */
function drawProjectedShadow(ctx: CanvasRenderingContext2D, projector: Projector3D): void {
  const { pose, width } = projector
  if (pose.shadow <= 0.01) return
  // 投影跟着整块屏幕一起放大；倍数很大时边缘早已在画面外，封顶以免模糊半径过大拖慢绘制
  const unit = (width / 1920) * Math.min(projector.zoom, 3)
  const light = isLightStageBackdrop(pose)
  const topV = pose.windowFrame && pose.windowFrame !== 'none' ? -0.042 : 0.015
  const dropY = (light ? 22 : 26) * unit * (0.6 + pose.shadow * 0.7)
  const corners = [
    projector.projectPoint(0.015, topV),
    projector.projectPoint(0.985, topV),
    projector.projectPoint(0.985, 0.985),
    projector.projectPoint(0.015, 0.985),
  ]
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(corners[0].x, corners[0].y + dropY)
  for (let i = 1; i < corners.length; i++) ctx.lineTo(corners[i].x, corners[i].y + dropY)
  ctx.closePath()
  const shadowAlpha = (light ? 0.24 : 0.58) * pose.shadow
  const fillAlpha = (light ? 0.12 : 0.34) * pose.shadow
  ctx.shadowColor = light
    ? `rgba(15, 23, 42, ${shadowAlpha.toFixed(3)})`
    : `rgba(0, 0, 0, ${shadowAlpha.toFixed(3)})`
  ctx.shadowBlur = Math.max(12, (light ? 56 : 64) * unit * pose.shadow)
  ctx.shadowOffsetY = 10 * unit
  ctx.fillStyle = light
    ? `rgba(15, 23, 42, ${fillAlpha.toFixed(3)})`
    : `rgba(0, 0, 0, ${fillAlpha.toFixed(3)})`
  ctx.fill()
  ctx.restore()
}

/** 在三维透视屏幕上沿绘制随视角精确透视变形的 macOS 红黄绿或极简窗口顶栏套壳。 */
function drawWindowFrame3D(ctx: CanvasRenderingContext2D, projector: Projector3D): void {
  const frame = projector.pose.windowFrame
  if (!frame || frame === 'none' || typeof ctx.lineTo !== 'function') return
  const barH = frame === 'minimal' ? 0.034 : 0.044
  const overlap = 0.006
  const radius = projector.pose.cornerRadius * (projector.width / 1920) * projector.zoom
  const rx = Math.min(0.04, radius / Math.max(1, projector.quadW))
  const ry = Math.min(barH * 0.75, radius / Math.max(1, projector.quadH))

  const pts: Array<{ x: number; y: number }> = []
  pts.push(projector.projectPoint(0, overlap))
  // 左上圆角弧
  const arcSteps = 6
  for (let i = 0; i <= arcSteps; i++) {
    const theta = Math.PI + (Math.PI * 0.5 * i) / arcSteps
    pts.push(projector.projectPoint(rx + Math.cos(theta) * rx, -barH + ry + Math.sin(theta) * ry))
  }
  // 右上圆角弧
  for (let i = 0; i <= arcSteps; i++) {
    const theta = -Math.PI * 0.5 + (Math.PI * 0.5 * i) / arcSteps
    pts.push(projector.projectPoint(1 - rx + Math.cos(theta) * rx, -barH + ry + Math.sin(theta) * ry))
  }
  pts.push(projector.projectPoint(1, overlap))

  const isDark = frame === 'macos-dark'
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
  ctx.closePath()
  ctx.fillStyle = isDark ? '#1e2028' : '#f5f6f9'
  ctx.fill()
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.08)'
  ctx.lineWidth = Math.max(1, projector.width / 1920)
  ctx.stroke()

  // 底部分割细线
  const bl = projector.projectPoint(0, 0)
  const br = projector.projectPoint(1, 0)
  ctx.beginPath()
  ctx.moveTo(bl.x, bl.y)
  ctx.lineTo(br.x, br.y)
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.07)'
  ctx.stroke()

  if (frame === 'minimal') {
    // 极简浏览器地址栏微胶囊
    const pillL = projector.projectPoint(0.38, -barH * 0.5)
    const pillR = projector.projectPoint(0.62, -barH * 0.5)
    ctx.beginPath()
    ctx.moveTo(pillL.x, pillL.y)
    ctx.lineTo(pillR.x, pillR.y)
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.25)'
    ctx.lineCap = 'round'
    ctx.lineWidth = Math.max(3, 8 * (projector.width / 1920) * projector.pose.scale * projector.zoom)
    ctx.stroke()
  } else {
    // macOS 红黄绿三圆点（同样走 3D 透视投影）
    const dots = [
      { u: 0.024, color: '#ff5f57' },
      { u: 0.041, color: '#febc2e' },
      { u: 0.058, color: '#28c840' },
    ]
    const dotRu = 0.0052
    const dotRv = dotRu * (projector.quadW / Math.max(1, projector.quadH))
    for (const d of dots) {
      ctx.beginPath()
      for (let i = 0; i <= 14; i++) {
        const th = (i / 14) * Math.PI * 2
        const p = projector.projectPoint(d.u + Math.cos(th) * dotRu, -barH * 0.48 + Math.sin(th) * dotRv)
        if (i === 0) ctx.moveTo(p.x, p.y)
        else ctx.lineTo(p.x, p.y)
      }
      ctx.closePath()
      ctx.fillStyle = d.color
      ctx.fill()
    }
  }
  ctx.restore()
}

// ---------- WebGL 硬件透视渲染器（支持 1/w 透视插值、各向异性抗闪烁过滤与速度自适应微运动模糊） ----------
interface GLRenderer {
  canvas: HTMLCanvasElement
  gl: WebGLRenderingContext
  program: WebGLProgram
  buffer: WebGLBuffer
  texture: WebGLTexture
  texWidth: number
  texHeight: number
  attribs: { clip: number; localUv: number }
  uniforms: {
    quadSize: WebGLUniformLocation | null
    radius: WebGLUniformLocation | null
    bezel: WebGLUniformLocation | null
    sheen: WebGLUniformLocation | null
    blurVec: WebGLUniformLocation | null
    premultiplied: WebGLUniformLocation | null
    tex: WebGLUniformLocation | null
  }
}

let sharedGL: GLRenderer | null | false = null

function getGLRenderer(): GLRenderer | null {
  if (sharedGL === false) return null
  if (sharedGL) return sharedGL
  if (typeof document === 'undefined') return null
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true })
    if (!gl) {
      sharedGL = false
      return null
    }
    const vsSource = `
      attribute vec4 aClip;
      attribute vec2 aLocalUv;
      varying vec2 vLocalUv;
      void main() {
        gl_Position = aClip;
        vLocalUv = aLocalUv;
      }
    `
    const fsSource = `
      precision highp float;
      varying vec2 vLocalUv;
      uniform sampler2D uTex;
      uniform vec2 uQuadSize;
      uniform float uRadius;
      uniform float uBezel;
      uniform vec2 uSheen;
      uniform vec3 uBlurVec;
      uniform float uPremultiplied;

      float sdRoundedBox(vec2 p, vec2 b, float r) {
        vec2 q = abs(p) - b + r;
        return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
      }

      void main() {
        vec2 halfSize = uQuadSize * 0.5;
        vec2 localPx = (vLocalUv - 0.5) * uQuadSize;
        float r = min(uRadius, min(halfSize.x, halfSize.y));
        float dist = sdRoundedBox(localPx, halfSize, r);
        float alpha = 1.0 - smoothstep(-0.75, 0.75, dist);
        if (alpha <= 0.001) discard;

        vec2 vel = uBlurVec.xy + (vLocalUv - 0.5) * uBlurVec.z;
        vec4 texel;
        if (dot(vel, vel) > 0.0000012) {
          texel = texture2D(uTex, clamp(vLocalUv - vel * 0.9, 0.0, 1.0)) * 0.12
                + texture2D(uTex, clamp(vLocalUv - vel * 0.45, 0.0, 1.0)) * 0.23
                + texture2D(uTex, vLocalUv) * 0.30
                + texture2D(uTex, clamp(vLocalUv + vel * 0.45, 0.0, 1.0)) * 0.23
                + texture2D(uTex, clamp(vLocalUv + vel * 0.9, 0.0, 1.0)) * 0.12;
        } else {
          texel = texture2D(uTex, vLocalUv);
        }
        vec3 color = texel.rgb;

        // 随三维倾斜角变化的柔和光泽
        float light = dot(normalize(vec2(-0.6, -0.8)), vLocalUv - 0.5) * uSheen.x + uSheen.y;
        color += vec3(max(0.0, light));

        // 1.25px 玻璃高光边缘
        if (uBezel > 0.5) {
          float rim = 1.0 - smoothstep(0.0, 1.4, abs(dist + 0.7));
          float topLight = mix(0.32, 0.10, clamp((vLocalUv.x + vLocalUv.y) * 0.5, 0.0, 1.0));
          color = mix(color, vec3(1.0), rim * topLight);
        }

        float outA = texel.a * alpha;
        gl_FragColor = vec4(color * mix(outA, alpha, uPremultiplied), outA);
      }
    `
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)
      if (!shader) return null
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader)
        return null
      }
      return shader
    }
    const vs = compile(gl.VERTEX_SHADER, vsSource)
    const fs = compile(gl.FRAGMENT_SHADER, fsSource)
    if (!vs || !fs) {
      sharedGL = false
      return null
    }
    const program = gl.createProgram()
    if (!program) {
      sharedGL = false
      return null
    }
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      sharedGL = false
      return null
    }
    const buffer = gl.createBuffer()
    const texture = gl.createTexture()
    if (!buffer || !texture) {
      sharedGL = false
      return null
    }
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)

    sharpenTilted(gl)

    sharedGL = {
      canvas,
      gl,
      program,
      buffer,
      texture,
      texWidth: 0,
      texHeight: 0,
      attribs: {
        clip: gl.getAttribLocation(program, 'aClip'),
        localUv: gl.getAttribLocation(program, 'aLocalUv'),
      },
      uniforms: {
        quadSize: gl.getUniformLocation(program, 'uQuadSize'),
        radius: gl.getUniformLocation(program, 'uRadius'),
        bezel: gl.getUniformLocation(program, 'uBezel'),
        sheen: gl.getUniformLocation(program, 'uSheen'),
        blurVec: gl.getUniformLocation(program, 'uBlurVec'),
        premultiplied: gl.getUniformLocation(program, 'uPremultiplied'),
        tex: gl.getUniformLocation(program, 'uTex'),
      },
    }
    return sharedGL
  } catch {
    sharedGL = false
    return null
  }
}

interface StageQuad {
  /** 四个角：左上、右上、左下、右下，画布像素位置和透视分量 */
  corners: Array<{ x: number; y: number; w: number }>
  width: number
  height: number
  radius: number
  bezel: boolean
  sheen: [number, number]
  blur: [number, number, number]
  /** 贴图的颜色是否已经乘过透明度（带透明的图片用，边缘不会发黑） */
  premultiplied: boolean
}

/** 把当前绑定的贴图画成一块四边形，再合到画布上。 */
function drawStageQuad(ctx: CanvasRenderingContext2D, renderer: GLRenderer, width: number, height: number, quad: StageQuad): void {
  const { canvas, gl, program, buffer, attribs, uniforms } = renderer
  // 4 个顶点的精确齐次裁剪空间坐标：GPU 自动做 1/w 透视除法与纹理插值
  const data = new Float32Array(quad.corners.flatMap((p, i) => [((p.x / width) * 2 - 1) * p.w, (1 - (p.y / height) * 2) * p.w, 0, p.w, i % 2, i >> 1]))

  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)

  const stride = 6 * 4
  gl.enableVertexAttribArray(attribs.clip)
  gl.vertexAttribPointer(attribs.clip, 4, gl.FLOAT, false, stride, 0)
  gl.enableVertexAttribArray(attribs.localUv)
  gl.vertexAttribPointer(attribs.localUv, 2, gl.FLOAT, false, stride, 16)

  gl.uniform2f(uniforms.quadSize, quad.width, quad.height)
  gl.uniform1f(uniforms.radius, quad.radius)
  gl.uniform1f(uniforms.bezel, quad.bezel ? 1 : 0)
  gl.uniform2f(uniforms.sheen, ...quad.sheen)
  gl.uniform3f(uniforms.blurVec, ...quad.blur)
  gl.uniform1f(uniforms.premultiplied, quad.premultiplied ? 1 : 0)
  gl.uniform1i(uniforms.tex, 0)

  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  ctx.drawImage(canvas, 0, 0, width, height)
}

/** 准备好和画布一样大的空白 WebGL 画面。 */
function clearStageGL({ canvas, gl }: GLRenderer, width: number, height: number): void {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  gl.viewport(0, 0, width, height)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
}

/** 远处的细线用各向异性过滤，倾斜时不闪烁。 */
function sharpenTilted(gl: WebGLRenderingContext): void {
  const ext =
    gl.getExtension('EXT_texture_filter_anisotropic') ||
    gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic') ||
    gl.getExtension('MOZ_EXT_texture_filter_anisotropic')
  if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 4))
}

/** 图片素材的贴图：内容不变，只上传一次；传不上去的记为 null，以后直接用网格画法。 */
const imageTextures = new WeakMap<object, WebGLTexture | null>()

function bindImageTexture(gl: WebGLRenderingContext, image: CanvasImageSource, width: number, height: number): boolean {
  const cached = imageTextures.get(image)
  if (cached === null) return false
  if (cached) {
    gl.bindTexture(gl.TEXTURE_2D, cached)
    return true
  }
  imageTextures.set(image, null)
  // 先画成边长为 2 的幂的图，才能生成缩小用的多级贴图：大图缩得很小时细节不会闪烁、发毛
  const limit = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048)
  const side = (size: number) => Math.min(limit, 2 ** Math.ceil(Math.log2(Math.max(1, size))))
  const sheet = document.createElement('canvas')
  sheet.width = side(width)
  sheet.height = side(height)
  const sheetCtx = sheet.getContext('2d'), texture = gl.createTexture()
  if (!sheetCtx || !texture) return false
  sheetCtx.imageSmoothingQuality = 'high'
  sheetCtx.drawImage(image, 0, 0, sheet.width, sheet.height)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet)
  } finally {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
  }
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  sharpenTilted(gl)
  imageTextures.set(image, texture)
  return true
}

/** 把一张图按透视贴到倾斜的录屏上。`corners` 是左上、右上、右下、左下四个角在录屏里的位置（0–1）。 */
function drawImageOnStage(ctx: CanvasRenderingContext2D, image: CanvasImageSource, projector: Projector3D, corners: Point[]): void {
  const { width, height, quadW, quadH } = projector, [nw, ne, se, sw] = corners
  const length = (a: Point, b: Point) => Math.hypot((b.x - a.x) * quadW, (b.y - a.y) * quadH)
  const shownW = Math.max(1, length(nw, ne)), shownH = Math.max(1, length(nw, sw))
  const size = getImageSourceDimensions(image, shownW, shownH)
  const renderer = getGLRenderer()
  if (renderer) {
    try {
      clearStageGL(renderer, width, height)
      if (bindImageTexture(renderer.gl, image, size.w, size.h)) {
        drawStageQuad(ctx, renderer, width, height, {
          corners: [nw, ne, sw, se].map(point => projector.projectPoint(point.x, point.y)), width: shownW, height: shownH,
          radius: 0, bezel: false, sheen: [0, 0], blur: [0, 0, 0], premultiplied: true,
        })
        return
      }
    } catch {
      // 贴图传不上去（比如图片不允许读取像素）时改用下面的网格画法
    }
  }
  const at = (u: number, v: number) => projector.projectPoint(nw.x + (ne.x - nw.x) * u + (sw.x - nw.x) * v, nw.y + (ne.y - nw.y) * u + (sw.y - nw.y) * v)
  drawMesh(ctx, image, { sx: 0, sy: 0, sw: size.w, sh: size.h }, at, 8, 6)
}

function renderWithWebGL(
  ctx: CanvasRenderingContext2D,
  video: CanvasImageSource,
  projector: Projector3D,
): boolean {
  const renderer = getGLRenderer()
  if (!renderer) return false
  const { gl, texture } = renderer
  const { width, height, zoom, quadW, quadH, pose } = projector
  try {
    clearStageGL(renderer, width, height)

    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
    const anyVid = video as unknown as Record<string, number | undefined>
    const srcW = anyVid.videoWidth || anyVid.naturalWidth || anyVid.width || 0
    const srcH = anyVid.videoHeight || anyVid.naturalHeight || anyVid.height || 0
    if (srcW > 0 && srcH > 0 && srcW === renderer.texWidth && srcH === renderer.texHeight) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, video as TexImageSource)
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video as TexImageSource)
      renderer.texWidth = srcW
      renderer.texHeight = srcH
    }

    const unit = width / 1920
    const tiltStrength = Math.min(1, Math.hypot(pose.rotateX, pose.rotateY) / 35)
    const blur = pose.motionBlur
    drawStageQuad(ctx, renderer, width, height, {
      corners: [projector.projectPoint(0, 0), projector.projectPoint(1, 0), projector.projectPoint(0, 1), projector.projectPoint(1, 1)],
      width: quadW,
      height: quadH,
      radius: pose.cornerRadius * unit * zoom,
      bezel: pose.bezel,
      sheen: [0.075 * tiltStrength, 0.012 * tiltStrength],
      // 模糊量按屏幕距离算，不随放大倍数变重，特写时文字仍然清楚
      blur: blur ? [blur.x / zoom, blur.y / zoom, blur.radial / zoom] : [0, 0, 0],
      premultiplied: false,
    })
    return true
  } catch {
    return false
  }
}

/** 把图像切成小三角形逐块贴上去。`project` 把图像里的位置（0–1）换算成画布像素。 */
function drawMesh(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  sourceRect: { sx: number; sy: number; sw: number; sh: number },
  project: (u: number, v: number) => Point,
  cols: number,
  rows: number,
): void {
  const drawTriangle = (
    p0: { x: number; y: number },
    p1: { x: number; y: number },
    p2: { x: number; y: number },
    s0: { x: number; y: number },
    s1: { x: number; y: number },
    s2: { x: number; y: number },
  ) => {
    const denom = s0.x * (s1.y - s2.y) + s1.x * (s2.y - s0.y) + s2.x * (s0.y - s1.y)
    if (Math.abs(denom) < 1e-6) return
    const a = (p0.x * (s1.y - s2.y) + p1.x * (s2.y - s0.y) + p2.x * (s0.y - s1.y)) / denom
    const c = (p0.x * (s2.x - s1.x) + p1.x * (s0.x - s2.x) + p2.x * (s1.x - s0.x)) / denom
    const e = p0.x - a * s0.x - c * s0.y
    const b = (p0.y * (s1.y - s2.y) + p1.y * (s2.y - s0.y) + p2.y * (s0.y - s1.y)) / denom
    const d = (p0.y * (s2.x - s1.x) + p1.y * (s0.x - s2.x) + p2.y * (s1.x - s0.x)) / denom
    const f = p0.y - b * s0.x - d * s0.y

    // 轻微外扩消除三角接缝
    const cx = (p0.x + p1.x + p2.x) / 3
    const cy = (p0.y + p1.y + p2.y) / 3
    const expand = (pt: { x: number; y: number }) => {
      const dx = pt.x - cx, dy = pt.y - cy
      const len = Math.hypot(dx, dy) || 1
      return { x: pt.x + (dx / len) * 0.45, y: pt.y + (dy / len) * 0.45 }
    }
    const e0 = expand(p0), e1 = expand(p1), e2 = expand(p2)

    ctx.save()
    ctx.beginPath()
    ctx.moveTo(e0.x, e0.y)
    ctx.lineTo(e1.x, e1.y)
    ctx.lineTo(e2.x, e2.y)
    ctx.closePath()
    ctx.clip()
    ctx.setTransform(a, b, c, d, e, f)
    ctx.drawImage(image, 0, 0)
    ctx.restore()
  }

  for (let r = 0; r < rows; r++) {
    const v0 = r / rows, v1 = (r + 1) / rows
    for (let col = 0; col < cols; col++) {
      const u0 = col / cols, u1 = (col + 1) / cols
      const p00 = project(u0, v0)
      const p10 = project(u1, v0)
      const p01 = project(u0, v1)
      const p11 = project(u1, v1)

      const s00 = { x: sourceRect.sx + u0 * sourceRect.sw, y: sourceRect.sy + v0 * sourceRect.sh }
      const s10 = { x: sourceRect.sx + u1 * sourceRect.sw, y: sourceRect.sy + v0 * sourceRect.sh }
      const s01 = { x: sourceRect.sx + u0 * sourceRect.sw, y: sourceRect.sy + v1 * sourceRect.sh }
      const s11 = { x: sourceRect.sx + u1 * sourceRect.sw, y: sourceRect.sy + v1 * sourceRect.sh }

      drawTriangle(p00, p10, p11, s00, s10, s11)
      drawTriangle(p00, p11, p01, s00, s11, s01)
    }
  }
}

/** 2D Canvas 细分透视三角网格兜底（无 WebGL 环境或单元测试时自动启用）。 */
function renderWith2DMesh(
  ctx: CanvasRenderingContext2D,
  video: CanvasImageSource,
  projector: Projector3D,
  sourceRect: { sx: number; sy: number; sw: number; sh: number },
): void {
  if (typeof ctx.clip !== 'function' || typeof document === 'undefined') {
    // Node 单元测试桩环境：记录一次标准 drawImage 调用
    const tl = projector.projectPoint(0, 0)
    const br = projector.projectPoint(1, 1)
    ctx.drawImage(
      video,
      sourceRect.sx,
      sourceRect.sy,
      sourceRect.sw,
      sourceRect.sh,
      tl.x,
      tl.y,
      br.x - tl.x,
      br.y - tl.y,
    )
    return
  }

  // 放大后画面里只剩几格，格子相应加密，直线才不会弯折
  const density = Math.min(projector.zoom, 3)
  drawMesh(ctx, video, sourceRect, projector.projectPoint, Math.ceil(8 * density), Math.ceil(6 * density))

  if (projector.pose.bezel) {
    const c0 = projector.projectPoint(0, 0)
    const c1 = projector.projectPoint(1, 0)
    const c2 = projector.projectPoint(1, 1)
    const c3 = projector.projectPoint(0, 1)
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(c0.x, c0.y)
    ctx.lineTo(c1.x, c1.y)
    ctx.lineTo(c2.x, c2.y)
    ctx.lineTo(c3.x, c3.y)
    ctx.closePath()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = Math.max(1, (projector.width / 1920) * 1.4)
    ctx.stroke()
    ctx.restore()
  }
}

/** 绘制完整的三维舞台背景、立体投影、透视录屏画面与窗口装饰套壳。 */
export function renderScene3DStage(
  ctx: CanvasRenderingContext2D,
  video: CanvasImageSource,
  projector: Projector3D,
  sourceSize: { width: number; height: number },
  images?: ReadonlyMap<string, CanvasImageSource>,
): void {
  drawStageBackdrop(ctx, projector.pose, projector.width, projector.height, images)
  // 画布和录屏比例不同时，平面画面只在录屏矩形里放大；三维片段升起 / 落回时裁剪范围随之展开 / 收拢，衔接处不跳变
  const { contentRect: rect, width, height } = projector
  const presence = projector.pose.presence ?? 1
  const clipped = presence < 1 && typeof ctx.clip === 'function'
  if (clipped) {
    const left = rect.x * (1 - presence), top = rect.y * (1 - presence)
    ctx.save()
    ctx.beginPath()
    ctx.rect(left, top, rect.w + (width - rect.w) * presence, rect.h + (height - rect.h) * presence)
    ctx.clip()
  }
  drawProjectedShadow(ctx, projector)
  if (!renderWithWebGL(ctx, video, projector)) {
    renderWith2DMesh(ctx, video, projector, { sx: 0, sy: 0, sw: sourceSize.width, sh: sourceSize.height })
  }
  drawWindowFrame3D(ctx, projector)
  if (clipped) ctx.restore()
}

/**
 * 渲染片尾 3D 品牌落版卡（支持 'stack' 多卡片 3D 散落汇聚堆叠 + 3D 翻卡品牌展示，以及 'clean' 极简 3D 翻卡落版）。
 * `progress` ∈ [0, 1] 为片尾段归一化进度。
 */
export function renderOutroCard3D(
  ctx: CanvasRenderingContext2D,
  outro: OutroCardSettings,
  scene: Scene3DSettings | undefined,
  progress: number,
  width: number,
  height: number,
  images?: ReadonlyMap<string, CanvasImageSource>,
): void {
  const baseScene = scene ?? defaultScene3D()
  const backdrop: Scene3DBackdrop = baseScene.enabled ? baseScene.backdrop : 'ice'
  const basePose: ResolvedPose3D = {
    rotateX: 0,
    rotateY: 0,
    rotateZ: 0,
    orthographic: false,
    perspective: 1100,
    scale: 0.72,
    offsetX: 0,
    offsetY: 0,
    cornerRadius: 24,
    shadow: 0.55,
    bezel: true,
    windowFrame: 'none',
    backdrop,
    backgroundColor: baseScene.backgroundColor || '#0c0d12',
    backgroundColorEnd: baseScene.backgroundColorEnd || '#1e293b',
    backgroundAngle: baseScene.backgroundAngle ?? 135,
    ...(baseScene.backgroundImage ? { backgroundImage: baseScene.backgroundImage } : {}),
    ...(baseScene.wallpaper ? { wallpaper: baseScene.wallpaper } : {}),
    backgroundBlur: baseScene.backgroundBlur ?? 0,
    backgroundDim: baseScene.backgroundDim ?? 0.2,
  }

  drawStageBackdrop(ctx, basePose, width, height, images)
  const light = isLightStageBackdrop(basePose)
  const unit = width / 1920
  const p = clamp(progress, 0, 1)
  const useStack = (outro.style ?? 'stack') === 'stack'

  const drawProjectedCardQuad = (
    proj: Projector3D,
    fill: string,
    stroke: string,
    alpha: number,
    cardIndexLabel?: string,
  ) => {
    if (alpha <= 0.005 || typeof ctx.lineTo !== 'function') return
    const c0 = proj.projectPoint(0, 0)
    const c1 = proj.projectPoint(1, 0)
    const c2 = proj.projectPoint(1, 1)
    const c3 = proj.projectPoint(0, 1)
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.shadowColor = light ? 'rgba(15, 23, 42, 0.16)' : 'rgba(0, 0, 0, 0.42)'
    ctx.shadowBlur = 36 * unit
    ctx.shadowOffsetY = 12 * unit
    ctx.beginPath()
    ctx.moveTo(c0.x, c0.y)
    ctx.lineTo(c1.x, c1.y)
    ctx.lineTo(c2.x, c2.y)
    ctx.lineTo(c3.x, c3.y)
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.strokeStyle = stroke
    ctx.lineWidth = Math.max(1, 1.5 * unit)
    ctx.stroke()

    // 卡片内部极简排版纹理（呈现多页报告卡片汇聚焦点的精致细节）
    if (cardIndexLabel) {
      const lineStroke = light ? 'rgba(30, 41, 59, 0.12)' : 'rgba(248, 250, 252, 0.14)'
      const accentStroke = light ? 'rgba(37, 99, 235, 0.35)' : 'rgba(242, 154, 56, 0.45)'
      const rows = [
        { u0: 0.08, u1: 0.24, v: 0.13, w: 6, col: accentStroke },
        { u0: 0.08, u1: 0.72, v: 0.26, w: 8, col: light ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.65)' },
        { u0: 0.08, u1: 0.88, v: 0.40, w: 4, col: lineStroke },
        { u0: 0.08, u1: 0.84, v: 0.50, w: 4, col: lineStroke },
        { u0: 0.08, u1: 0.78, v: 0.60, w: 4, col: lineStroke },
        { u0: 0.08, u1: 0.64, v: 0.72, w: 4, col: lineStroke },
      ]
      ctx.lineCap = 'round'
      for (const r of rows) {
        const a = proj.projectPoint(r.u0, r.v)
        const b = proj.projectPoint(r.u1, r.v)
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.strokeStyle = r.col
        ctx.lineWidth = Math.max(1.5, r.w * unit * proj.pose.scale)
        ctx.stroke()
      }
    }
    ctx.restore()
  }

  const cardFill = light ? '#ffffff' : '#181a24'
  const cardBorder = light ? 'rgba(148, 163, 184, 0.28)' : 'rgba(255, 255, 255, 0.14)'

  // 阶段 1（仅 'stack' 模式）：6 张三维卡片从等轴测散落空间飞入聚拢成一摞卡片堆
  if (useStack && p < 0.58) {
    const gather = smootherstep(clamp(p / 0.44, 0, 1))
    const fadeOutDeck = 1 - smootherstep(clamp((p - 0.42) / 0.16, 0, 1))
    const scatterSeeds = [
      { ox: -0.34, oy: -0.24, rx: 24, ry: -18, rz: -14, sc: 0.34 },
      { ox: 0.36, oy: -0.22, rx: 22, ry: -16, rz: 12, sc: 0.34 },
      { ox: -0.36, oy: 0.26, rx: 25, ry: -20, rz: 10, sc: 0.35 },
      { ox: 0.34, oy: 0.25, rx: 23, ry: -15, rz: -11, sc: 0.35 },
      { ox: 0.04, oy: -0.33, rx: 24, ry: -17, rz: 6, sc: 0.34 },
      { ox: 0.0, oy: 0.0, rx: 22, ry: -16, rz: -6, sc: 0.5 },
    ]
    scatterSeeds.forEach((seed, idx) => {
      const stackShift = (scatterSeeds.length - 1 - idx) * 0.012
      const pose: ResolvedPose3D = {
        ...basePose,
        rotateX: seed.rx + (14 - seed.rx) * gather,
        rotateY: seed.ry + (-10 - seed.ry) * gather,
        rotateZ: seed.rz + (-3 + stackShift * 120 - seed.rz) * gather,
        scale: seed.sc + (0.56 - seed.sc) * gather,
        offsetX: seed.ox * (1 - gather) + stackShift * 0.6 * gather,
        offsetY: seed.oy * (1 - gather) + stackShift * 0.9 * gather,
      }
      const proj = createProjector3D(pose, width, height)
      drawProjectedCardQuad(proj, cardFill, cardBorder, fadeOutDeck, `0${idx + 1}`)
    })
  }

  // 阶段 2：主品牌 3D 卡片翻转立起并平滑落版为全画幅标题与副标题标语
  const heroStart = useStack ? 0.38 : 0.0
  if (p >= heroStart) {
    const hp = clamp((p - heroStart) / Math.max(0.01, 1 - heroStart), 0, 1)
    const flip = smootherstep(clamp(hp / 0.58, 0, 1))
    const dissolveCard = smootherstep(clamp((hp - 0.52) / 0.32, 0, 1))

    if (dissolveCard < 0.995) {
      const heroPose: ResolvedPose3D = {
        ...basePose,
        rotateX: (1 - flip) * 14,
        rotateY: (1 - flip) * -22,
        rotateZ: (1 - flip) * -2,
        scale: 0.56 + 0.22 * flip + 0.22 * dissolveCard,
      }
      const heroProj = createProjector3D(heroPose, width, height)
      drawProjectedCardQuad(heroProj, cardFill, cardBorder, (1 - dissolveCard) * smootherstep(clamp(hp * 4, 0, 1)))
    }

    // 品牌徽章、主标题与副标题（随卡片翻转渐入并居中落版）
    const textAlpha = smootherstep(clamp((hp - 0.08) / 0.35, 0, 1))
    const subAlpha = smootherstep(clamp((hp - 0.45) / 0.35, 0, 1))
    const liftY = (1 - flip) * 18 * unit

    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const cx = width * 0.5
    const cy = height * 0.5 + liftY

    if (outro.badge.trim()) {
      ctx.globalAlpha = textAlpha
      const badgeFont = Math.max(13, Math.round(26 * unit))
      ctx.font = `600 ${badgeFont}px "Segoe UI", -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`
      const bw = ctx.measureText(outro.badge.trim()).width + 38 * unit
      const bh = 46 * unit
      const bx = cx - bw / 2
      const by = cy - 86 * unit - bh / 2
      ctx.shadowColor = light ? 'rgba(37, 99, 235, 0.14)' : 'rgba(0, 0, 0, 0.35)'
      ctx.shadowBlur = 16 * unit
      ctx.shadowOffsetY = 4 * unit
      ctx.fillStyle = light ? '#ffffff' : '#232634'
      ctx.beginPath()
      if (typeof ctx.roundRect === 'function') ctx.roundRect(bx, by, bw, bh, bh / 2)
      else ctx.rect(bx, by, bw, bh)
      ctx.fill()
      ctx.shadowColor = 'transparent'
      ctx.fillStyle = light ? '#1d4ed8' : '#f29a38'
      ctx.fillText(outro.badge.trim(), cx, by + bh / 2)
    }

    if (outro.title.trim()) {
      ctx.globalAlpha = textAlpha
      const titleFont = Math.max(20, Math.round(74 * unit))
      ctx.font = `700 ${titleFont}px "Segoe UI", -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`
      ctx.fillStyle = light ? '#0f172a' : '#f8fafc'
      ctx.fillText(outro.title.trim(), cx, cy - 6 * unit, width * 0.84)
    }

    if (outro.subtitle.trim() && subAlpha > 0.005) {
      ctx.globalAlpha = subAlpha
      const subFont = Math.max(13, Math.round(34 * unit))
      ctx.font = `500 ${subFont}px "Segoe UI", -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`
      ctx.fillStyle = light ? '#334155' : '#94a3b8'
      ctx.fillText(outro.subtitle.trim(), cx, cy + 72 * unit + (1 - subAlpha) * 14 * unit, width * 0.8)
    }
    ctx.restore()
  }
}
