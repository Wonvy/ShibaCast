// 编辑器里“保留哪些时间段”的逻辑：裁剪开头和结尾、从中间剪掉片段，以及拖动时的吸附和参考线。
// 从 RecordingEditor.vue 里拆出来的：这里只依赖传进来的几个状态和操作，不直接碰界面。
import { computed, ref, type ComputedRef, type Ref } from 'vue'
import { allAnnotations, clamp, keptSegments, makeId, segmentsDuration, type EditorProject } from '@/shared/editor/model'

/** 裁剪后保留的内容、以及剪掉的片段的最短长度（秒）。 */
export const MIN_TRIM = 0.1
/** 吸附距离（屏幕像素）。 */
const SNAP_PIXELS = 8

export interface TrimCutsSnapContext {
  project: Ref<EditorProject | null>
  /** 源视频时长（秒） */
  duration: ComputedRef<number>
  /** 播放头位置（秒） */
  time: Ref<number>
  exporting: Ref<boolean>
  /** 时间轴内容区的宽度（像素），用来把吸附距离换算成时间 */
  timelineWidth: ComputedRef<number>
  /** 按键的时间点，作为吸附目标 */
  keyTimes: () => number[]
  pause: () => void
  /** 记一步撤销 */
  remember: () => void
  seek: (time: number) => void
  startPointerOperation: (move: (event: PointerEvent) => void, onFinish?: () => void) => void
}

export function useTrimCutsSnap(context: TrimCutsSnapContext) {
  const { project, duration, time, exporting } = context

  // ---------- 裁剪开头和结尾 ----------
  // 只保留 [start, end] 这一段；没有设置时就是整段。预览和导出都只用保留的部分。
  const trimRange = computed(() => {
    const d = duration.value, start = clamp(project.value?.trim?.start ?? 0, 0, d), end = clamp(project.value?.trim?.end ?? d, 0, d)
    return end - start >= Math.min(MIN_TRIM, d) ? { start, end } : { start: 0, end: d }
  })
  const trimmed = computed(() => trimRange.value.start > 0.0005 || trimRange.value.end < duration.value - 0.0005)
  function setTrim(start: number, end: number) {
    const p = project.value, d = duration.value
    if (!p) return
    start = clamp(start, 0, Math.max(0, d - MIN_TRIM)); end = clamp(end, Math.min(d, start + MIN_TRIM), d)
    if (start <= 0.0005 && end >= d - 0.0005) delete p.trim; else p.trim = { start, end }
  }
  function trimAtPlayhead(edge: 'start' | 'end') {
    if (!project.value || exporting.value) return
    context.pause(); context.remember()
    if (edge === 'start') setTrim(Math.min(time.value, trimRange.value.end - MIN_TRIM), trimRange.value.end)
    else setTrim(trimRange.value.start, Math.max(time.value, trimRange.value.start + MIN_TRIM))
  }
  function clearTrim() { if (!project.value?.trim || exporting.value) return; context.remember(); delete project.value.trim }
  function dragTrim(e: PointerEvent, edge: 'start' | 'end') {
    if (exporting.value || !project.value) return
    context.pause(); context.remember()
    const rect = ((e.currentTarget as HTMLElement).parentElement as HTMLElement).getBoundingClientRect()
    const targets = snapTargets(new Set(), false)
    const move = (event: PointerEvent) => {
      const at = snapValue(clamp((event.clientX - rect.left) / rect.width) * duration.value, targets, event.altKey)
      if (edge === 'start') setTrim(Math.min(at, trimRange.value.end - MIN_TRIM), trimRange.value.end); else setTrim(trimRange.value.start, Math.max(at, trimRange.value.start + MIN_TRIM))
      // 拖的时候画面跟着走，方便看清剪在哪一帧
      context.seek(edge === 'start' ? trimRange.value.start : trimRange.value.end)
    }
    move(e); context.startPointerOperation(move, () => { snapGuide.value = null })
  }

  // ---------- 从中间剪掉片段 ----------
  // 时间轴仍按源视频时间排布，剪掉的部分显示为阴影，预览和导出时跳过。
  const cuts = computed(() => project.value?.cuts || [])
  const segments = computed(() => keptSegments(duration.value, project.value?.trim, cuts.value))
  const activeSpeedClips = computed(() =>
    project.value?.trackVisibility?.speed === false ? [] : (project.value?.speedClips ?? []),
  )
  const outroLen = computed(() =>
    project.value?.outroCard?.enabled ? Math.max(0, project.value.outroCard.duration) : 0,
  )
  const keptDuration = computed(() => segmentsDuration(segments.value, activeSpeedClips.value, outroLen.value))
  const hasRemoved = computed(() => segmentsDuration(segments.value) < duration.value - 0.0005)
  /** 被剪掉的各段（含开头和结尾），用来画阴影。 */
  const removedRanges = computed(() => {
    const gaps: Array<{ start: number; end: number }> = []
    let cursor = 0
    for (const segment of segments.value) { if (segment.start - cursor > 0.0005) gaps.push({ start: cursor, end: segment.start }); cursor = segment.end }
    if (duration.value - cursor > 0.0005) gaps.push({ start: cursor, end: duration.value })
    return gaps
  })
  function addCut() {
    const p = project.value
    if (!p || exporting.value) return
    const range = trimRange.value, length = Math.min(1, (range.end - range.start) / 2)
    if (length < MIN_TRIM) return
    context.pause(); context.remember()
    const start = clamp(time.value, range.start, range.end - length)
    ;(p.cuts ||= []).push({ id: makeId(), start, end: start + length })
  }
  function removeCut(id: string) {
    const p = project.value
    if (!p?.cuts || exporting.value) return
    context.remember(); p.cuts = p.cuts.filter(cut => cut.id !== id)
    if (!p.cuts.length) delete p.cuts
  }
  function dragCut(e: PointerEvent, id: string, edge: 'start' | 'end') {
    const cut = project.value?.cuts?.find(item => item.id === id)
    if (!cut || exporting.value) return
    context.pause(); context.remember()
    const rect = ((e.currentTarget as HTMLElement).parentElement as HTMLElement).getBoundingClientRect()
    const targets = snapTargets(new Set([id]))
    const move = (event: PointerEvent) => {
      const at = snapValue(clamp((event.clientX - rect.left) / rect.width) * duration.value, targets, event.altKey)
      if (edge === 'start') cut.start = clamp(at, 0, cut.end - MIN_TRIM); else cut.end = clamp(at, cut.start + MIN_TRIM, duration.value)
      context.seek(edge === 'start' ? cut.start : cut.end)
    }
    move(e); context.startPointerOperation(move, () => { snapGuide.value = null })
  }
  /** 播放头落在被剪掉的部分时，接下来应该从哪里播；后面没有保留的内容时返回 null。 */
  function nextKeptTime(at: number): number | null {
    for (const segment of segments.value) { if (at < segment.end - 0.001) return Math.max(at, segment.start) }
    return null
  }

  // ---------- 吸附 ----------
  // 拖动片段、裁剪把手时，靠近其它片段的边缘、播放头、裁剪点、点击和按键的时间点就自动对齐，并显示一条参考线。
  // 按住 Alt 拖动可以暂时关闭吸附。
  /** 参考线所在的时间；没有吸附时为 null。 */
  const snapGuide = ref<number | null>(null)
  /** 可以吸附到的时间点。`exclude` 是正在拖动的东西自己的 id（片段或剪掉的片段），它们不能吸附到自己。 */
  function snapTargets(exclude: Set<string> = new Set(), includeTrim = true): number[] {
    const p = project.value
    if (!p) return []
    const points = [0, duration.value, time.value]
    if (includeTrim && trimmed.value) points.push(trimRange.value.start, trimRange.value.end)
    for (const cut of cuts.value) if (!exclude.has(cut.id)) points.push(cut.start, cut.end)
    for (const clip of [...p.cameras, ...(p.scene3dClips ?? []), ...(p.speedClips ?? []), ...allAnnotations(p)]) if (!exclude.has(clip.id)) points.push(clip.start, clip.end)
    for (const click of p.clicks) points.push(click.time)
    points.push(...context.keyTimes())
    return points.filter(point => Number.isFinite(point))
  }
  /** 离 `value` 最近、且在吸附距离之内的时间点；没有就返回 null。 */
  function nearestSnap(value: number, targets: number[]): number | null {
    const reach = SNAP_PIXELS / context.timelineWidth.value * duration.value
    let best: number | null = null
    for (const target of targets) if (Math.abs(target - value) <= reach && (best === null || Math.abs(target - value) < Math.abs(best - value))) best = target
    return best
  }
  /** 把一个时间点吸附到最近的目标上，并更新参考线。 */
  function snapValue(value: number, targets: number[], disabled: boolean): number {
    const snapped = disabled ? null : nearestSnap(value, targets)
    snapGuide.value = snapped
    return snapped ?? value
  }

  return { trimRange, trimmed, trimAtPlayhead, clearTrim, dragTrim, cuts, segments, keptDuration, hasRemoved, removedRanges, addCut, removeCut, dragCut, nextKeptTime, snapGuide, snapTargets, nearestSnap, snapValue }
}
