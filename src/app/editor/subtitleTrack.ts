// 字幕轨：导入字幕文件、逐条修改、统一样式、整体平移、导出 SRT。
// 每条字幕就是一个文字图层片段，放在带 subtitle 标记的图层轨道里，画面、时间轴和导出都沿用图层那一套。
import { computed, type ComputedRef, type Ref } from 'vue'
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import { MAX_OVERLAY_TRACKS, clamp, makeId, outputToSourceTime, segmentsDuration, sourceToOutputTime, type AnnotationClip, type EditorProject, type OverlayTrack, type SpeedClip, type TextStyle, type TimeSegment } from '@/shared/editor/model'
import { SUBTITLE_EXTENSIONS, decodeSubtitle, formatSrt, parseSubtitles, type Cue } from '@/shared/editor/subtitles'

export interface SubtitleTrackContext {
  project: Ref<EditorProject | null>
  time: Ref<number>
  duration: ComputedRef<number>
  exporting: Ref<boolean>
  segments: ComputedRef<TimeSegment[]>
  speeds: () => SpeedClip[]
  select: (id: string) => void
  seek: (time: number) => void
  remember: () => void
  paint: () => void
  notify: (text: string, error?: boolean) => void
  t: (key: string, params?: Record<string, string | number>) => string
}
/** 文件里的时间对应什么：output 是剪辑后的成片，source 是原始录屏 */
export type SubtitleBasis = 'output' | 'source'
/** 太短的字幕看不清，也拖不动 */
const MIN_CUE = 0.1

/** 字幕的默认样子。没有入场动画：一句接一句时淡入淡出会闪。 */
export const SUBTITLE_LOOK: Pick<AnnotationClip, 'x' | 'y' | 'space' | 'color' | 'fontSize' | 'maxWidth' | 'style'> = {
  x: 0.5, y: 0.9, space: 'screen', color: '#ffffff', fontSize: 42, maxWidth: 0.84,
  style: { weight: 600, background: '#000000', backgroundOpacity: 0.6, backgroundRadius: 8, backgroundPadding: 12 },
}

export function useSubtitleTrack(context: SubtitleTrackContext) {
  const { project, t } = context
  const track = computed<OverlayTrack | undefined>(() => project.value?.overlayTracks?.find(item => item.subtitle))
  const cues = computed<AnnotationClip[]>(() => [...(track.value?.clips ?? [])].sort((a, b) => a.start - b.start))
  /** 播放头处正在显示的那一条 */
  const currentCue = computed(() => cues.value.find(cue => context.time.value >= cue.start && context.time.value < cue.end)?.id ?? null)
  const editable = () => !!project.value && !context.exporting.value && !track.value?.locked

  /** 快捷键提示默认也在底部居中：会显示提示时，字幕往上让一点，两者不叠在一起 */
  const defaultY = () => {
    const p = project.value
    return p?.cursor.keyHints && p.originalKeys.length && (p.cursor.keyHintLayout?.y ?? 1) > 0.85 ? 0.8 : SUBTITLE_LOOK.y
  }
  /** 新字幕沿用已有字幕的样式 */
  const look = () => {
    const first = track.value?.clips[0]
    return JSON.parse(JSON.stringify(first ? { ...SUBTITLE_LOOK, ...Object.fromEntries(Object.keys(SUBTITLE_LOOK).filter(key => first[key as keyof AnnotationClip] !== undefined).map(key => [key, first[key as keyof AnnotationClip]])) } : { ...SUBTITLE_LOOK, y: defaultY() })) as typeof SUBTITLE_LOOK
  }
  const makeCue = (start: number, end: number, text: string, style = look()): AnnotationClip =>
    ({ ...style, style: { ...style.style }, id: makeId(), start, end, text, kind: 'text', origin: 'manual', enabled: true })
  function ensureTrack(): OverlayTrack | null {
    const p = project.value!
    if (track.value) return track.value
    if (!p.overlayTracks) p.overlayTracks = []
    const tracks = p.overlayTracks
    if (tracks.length >= MAX_OVERLAY_TRACKS) { context.notify(t('editor.trackLimit', { count: MAX_OVERLAY_TRACKS }), true); return null }
    // 字幕放在最上层，不被别的图层挡住
    tracks.push({ id: makeId(), name: t('subtitle.track'), visible: true, locked: false, subtitle: true, clips: [] })
    return tracks[tracks.length - 1]
  }

  /** 用文件里的字幕换掉现有的字幕（可以撤销）。返回导入了几条。 */
  function applyCues(found: Cue[], basis: SubtitleBasis): number {
    const p = project.value
    if (!p || !editable()) return 0
    const segments = context.segments.value, speeds = context.speeds(), total = context.duration.value
    const kept = segmentsDuration(segments, speeds), limit = basis === 'output' ? kept : total
    const place = (time: number) => clamp(basis === 'output' ? outputToSourceTime(segments, time, speeds) : time, 0, total)
    const style = look(), clips: AnnotationClip[] = []
    for (const cue of found) {
      if (cue.start >= limit) continue
      const start = place(cue.start), end = place(Math.min(cue.end, limit))
      if (end - start > 0.01) clips.push(makeCue(start, end, cue.text.slice(0, 2000), style))
    }
    if (!clips.length) return 0
    context.remember()
    const target = ensureTrack()
    if (!target) return 0
    target.clips = clips; target.visible = true
    context.paint()
    return clips.length
  }
  async function importSubtitles(basis: SubtitleBasis = 'output') {
    if (!editable()) return
    const picked = await open({ multiple: false, title: t('subtitle.import'), filters: [{ name: t('subtitle.files'), extensions: SUBTITLE_EXTENSIONS }] }).catch(() => null)
    const path = Array.isArray(picked) ? picked[0] : picked
    if (!path) return
    const name = String(path).split(/[\\/]/).pop() || String(path)
    try {
      const response = await fetch(convertFileSrc(String(path)))
      if (!response.ok) throw new Error(String(response.status))
      const found = parseSubtitles(decodeSubtitle(new Uint8Array(await response.arrayBuffer())))
      if (!found.length) { context.notify(t('subtitle.empty', { name }), true); return }
      const count = applyCues(found, basis)
      if (!count) { context.notify(t('subtitle.outOfRange', { name }), true); return }
      const skipped = found.length - count
      context.notify(skipped ? t('subtitle.importedSome', { count, skipped }) : t('subtitle.imported', { count }))
    } catch { context.notify(t('subtitle.failed', { name }), true) }
  }

  /** 在播放头处加一条；正好在某条中间时，加在它后面。 */
  function addCue() {
    if (!editable()) return
    const total = context.duration.value
    let start = Math.min(context.time.value, Math.max(0, total - MIN_CUE))
    for (const cue of cues.value) if (start >= cue.start - 0.001 && start < cue.end) start = cue.end
    const next = cues.value.find(cue => cue.start > start)?.start ?? total
    if (Math.min(next, total) - start < MIN_CUE) { context.notify(t('subtitle.noRoom'), true); return }
    context.remember()
    const target = ensureTrack()
    if (!target) return
    const cue = makeCue(start, Math.min(start + 2.5, next, total), t('subtitle.newText'))
    target.clips.push(cue); context.select(cue.id); context.seek(start + 0.01)
  }
  const find = (id: string) => track.value?.clips.find(cue => cue.id === id)
  function setText(id: string, text: string) { const cue = find(id); if (cue && editable()) { cue.text = text; context.paint() } }
  /** 改开始或结束时间；不会让一条字幕短到看不见 */
  function setTime(id: string, edge: 'start' | 'end', value: number) {
    const cue = find(id)
    if (!cue || !editable() || !Number.isFinite(value)) return
    context.remember()
    if (edge === 'start') cue.start = clamp(value, 0, Math.max(0, cue.end - MIN_CUE))
    else cue.end = clamp(value, Math.min(context.duration.value, cue.start + MIN_CUE), context.duration.value)
    context.paint()
  }
  function removeCue(id: string) {
    const target = track.value
    if (!target || !editable()) return
    context.remember(); target.clips = target.clips.filter(cue => cue.id !== id); context.paint()
  }
  /** 从播放头处把一条分成两条：有换行就按行分，否则按时间比例分文字 */
  function splitCue(id: string) {
    const cue = find(id), at = context.time.value
    if (!cue || !editable()) return
    if (at - cue.start < MIN_CUE || cue.end - at < MIN_CUE) { context.notify(t('subtitle.splitHint'), true); return }
    context.remember()
    const lines = cue.text.split('\n'), cut = splitText(cue.text, (at - cue.start) / (cue.end - cue.start))
    const [first, second] = lines.length > 1 ? [lines.slice(0, Math.ceil(lines.length / 2)).join('\n'), lines.slice(Math.ceil(lines.length / 2)).join('\n')] : cut
    const rest: AnnotationClip = { ...JSON.parse(JSON.stringify(cue)), id: makeId(), start: at, text: second }
    cue.end = at; cue.text = first; track.value!.clips.push(rest); context.paint()
  }
  /** 和后面一条合并 */
  function mergeNext(id: string) {
    const index = cues.value.findIndex(cue => cue.id === id), cue = find(id), next = cues.value[index + 1]
    if (!cue || !next || !editable()) return
    context.remember()
    cue.end = Math.max(cue.end, next.end); cue.text = `${cue.text}\n${next.text}`.slice(0, 2000)
    track.value!.clips = track.value!.clips.filter(item => item.id !== next.id); context.paint()
  }
  /** 全部提前（负数）或推迟。整体平移，碰到开头或结尾就停，不会把几条挤在一起。 */
  function shiftAll(delta: number) {
    const list = cues.value
    if (!list.length || !editable()) return
    const least = -list[0].start, most = context.duration.value - Math.max(...list.map(cue => cue.end)), move = clamp(delta, Math.min(0, least), Math.max(0, most))
    if (Math.abs(move) < 0.0005) { context.notify(t('subtitle.shiftLimit'), true); return }
    context.remember()
    for (const cue of track.value!.clips) { cue.start = Math.max(0, cue.start + move); cue.end = Math.min(context.duration.value, cue.end + move) }
    context.paint()
  }
  /** 统一修改所有字幕的样子 */
  function setLook(patch: Partial<Pick<AnnotationClip, 'fontSize' | 'color' | 'y'>>, style?: Partial<TextStyle>) {
    if (!track.value || !editable()) return
    for (const cue of track.value.clips) {
      Object.assign(cue, patch)
      if (!style) continue
      const next = { ...cue.style, ...style }
      for (const key of Object.keys(next) as (keyof TextStyle)[]) if (next[key] === undefined) delete next[key]
      cue.style = next
    }
    context.paint()
  }
  function clearCues() {
    const p = project.value, target = track.value
    if (!p?.overlayTracks || !target || !editable()) return
    context.remember()
    p.overlayTracks = p.overlayTracks.filter(item => item !== target && item.id !== target.id)
    if (!p.overlayTracks.length) delete p.overlayTracks
    context.paint()
  }
  /** 导出的时间是成片里的时间，和导出的视频对得上；被剪掉的字幕不写进去。 */
  function cuesForExport(): Cue[] {
    const segments = context.segments.value, speeds = context.speeds()
    return cues.value.filter(cue => cue.enabled)
      .map(cue => ({ start: sourceToOutputTime(segments, cue.start, speeds), end: sourceToOutputTime(segments, cue.end, speeds), text: cue.text }))
      .filter(cue => cue.end - cue.start > 0.01)
  }
  async function exportSubtitles() {
    const p = project.value, list = cuesForExport()
    if (!p || !list.length) { context.notify(t('subtitle.nothing'), true); return }
    const path = await save({ title: t('subtitle.export'), defaultPath: `${p.source.path.replace(/\.[^.]+$/, '')}-edited.srt`, filters: [{ name: t('subtitle.files'), extensions: ['srt'] }] }).catch(() => null)
    if (!path) return
    try { await invoke('save_text_file', { path, content: formatSrt(list) }); context.notify(t('subtitle.exported', { path })) }
    catch (error) { context.notify(t('subtitle.exportFailed', { error: String(error) }), true) }
  }
  return { track, cues, currentCue, importSubtitles, applyCues, addCue, setText, setTime, removeCue, splitCue, mergeNext, shiftAll, setLook, clearCues, exportSubtitles }
}

/** 按比例把一句话分成两半，尽量断在空格或标点后面 */
export function splitText(text: string, ratio: number): [string, string] {
  const chars = [...text], wanted = clamp(Math.round(chars.length * ratio), 1, Math.max(1, chars.length - 1))
  if (chars.length < 2) return [text, text]
  let best = wanted
  for (let reach = 0; reach <= Math.ceil(chars.length / 4); reach++) {
    const at = [wanted - reach, wanted + reach].find(index => index > 0 && index < chars.length && /[\s,.!?;:，。！？；：、]/.test(chars[index - 1]))
    if (at !== undefined) { best = at; break }
  }
  return [chars.slice(0, best).join('').trim(), chars.slice(best).join('').trim()]
}
