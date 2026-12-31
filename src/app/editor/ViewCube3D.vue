<template>
  <div
    class="view-cube-gizmo"
    :class="{ dragging: isDragging, hovered: cubeHovered }"
    :aria-label="t('editor.cubeAria')"
    @pointerenter="cubeHovered = true"
    @pointerleave="cubeHovered = false; hoveredTarget = ''"
    @pointerdown.stop
  >
    <div
      class="cube-viewport"
      :style="{ perspective: orthographic ? 'none' : `${FOCAL}px` }"
      @pointerdown.prevent="onPointerDown"
    >
      <!-- 真实 CSS 3D 立方体：六个面与上面的文字天然具有真实三维透视形变与背面剔除 -->
      <div class="cube-body" :style="{ transform: cubeMatrix3d }">
        <div
          v-for="face in faces"
          :key="face.id"
          class="cube-face"
          :class="[`face-${face.id}`, { hovered: hoveredTarget === `face:${face.id}` }]"
          :style="{ transform: face.transform }"
          data-snap-type="face"
          :data-snap-id="face.id"
          role="button"
          :aria-label="t(face.ariaKey)"
          @pointerenter="hoveredTarget = `face:${face.id}`"
          @pointerleave="onLeave(`face:${face.id}`)"
        >
          <span class="face-text">{{ t(face.shortKey) }}</span>
        </div>
      </div>

      <!-- 顶点正交吸附热点：平时完全隐形保持极简，悬停立方体时在可见角点浮现细腻锚点 -->
      <button
        v-for="vertex in visibleVertices"
        :key="vertex.id"
        type="button"
        class="vertex-spot"
        :class="{ hovered: hoveredTarget === `vertex:${vertex.id}`, active: isActiveOrthoVertex(vertex) }"
        :style="{ left: `${vertex.px}px`, top: `${vertex.py}px` }"
        data-snap-type="vertex"
        :data-snap-id="vertex.id"
        :aria-label="vertex.label"
        @pointerenter="hoveredTarget = `vertex:${vertex.id}`"
        @pointerleave="onLeave(`vertex:${vertex.id}`)"
      >
        <i class="vertex-pin" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '@/shared/i18n'
import { clamp } from '@/shared/editor/model'

export interface CubeSnapPose {
  rotateX: number
  rotateY: number
  rotateZ: number
  orthographic: boolean
}

const props = defineProps<{
  rotateX: number
  rotateY: number
  rotateZ: number
  orthographic: boolean
  enabled: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  remember: []
  dragPose: [pose: { rotateX: number; rotateY: number }]
  snapPose: [pose: CubeSnapPose]
}>()

const isDragging = ref(false)
const cubeHovered = ref(false)
const hoveredTarget = ref('')

function onLeave(key: string) {
  if (hoveredTarget.value === key) hoveredTarget.value = ''
}

const VIEW_SIZE = 72
const CENTER = VIEW_SIZE / 2
const HALF = 20
const FOCAL = 140

type FaceId = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom'

const faces: Array<{ id: FaceId; shortKey: string; ariaKey: string; transform: string }> = [
  { id: 'front', shortKey: 'editor.cubeFaceFront', ariaKey: 'editor.cubeSnapFront', transform: `translateZ(${HALF}px)` },
  { id: 'back', shortKey: 'editor.cubeFaceBack', ariaKey: 'editor.cubeSnapFront', transform: `rotateY(180deg) translateZ(${HALF}px)` },
  { id: 'right', shortKey: 'editor.cubeFaceRight', ariaKey: 'editor.cubeSnapRight', transform: `rotateY(90deg) translateZ(${HALF}px)` },
  { id: 'left', shortKey: 'editor.cubeFaceLeft', ariaKey: 'editor.cubeSnapLeft', transform: `rotateY(-90deg) translateZ(${HALF}px)` },
  { id: 'top', shortKey: 'editor.cubeFaceTop', ariaKey: 'editor.cubeSnapTop', transform: `rotateX(90deg) translateZ(${HALF}px)` },
  { id: 'bottom', shortKey: 'editor.cubeFaceBottom', ariaKey: 'editor.cubeSnapBottom', transform: `rotateX(-90deg) translateZ(${HALF}px)` },
]

// 与 scene3d.ts 完全一致的正交右手三维基向量 (c0, c1, n)
const basis = computed(() => {
  const rx = props.enabled ? props.rotateX : 0
  const ry = props.enabled ? props.rotateY : 0
  const rz = props.enabled ? props.rotateZ : 0
  const a = (rx * Math.PI) / 180
  const b = (ry * Math.PI) / 180
  const g = (rz * Math.PI) / 180
  const ca = Math.cos(a), sa = Math.sin(a)
  const cb = Math.cos(b), sb = Math.sin(b)
  const cg = Math.cos(g), sg = Math.sin(g)

  const c0 = { x: cb * cg, y: cb * sg, z: sb }
  const c1 = { x: sa * sb * cg - ca * sg, y: sa * sb * sg + ca * cg, z: -sa * cb }
  const n = {
    x: c0.y * c1.z - c0.z * c1.y,
    y: c0.z * c1.x - c0.x * c1.z,
    z: c0.x * c1.y - c0.y * c1.x,
  }
  return { c0, c1, n }
})

// CSS 3D 坐标系（+Z 朝向观察者）与 scene3d.ts（+Z 深入屏幕）的精确刚体矩阵映射（列主序 matrix3d）
const cubeMatrix3d = computed(() => {
  const { c0, c1, n } = basis.value
  const vals = [
    c0.x, c0.y, -c0.z, 0,
    c1.x, c1.y, -c1.z, 0,
    -n.x, -n.y, n.z, 0,
    0, 0, 0, 1,
  ].map(v => Number(v.toFixed(6)))
  return `matrix3d(${vals.join(',')})`
})

function projectCubeCorner(sx: -1 | 1, sy: -1 | 1, sz: -1 | 1) {
  const { c0, c1, n } = basis.value
  const X = (sx * c0.x + sy * c1.x + sz * n.x) * HALF
  const Y = (sx * c0.y + sy * c1.y + sz * n.y) * HALF
  const Z = (sx * c0.z + sy * c1.z + sz * n.z) * HALF
  const w = props.orthographic ? 1 : Math.max(0.35, (FOCAL + Z) / FOCAL)
  return { x: CENTER + X / w, y: CENTER + Y / w, z: Z }
}

interface VertexItem {
  id: string
  sx: -1 | 1
  sy: -1 | 1
  sz: -1 | 1
  px: number
  py: number
  pz: number
  targetX: number
  targetY: number
  label: string
}

const visibleVertices = computed<VertexItem[]>(() => {
  const { c0, c1, n } = basis.value
  const faceVisible: Record<FaceId, boolean> = {
    front: n.z > 0.03,
    back: n.z < -0.03,
    left: c0.z > 0.03,
    right: c0.z < -0.03,
    top: c1.z > 0.03,
    bottom: c1.z < -0.03,
  }
  const list: VertexItem[] = []
  for (const sx of [-1, 1] as const) {
    for (const sy of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        const incident: FaceId[] = [
          sx < 0 ? 'left' : 'right',
          sy < 0 ? 'top' : 'bottom',
          sz < 0 ? 'front' : 'back',
        ]
        if (!incident.some(f => faceVisible[f])) continue
        const p = projectCubeCorner(sx, sy, sz)
        const targetX = sy < 0 ? -22 : 22
        const targetY = sx < 0 ? 26 : -26
        const cornerKey = sy < 0
          ? (sx < 0 ? 'editor.cubeVertexTopLeft' : 'editor.cubeVertexTopRight')
          : (sx < 0 ? 'editor.cubeVertexBottomLeft' : 'editor.cubeVertexBottomRight')
        list.push({
          id: `${sx}_${sy}_${sz}`,
          sx,
          sy,
          sz,
          px: p.x,
          py: p.y,
          pz: p.z,
          targetX,
          targetY,
          label: t(cornerKey),
        })
      }
    }
  }
  return list.sort((a, b) => b.pz - a.pz)
})

function isActiveOrthoVertex(v: VertexItem) {
  return (
    props.enabled &&
    props.orthographic &&
    v.sz === -1 &&
    Math.abs(props.rotateX - v.targetX) < 2.5 &&
    Math.abs(props.rotateY - v.targetY) < 2.5
  )
}

function snapToFace(id: FaceId) {
  if (props.disabled) return
  const targets: Record<FaceId, { rotateX: number; rotateY: number; rotateZ: number }> = {
    front: { rotateX: 0, rotateY: 0, rotateZ: 0 },
    back: { rotateX: 0, rotateY: 0, rotateZ: 0 },
    left: { rotateX: 0, rotateY: 28, rotateZ: 0 },
    right: { rotateX: 0, rotateY: -28, rotateZ: 0 },
    top: { rotateX: -24, rotateY: 0, rotateZ: 0 },
    bottom: { rotateX: 24, rotateY: 0, rotateZ: 0 },
  }
  emit('snapPose', { ...targets[id], orthographic: props.orthographic })
}

function snapToVertex(id: string) {
  if (props.disabled) return
  const found = visibleVertices.value.find(v => v.id === id)
  if (!found) return
  emit('snapPose', {
    rotateX: found.targetX,
    rotateY: found.targetY,
    rotateZ: 0,
    orthographic: true,
  })
}

function onPointerDown(e: PointerEvent) {
  if (props.disabled || e.button !== 0) return
  const target = e.target as Element | null
  const snapEl = target?.closest<HTMLElement>('[data-snap-type]')
  const snapType = snapEl?.dataset.snapType
  const snapId = snapEl?.dataset.snapId

  const startX = e.clientX
  const startY = e.clientY
  const baseX = props.enabled ? props.rotateX : 0
  const baseY = props.enabled ? props.rotateY : 0
  let dragged = false

  const onMove = (ev: PointerEvent) => {
    const dx = ev.clientX - startX
    const dy = ev.clientY - startY
    if (!dragged && Math.hypot(dx, dy) < 4) return
    if (!dragged) {
      dragged = true
      isDragging.value = true
      emit('remember')
    }
    let nextY = clamp(baseY + dx * 0.55, -45, 45)
    let nextX = clamp(baseX - dy * 0.55, -45, 45)
    if (ev.shiftKey) {
      nextY = Math.round(nextY / 5) * 5
      nextX = Math.round(nextX / 5) * 5
    } else {
      nextY = Math.round(nextY * 2) / 2
      nextX = Math.round(nextX * 2) / 2
    }
    emit('dragPose', { rotateX: nextX, rotateY: nextY })
  }

  const onUp = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    isDragging.value = false
    if (!dragged && snapType && snapId) {
      if (snapType === 'vertex') snapToVertex(snapId)
      else if (snapType === 'face') snapToFace(snapId as FaceId)
    }
  }

  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp, { once: true })
  window.addEventListener('pointercancel', onUp, { once: true })
}
</script>

<style scoped>
/* 极简无底盘悬浮三维立方体：平时零圆环/零圆点干扰，文字随三维面真实透视形变 */
.view-cube-gizmo {
  position: absolute;
  top: 10px;
  right: 12px;
  z-index: 9;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  user-select: none;
  -webkit-user-select: none;
}

.cube-viewport {
  position: relative;
  width: 72px;
  height: 72px;
  display: grid;
  place-items: center;
  cursor: grab;
  touch-action: none;
}
.view-cube-gizmo.dragging .cube-viewport {
  cursor: grabbing;
}

.cube-body {
  position: relative;
  width: 40px;
  height: 40px;
  transform-style: preserve-3d;
  -webkit-transform-style: preserve-3d;
  will-change: transform;
}

.cube-face {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  box-sizing: border-box;
  border: 1px solid rgba(255, 255, 255, 0.19);
  border-radius: 4px;
  background: #1d1e27;
  color: rgba(235, 236, 245, 0.85);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

/* 利用微妙明度差区分朝向面，保持极简中性高级感 */
.face-front { background: linear-gradient(155deg, #2a2d3a 0%, #20222d 100%); border-color: rgba(255, 255, 255, 0.28); color: #f6f7fc; }
.face-top { background: #2c2e3b; }
.face-left,
.face-right { background: #1c1e27; }
.face-bottom,
.face-back { background: #151720; }

.cube-face.hovered {
  background: linear-gradient(155deg, #383b4d 0%, #2c2f3f 100%);
  border-color: rgba(242, 154, 56, 0.78);
  color: #ffe4c2;
}

.face-text {
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  letter-spacing: 0;
  pointer-events: none;
  transform: translateZ(0.2px);
}

/* 顶点正交热点：平时完全透明隐形，悬停立方体时显现极细微点，指向顶点时点亮 */
.vertex-spot {
  position: absolute;
  width: 14px !important;
  height: 14px !important;
  min-height: 0 !important;
  padding: 0 !important;
  margin: -7px 0 0 -7px;
  border: 0;
  border-radius: 50%;
  background: transparent !important;
  display: grid;
  place-items: center;
  cursor: pointer;
  z-index: 3;
}

.vertex-pin {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.32);
  opacity: 0;
  transform: scale(0.8);
  transition: opacity 0.14s ease, transform 0.14s ease, background-color 0.14s ease;
  pointer-events: none;
}

.view-cube-gizmo.hovered .vertex-pin {
  opacity: 1;
  transform: scale(1);
}

.vertex-spot.active .vertex-pin {
  opacity: 0.85;
  background: #f29a38;
}

.vertex-spot.hovered .vertex-pin {
  opacity: 1;
  width: 6px;
  height: 6px;
  background: #f29a38;
  box-shadow: 0 0 6px rgba(242, 154, 56, 0.75);
}
</style>
