<template>
  <section class="recording-editor" :class="{ 'is-exporting': exporting, 'inspector-open': inspectorExpanded, 'navigation-open': navigationExpanded }">
    <header class="editor-header">
      <div class="editor-brand"><ShibaLogo :size="24" /><strong>ShibaCast</strong><span>编辑器</span></div>
      <div class="project-title"><strong>{{ project?.name || '录屏编辑器' }}</strong><small>{{ project ? `${project.source.width} × ${project.source.height} · ${project.source.fps.toFixed(0)} fps` : '将录制变成清晰的演示' }}{{ dirty ? ' · 未保存' : '' }}</small></div>
      <div class="header-actions">
        <button title="打开录屏" aria-label="打开录屏" :disabled="busy || exporting" @click="openVideo"><Video :size="16" /></button>
        <button title="打开工程" aria-label="打开工程" :disabled="busy || exporting" @click="openProject"><FolderOpen :size="16" /></button>
        <button title="保存工程 · Ctrl + S" aria-label="保存工程" :disabled="!project || busy || exporting" @click="saveProject"><Save :size="16" /></button>
        <button title="导出 MP4" aria-label="导出 MP4" class="primary" :disabled="!project || busy || exporting" @click="exportDialog = true"><FileOutput :size="14" />导出</button>
      </div>
    </header>
    <div v-if="!project" class="editor-empty"><MousePointer2 class="empty-symbol" :size="64" /><h2>从点击开始，让演示更流畅</h2><p>打开新录屏，自动生成鼠标直线运动和镜头动画。<br>在时间轴上查看每次点击和快捷键，框选画面即可添加放大效果。</p><button class="primary" :disabled="busy" @click="openVideo">{{ busy ? '正在读取…' : '选择录屏' }}</button></div>
    <template v-else>
      <div ref="workspace" class="editor-workspace" :class="{ 'navigation-collapsed': !showOverview }" :style="{ '--inspector-width': `${inspectorWidth}px`, '--navigation-width': `${navigationWidth}px` }">
        <aside v-show="showOverview" class="navigation-panel" aria-label="导航面板">
          <div class="navigation-preview" :style="{ height: `${navigationOverviewHeight}px` }">
          <div class="overview" aria-label="全画面导航视图" title="边框表示当前显示区域"><canvas ref="overviewCanvas" aria-label="边框表示当前画面放大的区域" /></div>
          <div class="navigation-details"><div class="navigation-view"><span>当前视野</span><output>{{ overviewZoom.toFixed(2) }}×</output></div><div class="navigation-source"><span>尺寸</span><output>{{ project.source.width }} × {{ project.source.height }}</output></div></div>
          </div>
          <div class="navigation-height-resizer" role="separator" tabindex="0" aria-label="调整导航视野高度" aria-orientation="horizontal" title="拖动调整视野高度，双击复位" @pointerdown="resizeNavigationHeight" @dblclick="setNavigationHeight(200)" @keydown.up.prevent="setNavigationHeight(navigationPreviewHeight - 8)" @keydown.down.prevent="setNavigationHeight(navigationPreviewHeight + 8)"><Minus :size="20" /></div>
          <div class="inspector-body selection-properties" aria-label="所选片段属性">
            <h3>{{ selectedItems.length > 1 ? `已选 ${selectedItems.length} 个片段` : selectedItem ? selectedLabel : '媒体信息' }}</h3>
            <dl v-if="selectionDetails.length" class="selection-details"><div v-for="detail in selectionDetails" :key="detail.label"><dt>{{ detail.label }}</dt><dd>{{ detail.value }}</dd></div></dl>
          </div>
        </aside>
        <div v-show="showOverview" class="navigation-resizer" role="separator" tabindex="0" aria-label="调整导航面板宽度" aria-orientation="vertical" title="拖动调整导航宽度，双击复位" @pointerdown="resizeNavigation" @dblclick="setNavigationWidth(200)" @keydown.right.prevent="setNavigationWidth(navigationWidth + 8)" @keydown.left.prevent="setNavigationWidth(navigationWidth - 8)"><Minus class="divider-line vertical" :size="20" /></div>
        <main class="preview-panel">
          <div ref="previewStage" class="preview-stage">
            <div class="preview-frame" :style="previewFrameStyle">
              <video ref="video" class="decode-video" crossorigin="anonymous" :src="videoUrl" preload="auto" @loadeddata="onVideoReady" @timeupdate="onTimeUpdate" @play="playing = true" @pause="playing = false" @ended="playing = false" @seeked="onSeeked" @error="videoError" />
              <canvas ref="canvas" aria-label="编辑预览，使用框选放大工具拖拽选择区域" :class="{ drawing: tool !== 'select' }" @pointerdown="canvasDown" @pointermove="canvasMove" @pointerup="canvasUp" @pointercancel="cancelDrawing" />
              <div v-if="selectionBox" class="selection-box" :style="selectionBox" />
              <div v-if="cameraEditing && cropBoxStyle" class="camera-crop-overlay">
                <div class="camera-crop-region" :style="cropBoxStyle" role="button" tabindex="0" aria-label="移动取景框" title="拖动移动取景框，拖动四角调整大小" @wheel="clipWheel($event, 'cameras', cameraEditing.id)" @pointerdown.stop.prevent="cropDown($event, 'move')" @keydown="cropKey($event, 'move')">
                  <button v-for="corner in cropCorners" :key="corner.handle" class="crop-handle" :class="corner.handle" :aria-label="`调整取景框${corner.label}角`" :title="`拖动${corner.label}角缩放`" @pointerdown.stop.prevent="cropDown($event, corner.handle)" @keydown="cropKey($event, corner.handle)" />
                  <output>{{ cameraEditing.zoom.toFixed(2) }}×</output>
                </div>
                <button class="crop-done" title="完成取景调整 · Esc" aria-label="完成取景调整" @click="finishCropEditing"><Check :size="14" />完成</button>
              </div>
              <div v-if="!videoReady" class="preview-loading">正在解码视频…</div>
            </div>
          </div>
          <div class="transport">
            <div class="transport-center" aria-label="播放控制">
            <button :title="playing ? '暂停 · 空格' : '播放 · 空格'" :aria-label="playing ? '暂停' : '播放'" :disabled="!videoReady || exporting" @click="togglePlay"><Pause v-if="playing" :size="16" /><Play v-else :size="16" /></button>
            <button title="停止" aria-label="停止" :disabled="!videoReady || exporting" @click="stopPlayback"><Square :size="14" /></button>
            </div>
            <input aria-label="播放位置" v-range-style type="range" :value="time" min="0" :max="duration" step="0.01" :disabled="exporting" @input="seek(Number(($event.target as HTMLInputElement).value))">
            <div class="transport-right" aria-label="预览选项">
            <label class="preview-quality" title="预览清晰度"><select aria-label="预览清晰度" v-model="previewQuality" @change="paint"><option value="source">原始</option><option value="360">360p</option><option value="720">720p</option><option value="1080">1080p</option><option value="1440">2K</option><option value="2160">4K</option></select></label>

            </div>
          </div>
        </main>
        <div class="inspector-resizer" role="separator" tabindex="0" aria-label="调整属性面板宽度" aria-orientation="vertical" title="拖动调整面板宽度，双击复位" @pointerdown="resizeInspector" @dblclick="setInspectorWidth(288)" @keydown.left.prevent="setInspectorWidth(inspectorWidth + 8)" @keydown.right.prevent="setInspectorWidth(inspectorWidth - 8)"><Minus class="divider-line vertical" :size="20" /></div>
        <aside class="inspector" aria-label="属性面板">
          <div class="inspector-tabs"><button class="properties-toggle inspector-dismiss" title="收起属性面板" aria-label="收起属性面板" @click="inspectorExpanded = false"><X :size="15" /></button><button title="缩放" aria-label="缩放" :class="{ active: inspector === 'zoom' }" @click="inspector = 'zoom'"><ZoomIn :size="15" /><span>缩放</span></button><button title="鼠标运动" aria-label="鼠标运动" :class="{ active: inspector === 'motion' }" @click="inspector = 'motion'"><MoveRight :size="15" /><span>鼠标运动</span></button><button title="鼠标" aria-label="鼠标" :class="{ active: inspector === 'cursor' }" @click="inspector = 'cursor'"><MousePointer2 :size="15" /><span>鼠标</span></button><button title="快捷键" aria-label="快捷键" :class="{ active: inspector === 'keys' }" @click="inspector = 'keys'"><Keyboard :size="15" /><span>快捷键</span></button></div>
          <div v-if="inspector === 'zoom' || inspector === 'motion'" class="inspector-section">
            <div class="inspector-body animation-settings">
              <div class="animation-settings-heading"><h3>{{ inspector === 'zoom' ? '缩放' : '鼠标运动' }}</h3><button title="还原待应用参数" aria-label="还原待应用参数" @click="resetAnimationDraft"><Undo2 :size="14" /></button></div>
              <label><span class="parameter-label">{{ animationTarget === 'cameras' ? '缩放方案' : '移动节奏' }}</span><select :aria-label="animationTarget === 'cameras' ? '缩放方案' : '移动节奏'" v-model="animationDraft.style" @change="applyStyle"><option value="conservative">{{ animationTarget === 'cameras' ? '轻微放大' : '缓慢移动' }}</option><option value="natural">{{ animationTarget === 'cameras' ? '标准放大' : '标准速度' }}</option><option value="lively">{{ animationTarget === 'cameras' ? '强调放大 · 弹性' : '快速移动 · 弹性' }}</option></select></label>
              <p class="draft-note preset-description">{{ animationTarget === 'cameras' ? `${animationDraft.zoom.toFixed(1)}× · 过渡 ${Math.round(animationDraft.transitionDuration * 1000)} ms` : `移动 ${Math.round(animationDraft.movementDuration * 1000)} ms` }} · {{ { linear: '匀速', easeInOut: '平滑进出', easeOut: '缓慢停下', spring: '弹性' }[animationDraft.easing] }}</p>
              <section v-if="animationTarget === 'cameras'" class="animation-parameters" aria-label="镜头参数">
                <ParameterBar label="放大倍率" range-label="自动放大倍率" unit="×"    v-model="animationDraft.zoom" min="1" max="20" step="0.1" @input="markDraftField('zoom')"  />
                <ParameterBar label="平滑时长" range-label="镜头平滑时长（毫秒）" unit="ms"    v-model="cameraTransitionMs" min="0" :max="Math.max(3000, cameraTransitionMs)" step="50"  @input="markDraftField('transitionDuration')" />
                <ParameterBar label="提前开始" range-label="缩放提前开始（毫秒）" unit="ms" v-model="cameraAdvanceMs" min="0" max="5000" step="50" />
                <p class="draft-note">提前于点击开始缩放，0 表示点击时开始。</p>
                
                  <ParameterBar label="安全区" range-label="镜头安全区" unit="%"    v-model="cameraSafeZonePercent" min="0" max="90" step="5"  @input="markDraftField('cameraSafeZone')" />
                  <label><span class="parameter-label">镜头模式</span><select aria-label="镜头模式" v-model="animationDraft.cameraMode" @change="markDraftField('cameraMode')"><option value="hold">保持放大</option><option value="auto-return">空闲后缩回</option></select></label>
                  <template v-if="animationDraft.cameraMode === 'auto-return'"><ParameterBar label="停留时长" range-label="镜头停留时长（秒）" unit="s"    v-model="animationDraft.holdDuration" min="0" :max="Math.max(10, animationDraft.holdDuration)" step="0.1" @input="markDraftField('holdDuration')"  /></template>
                  <p class="draft-note">生成规则仅通过“应用到全部”更新自动片段。</p>
                
              </section>
              <section v-else class="animation-parameters" aria-label="鼠标运动参数">
                <ParameterBar label="移动时长" range-label="鼠标移动时长" unit="s"    v-model="animationDraft.movementDuration" min="0.01" :max="Math.max(3, animationDraft.movementDuration)" step="0.01" @input="markDraftField('movementDuration')"  />
                <ParameterBar label="移动速度" range-label="鼠标移动速度" unit="px/s"    v-model="animationDraft.movementSpeed" min="0" :max="Math.max(10000, animationDraft.movementSpeed)" step="100" @input="markDraftField('movementSpeed')"  />
                <label class="check"><input type="checkbox" v-model="animationDraft.preserveOriginal" @change="markDraftField('preserveOriginal')"><span class="parameter-label">保留原始轨迹</span></label><p class="draft-note">仅通过“应用到全部”修改原始轨迹模式。</p>
              </section>
              <label><span class="parameter-label">缓动</span><select aria-label="动画缓动" v-model="animationDraft.easing" @change="markDraftField('easing')"><option value="linear">匀速</option><option value="easeInOut">平滑进出</option><option value="easeOut">缓慢停下</option><option value="spring">弹性</option></select></label>
            </div>
            <footer class="animation-apply-footer"><output aria-live="polite">{{ activeDraftFields.length ? `待应用 ${activeDraftFields.length} 项` : '修改参数后应用' }} · 已选 {{ selectedAnimationIds.length }} 个{{ animationTarget === 'cameras' ? '镜头' : '运动' }}</output><div><button :disabled="!selectedAnimationIds.length || !selectedDraftFields.length || exporting" @click="applyAnimationSettings('selected')">应用到所选</button><button title="仅更新当前类型的自动片段，保留手动修改" :disabled="exporting" @click="applyAnimationSettings('all')">应用到全部</button></div><span>全部仅更新自动片段，保留手动修改。</span></footer>
          </div>
          <div v-else-if="inspector === 'cursor'" class="inspector-section cursor-section">
            <div class="cursor-style-preview"><canvas ref="cursorPreviewCanvas" aria-label="鼠标样式效果预览" @pointerdown.prevent="previewMouseButton($event)" @contextmenu.prevent /><div><span>效果预览</span></div></div>
            <div class="inspector-body cursor-properties">

            <section class="parameter-group cursor-appearance" aria-label="鼠标外观">
            <label class="check"><input type="checkbox" v-model="project.cursor.visible" @pointerdown="remember"><span class="parameter-label">显示鼠标</span></label>
            <label><span class="parameter-label">外观</span><select v-model="project.cursor.shape" @focus="remember"><option value="system">自动还原录制指针</option><option value="arrow">统一箭头</option><option value="circle">圆点</option><option value="crosshair">十字</option></select></label>
            <div class="field-pair"><ParameterBar label="大小" range-label="鼠标大小" unit="px" v-model="project.cursor.size" min="4" max="256" step="1" @focus="remember" /><label><span class="parameter-label">颜色</span><input type="color" v-model="project.cursor.color" @focus="remember"></label></div>
            <label class="check"><input type="checkbox" v-model="project.cursor.shadow" @pointerdown="remember"><span class="parameter-label">指针阴影</span></label>
            <label class="check"><input type="checkbox" v-model="project.cursor.ripple" @pointerdown="remember"><span class="parameter-label">点击波纹</span></label>
                        </section>
            <template v-if="project.cursor.clickEffects">
              <div class="click-effect-tabs" role="tablist" aria-label="鼠标按键样式"><button v-for="side in clickEffectSides" :key="side.value" :id="`click-style-tab-${side.value}`" role="tab" :aria-selected="cursorPreviewSide === side.value" :aria-controls="`click-style-panel-${side.value}`" :tabindex="cursorPreviewSide === side.value ? 0 : -1" :class="{ active: cursorPreviewSide === side.value }" @click="cursorPreviewSide = side.value" @keydown.right.prevent="switchClickStyleTab" @keydown.left.prevent="switchClickStyleTab">{{ side.label }}</button></div>
              <section v-for="side in clickEffectSides.filter(side => side.value === cursorPreviewSide)" :key="side.value" :id="`click-style-panel-${side.value}`" role="tabpanel" :aria-labelledby="`click-style-tab-${side.value}`" class="click-effect-settings">
                <div class="effect-heading"><h3>{{ side.label }}效果</h3><label class="check"><input type="checkbox" v-model="project.cursor.clickEffects[side.value].enabled" @pointerdown="remember"><span class="sr-only">启用{{ side.label }}效果</span></label></div>
                <label><span class="parameter-label">样式</span><select aria-label="样式" v-model="project.cursor.clickEffects[side.value].style" @focus="remember"><option value="ring">扩散圆环</option><option value="filled">实心高亮</option><option value="pulse">脉冲圆环</option></select></label>
                <div class="field-pair"><label><span class="parameter-label">颜色</span><input type="color" v-model="project.cursor.clickEffects[side.value].color" @focus="remember"></label><ParameterBar  label="大小"  v-model="project.cursor.clickEffects[side.value].size" min="4" max="256" @focus="remember" /></div>
                <div class="field-pair"><ParameterBar  label="时长" input-label="时长（秒）" unit="s"  v-model="project.cursor.clickEffects[side.value].duration" min="0.05" max="5" step="0.05" @focus="remember" /><ParameterBar  label="不透明度"  v-model="project.cursor.clickEffects[side.value].opacity" min="0" max="1" step="0.05" @focus="remember" /></div>
              </section>
            </template>

          </div>
          </div>
          <div v-else-if="inspector === 'keys'" class="inspector-body shortcut-properties">
            
            <label class="check"><input type="checkbox" v-model="project.cursor.keyHints" @pointerdown="remember"><span class="parameter-label">画面显示快捷键提示</span></label>
            <div class="shortcut-style-grid" role="group" aria-label="快捷键风格">
              <button v-for="style in shortcutStyles" :key="style.value" class="shortcut-style-card" :class="{ active: (project.cursor.keyHintStyle || 'dark') === style.value }" :aria-label="style.label" :aria-pressed="(project.cursor.keyHintStyle || 'dark') === style.value" @click="chooseShortcutStyle(style.value)">
                <canvas :ref="el => drawStyleSample(el, style.value)" aria-hidden="true" />
                <span>{{ style.label }}<Check v-if="(project.cursor.keyHintStyle || 'dark') === style.value" :size="13" /></span>
              </button>
            </div>
          </div>
        </aside>
      </div>
        <div class="timeline-resizer" role="separator" aria-label="调整时间轴高度" aria-orientation="horizontal" @pointerdown="resizeTimeline"><Minus class="divider-line" :size="22" /></div>
      <section class="timeline" :style="{ '--timeline-height': `${timelineHeight}px` }" aria-label="可视化编辑时间轴">
        <div class="timeline-toolbar"><output class="timeline-timecode" aria-label="当前时间与总时长"><span>{{ clock(time) }}</span><span class="transport-total"> / {{ clock(duration) }}</span></output><div class="preview-toolstrip" aria-label="预览编辑工具">
          <div class="preview-tools">
            <div class="tool-group" role="toolbar" aria-label="画面编辑工具">
            <button title="在播放指示器处分割缩放片段" aria-label="分割缩放片段" :disabled="!splitCameraTarget || exporting" @click="splitSelectedCamera"><Scissors :size="15" /></button>
            <button title="预览" aria-label="预览" :class="{ active: tool === 'select' }" @click="setTool('select')"><MousePointer2 :size="15" /><span>预览</span></button>
            <button title="框选放大" aria-label="框选放大" :class="{ active: tool === 'zoom' }" @click="setTool('zoom')"><Scan :size="15" /><span>框选放大</span></button>
            <button title="添加文字" aria-label="添加文字" :class="{ active: tool === 'text' }" @click="setTool('text')"><Type :size="15" /><span>文字</span></button>
            </div>
            <div class="preview-options">
            <button title="属性面板" aria-label="属性" class="properties-toggle" :class="{ active: inspectorExpanded }" @click="inspectorExpanded = !inspectorExpanded"><PanelRight :size="15" /></button>
            </div>
          </div>
        </div><div class="timeline-right-controls"><div class="timeline-history" role="group" aria-label="撤销与重做"><button title="撤销 · Ctrl + Z" aria-label="撤销" :disabled="!undoStack.length || exporting" @click="undo"><Undo2 :size="14" /></button><button title="重做 · Ctrl + Shift + Z" aria-label="重做" :disabled="!redoStack.length || exporting" @click="redo"><Redo2 :size="14" /></button></div><label title="时间轴缩放"><input aria-label="时间轴缩放" v-model.number="timelineZoom" v-range-style type="range" min="5" max="800" step="5"><output>{{ Math.round(timelineZoom) }}%</output></label></div></div>
        <div class="track-column-resizer" role="separator" tabindex="0" aria-label="调整轨道名称栏宽度" aria-orientation="vertical" :aria-valuenow="trackLabelWidth" :style="{ left: `${trackLabelWidth - 3}px` }" title="拖动调整名称栏宽度，双击复位" @pointerdown.stop="resizeTrackLabels" @dblclick="setTrackLabelWidth(112)" @keydown.left.stop.prevent="setTrackLabelWidth(trackLabelWidth - 8)" @keydown.right.stop.prevent="setTrackLabelWidth(trackLabelWidth + 8)"><Minus class="vertical" :size="18" /></div>
        <div ref="timelineRuler" class="timeline-ruler-viewport" :style="{ width: timelineViewport ? `${timelineViewport}px` : '100%' }" @wheel.prevent="timelineWheel"><div :style="{ width: `${timelineWidth + trackLabelWidth + 10}px`, '--track-label-width': `${trackLabelWidth}px` }">
          <div class="track ruler"><div class="track-label" aria-hidden="true"></div><div class="track-content" @pointerdown="scrub"><i v-for="tick in minorTicks" :key="`minor-${tick}`" class="minor-tick" :style="{ left: `${tick / duration * 100}%` }" /><span v-for="tick in ticks" :key="tick" class="tick" :style="{ left: `${tick / duration * 100}%` }">{{ rulerTime(tick) }}</span><div class="playhead" :style="playheadStyle" /></div></div>
        </div></div>
        <div ref="timelineScroll" class="timeline-scroll" @scroll="syncTimelineRuler" tabindex="0" title="拖拽空白处框选；Ctrl / Shift 加选" @pointerdown="timelineBackgroundDown" @wheel.prevent="timelineWheel"><div class="timeline-inner" :style="{ width: `${timelineWidth + trackLabelWidth + 10}px`, '--track-label-width': `${trackLabelWidth}px` }">

          <div v-for="row in rows" :key="row.kind" :data-track="row.kind" class="track" :class="[row.kind, { 'track-disabled': !trackEnabled(row.kind) }]" :style="{ height: `${trackHeight(row.kind)}px` }"><button class="track-label track-toggle" :style="{ '--track-color': row.color }" :aria-label="`${trackEnabled(row.kind) ? '隐藏' : '显示'}${row.name}效果`" :title="`${row.name} · ${trackEnabled(row.kind) ? '已启用，点击停用' : '已停用，点击启用'}`" :aria-pressed="trackEnabled(row.kind)" @pointerdown.stop @keydown.space.stop @keydown.enter.stop @click.stop="toggleTrack(row.kind)"><component :is="trackIcons[row.kind]" :size="14" /><span>{{ row.name }}</span></button><div class="track-content">
            <button v-for="item in row.items" :key="item.id" class="timeline-clip" :data-gesture="'gesture' in item ? item.gesture : undefined" :data-kind="row.kind" :data-id="item.id" :data-button="row.kind === 'clicks' && 'button' in item ? (item.button || 'left') : undefined" :class="{ marker: item.marker, chosen: isSelected(row.kind, item.id), muted: !item.enabled, manual: item.origin === 'manual', 'modifier-key': row.kind === 'keys' && isModifier(item.label) }" :style="{ top: row.kind === 'keys' ? `${keyboardLayout.top[item.id] + Math.max(0, trackHeight('keys') - keyboardLayout.height) / 2}px` : undefined, left: `${item.start / duration * 100}%`, width: row.kind === 'keys' ? `${(item.end - item.start) / duration * 100}%` : item.marker ? undefined : `${Math.max(0.2, (item.end - item.start) / duration * 100)}%`, '--clip-color': item.markerColor || row.color }" :title="row.kind === 'keys' ? `${item.label} · ${clock(item.start)} – ${clock(item.end)} · ${Math.round((item.end - item.start) * 1000)} ms` : `${item.label} · ${clock(item.start)}`" :aria-label="`${row.name} ${item.label} ${clock(item.start)}`" @pointerdown.stop="clipDown($event, row.kind, item.id, 'move')" @click.stop="clipClick($event, row.kind, item.id)" @wheel="clipWheel($event, row.kind, item.id)">
              <i v-if="!item.marker && row.kind !== 'motions'" class="resize-handle left" @pointerdown.stop="clipDown($event, row.kind, item.id, 'start')" /><span><MoveRight v-if="row.kind === 'motions'" :size="14" /><template v-else>{{ item.label }}</template></span><i v-if="!item.marker && row.kind !== 'motions'" class="resize-handle right" @pointerdown.stop="clipDown($event, row.kind, item.id, 'end')" />
            </button><div class="playhead" :style="playheadStyle" /></div><div class="track-height-resizer" role="separator" tabindex="0" :aria-label="`调整${row.name}轨道高度`" aria-orientation="horizontal" :title="`拖动调整${row.name}轨道高度，双击复位`" @pointerdown.stop="resizeTrack($event, row.kind)" @dblclick="resetTrackHeight(row.kind)" @keydown.up.prevent="setTrackHeight(row.kind, trackHeight(row.kind) - 4)" @keydown.down.prevent="setTrackHeight(row.kind, trackHeight(row.kind) + 4)" /></div>
          <div v-for="audio in audioTracks" :key="audio.index" :data-track="`audio-${audio.index}`" class="track audio" :style="{ height: `${trackHeight(`audio-${audio.index}`)}px` }"><div class="track-label" :title="audio.label"><AudioLines :size="14" /><span>{{ audio.label }}</span></div><div class="track-content" @pointerdown="scrub"><div class="audio-source-clip" :title="`${audio.label} · ${clock(duration)} · 素材音轨 ${audio.index + 1}`"><AudioLines :size="13" /><span>{{ audio.label }}</span></div><div class="playhead" :style="playheadStyle" /></div><div class="track-height-resizer" role="separator" tabindex="0" :aria-label="`调整${audio.label}轨道高度`" aria-orientation="horizontal" title="拖动调整音频轨道高度，双击复位" @pointerdown.stop="resizeTrack($event, `audio-${audio.index}`)" @dblclick="resetTrackHeight(`audio-${audio.index}`)" @keydown.up.prevent="setTrackHeight(`audio-${audio.index}`, trackHeight(`audio-${audio.index}`) - 4)" @keydown.down.prevent="setTrackHeight(`audio-${audio.index}`, trackHeight(`audio-${audio.index}`) + 4)" /></div>
          <div v-if="!audioTracks.length" class="track audio empty-audio" data-track="audio-empty" :style="{ height: `${trackHeight('audio-empty')}px` }"><div class="track-label"><AudioLines :size="14" /><span>音频</span></div><div class="track-content"><span>未录制音频</span></div><div class="track-height-resizer" role="separator" tabindex="0" aria-label="调整音频轨道高度" aria-orientation="horizontal" @pointerdown.stop="resizeTrack($event, 'audio-empty')" @dblclick="resetTrackHeight('audio-empty')" @keydown.up.prevent="setTrackHeight('audio-empty', trackHeight('audio-empty') - 4)" @keydown.down.prevent="setTrackHeight('audio-empty', trackHeight('audio-empty') + 4)" /></div>
          <div class="track footage" data-track="footage" :style="{ height: `${trackHeight('footage')}px` }"><div class="track-label"><Monitor :size="14" /><span>屏幕</span></div><div class="track-content" @pointermove="previewFootage" @pointerleave="hideFootagePreview" @pointerdown="hideFootagePreview(); scrub($event)"><div class="filmstrip"><img v-for="(thumb, i) in thumbnails" :key="thumb.id" :src="thumb.src" :style="{ left: `${thumb.time / duration * 100}%`, width: `${Math.max(1, Math.min((trackHeight('footage') - 8) * project.source.width / project.source.height, ((thumbnails[i + 1]?.time ?? duration) - thumb.time) / duration * timelineWidth))}px` }" :alt="`点击画面 ${clock(thumb.time)}`" draggable="false"><span v-if="!thumbnails.length">{{ project.name }} · {{ clock(duration) }}</span></div><div class="playhead" :style="playheadStyle" /></div><div class="track-height-resizer" role="separator" tabindex="0" aria-label="调整屏幕轨道高度" aria-orientation="horizontal" title="拖动调整屏幕轨道高度，双击复位" @pointerdown.stop="resizeTrack($event, 'footage')" @dblclick="resetTrackHeight('footage')" @keydown.up.prevent="setTrackHeight('footage', trackHeight('footage') - 4)" @keydown.down.prevent="setTrackHeight('footage', trackHeight('footage') + 4)" /></div>
        </div><div v-if="marqueeStyle" class="timeline-marquee" :style="marqueeStyle" /></div>
      </section>
    </template>
    <footer class="editor-statusbar" aria-label="编辑器总状态栏">
      <div class="status-feedback" :class="{ error: messageError && message }" role="status" :title="message || toolHint">
        <LoaderCircle v-if="busy || exporting || savingDraft" class="spin" :size="13" /><CircleCheck v-else-if="!messageError" :size="13" /><CircleAlert v-else :size="13" />
        <span v-if="busy || exporting">{{ busy ? '正在加载素材…' : `正在导出 ${Math.floor(exportProgress * 100)}%` }}</span><span v-else-if="message">{{ message }}</span><span v-else>{{ project ? toolHint : '就绪 · 打开录屏开始编辑' }}</span>
        <button v-if="message" aria-label="关闭提示" @click="message = ''; messageError = false"><X :size="12" /></button>
      </div>
      <span v-if="selectedItems.length" class="selection-summary">已选 {{ selectedItems.length }}<button title="清除选择 · Esc" aria-label="清除选择" @click="clearSelection"><X :size="12" /></button></span>
      <div v-if="project" class="status-metrics">
        <span class="status-time" title="当前时间 / 总时长"><Clock3 :size="12" />{{ clock(time) }} / {{ clock(duration) }}</span>
        <span class="status-source" title="原始素材尺寸和帧率">{{ project.source.width }} × {{ project.source.height }} · {{ project.source.fps.toFixed(0) }} fps</span>
        <span class="status-preview" title="预览清晰度，与导出设置独立">预览 {{ previewQuality === 'source' ? '原始' : `${previewQuality}p` }}</span>
        <span class="status-camera" title="当前画面放大倍率"><ZoomIn :size="12" />{{ overviewZoom.toFixed(2) }}×</span>
      </div>
      <span v-if="project" class="status-save" :class="{ pending: dirty && !draftSaved }"><span class="save-dot" />{{ savingDraft ? '自动保存中' : dirty ? draftSaved ? '已自动保存' : '更改待保存' : '工程就绪' }}</span>
      <span class="status-shortcuts" title="Ctrl + 滚轮缩放时间轴；滚轮前后移动；方向键逐帧，Shift + 方向键移动 1 秒；Ctrl + S 保存"><Keyboard :size="13" />快捷键</span>
    </footer>
    <Teleport to="body"><div v-if="footageHover" class="footage-hover-preview" role="img" aria-label="屏幕轨道大图预览" :style="{ left: `${footageHover.x}px`, top: `${footageHover.y}px`, width: `${footageHover.width}px` }"><canvas ref="footageHoverCanvas" :style="{ aspectRatio: `${project?.source.width || 16} / ${project?.source.height || 9}`, visibility: footageHoverReady ? 'visible' : 'hidden' }" /><span v-if="!footageHoverReady" class="hover-loading">正在读取画面…</span><output>{{ clock(footageHover.time) }}</output></div></Teleport>
    <div v-if="exportDialog || exporting" class="editor-modal-backdrop"><div class="editor-modal">
      <h2>{{ exporting ? '正在导出' : '导出 MP4' }}</h2>
      <template v-if="exporting"><progress :value="exportProgress" max="1" /><p>{{ Math.floor(exportProgress * 100) }}% {{ exportProgress >= 1 ? '· 正在完成编码与音频合并…' : '· 正在逐帧渲染' }}</p><p class="muted">导出包含当前鼠标、镜头和文字效果。4K 素材的处理时间会更长。</p><button @click="abortExport">取消导出</button></template>
      <template v-else><label><span class="parameter-label">分辨率</span><select v-model="exportResolution"><option value="source">原始尺寸</option><option value="1080">1080p</option><option value="1440">2K · 1440p</option><option value="2160">4K · 2160p</option></select></label><label><span class="parameter-label">帧率</span><select v-model.number="exportFps"><option :value="24">24 fps</option><option :value="30">30 fps</option><option :value="60">60 fps</option></select></label><label><span class="parameter-label">音频</span><select v-model="exportAudio"><option value="mix">混合系统音频与麦克风</option><option value="separate">保留独立音轨</option><option value="none">无音频</option></select></label><p class="muted">保持原始宽高比。工程和录屏素材单独保存，导出不会修改素材。</p><div class="header-actions"><button @click="exportDialog = false">取消</button><button class="primary" @click="runExport">选择位置并导出</button></div></template>
    </div></div>
  </section>
</template>

<script setup lang="ts">
import ParameterBar from "@/shared/components/ParameterBar.vue"
import { vRangeStyle } from "@/shared/ui/range-style"
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Map, Scissors, MousePointer2, Monitor, Video, Scan, MousePointerClick, Keyboard, Type, MoveRight, AudioLines, X, Play, Pause, Square, Undo2, Redo2, ZoomIn, FolderOpen, Save, FileOutput, Clapperboard, PanelRight, SlidersHorizontal, Sparkles, Minus, Check, LoaderCircle, CircleCheck, CircleAlert, Clock3 } from '@lucide/vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import { isMac } from '@/shared/platform'
import ShibaLogo from '@/shared/components/ShibaLogo.vue'
import { createProject, regenerate, renderFrame, sampleFrame, cameraForRect, formatShortcut, setShortcutPlatform, clickLabel, mouseTrackEvents, mouseTrackColor, prepareCursorImages, keyIntervals, cameraCropRect, adjustCameraCrop, type CropHandle, applyAnimationPatch, type AnimationTarget, type AnimationPatch, drawShortcutHint, type ShortcutStyle } from '@/shared/editor/engine'
import { clamp, makeId, validateProject, type EditorProject, type Point, type RawMouseEvent, type RawKeyEvent } from '@/shared/editor/model'
import { loadSource, loadProjectFile, saveProjectFile, type EditorSourceInfo } from '@/shared/editor/ipc'
import { exportCanvasVideo } from '@/shared/editor/export'
import { bindVideoFrameClock, sourceFrameTime } from '@/shared/editor/video-clock'

const props = withDefaults(defineProps<{ videoPath?: string; mouseDataPath?: string | null }>(), { videoPath: '', mouseDataPath: null })
const trackIcons = { clicks: MousePointerClick, motions: MousePointer2, cameras: ZoomIn, annotations: Type, keys: Keyboard }
type TrackKind = 'clicks' | 'motions' | 'cameras' | 'annotations' | 'keys'
type Selection = { kind: TrackKind; id: string }
const project = ref<EditorProject | null>(null)
const projectPath = ref('')
const video = ref<HTMLVideoElement | null>(null), canvas = ref<HTMLCanvasElement | null>(null)
const overviewCanvas = ref<HTMLCanvasElement | null>(null), showOverview = ref(true), overviewZoom = ref(1)
const previewQuality = ref(localStorage.getItem('editor_preview_quality') || '720')
const previewStage = ref<HTMLElement | null>(null), stageSize = ref({ width: 640, height: 360 })
let stageObserver: ResizeObserver | undefined
const time = ref(0), playing = ref(false), videoReady = ref(false), busy = ref(false), dirty = ref(false)
const presentedTime = ref(0)
let stopFrameClock: (() => void) | undefined
const message = ref(''), messageError = ref(false)
const inspector = ref<'zoom' | 'motion' | 'cursor' | 'keys'>('zoom')
const inspectorExpanded = ref(false), timelineHeight = ref(272), savingDraft = ref(false), draftSaved = ref(false)
const workspace = ref<HTMLElement | null>(null), workspaceHeight = ref(window.innerHeight * .5)
const navigationPreviewHeight = ref(clamp(Number(localStorage.getItem('editor_navigation_height')) || 200, 120, 600))
const navigationOverviewHeight = computed(() => clamp(navigationPreviewHeight.value, 120, Math.max(120, (compactWorkspace.value ? window.innerHeight - 140 : workspaceHeight.value) - 150)))
const navigationWidth = ref(clamp(Number(localStorage.getItem('editor_navigation_width')) || 200, 150, 360))
const navigationExpanded = ref(false), compactWorkspace = ref(window.innerWidth <= 800)
let workspaceObserver: ResizeObserver | undefined
const inspectorWidth = ref(clamp(Number(localStorage.getItem('editor_inspector_width')) || 288, 220, 560))
const selection = ref<Selection | null>(null), selectedItems = ref<Selection[]>([])
const marquee = ref<{ startX: number; startY: number; endX: number; endY: number } | null>(null)
let cancelMarquee: (() => void) | undefined
const animationTarget = computed<AnimationTarget>(() => inspector.value === 'motion' ? 'motions' : 'cameras')
const animationDraft = ref<EditorProject['settings']>({ style: 'natural', zoom: 1.8, transitionDuration: .45, cameraSafeZone: .6, cameraMode: 'hold', holdDuration: 1.5, movementDuration: .4, movementSpeed: 0, easing: 'easeInOut', preserveOriginal: false })
const draftFields = ref<Set<keyof AnimationPatch>>(new Set())
const activeDraftFields = computed(() => [...draftFields.value].filter(key => (animationTarget.value === 'cameras' ? ['style', 'zoom', 'transitionDuration', 'cameraAdvance', 'easing', 'cameraSafeZone', 'cameraMode', 'holdDuration'] : ['style', 'movementDuration', 'movementSpeed', 'easing', 'preserveOriginal']).includes(key)))
const selectedDraftFields = computed(() => activeDraftFields.value.filter(key => (animationTarget.value === 'cameras' ? ['zoom', 'transitionDuration', 'cameraAdvance', 'easing'] : ['movementDuration', 'movementSpeed', 'easing']).includes(key)))
const selectedAnimationIds = computed(() => selectedItems.value.filter(item => item.kind === animationTarget.value && project.value?.[animationTarget.value].some(clip => clip.id === item.id)).map(item => item.id))
const marqueeStyle = computed(() => marquee.value ? { left: `${Math.min(marquee.value.startX, marquee.value.endX)}px`, top: `${Math.min(marquee.value.startY, marquee.value.endY)}px`, width: `${Math.abs(marquee.value.endX - marquee.value.startX)}px`, height: `${Math.abs(marquee.value.endY - marquee.value.startY)}px` } : null)
const cropEditing = ref(false)
const tool = ref<'select' | 'zoom' | 'text'>('select')
const drawing = ref<{ start: Point; end: Point } | null>(null)
const timelineZoom = ref(100), thumbnails = ref<{ id: string; time: number; src: string }[]>([])
const trackLabelWidth = ref(clamp(Number(localStorage.getItem('editor_track_label_width')) || 112, 80, 320))
const trackHeights = ref<Record<string, number>>(readTrackHeights())
const timelineScroll = ref<HTMLElement | null>(null)
const timelineRuler = ref<HTMLDivElement | null>(null)
function syncTimelineRuler() { if (timelineRuler.value && timelineScroll.value) timelineRuler.value.scrollLeft = timelineScroll.value.scrollLeft }
const timelineViewport = ref(0)
let timelineObserver: ResizeObserver | undefined
const shortcutStyles: { value: ShortcutStyle; label: string }[] = [
  { value: 'dark', label: '深色胶囊' }, { value: 'keycaps-dark', label: '深色键帽' },
  { value: 'keycaps-light', label: '浅色键帽' }, { value: 'minimal', label: '极简文字' },
]
function chooseShortcutStyle(style: ShortcutStyle) {
  if (!project.value || exporting.value || project.value.cursor.keyHintStyle === style) return
  remember(); project.value.cursor.keyHintStyle = style; paint()
}
function drawStyleSample(element: unknown, style: ShortcutStyle) {
  if (!(element instanceof HTMLCanvasElement)) return
  nextTick(() => {
    if (!element.isConnected) return
    const width = Math.max(80, element.clientWidth), height = 88, dpr = window.devicePixelRatio || 1
    element.width = Math.round(width * dpr); element.height = Math.round(height * dpr)
    const ctx = element.getContext('2d')
    if (ctx) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width, height); ctx.scale(1.6, 1.6); drawShortcutHint(ctx, ['Ctrl+C'], style, width / 1.6, height / 1.6) }
  })
}
const clickEffectSides = [{ value: 'left' as const, label: '左键' }, { value: 'right' as const, label: '右键' }]
const undoStack = ref<string[]>([]), redoStack = ref<string[]>([])
const exportDialog = ref(false), exporting = ref(false), exportProgress = ref(0)
const exportResolution = ref('source'), exportFps = ref(30), exportAudio = ref<'mix' | 'separate' | 'none'>('mix')
let exportController: AbortController | undefined, autosaveTimer: ReturnType<typeof setTimeout> | undefined
let loadGeneration = 0, thumbnailVideo: HTMLVideoElement | undefined, unmounted = false, suppressWatch = false
const duration = computed(() => project.value?.source.duration || 1)
const previewFrameStyle = computed(() => {
  const aspect = project.value ? project.value.source.width / project.value.source.height : 16 / 9
  return { width: `${Math.max(1, Math.min(stageSize.value.width - 24, (stageSize.value.height - 24) * aspect))}px`, aspectRatio: String(aspect) }
})
const videoUrl = computed(() => project.value ? convertFileSrc(project.value.source.path) : '')
const timelineWidth = computed(() => Math.max(20, (timelineViewport.value - trackLabelWidth.value - 10) * timelineZoom.value / 100))
const playheadStyle = computed(() => ({ left: `${time.value / duration.value * 100}%` }))
const rulerStep = computed(() => { const raw = 110 * duration.value / timelineWidth.value, unit = 10 ** Math.floor(Math.log10(Math.max(.0001, raw))); return ([1, 2, 5, 10].find(n => n * unit >= raw) || 10) * unit })
const ticks = computed(() => Array.from({ length: Math.floor(duration.value / rulerStep.value) + 1 }, (_, i) => i * rulerStep.value))
const minorTicks = computed(() => Array.from({ length: Math.min(10000, Math.floor(duration.value / (rulerStep.value / 10))) + 1 }, (_, i) => i * rulerStep.value / 10).filter((_, i) => i % 10 !== 0))
function rulerTime(seconds: number) { const fps = Math.round(project.value?.source.fps || 30), frames = Math.round(seconds * fps), sec = Math.floor(frames / fps); return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60, frames % fps].map(n => String(n).padStart(2, '0')).join(':') }
const toolHint = computed(() => ({ select: '点击时间轴定位操作', zoom: '拖拽框选区域，再调整倍率与时长', text: '点击画面放置文字' })[tool.value])
const selectionBox = computed(() => {
  const d = drawing.value
  return d && tool.value === 'zoom' ? { left: `${Math.min(d.start.x, d.end.x) * 100}%`, top: `${Math.min(d.start.y, d.end.y) * 100}%`, width: `${Math.abs(d.end.x - d.start.x) * 100}%`, height: `${Math.abs(d.end.y - d.start.y) * 100}%` } : null
})
const audioTracks = computed(() => project.value?.source.audioTracks || [])
const mouseEventsForTrack = computed(() => project.value ? mouseTrackEvents(project.value) : [])
const selectedClick = computed(() => selection.value?.kind === 'clicks' ? mouseEventsForTrack.value.find(x => x.id === selection.value!.id) : undefined)
const selectedMotion = computed(() => selection.value?.kind === 'motions' ? project.value?.motions.find(x => x.id === selection.value!.id) : undefined)
const selectedCamera = computed(() => selection.value?.kind === 'cameras' ? project.value?.cameras.find(x => x.id === selection.value!.id) : undefined)
const cameraEditing = computed(() => cropEditing.value && selectedItems.value.length <= 1 && !marquee.value && tool.value === 'select' && !playing.value && !exporting.value && project.value?.trackVisibility?.cameras !== false ? selectedCamera.value : undefined)
const cropCorners: { handle: CropHandle; label: string }[] = [{ handle: 'nw', label: '左上' }, { handle: 'ne', label: '右上' }, { handle: 'sw', label: '左下' }, { handle: 'se', label: '右下' }]
const cropBoxStyle = computed(() => {
  const camera = cameraEditing.value
  if (!camera) return null
  const r = cameraCropRect(camera)
  return { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` }
})
const selectedAnnotation = computed(() => selection.value?.kind === 'annotations' ? project.value?.annotations.find(x => x.id === selection.value!.id) : undefined)
const selectedKey = computed(() => selection.value?.kind === 'keys' ? keyboardMarkers.value.find(x => x.id === selection.value!.id) : undefined)
const selectedClip = computed(() => selectedMotion.value || selectedCamera.value || selectedAnnotation.value)
const selectedItem = computed(() => selectedClick.value || selectedClip.value || selectedKey.value)
const selectedLabel = computed(() => ({ clicks: '鼠标点击', motions: '鼠标运动', cameras: '镜头缩放', annotations: '文字标注', keys: '快捷键' })[selection.value?.kind || 'clicks'])
const selectionDetails = computed(() => {
  const details: { label: string; value: string }[] = []
  const add = (label: string, value: string) => details.push({ label, value })
  if (selectedItems.value.length > 1) {
    for (const [kind, label] of [['cameras', '缩放'], ['clicks', '鼠标'], ['keys', '快捷键'], ['annotations', '文字']] as const) {
      const count = selectedItems.value.filter(item => item.kind === kind).length
      if (count) add(label, `${count} 个`)
    }
    return details
  }
  const item = selectedItem.value
  if (!item) {
    const p = project.value
    if (p) {
      add('名称', p.name)
      add('时长', clock(p.source.duration))
      add('分辨率', `${p.source.width} × ${p.source.height}`)
      add('帧率', `${p.source.fps.toFixed(2).replace(/\.?0+$/, '')} fps`)
    }
    return details
  }
  add('来源', 'origin' in item ? item.origin === 'auto' ? '自动' : '手动' : '录制事件')
  if ('enabled' in item) add('状态', item.enabled ? '已启用' : '已停用')
  const key = selectedKey.value, click = selectedClick.value, clip = selectedClip.value, camera = selectedCamera.value, annotation = selectedAnnotation.value
  if (key) { add('快捷键', formatShortcut(key.key)); add('按下', clock(key.time)); add('弹起', clock(key.end)); add('持续', `${Math.round((key.end - key.time) * 1000)} ms`) }
  if (click) { add('操作', clickLabel(click)); if (click.end !== undefined) add('持续', `${Math.round((click.end - click.time) * 1000)} ms`); if (click.delta) add('滚动量', String(click.delta)); add('时间', clock(click.time)); add('位置 X', `${(click.x * 100).toFixed(1)}%`); add('位置 Y', `${(click.y * 100).toFixed(1)}%`) }
  if (clip) { add('开始', clock(clip.start)); add('结束', clock(clip.end)); add('时长', `${(clip.end - clip.start).toFixed(2)} s`) }
  if (camera) { add('中心 X', `${(camera.x * 100).toFixed(1)}%`); add('中心 Y', `${(camera.y * 100).toFixed(1)}%`); add('放大倍率', `${camera.zoom.toFixed(2)}×`); add('放大过渡', `${Math.round(camera.transitionIn * 1000)} ms`); add('缩回过渡', `${Math.round(camera.transitionOut * 1000)} ms`) }
  if (annotation) { add('文字', annotation.text); add('字号', `${annotation.fontSize} px`); add('颜色', annotation.color) }
  return details
})

// Modifiers occupy their own lane so their held interval remains visible under chords.
const isModifier = (key: string) => /^(Control|Ctrl|Shift|Alt|Meta|Win)(Left|Right)?$/i.test(key)
const keyboardMarkers = computed(() => keyIntervals(project.value?.originalKeys || [], duration.value))
const keyboardLayout = computed(() => {
  const top: Record<string, number> = {}, scale = 100 // Stable lane packing, independent of timeline zoom.
  let laneOffset = 0
  for (const modifiers of [true, false]) {
    const occupied: number[] = []
    for (const event of keyboardMarkers.value.filter(e => isModifier(e.key) === modifiers)) {
      const start = event.time * scale
      let lane = occupied.findIndex(end => end + 5 < start)
      if (lane < 0) lane = occupied.length
      occupied[lane] = Math.max(start + 1, event.end * scale)
      top[event.id] = 4 + (laneOffset + lane) * 24
    }
    laneOffset += Math.max(1, occupied.length)
  }
  return { top, height: laneOffset * 24 + 8 }
})
const rows = computed(() => {
  const p = project.value!
  const clip = (x: { id: string; start: number; end: number; enabled: boolean; origin: string }, label: string) => ({ ...x, label, marker: false, markerColor: '' })
  return [
    { kind: 'cameras' as TrackKind, name: '缩放', color: '#a78bfa', items: p.cameras.map(x => clip(x, `${x.zoom.toFixed(1)}×`)) },
    { kind: 'clicks' as TrackKind, name: '鼠标', color: '#5f93ff', items: mouseEventsForTrack.value.map(x => ({ ...x, start: x.time, end: x.time, label: clickLabel(x), marker: true, markerColor: mouseTrackColor(x) })) },
    { kind: 'keys' as TrackKind, name: '快捷键', color: '#f0c575', items: keyboardMarkers.value.map(x => ({ ...x, start: x.time, end: x.end, enabled: true, origin: 'source', label: formatShortcut(x.key), marker: true, markerColor: isModifier(x.key) ? '#91b4d9' : '' })) },
    { kind: 'annotations' as TrackKind, name: '文字', color: '#f28cb9', items: p.annotations.map(x => clip(x, x.text)) },
  ]
})
function readTrackHeights(): Record<string, number> {
  try {
    const saved = JSON.parse(localStorage.getItem('editor_track_heights') || '{}')
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
    return Object.fromEntries(Object.entries(saved).filter(([key, value]) => /^(cameras|clicks|motions|keys|annotations|footage|audio-(\d+|empty))$/.test(key) && typeof value === 'number' && Number.isFinite(value)).map(([key, value]) => [key, clamp(value as number, 30, 320)]))
  } catch { return {} }
}
function trackHeight(kind: string) {
  const defaultHeight = kind === 'keys' ? Math.max(58, keyboardLayout.value.height) : kind === 'footage' ? 47 : kind.startsWith('audio-') ? 36 : 30
  return clamp(trackHeights.value[kind] ?? defaultHeight, 30, 320)
}
function setTrackHeight(kind: string, height: number) {
  trackHeights.value[kind] = clamp(height, 30, 320)
  localStorage.setItem('editor_track_heights', JSON.stringify(trackHeights.value))
}
function resetTrackHeight(kind: string) {
  delete trackHeights.value[kind]
  localStorage.setItem('editor_track_heights', JSON.stringify(trackHeights.value))
}
function resizeTrack(e: PointerEvent, kind: string) {
  e.preventDefault()
  const startY = e.clientY, height = trackHeight(kind)
  startPointerOperation(event => setTrackHeight(kind, height + event.clientY - startY))
}
function setTrackLabelWidth(width: number) {
  trackLabelWidth.value = clamp(width, 80, Math.max(80, Math.min(320, (timelineScroll.value?.clientWidth || window.innerWidth) - 160)))
  localStorage.setItem('editor_track_label_width', String(trackLabelWidth.value))
}
function resizeTrackLabels(e: PointerEvent) {
  e.preventDefault()
  const startX = e.clientX, width = trackLabelWidth.value
  startPointerOperation(event => setTrackLabelWidth(width + event.clientX - startX))
}
function trackEnabled(kind: TrackKind) {
  return kind === 'keys' ? project.value?.cursor.keyHints !== false : project.value?.trackVisibility?.[kind] !== false
}
function toggleTrack(kind: TrackKind) {
  const p = project.value
  if (!p || exporting.value) return
  remember()
  const enabled = !trackEnabled(kind)
  if (kind === 'keys') p.cursor.keyHints = enabled
  else { p.trackVisibility ??= {}; p.trackVisibility[kind] = enabled }
  if (kind === 'cameras' && !enabled) cropEditing.value = false
  paint()
}
function clipWheel(e: WheelEvent, kind: TrackKind, id: string) {
  if (kind !== 'cameras' || selection.value?.id !== id || e.ctrlKey || e.metaKey || exporting.value || (!e.deltaY && !e.deltaX)) return
  const clip = selectedCamera.value
  if (!clip) return
  e.preventDefault(); e.stopPropagation(); video.value?.pause()
  const zoom = clamp(Number((clip.zoom - Math.sign(e.deltaY || e.deltaX) * (e.shiftKey ? .4 : .1)).toFixed(2)), 1, 20)
  if (zoom === clip.zoom) return
  remember(); clip.zoom = zoom; clip.origin = 'manual'
  const rect = cameraCropRect(clip)
  clip.x = rect.x + rect.width / 2; clip.y = rect.y + rect.height / 2
  cropEditing.value = true; paint()
}
function sourceAudioTracks(info: EditorSourceInfo) {
  const tracks = Array.isArray(info.capture?.audioTracks) ? info.capture.audioTracks : []
  return Array.from({ length: info.audioTracks }, (_, index) => {
    const label = String((tracks[index] as { label?: string } | undefined)?.label || `音轨 ${index + 1}`)
    return { index, label: label === 'system' ? '系统音频' : label === 'microphone' ? '麦克风' : label }
  })
}
function notify(text: string, error = false) { message.value = text; messageError.value = error }
function clock(seconds: number, precise = true) { const s = Math.max(0, seconds); return `${Math.floor(s / 60).toString().padStart(2, '0')}:${(precise ? (s % 60).toFixed(2) : Math.floor(s % 60).toString()).padStart(precise ? 5 : 2, '0')}` }
function timelineWheel(e: WheelEvent) {
  const el = timelineScroll.value
  if (!el) return
  if (!e.ctrlKey && !e.metaKey && (e.target as Element).closest('.track-label')) {
    const track = (e.target as Element).closest<HTMLElement>('[data-track]')?.dataset.track
    if (e.shiftKey && track) {
      const delta = e.deltaY || e.deltaX
      if (delta) setTrackHeight(track, trackHeight(track) - Math.sign(delta) * 8)
      return
    }
    const verticalUnit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1
    el.scrollTop += (e.deltaY || e.deltaX) * verticalUnit
    return
  }
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1
  if (e.ctrlKey || e.metaKey) {
    const anchor = time.value / duration.value
    const x = anchor * timelineWidth.value - el.scrollLeft + trackLabelWidth.value
    timelineZoom.value = clamp(timelineZoom.value * Math.exp(-e.deltaY * unit * 0.003), 5, 800)
    nextTick(() => { el.scrollLeft = Math.max(0, anchor * timelineWidth.value - x + trackLabelWidth.value) })
  } else el.scrollLeft += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit
}
function remember() {
  if (!project.value || exporting.value) return
  const snapshot = JSON.stringify(project.value)
  if (undoStack.value[undoStack.value.length - 1] !== snapshot) undoStack.value.push(snapshot)
  if (undoStack.value.length > 40) undoStack.value.shift()
  redoStack.value = []
}
function undo() { if (!project.value || !undoStack.value.length) return; redoStack.value.push(JSON.stringify(project.value)); project.value = JSON.parse(undoStack.value.pop()!); selection.value = null }
function redo() { if (!project.value || !redoStack.value.length) return; undoStack.value.push(JSON.stringify(project.value)); project.value = JSON.parse(redoStack.value.pop()!); selection.value = null }
function isSelected(kind: TrackKind, id: string) { return selectedItems.value.some(item => item.kind === kind && item.id === id) }
function clearSelection() { selectedItems.value = []; selection.value = null; cropEditing.value = false }
function selectItem(kind: TrackKind, id: string, additive = false) {
  video.value?.pause()
  if (additive) selectedItems.value = isSelected(kind, id) ? selectedItems.value.filter(item => item.kind !== kind || item.id !== id) : [...selectedItems.value, { kind, id }]
  else if (!isSelected(kind, id) || selectedItems.value.length <= 1) selectedItems.value = [{ kind, id }]
  selection.value = selectedItems.value.find(item => item.kind === kind && item.id === id) || selectedItems.value[0] || null
  cropEditing.value = kind === 'cameras' && selectedItems.value.length === 1
  if (kind === 'cameras') tool.value = 'select'
  navigationExpanded.value = true
  const item = selectedItem.value
  if (item && !additive) seek('time' in item ? item.time : item.start)
}
function clipClick(e: MouseEvent, kind: TrackKind, id: string) { if (e.detail === 0) selectItem(kind, id, e.ctrlKey || e.metaKey || e.shiftKey) }
function deleteSelection() {
  const p = project.value, editable = selectedItems.value.filter(item => item.kind !== 'keys' && item.kind !== 'clicks' && item.kind !== 'motions')
  if (!p || !editable.length) return
  remember()
  for (const selected of editable) {
    if (selected.kind === 'keys') continue
    const list = p[selected.kind], index = list.findIndex(item => item.id === selected.id)
    if (index >= 0) list.splice(index, 1)
  }
  clearSelection()
}
function markDraftField(key: keyof AnimationPatch) { draftFields.value = new Set([...draftFields.value, key]) }
function loadAnimationDraft(preservePending = false) {
  const pending = preservePending ? Object.fromEntries([...draftFields.value].map(key => [key, animationDraft.value[key]])) : {}
  const p = project.value
  if (!p) return
  animationDraft.value = JSON.parse(JSON.stringify(p.settings))
  const id = selectedAnimationIds.value[0], clip = p[animationTarget.value].find(item => item.id === id)
  if (clip) {
    animationDraft.value.easing = clip.easing
    if ('zoom' in clip) { animationDraft.value.zoom = clip.zoom; animationDraft.value.transitionDuration = clip.transitionIn; animationDraft.value.cameraAdvance = clip.advance ?? 0 }
    else { animationDraft.value.movementDuration = clip.end - clip.start; animationDraft.value.movementSpeed = 0 }
  }
  Object.assign(animationDraft.value, pending)
}
function resetAnimationDraft() { draftFields.value = new Set(); loadAnimationDraft() }
function applyStyle() {
  const s = animationDraft.value, values = { conservative: [1.4, .45, .6, 1.5], natural: [1.8, .35, .45, 1.8], lively: [2.2, .22, .3, 1.1] }[s.style]
  ;[s.zoom, s.movementDuration, s.transitionDuration, s.holdDuration] = values
  s.easing = s.style === 'lively' ? 'spring' : 'easeInOut'
  for (const key of (animationTarget.value === 'cameras' ? ['style', 'zoom', 'transitionDuration', 'holdDuration', 'easing'] : ['style', 'movementDuration', 'easing']) as Array<keyof AnimationPatch>) markDraftField(key)
}
const cameraAdvanceMs = computed({ get: () => Math.round((animationDraft.value.cameraAdvance ?? 0) * 1000), set: value => { animationDraft.value.cameraAdvance = clamp(Number(value) || 0, 0, 5000) / 1000; markDraftField('cameraAdvance') } })
const cameraTransitionMs = computed({ get: () => Math.round(animationDraft.value.transitionDuration * 1000), set: value => { animationDraft.value.transitionDuration = clamp(Number(value) || 0, 0, 60000) / 1000; markDraftField('transitionDuration') } })
const cameraSafeZonePercent = computed({ get: () => Math.round((animationDraft.value.cameraSafeZone ?? .6) * 100), set: value => { animationDraft.value.cameraSafeZone = clamp(Number(value) || 0, 0, 90) / 100; markDraftField('cameraSafeZone') } })
function applyAnimationSettings(scope: 'selected' | 'all') {
  const p = project.value, fields = scope === 'selected' ? selectedDraftFields.value : activeDraftFields.value
  if (!p || exporting.value || (scope === 'selected' && (!fields.length || !selectedAnimationIds.value.length))) return
  const patch = Object.fromEntries(fields.map(key => [key, animationDraft.value[key]])) as AnimationPatch
  try {
    const next = applyAnimationPatch(p, animationTarget.value, patch, scope === 'selected' ? selectedAnimationIds.value : undefined)
    remember(); project.value = next
    draftFields.value = new Set([...draftFields.value].filter(key => !fields.includes(key)))
    selectedItems.value = selectedItems.value.filter(item => item.kind === 'keys' ? next.originalKeys.some(key => key.id === item.id) : next[item.kind].some(clip => clip.id === item.id))
    selection.value = selectedItems.value.find(item => item.id === selection.value?.id && item.kind === selection.value.kind) || selectedItems.value[0] || null
    notify(scope === 'selected' ? '已应用到所选片段，其他片段保持原样。' : '已更新当前类型的自动片段，手动修改已保留。')
    paint()
  } catch (error) { notify(String(error), true) }
}
const splitCameraTarget = computed(() => {
  const p = project.value
  if (!p) return undefined
  const selected = selectedItems.value.filter(item => item.kind === 'cameras').map(item => item.id)
  return p.cameras.find(clip => (!selected.length || selected.includes(clip.id)) && time.value > clip.start + .01 && time.value < clip.end - .01)
})
function splitSelectedCamera() {
  const p = project.value, clip = splitCameraTarget.value
  if (!p || !clip || exporting.value) return
  video.value?.pause(); remember()
  const split = time.value, end = clip.end
  const right = { ...clip, id: makeId(), start: split, end, origin: 'manual' as const, transitionIn: 0, transitionOut: Math.min(clip.transitionOut, end - split) }
  clip.end = split; clip.origin = 'manual'; clip.transitionIn = Math.min(clip.transitionIn, split - clip.start); clip.transitionOut = 0
  p.cameras.splice(p.cameras.indexOf(clip) + 1, 0, right)
  selectedItems.value = [{ kind: 'cameras', id: right.id }]; selection.value = selectedItems.value[0]
  cropEditing.value = false; paint()
}
function setTool(value: typeof tool.value) { cropEditing.value = false; video.value?.pause(); tool.value = value; drawing.value = null }
function seek(value: number) { time.value = clamp(value, 0, duration.value); if (video.value && Number.isFinite(time.value)) video.value.currentTime = Math.min(time.value, Math.max(0, duration.value - 0.00001)); paint() }
function onTimeUpdate() { if (video.value && !playing.value && !video.value.seeking) time.value = video.value.currentTime }
function onSeeked() { if (video.value) { presentedTime.value = sourceFrameTime(video.value.currentTime, project.value?.source.fps || 30); paint() } }
function stopPlayback() { video.value?.pause(); cropEditing.value = false; seek(0) }
async function togglePlay() { if (!video.value) return; cropEditing.value = false; if (video.value.paused) { if (time.value >= duration.value - 0.01) seek(0); try { await video.value.play() } catch (e) { notify(String(e), true) } } else video.value.pause() }
// Independent decoders keep timeline hover from seeking or interrupting playback.
const footageHover = ref<{ x: number; y: number; width: number; time: number } | null>(null)
const footageHoverCanvas = ref<HTMLCanvasElement | null>(null), footageHoverReady = ref(false)
let hoverVideo: HTMLVideoElement | undefined, hoverTimer: ReturnType<typeof setTimeout> | undefined, hoverGeneration = 0, hoverBusy = false
function hideFootagePreview() { footageHover.value = null; footageHoverReady.value = false; hoverGeneration++; clearTimeout(hoverTimer) }
function previewFootage(event: PointerEvent) {
  if (!project.value || exporting.value || event.buttons) return hideFootagePreview()
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect(), p = project.value
  const width = Math.min(360, window.innerWidth - 24, 220 * p.source.width / p.source.height), height = width * p.source.height / p.source.width + 30
  const targetTime = clamp((event.clientX - rect.left) / rect.width * duration.value, 0, Math.max(0, duration.value - 1 / p.source.fps))
  footageHover.value = { x: clamp(event.clientX - width / 2, 12, window.innerWidth - width - 12), y: clamp(event.clientY - height - 18, 12, window.innerHeight - height - 12), width, time: targetTime }
  footageHoverReady.value = false; hoverGeneration++; clearTimeout(hoverTimer)
  hoverTimer = setTimeout(decodeHoverFrame, 75)
}
function waitHoverVideo(v: HTMLVideoElement, name: 'loadeddata' | 'seeked') {
  return new Promise<void>((resolve, reject) => {
    const clear = () => { clearTimeout(timer); v.removeEventListener(name, done); v.removeEventListener('error', fail) }
    const done = () => { clear(); resolve() }, fail = () => { clear(); reject(new Error('Preview frame unavailable')) }
    const timer = setTimeout(fail, 4000); v.addEventListener(name, done, { once: true }); v.addEventListener('error', fail, { once: true })
  })
}
async function decodeHoverFrame() {
  if (hoverBusy || !footageHover.value || !project.value) return
  hoverBusy = true
  const generation = hoverGeneration, request = { ...footageHover.value }, path = videoUrl.value
  try {
    if (!hoverVideo) { hoverVideo = document.createElement('video'); hoverVideo.muted = true; hoverVideo.preload = 'auto'; hoverVideo.crossOrigin = 'anonymous'; hoverVideo.src = path }
    const v = hoverVideo
    if (v.readyState < 2) await waitHoverVideo(v, 'loadeddata')
    if (Math.abs(v.currentTime - request.time) > .001) { const ready = waitHoverVideo(v, 'seeked'); v.currentTime = request.time; await ready }
    if (generation !== hoverGeneration || !footageHover.value || unmounted) return
    await nextTick()
    const canvas = footageHoverCanvas.value
    if (canvas) { canvas.width = Math.min(720, v.videoWidth); canvas.height = Math.round(canvas.width * v.videoHeight / v.videoWidth); canvas.getContext('2d')?.drawImage(v, 0, 0, canvas.width, canvas.height); canvas.dataset.frameTime = String(request.time); footageHoverReady.value = true }
  } catch { if (generation === hoverGeneration) hideFootagePreview() }
  finally { hoverBusy = false; if (footageHover.value && generation !== hoverGeneration) hoverTimer = setTimeout(decodeHoverFrame, 30) }
}
const cursorPreviewCanvas = ref<HTMLCanvasElement | null>(null), cursorPreviewSide = ref<'left' | 'right'>('left')
let cursorPreviewRaf = 0, cursorPreviewEpoch = -Infinity
let cursorPreviewBackground: HTMLCanvasElement | undefined
const cursorPreviewState = computed(() => project.value ? sampleFrame(project.value, presentedTime.value).cursor : null)
function switchClickStyleTab() { cursorPreviewSide.value = cursorPreviewSide.value === 'left' ? 'right' : 'left'; nextTick(() => document.getElementById(`click-style-tab-${cursorPreviewSide.value}`)?.focus()) }
async function previewMouseButton(event: PointerEvent) {
  if (event.button !== 0 && event.button !== 2) return
  cursorPreviewSide.value = event.button === 2 ? 'right' : 'left'
  await nextTick()
  replayCursorEffect(cursorPreviewSide.value)
}
function replayCursorEffect(side: 'left' | 'right') { cursorPreviewSide.value = side; cursorPreviewEpoch = performance.now(); cancelAnimationFrame(cursorPreviewRaf); cursorPreviewRaf = requestAnimationFrame(paintCursorPreview) }
function paintCursorPreview(now: number) {
  const canvas = cursorPreviewCanvas.value, p = project.value
  if (!canvas || !p || unmounted) return
  const width = Math.max(120, Math.round(canvas.clientWidth)), height = 96
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
  if (!cursorPreviewBackground || cursorPreviewBackground.width !== width) {
    cursorPreviewBackground = document.createElement('canvas'); cursorPreviewBackground.width = width; cursorPreviewBackground.height = height
    const bg = cursorPreviewBackground.getContext('2d')!; bg.fillStyle = '#151518'; bg.fillRect(0, 0, width, height); bg.strokeStyle = '#ffffff06'; bg.lineWidth = 1
    for (let x = 0; x < width; x += 16) { bg.beginPath(); bg.moveTo(x, 0); bg.lineTo(x, height); bg.stroke() }
    for (let y = 0; y < height; y += 16) { bg.beginPath(); bg.moveTo(0, y); bg.lineTo(width, y); bg.stroke() }
  }
  const background = cursorPreviewBackground
  const side = cursorPreviewSide.value, effects = p.cursor.clickEffects, effectSize = effects?.[side].size || 44
  const fit = Math.min(1, 40 / Math.max(effectSize * 1.2, p.cursor.size * 1.2)), scale = 1920 / width * fit
  const state = cursorPreviewState.value, event = { id: 'preview-pointer', time: 0, eventType: 'move', x: .5, y: .5, cursorState: state?.state, cursorImage: state?.image }
  const preview: EditorProject = { ...p, source: { ...p.source, width, height, duration: 10 }, settings: { ...p.settings, preserveOriginal: true }, trackVisibility: {},
    originalEvents: [event], originalKeys: [], motions: [], cameras: [], annotations: [], clicks: [{ id: 'preview-click', time: 0, x: .5, y: .5, button: side, enabled: true, origin: 'manual' }],
    cursor: { ...p.cursor, size: p.cursor.size * scale, keyHints: false, clickEffects: effects ? { left: { ...effects.left, size: effects.left.size * scale }, right: { ...effects.right, size: effects.right.size * scale } } : undefined } }
  const ctx = canvas.getContext('2d')
  const elapsed = (now - cursorPreviewEpoch) / 1000, effectDuration = effects?.[side].duration || .5
  const active = elapsed < effectDuration
  if (ctx) renderFrame(ctx, background, preview, active ? elapsed : effectDuration + 1)
  canvas.dataset.effect = side; canvas.dataset.shape = p.cursor.shape
  if (active) cursorPreviewRaf = requestAnimationFrame(paintCursorPreview)
}
function resetCursorPreview() { cursorPreviewEpoch = -Infinity; cancelAnimationFrame(cursorPreviewRaf); if (cursorPreviewCanvas.value) cursorPreviewRaf = requestAnimationFrame(paintCursorPreview) }
watch([() => project.value?.cursor, cursorPreviewSide, cursorPreviewState, inspectorWidth], resetCursorPreview, { deep: true })
watch(cursorPreviewCanvas, resetCursorPreview)
function paint() {
  const p = project.value, el = canvas.value, v = video.value
  if (!p || !el || !v || v.readyState < 2 || v.seeking) return
  const target = Number(previewQuality.value) || Math.min(p.source.width, p.source.height)
  const scale = Math.min(1, target / Math.min(p.source.width, p.source.height))
  const width = Math.round(p.source.width * scale), height = Math.round(p.source.height * scale)
  if (el.width !== width || el.height !== height) { el.width = width; el.height = height }
  const ctx = el.getContext('2d')
  if (ctx) renderFrame(ctx, v, cameraEditing.value ? { ...p, cameras: [] } : p, presentedTime.value)
  const overview = overviewCanvas.value, camera = cameraEditing.value ? { x: cameraCropRect(cameraEditing.value).x + .5 / cameraEditing.value.zoom, y: cameraCropRect(cameraEditing.value).y + .5 / cameraEditing.value.zoom, zoom: cameraEditing.value.zoom } : sampleFrame(p, presentedTime.value).camera
  overviewZoom.value = camera.zoom
  if (overview && showOverview.value) {
    const w = 240, h = Math.max(40, Math.round(w * p.source.height / p.source.width))
    if (overview.width !== w || overview.height !== h) { overview.width = w; overview.height = h }
    const map = overview.getContext('2d')
    if (map) {
      map.drawImage(v, 0, 0, w, h)
      const x = (camera.x - 0.5 / camera.zoom) * w, y = (camera.y - 0.5 / camera.zoom) * h
      const cw = w / camera.zoom, ch = h / camera.zoom
      map.fillStyle = '#00000066'; map.fillRect(0, 0, w, y); map.fillRect(0, y + ch, w, h - y - ch)
      map.fillRect(0, y, x, ch); map.fillRect(x + cw, y, w - x - cw, ch)
      map.strokeStyle = '#f7b15c'; map.lineWidth = 2; map.strokeRect(Math.max(1, x), Math.max(1, y), Math.min(cw, w - 2), Math.min(ch, h - 2))
      const safe = p.settings.cameraSafeZone ?? .6
      if (safe > 0) {
        map.save(); map.strokeStyle = '#f7b15ca6'; map.lineWidth = 1; map.setLineDash([4, 3])
        map.strokeRect(x + cw * (1 - safe) / 2, y + ch * (1 - safe) / 2, cw * safe, ch * safe); map.restore()
      }
    }
  }
}
function onVideoReady() { videoReady.value = true; if (video.value) presentedTime.value = sourceFrameTime(video.value.currentTime, project.value?.source.fps || 30); paint(); generateThumbnails() }
function videoError() { videoReady.value = false; notify('视频无法解码。请使用新录制的 H.264 MP4 素材。', true) }
function finishCropEditing() {
  const clip = cameraEditing.value
  cropEditing.value = false
  if (clip) seek(Math.min(clip.end - .0001, Math.max(time.value, clip.start + clip.transitionIn)))
  else paint()
}
function cropDown(e: PointerEvent, handle: CropHandle) {
  const clip = cameraEditing.value, element = canvas.value
  if (!clip || !element || !videoReady.value || e.button !== 0) return
  video.value?.pause()
  const bounds = element.getBoundingClientRect(), initial = { x: clip.x, y: clip.y, zoom: clip.zoom }
  const startX = e.clientX, startY = e.clientY
  let changed = false
  startPointerOperation(event => {
    if (Math.hypot(event.clientX - startX, event.clientY - startY) < 2) return
    if (!changed) { remember(); changed = true }
    Object.assign(clip, adjustCameraCrop(initial, handle, { x: (event.clientX - startX) / bounds.width, y: (event.clientY - startY) / bounds.height }), { origin: 'manual' })
    paint()
  })
}
function cropKey(e: KeyboardEvent, handle: CropHandle) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishCropEditing(); return }
  const clip = cameraEditing.value, p = project.value
  if (!clip || !p || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault(); e.stopPropagation(); remember()
  const step = e.shiftKey ? 10 : 1
  Object.assign(clip, adjustCameraCrop(clip, handle, { x: (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0) / p.source.width,
    y: (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0) / p.source.height }), { origin: 'manual' })
  paint()
}
function displayPoint(e: PointerEvent): Point { const r = canvas.value!.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) } }
function sourcePoint(point: Point): Point {
  if (!project.value || cameraEditing.value) return point
  const c = sampleFrame(project.value, presentedTime.value).camera
  return { x: clamp(c.x + (point.x - 0.5) / c.zoom), y: clamp(c.y + (point.y - 0.5) / c.zoom) }
}
function canvasDown(e: PointerEvent) {
  if (tool.value === 'select' || exporting.value || !videoReady.value) return
  video.value?.pause(); const p = displayPoint(e); drawing.value = { start: p, end: p }; canvas.value?.setPointerCapture(e.pointerId)
}
function canvasMove(e: PointerEvent) { if (drawing.value) drawing.value.end = displayPoint(e) }
function cancelDrawing() { drawing.value = null }
function canvasUp(e: PointerEvent) {
  const p = project.value, d = drawing.value
  if (!p || !d) return
  d.end = displayPoint(e); const a = sourcePoint(d.start), b = sourcePoint(d.end)
  remember()
  if (tool.value === 'zoom') {
    if (Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01) { drawing.value = null; return }
    const rect = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
    const old = selectedCamera.value
    const start = old?.start ?? Math.max(0, Math.min(time.value, duration.value - 0.01))
    const c = cameraForRect(rect, start, old ? old.end - old.start : Math.min(3, duration.value - start), p.source.width / p.source.height)
    if (old) { Object.assign(old, { x: c.x, y: c.y, zoom: c.zoom, origin: 'manual' }); selection.value = { kind: 'cameras', id: old.id } }
    else { p.cameras.push(c); selection.value = { kind: 'cameras', id: c.id } }
  } else {
    const start = Math.min(time.value, duration.value - 0.01)
    const c = { id: makeId(), start, end: Math.min(duration.value, start + 3), ...b, text: '在这里输入标注', color: '#ffffff', fontSize: 36, origin: 'manual' as const, enabled: true }
    p.annotations.push(c); selection.value = { kind: 'annotations', id: c.id }
  }
  drawing.value = null; tool.value = 'select'; cropEditing.value = !!selectedCamera.value; navigationExpanded.value = true; paint()
}
let dragCleanup: (() => void) | undefined
function scrub(e: PointerEvent) {
  if (exporting.value) return
  video.value?.pause(); const el = e.currentTarget as HTMLElement, rect = el.getBoundingClientRect()
  const move = (event: PointerEvent) => seek(clamp((event.clientX - rect.left) / rect.width) * duration.value)
  move(e); startPointerOperation(move)
}
function startPointerOperation(move: (e: PointerEvent) => void, onFinish?: () => void) {
  dragCleanup?.()
  const finish = () => { dragCleanup?.(); dragCleanup = undefined; onFinish?.() }
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', finish, { once: true }); window.addEventListener('pointercancel', finish, { once: true })
  dragCleanup = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', finish); window.removeEventListener('pointercancel', finish) }
}
function resizeTimeline(e: PointerEvent) {
  e.preventDefault()
  const startY = e.clientY, height = timelineHeight.value
  startPointerOperation(event => { timelineHeight.value = clamp(height + startY - event.clientY, 150, window.innerHeight * 0.6) })
}
function setInspectorWidth(width: number) {
  const available = workspace.value?.clientWidth || window.innerWidth
  const navigation = showOverview.value && !compactWorkspace.value ? navigationWidth.value + 14 : 0
  inspectorWidth.value = clamp(width, 220, Math.min(560, Math.max(220, available - navigation - 300)))
  localStorage.setItem('editor_inspector_width', String(inspectorWidth.value))
}
function setNavigationWidth(width: number) {
  const available = workspace.value?.clientWidth || window.innerWidth
  navigationWidth.value = clamp(width, 150, Math.min(360, Math.max(150, available - (compactWorkspace.value ? 200 : inspectorWidth.value + 314))))
  localStorage.setItem('editor_navigation_width', String(navigationWidth.value))
}
function setNavigationHeight(height: number) {
  navigationPreviewHeight.value = clamp(height, 120, Math.max(120, (compactWorkspace.value ? window.innerHeight - 140 : workspaceHeight.value) - 150))
  localStorage.setItem('editor_navigation_height', String(navigationPreviewHeight.value))
}
function resizeNavigationHeight(e: PointerEvent) {
  e.preventDefault()
  const startY = e.clientY, height = navigationOverviewHeight.value
  startPointerOperation(event => setNavigationHeight(height + event.clientY - startY))
}
function resizeNavigation(e: PointerEvent) {
  e.preventDefault()
  const startX = e.clientX, width = navigationWidth.value
  startPointerOperation(event => setNavigationWidth(width + event.clientX - startX))
}
function toggleNavigation() {
  if (compactWorkspace.value) { showOverview.value = true; navigationExpanded.value = !navigationExpanded.value }
  else showOverview.value = !showOverview.value
  nextTick(paint)
}
function resizeInspector(e: PointerEvent) {
  e.preventDefault()
  const startX = e.clientX, width = inspectorWidth.value
  startPointerOperation(event => setInspectorWidth(width + startX - event.clientX))
}
function clipDown(e: PointerEvent, kind: TrackKind, id: string, edge: 'move' | 'start' | 'end') {
  if (exporting.value) return
  const additive = e.ctrlKey || e.metaKey || e.shiftKey
  selectItem(kind, id, additive)
  if (kind === 'keys' || kind === 'clicks' || kind === 'motions' || additive) return
  video.value?.pause()
  const p = project.value!
  const items = (edge === 'move' ? selectedItems.value : [{ kind, id }]).flatMap(selected => {
    if (selected.kind === 'keys' || selected.kind === 'clicks' || selected.kind === 'motions') return []
    const clip = p[selected.kind].find(item => item.id === selected.id)
    return clip ? [{ clip, start: clip.start, end: clip.end }] : []
  })
  const startX = e.clientX, minimum = Math.min(...items.map(item => item.start)), maximum = Math.max(...items.map(item => item.end))
  let moved = false
  startPointerOperation(event => {
    if (Math.abs(event.clientX - startX) < 3) return
    if (!moved) { remember(); moved = true }
    const delta = clamp((event.clientX - startX) / timelineWidth.value * duration.value, -minimum, duration.value - maximum)
    for (const item of items) {
      item.clip.origin = 'manual'
      if (edge === 'move') { item.clip.start = item.start + delta; item.clip.end = item.end + delta }
      else if (edge === 'start') item.clip.start = clamp(item.start + (event.clientX - startX) / timelineWidth.value * duration.value, 0, item.end - .01)
      else item.clip.end = clamp(item.end + (event.clientX - startX) / timelineWidth.value * duration.value, item.start + .01, duration.value)
    }
    paint()
  }, () => { if (moved) for (const { clip } of items) if ('transitionIn' in clip) { clip.transitionIn = Math.min(clip.transitionIn, clip.end - clip.start); clip.transitionOut = Math.min(clip.transitionOut, clip.end - clip.start - clip.transitionIn) } })
}
function timelineBackgroundDown(e: PointerEvent) {
  const el = timelineScroll.value, target = e.target as HTMLElement
  if (!el || exporting.value || e.button !== 0 || target.closest('button,.track-label,.ruler,.track-height-resizer,.track-column-resizer,.footage,.audio')) return
  const bounds = el.getBoundingClientRect()
  if (e.clientX >= bounds.left + el.clientWidth || e.clientY >= bounds.top + el.clientHeight) return
  e.preventDefault(); el.focus(); video.value?.pause(); cropEditing.value = false
  const additive = e.ctrlKey || e.metaKey || e.shiftKey, base = additive ? [...selectedItems.value] : [], previous = [...selectedItems.value], primary = selection.value
  const point = (event: PointerEvent) => ({ x: event.clientX - bounds.left + el.scrollLeft, y: event.clientY - bounds.top + el.scrollTop })
  const start = point(e)
  let moved = false
  cancelMarquee = () => { dragCleanup?.(); dragCleanup = undefined; marquee.value = null; selectedItems.value = previous; selection.value = primary; cancelMarquee = undefined }
  startPointerOperation(event => {
    if (Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 3) return
    moved = true
    if (event.clientY > bounds.bottom - 12) el.scrollTop += 12
    else if (event.clientY < bounds.top + 12) el.scrollTop -= 12
    if (event.clientX > bounds.right - 12) el.scrollLeft += 12
    else if (event.clientX < bounds.left + trackLabelWidth.value + 12) el.scrollLeft -= 12
    const end = point(event)
    marquee.value = { startX: start.x, startY: start.y, endX: end.x, endY: end.y }
    const left = Math.min(start.x, end.x), right = Math.max(start.x, end.x), top = Math.min(start.y, end.y), bottom = Math.max(start.y, end.y)
    const found: Selection[] = [...base]
    for (const clip of el.querySelectorAll<HTMLElement>('.timeline-clip[data-id]')) {
      const r = clip.getBoundingClientRect(), x = r.left - bounds.left + el.scrollLeft, y = r.top - bounds.top + el.scrollTop
      if (x <= right && x + r.width >= left && y <= bottom && y + r.height >= top) {
        const item = { kind: clip.dataset.kind as TrackKind, id: clip.dataset.id! }
        if (!found.some(selected => selected.id === item.id && selected.kind === item.kind)) found.push(item)
      }
    }
    selectedItems.value = found; selection.value = found[0] || null
  }, () => {
    marquee.value = null; cancelMarquee = undefined
    if (!moved) { if (!additive) clearSelection(); seek(clamp((start.x - trackLabelWidth.value) / timelineWidth.value) * duration.value) }
    else if (selectedItems.value.length) { inspector.value = 'zoom'; inspectorExpanded.value = true }
  })
}
async function flushAutosave() {
  clearTimeout(autosaveTimer)
  if (!project.value || !dirty.value) return
  savingDraft.value = true
  try {
    const p = validateProject(project.value), snapshot = JSON.stringify(project.value)
    await saveProjectFile(`${p.source.path}.autosave.shibacast.json`, p)
    draftSaved.value = snapshot === JSON.stringify(project.value)
  } catch (e) { notify(`自动保存未完成：${String(e)}`, true) }
  finally { savingDraft.value = false }
}
async function loadVideo(path: string) {
  if (!path || exporting.value) return
  const generation = ++loadGeneration; busy.value = true
  await flushAutosave()
  try {
    const info = await loadSource(path)
    if (generation !== loadGeneration || unmounted) return
    applyShortcutPlatform(info)
    const source = { path: info.videoPath, width: info.width, height: info.height, duration: info.duration, fps: info.fps, cursorBaked: info.cursorBaked, audioTracks: sourceAudioTracks(info) }
    let next = createProject(source, info.mouseEvents as RawMouseEvent[], info.keyboardEvents as RawKeyEvent[])
    const defaultPath = `${path}.shibacast.json`
    let restored = false
    // Autosave contains the most recent editing session, even if its explicit project was saved elsewhere.
    for (const candidate of [`${path}.autosave.shibacast.json`, defaultPath]) {
      try { const value = validateProject(await loadProjectFile(candidate)); if (value.source.path === source.path) { next = value; restored = true; break } } catch { /* No saved project yet. */ }
    }
    if (generation !== loadGeneration || unmounted) return
    next.source.audioTracks = source.audioTracks; projectPath.value = defaultPath; await installProject(next); notify(restored ? '已恢复保存的工程。' : '已生成自动动画。')
  } catch (e) { if (generation === loadGeneration) notify(`读取录屏失败：${String(e)}`, true) }
  finally { if (generation === loadGeneration) busy.value = false }
}
async function installProject(p: EditorProject) {
  hideFootagePreview(); hoverVideo?.removeAttribute('src'); hoverVideo = undefined
  await prepareCursorImages(p)
  suppressWatch = true; cropEditing.value = false; timelineZoom.value = 100; video.value?.pause(); project.value = p; selectedItems.value = []; draftFields.value = new Set(); loadAnimationDraft(); time.value = 0; videoReady.value = false; selection.value = null; thumbnails.value = []; undoStack.value = []; redoStack.value = []; dirty.value = false; exportFps.value = p.source.fps > 30 ? 60 : 30
  nextTick(() => { suppressWatch = false; if (video.value?.readyState && video.value.readyState >= 2) { video.value.currentTime = 0; onVideoReady() } })
}
async function openVideo() { const path = await open({ title: '选择 ShibaCast 录屏', multiple: false, filters: [{ name: '录屏', extensions: ['mp4', 'mkv'] }] }); if (typeof path === 'string') await loadVideo(path) }
async function openProject() {
  const path = await open({ title: '打开录屏工程', multiple: false, filters: [{ name: 'ShibaCast 工程', extensions: ['json'] }] })
  if (typeof path !== 'string') return
  await flushAutosave(); busy.value = true
  try {
    const p = validateProject(await loadProjectFile(path))
    let info: EditorSourceInfo, relinked = false
    try { info = await loadSource(p.source.path) }
    catch (e) {
      // 工程只保存视频的路径；视频被移动或改名后，让用户重新指定它的位置。
      if (!String(e).includes('找不到视频文件')) throw e
      const name = p.source.path.split(/[\\/]/).pop() || p.source.path
      const located = await open({ title: `找不到录屏“${name}”，请选择它现在的位置`, multiple: false, filters: [{ name: '录屏', extensions: ['mp4', 'mkv'] }] })
      if (typeof located !== 'string') throw new Error(`找不到录屏文件：${p.source.path}`)
      info = await loadSource(located); p.source.path = info.videoPath; relinked = true
    }
    applyShortcutPlatform(info)
    p.source.audioTracks = sourceAudioTracks(info); projectPath.value = path; await installProject(p)
    notify(relinked ? '已重新关联录屏文件，保存工程后生效。' : '工程已打开。')
  } catch (e) { notify(`打开工程失败：${String(e)}`, true) } finally { busy.value = false }
}
// 快捷键提示里的修饰键名称跟随录制所在的系统；旧录屏没有这项信息时按当前系统处理。
function applyShortcutPlatform(info: EditorSourceInfo) {
  const recorded = typeof info.capture?.platform === 'string' ? info.capture.platform : null
  setShortcutPlatform(recorded ?? (isMac ? 'macos' : null))
}
async function saveProject() {
  if (!project.value) return
  try {
    const p = validateProject(project.value), snapshot = JSON.stringify(p)
    const path = await save({ title: '保存录屏工程', defaultPath: projectPath.value || `${p.source.path}.shibacast.json`, filters: [{ name: 'ShibaCast 工程', extensions: ['json'] }] })
    if (!path) return
    projectPath.value = await saveProjectFile(path, p)
    await saveProjectFile(`${p.source.path}.autosave.shibacast.json`, p)
    if (JSON.stringify(project.value) === snapshot) dirty.value = false
    notify(draftFields.value.size ? '工程已保存；待应用参数尚未提交。' : '工程已保存；原始视频和事件仍保留。')
  } catch (e) { notify(`保存工程失败：${String(e)}`, true) }
}
async function generateThumbnails() {
  const p = project.value; if (!p) return
  const generation = loadGeneration
  thumbnailVideo?.removeAttribute('src'); thumbnailVideo = document.createElement('video')
  const v = thumbnailVideo; v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'
  const wait = (event: string, action: () => void) => new Promise<void>((resolve, reject) => {
    const finish = (ok: boolean) => { clearTimeout(timer); v.removeEventListener(event, done); v.removeEventListener('error', fail); ok ? resolve() : reject(new Error('缩略图解码失败')) }
    const done = () => finish(true), fail = () => finish(false), timer = setTimeout(fail, 8000)
    v.addEventListener(event, done, { once: true }); v.addEventListener('error', fail, { once: true }); action()
  })
  try {
    await wait('loadeddata', () => { v.src = convertFileSrc(p.source.path); v.load() })
    const clicks = [...p.clicks].sort((a, b) => a.time - b.time), images: { id: string; time: number; src: string }[] = []
    const c = document.createElement('canvas'); c.width = 160; c.height = Math.round(160 * p.source.height / p.source.width); const ctx = c.getContext('2d')!
    for (let i = 0; i < clicks.length; i++) {
      if (generation !== loadGeneration || unmounted || thumbnailVideo !== v) return
      const t = Math.min(p.source.duration - 0.001, Math.max(0, clicks[i].time))
      if (Math.abs(v.currentTime - t) > 0.0001) await wait('seeked', () => { v.currentTime = t })
      ctx.drawImage(v, 0, 0, c.width, c.height); images.push({ id: clicks[i].id, time: clicks[i].time, src: c.toDataURL('image/jpeg', 0.65) }); thumbnails.value = [...images]
    }
  } catch { /* Preview/export remain usable if thumbnail decoding is unavailable. */ }
  finally { v.removeAttribute('src'); v.load() }
}
async function runExport() {
  if (!project.value) return
  let p: EditorProject
  try { p = validateProject(project.value) } catch (e) { notify(String(e), true); return }
  const path = await save({ title: '导出 MP4（请选择新的文件名）', defaultPath: p.source.path.replace(/\.[^.]+$/, '') + '-edited.mp4', filters: [{ name: 'MP4 视频', extensions: ['mp4'] }] })
  if (!path) return
  video.value?.pause(); exportDialog.value = false; exporting.value = true; exportProgress.value = 0; exportController = new AbortController()
  const target = Number(exportResolution.value)
  const landscape = p.source.width >= p.source.height
  const maxWidth = landscape ? target * 16 / 9 : target, maxHeight = landscape ? target : target * 16 / 9
  const scale = exportResolution.value === 'source' ? 1 : Math.min(maxWidth / p.source.width, maxHeight / p.source.height)
  const width = Math.max(2, Math.floor(p.source.width * scale / 2) * 2), height = Math.max(2, Math.floor(p.source.height * scale / 2) * 2)
  try {
    await prepareCursorImages(p)
    const output = await exportCanvasVideo({ sourcePath: p.source.path, outputPath: path, width, height, fps: exportFps.value, audioMode: exportAudio.value }, p.source.duration, (ctx, v, t) => renderFrame(ctx, v, p, t), value => { exportProgress.value = value }, exportController.signal)
    notify(`导出完成：${output}`)
  } catch (e) { notify(exportController.signal.aborted ? '已取消导出，未完成的文件已清理。' : `导出失败：${String(e)}`, !exportController.signal.aborted) }
  finally { exporting.value = false; exportController = undefined; paint() }
}
function abortExport() { exportController?.abort() }
function onKeydown(e: KeyboardEvent) {
  if ((e.target as HTMLElement).closest('input,textarea,select') || exporting.value || !project.value) return
  if (e.key === 'Escape' && marquee.value) { e.preventDefault(); cancelMarquee?.() }
  else if (e.key === 'Escape' && selectedItems.value.length > 1) { e.preventDefault(); clearSelection() }
  else if (e.key === 'Escape' && cropEditing.value) { e.preventDefault(); finishCropEditing() }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && (e.target as HTMLElement).closest('.timeline')) { e.preventDefault(); selectedItems.value = rows.value.flatMap(row => row.items.map(item => ({ kind: row.kind, id: item.id }))); selection.value = selectedItems.value[0] || null; inspector.value = 'zoom'; inspectorExpanded.value = true }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject() }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo() }
  else if (e.code === 'Space') { e.preventDefault(); togglePlay() }
  else if (e.key === 'Delete') { e.preventDefault(); deleteSelection() }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); video.value?.pause(); seek(time.value + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : 1 / project.value.source.fps)) }
  else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); seek(e.key === 'Home' ? 0 : duration.value) }
}
watch(selection, item => {
  if (!item) selectedItems.value = []
  else if (!isSelected(item.kind, item.id)) selectedItems.value = [item]
}, { flush: 'sync' })
watch([selectedItems, animationTarget], () => loadAnimationDraft(true))
watch(project, () => {
  paint()
  if (suppressWatch || !project.value) return
  dirty.value = true; clearTimeout(autosaveTimer); autosaveTimer = setTimeout(flushAutosave, 1200)
  draftSaved.value = false
}, { deep: true })
watch(() => props.videoPath, path => { if (path && project.value?.source.path !== path) loadVideo(path) }, { immediate: true })
watch(previewStage, stage => {
  stageObserver?.disconnect()
  if (!stage) return
  stageObserver = new ResizeObserver(entries => { const r = entries[0].contentRect; stageSize.value = { width: r.width + 24, height: r.height + 24 } })
  stageObserver.observe(stage)
})
watch(cameraEditing, () => nextTick(paint))
watch(previewQuality, value => { localStorage.setItem('editor_preview_quality', value); paint() })
watch(workspace, element => {
  workspaceObserver?.disconnect()
  if (!element) return
  workspaceObserver = new ResizeObserver(() => { compactWorkspace.value = element.clientWidth <= 800; workspaceHeight.value = element.clientHeight })
  workspaceObserver.observe(element)
})
watch(video, element => {
  stopFrameClock?.()
  if (element) stopFrameClock = bindVideoFrameClock(element, mediaTime => {
    presentedTime.value = mediaTime
    if (playing.value) time.value = mediaTime
    paint()
  }, project.value?.source.fps || 30)
})
watch(timelineScroll, element => {
  timelineObserver?.disconnect()
  if (!element) return
  timelineObserver = new ResizeObserver(() => { timelineViewport.value = element.clientWidth })
  timelineObserver.observe(element)
})
function preventInterfaceZoom(e: WheelEvent) { if (e.ctrlKey || e.metaKey) e.preventDefault() }
onMounted(() => { window.addEventListener('keydown', onKeydown); window.addEventListener('wheel', preventInterfaceZoom, { passive: false, capture: true }) })
onBeforeUnmount(() => { unmounted = true; hideFootagePreview(); hoverVideo?.removeAttribute('src'); cancelAnimationFrame(cursorPreviewRaf); loadGeneration++; abortExport(); dragCleanup?.(); stageObserver?.disconnect(); timelineObserver?.disconnect(); workspaceObserver?.disconnect(); stopFrameClock?.(); window.removeEventListener('keydown', onKeydown); window.removeEventListener('wheel', preventInterfaceZoom, true); flushAutosave(); thumbnailVideo?.removeAttribute('src') })
</script>

<style scoped>
.recording-editor {
  --ed-bg: #181818; --ed-panel: #232323; --ed-border: #393939; --ed-muted: #929292;
  --ed-accent: #f29a38; --ed-status-height: 32px;
  position: relative; isolation: isolate; display: flex; flex-direction: column;
  width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: hidden;
  padding-bottom: var(--ed-status-height); background: var(--ed-bg); color: #d6d6d6;
  font: 12px/1.5 'Segoe UI', 'Microsoft YaHei', sans-serif;
}
.recording-editor * { box-sizing: border-box; }
.recording-editor button, .recording-editor input, .recording-editor select, .recording-editor textarea { font: inherit; }
.recording-editor button {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 30px; padding: 5px 10px; white-space: nowrap; cursor: pointer;
  color: #bbc3d8; border: 1px solid transparent; border-radius: 6px; background: transparent;
  transition: background .12s, color .12s, border-color .12s;
}
.recording-editor button:hover { background: #353535; color: #f1f1f1; }
.recording-editor button:focus-visible { outline: 2px solid var(--ed-accent); outline-offset: 2px; }
.recording-editor button:disabled { opacity: .35; cursor: default; }
.recording-editor button.primary { background: #365f90; color: #fff; border-color: #577ca6; }
.recording-editor button.primary:hover { background: #416d9f; }
.recording-editor button.active { background: #f29a381c; color: #ffd9a8; border-color: #f29a382c; }
.recording-editor button.danger { color: #fba3b0; border-color: #703744; }
.recording-editor svg { flex-shrink: 0; }
.editor-header { display: flex; align-items: center; gap: 20px; min-height: 60px; padding: 9px 18px; flex-shrink: 0; border-bottom: 1px solid var(--ed-border); background: #202020; }
.editor-brand { display: flex; align-items: center; gap: 9px; white-space: nowrap; color: #a5caff; }
.editor-brand strong { color: #edeaf9; font-size: 14px; letter-spacing: -.3px; }
.editor-brand>span { color: #929292; font-size: 12px; padding-left: 10px; border-left: 1px solid #444444; }
.project-title { min-width: 0; flex: 1; border-left: 1px solid var(--ed-border); padding-left: 20px; }
.project-title strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 500; }
.project-title small { color: var(--ed-muted); font-size: 12px; }
.header-actions { display: flex; align-items: center; gap: 5px; }
.header-actions button { font-size: 12px; }
.header-actions button:nth-last-child(2) { border: 1px solid var(--ed-border); }
.editor-workspace { flex: 1 1 0; min-height: 0; min-width: 0; display: grid; grid-template-columns: var(--navigation-width,200px) var(--ed-divider) minmax(0,1fr) var(--ed-divider) var(--inspector-width,288px); overflow: hidden; }
.preview-panel { display: flex; flex-direction: column; min-height: 0; min-width: 0; padding: 0 16px; }
.preview-tools { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 50px; flex-shrink: 0; }
.tool-group { display: flex; align-items: center; gap: 2px; border: 1px solid #393939; padding: 2px; border-radius: 7px; background: #272727; }
.tool-group button { padding: 5px 8px; min-height: 28px; font-size: 12px; }
.preview-options { display: flex; align-items: center; gap: 4px; }
.preview-options>button { font-size: 12px; }
.recording-editor .preview-quality { display: flex; flex-direction: row; align-items: center; gap: 6px; margin: 0; color: #7f8aa2; font-size: 12px; }
.recording-editor .preview-quality select { width: 78px; height: 29px; background: #232323; padding: 4px; }
.preview-stage { position: relative; flex: 1; min-height: 80px; min-width: 0; display: flex; align-items: center; justify-content: center; padding: 12px; overflow: hidden; border: 1px solid #353535; border-radius: 9px; background: #101010; }
.preview-frame { position: relative; flex-shrink: 0; overflow: hidden; max-width: 100%; max-height: 100%; background: #000; box-shadow: 0 6px 28px #0005; }
.preview-frame>canvas { display: block; width: 100%; height: 100%; touch-action: none; }
.preview-frame>canvas.drawing { cursor: crosshair; }
.decode-video { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.selection-box { position: absolute; border: 2px solid #b6a5ff; background: #8b6fee22; pointer-events: none; }
.preview-loading { position: absolute; inset: 0; display: grid; place-content: center; background: #151724; color: var(--ed-muted); }
.overview { position: absolute; right: 14px; top: 14px; z-index: 3; width: 154px; background: #242424; border: 1px solid #56506f; border-radius: 7px; overflow: hidden; box-shadow: 0 4px 16px #0005; pointer-events: none; }
.overview>div { display: flex; align-items: center; gap: 5px; padding: 5px 7px; color: #a6bbd5; font-size: 12px; }
.overview output { margin-left: auto; font: 12px Consolas,monospace; color: #c4d7ed; }
.overview canvas { display: block; width: 100%; height: auto; }
.overview small { display: block; padding: 3px 7px; font-size: 12px; color: #7f8aa2; }
.transport { display: flex; align-items: center; justify-content: center; gap: 7px; min-height: 49px; padding: 7px 0; flex-shrink: 0; }
.transport>button { padding: 4px 7px; font-size: 12px; }
.transport>button:is([aria-label="播放"],[aria-label="暂停"]) { background: #3d2c18; color: #ffd9a8; min-width: 64px; }
.transport output { font: 12px Consolas,monospace; color: #b7c7d9; white-space: nowrap; padding: 0 5px; }
.transport input { flex: 1; min-width: 30px; height: 4px; accent-color: #f29a38; }
.inspector { display: flex; flex-direction: column; min-height: 0; overflow: hidden; border-left: 1px solid var(--ed-border); background: var(--ed-panel); }
.inspector-heading { display: flex; flex-shrink: 0; align-items: center; gap: 8px; padding: 12px 15px 8px; color: #a4a4a4; }
.inspector-heading strong { color: #d0d0d0; font-size: 12px; font-weight: 500; }
.inspector-heading button { margin-left: auto; padding: 0; min-height: 20px; }
.inspector-tabs { display: flex; flex-shrink: 0; gap: 3px; padding: 6px 10px 10px; background: var(--ed-panel); border-bottom: 1px solid #353535; }
.inspector-tabs button { flex: 1; padding: 5px 6px; min-height: 29px; font-size: 12px; gap: 4px; }
.inspector-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 16px 18px; }
.inspector-body h3 { color: #d4d4d4; font-size: 12px; font-weight: 500; margin: 19px 0 9px; }
.inspector-body h3 small { float: right; font-size: 12px; color: #ae9de8; border: 1px solid #493b67; padding: 0 5px; border-radius: 4px; }
.recording-editor label { display: flex; flex-direction: column; gap: 5px; margin: 11px 0; color: #adadad; font-size: 12px; }
.recording-editor input[type=number], .recording-editor select, .recording-editor textarea { width: 100%; min-width: 0; border: 1px solid #414141; border-radius: 5px; padding: 7px 8px; color: #d8d8d8; background: #191919; font-size: 12px; }
.recording-editor input:not([type=range]):focus-visible, .recording-editor select:focus-visible, .recording-editor textarea:focus-visible { outline: 1px solid #f29a38; }
.recording-editor input[type=color] { width: 100%; height: 32px; background: #191919; border: 1px solid #414141; padding: 3px; border-radius: 5px; }
.recording-editor input[type=checkbox] { accent-color: #f29a38; }
.recording-editor label.check { display: flex; flex-direction: row; align-items: center; gap: 8px; margin: 13px 0; }
.field-pair { display: flex; gap: 10px; }
.field-pair label { flex: 1; min-width: 0; }
.muted { color: #77849e; font-size: 12px; line-height: 1.8; }
.wide { width: 100%; margin-top: 10px; }
.key-description { font-family: Consolas,monospace; background: #3a3124; border: 1px solid #5a4b34; color: #edcc8f; padding: 12px; border-radius: 6px; overflow-wrap: anywhere; }
.click-effect-settings { margin-top: 15px; border-top: 1px solid var(--ed-border); }
.timeline { display: flex; flex-direction: column; flex: 0 0 var(--timeline-height,272px); min-height: 150px; max-height: 60%; background: #202020; border-top: 1px solid #3a3a3a; position: relative; overflow: hidden; }
.timeline-resizer { display: flex; align-items: center; justify-content: center; height: 7px; flex-shrink: 0; cursor: ns-resize; touch-action: none; color: #58627c; }
.timeline-resizer:hover { background: #f29a3825; color: #c3b3ff; }
.timeline-toolbar { display: flex; align-items: center; gap: 10px; height: 35px; padding: 0 16px 5px; flex-shrink: 0; }
.timeline-toolbar strong { color: #ced6e8; font-weight: 500; font-size: 12px; }
.timeline-toolbar>span { font-size: 12px; color: #77849e; border-left: 1px solid #32384a; padding-left: 10px; }
.timeline-toolbar>button { padding: 2px 7px; min-height: 24px; font-size: 12px; }
.timeline-toolbar label { display: flex; align-items: center; flex-direction: row; gap: 7px; margin: 0 0 0 auto; font-size: 12px; color: #7c89a2; }
.timeline-toolbar input { width: 100px; height: 3px; accent-color: #f29a38; }
.timeline-scroll { flex: 1; min-height: 0; overflow: auto; padding-bottom: 6px; outline: none; }
/* Suppress the browser auto outline after marquee focus; keep a quiet keyboard focus cue. */
.timeline-scroll:focus-visible { box-shadow: inset 0 0 0 1px #414141; }
.timeline-inner { min-width: 0; }
.track { display: grid; grid-template-columns: var(--track-label-width,112px) minmax(0,1fr); min-height: 30px; }
.track-label { display: flex; align-items: center; gap: 6px; position: sticky; left: 0; z-index: 4; background: #202020; padding: 0 8px; font-size: 12px; color: #8e9bb6; border-right: 1px solid #343b50; }
.track-label svg { flex-shrink: 0; }
.track-content { position: relative; margin: 2px 10px 2px 0; min-width: 0; border: 1px solid #383838; border-radius: 4px; background: #181818; touch-action: none; }
.ruler { min-height: 24px; }
.ruler .track-content { border: 0; background: transparent; }
.tick { position: absolute; top: 3px; height: 18px; padding-left: 4px; border-left: 1px solid #343d51; color: #72809e; font: 12px Consolas,monospace; }
.playhead { position: absolute; top: -3px; bottom: -3px; width: 1px; background: #f7b15c; pointer-events: none; z-index: 3; }
.ruler .playhead:before { content: ''; position: absolute; width: 7px; height: 7px; top: -2px; left: -3px; border-radius: 2px; background: #f7b15c; }
.recording-editor .timeline-clip { position: absolute; top: 3px; bottom: 3px; min-width: 5px; min-height: 0; padding: 0 8px; overflow: hidden; border: 1px solid color-mix(in srgb,var(--clip-color),transparent 60%); background: color-mix(in srgb,var(--clip-color),transparent 83%); color: var(--clip-color); border-radius: 4px; font: 12px Consolas,'Microsoft YaHei',monospace; touch-action: none; user-select: none; }
.timeline-clip span { overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
.recording-editor .timeline-clip.chosen { outline: 1px solid #d7cfff; outline-offset: 1px; z-index: 2; }
.recording-editor .timeline-clip.manual { border-style: dashed; }
.recording-editor .timeline-clip.muted { opacity: .3; }
.recording-editor .clicks .marker { width: 8px; height: 8px; top: 8px; bottom: auto; padding: 0; border: 0; border-radius: 50%; background: var(--clip-color); transform: translateX(-50%); overflow: visible; }
.clicks .marker span { display: none; }
.keys { min-height: 31px; }
.recording-editor .keys .marker { top: 4px; bottom: 4px; max-width: 170px; min-width: 18px; padding: 0 6px; z-index: 1; }
.resize-handle { position: absolute; top: 0; bottom: 0; width: 6px; cursor: ew-resize; background: #ffffff10; }
.resize-handle.left { left: 0; }.resize-handle.right { right: 0; }
.footage { min-height: 47px; }
.filmstrip { display: flex; width: 100%; height: 42px; overflow: hidden; border-radius: 4px; background: #232a3c; pointer-events: none; }
.filmstrip img { flex: 1; min-width: 0; height: 100%; object-fit: cover; border-right: 2px solid #181818; }
.filmstrip span { color: #a0a0a0; padding: 11px; font-size: 12px; }
.editor-statusbar { position: fixed; z-index: 12; bottom: 0; left: 0; right: 0; height: var(--ed-status-height); display: flex; align-items: center; gap: 0; padding: 0 12px; background: #242424; border-top: 1px solid #3a3a3a; color: #989898; font-size: 12px; white-space: nowrap; }
.status-feedback { display: flex; align-items: center; gap: 7px; flex: 1; min-width: 70px; padding-right: 12px; color: #a5a5a5; }
.status-feedback>svg { color: #9d91ce; }.status-feedback.error { color: #ffb0bc; }.status-feedback.error>svg { color: #ff8097; }
.status-feedback>span { overflow: hidden; text-overflow: ellipsis; }
.status-feedback button { min-height: 20px; padding: 0 3px; }
.status-metrics { display: flex; align-items: center; gap: 0; }
.status-metrics>span, .status-save, .status-shortcuts { display: inline-flex; align-items: center; gap: 5px; padding: 0 11px; border-left: 1px solid #3a3a3a; }
.status-time { font-family: Consolas,monospace; color: #b9cbe1; }.status-camera { color: #9fc2eb; }
.status-save { color: #a5bdab; }.status-save.pending { color: #d7b980; }.save-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.status-shortcuts { padding-right: 0; color: #7888a6; cursor: help; }
.properties-toggle { display: none !important; }
.editor-empty { display: flex; flex: 1; align-items: center; justify-content: center; flex-direction: column; gap: 8px; padding: 30px; text-align: center; color: var(--ed-muted); }
.editor-empty h2 { color: #d8dff1; font-size: 21px; font-weight: 500; }.editor-empty p { line-height: 1.9; }.empty-symbol { color: #9d8ef9; }
.editor-modal-backdrop { position: absolute; inset: 0; z-index: 20; display: flex; align-items: center; justify-content: center; padding: 18px; background: #080a12c9; backdrop-filter: blur(4px); }
.editor-modal { width: 380px; max-width: 100%; max-height: 100%; overflow: auto; padding: 24px; background: #1d2230; border: 1px solid #45415f; border-radius: 12px; box-shadow: 0 20px 70px #0008; }
.editor-modal h2 { font-size: 18px; font-weight: 500; margin: 0 0 16px; }.editor-modal progress { width: 100%; accent-color: #f29a38; }.editor-modal .header-actions { justify-content: flex-end; }
.is-exporting .editor-workspace, .is-exporting .timeline { pointer-events: none; opacity: .55; }
.spin { animation: spin 1s linear infinite; }@keyframes spin { to { transform: rotate(360deg); } }
@media(max-width:1100px) {
  .editor-header { gap: 12px; padding: 9px 12px; }.editor-brand>span { display: none; }.project-title { padding-left: 12px; }
  .editor-workspace { grid-template-columns: var(--navigation-width,200px) var(--ed-divider) minmax(0,1fr) var(--ed-divider) var(--inspector-width,288px); }.preview-panel { padding: 0 10px; }
  .tool-group button { padding: 5px 7px; }.tool-group button span { display: none; }.preview-quality { font-size: 12px !important; }
  .status-source { display: none !important; }.status-metrics>span { padding: 0 8px; }
}
@media(max-width:800px) {
  .editor-brand strong { display: none; }.editor-header { gap: 10px; min-height: 55px; }.project-title { padding-left: 10px; }
  .header-actions { gap: 2px; }.header-actions button { padding: 5px 7px; }.preview-options>button>span { display: none; }
  .properties-toggle { display: inline-flex !important; }.editor-workspace { display: flex; }.preview-panel { width: 100%; }
  .inspector { display: none; position: absolute; right: 8px; top: 108px; bottom: calc(var(--ed-status-height) + 12px); width: min(var(--inspector-width,288px),85%); z-index: 10; border: 1px solid #484158; border-radius: 9px; box-shadow: -12px 8px 45px #0009; }
  .inspector-open .inspector { display: flex; }.inspector-heading { padding-top: 9px; }
  .status-preview, .status-shortcuts { display: none !important; }.status-time { font-size: 12px; }.status-save { padding-right: 0; }
  .overview { width: 126px; right: 10px; top: 10px; }.timeline-toolbar { padding-left: 10px; padding-right: 10px; gap: 7px; }
}
@media(max-width:550px) {
  .editor-header { flex-wrap: wrap; gap: 4px 10px; padding: 7px 10px; }.editor-brand { display: none; }.project-title { border: 0; padding: 0; min-width: 110px; }
  .project-title strong { max-width: 140px; }.project-title small { display: none; }.header-actions { margin-left: auto; gap: 1px; }.header-actions button { font-size: 12px; gap: 0; padding: 5px 8px; }.header-actions button.primary { font-size: 12px; gap: 4px; }
  .preview-tools { min-height: 46px; gap: 4px; }.tool-group button { padding: 5px 7px; }.preview-options { gap: 1px; }.preview-options>button { padding: 5px; font-size: 12px; gap: 0; }.preview-quality select { width: 66px !important; font-size: 12px !important; }
  .transport { gap: 3px; }.transport>button { font-size: 12px; padding: 4px; gap: 0; }.transport>button:is([aria-label="播放"],[aria-label="暂停"]) { min-width: 32px; }.transport output { font-size: 12px; padding: 0 3px; }
  .overview { width: 105px; }.overview small { display: none; }.timeline-toolbar>span { display: none; }.timeline-toolbar input { width: 75px; }
  .status-feedback { padding-right: 7px; min-width: 50px; }.status-metrics .status-time { display: none; }.status-camera { padding: 0 6px !important; }.status-save { font-size: 12px; padding-left: 7px; }
  .editor-statusbar { padding: 0 9px; }.inspector { top: 95px; }
}

.inspector-resizer{display:flex;align-items:center;justify-content:center;touch-action:none;cursor:ew-resize;color:#707070;background:#202020;z-index:3}
.inspector-resizer:hover,.inspector-resizer:focus-visible{background:#f29a382a;color:#ffd9a8;outline:0}
.inspector{border-left:0}.tool-group button span,.preview-options>button>span{display:none}
.tool-group button{width:32px;height:30px;padding:5px}.header-actions button:not(.primary){width:32px}
.inspector-body>.muted{display:none}.timeline-toolbar>button{font-size:12px;gap:0;padding:3px 6px}
.status-shortcuts{font-size:12px;gap:0}.transport>button:is([aria-label="播放"],[aria-label="暂停"]){min-width:32px}
.size-slider{display:flex;align-items:center;gap:6px;min-height:32px}
.size-slider input[type=range]{width:100%;min-width:20px;accent-color:#f29a38;cursor:ew-resize}
.size-slider output{min-width:34px;font:12px Consolas,monospace;text-align:right;color:#c0c0c0}
.transport .preview-quality{padding:0 6px;border-left:1px solid #414141;margin-left:4px;flex-shrink:0}
@media(max-width:800px){.inspector-resizer{display:none;position:absolute;right:calc(min(var(--inspector-width,288px),85%) + 8px);top:108px;bottom:44px;width:7px;z-index:11}.inspector-open .inspector-resizer{display:flex}}
@media(max-width:550px){.transport .preview-quality{padding:0 3px;margin-left:1px}.transport .preview-quality>svg{display:none}.transport .preview-quality select{width:58px!important}.transport output{font-size:12px}.inspector-resizer{top:95px}}

.recording-editor{-webkit-user-select:none;user-select:none}
.recording-editor input:not([type=range]),.recording-editor textarea,.recording-editor [contenteditable=true]{-webkit-user-select:text;user-select:text}
.navigation-panel{min-width:0;min-height:0;overflow:auto;background:var(--ed-panel);padding:0 12px}
.navigation-heading{height:50px;display:flex;align-items:center;gap:8px;color:#a8bfd9}
.navigation-heading strong{font-size:12px;font-weight:500;color:#d0d0d0}
.navigation-close{display:none!important;margin-left:auto}
.navigation-panel .overview{position:static;width:100%;margin:0;border:1px solid #424242;border-radius:6px;box-shadow:none;pointer-events:none}
.navigation-panel .overview>div{font-size:12px;padding:7px}.navigation-panel .overview output{font-size:12px}
.navigation-details{display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;padding:12px 0;color:#999999;font-size:12px}
.navigation-details output{font:12px Consolas,monospace;color:#b5b5b5}
.navigation-resizer{display:flex;align-items:center;justify-content:center;touch-action:none;cursor:ew-resize;color:#707070;background:#202020;z-index:3}
.navigation-resizer:hover,.navigation-resizer:focus-visible{background:#f29a382a;color:#ffd9a8;outline:0}
.editor-workspace.navigation-collapsed{grid-template-columns:minmax(0,1fr) var(--ed-divider) var(--inspector-width,288px)}
@container(max-width:270px){.inspector-tabs button{flex-direction:column;line-height:1.2;gap:5px}}
.inspector{container-type:inline-size}.transport{flex-wrap:wrap}.transport input[aria-label="播放位置"]{flex:1;min-width:40px;width:0}
@media(max-width:800px){
 .navigation-panel{display:none;position:absolute;left:8px;top:108px;bottom:44px;width:min(var(--navigation-width,200px),70%);z-index:10;border:1px solid #484158;border-radius:9px;box-shadow:12px 8px 45px #0009}
 .navigation-open .navigation-panel{display:block}.navigation-close{display:inline-flex!important}
 .navigation-resizer{display:none;position:absolute;left:calc(min(var(--navigation-width,200px),70%) + 8px);top:108px;bottom:44px;width:7px;z-index:11}
 .navigation-open .navigation-resizer{display:flex}
}
@media(max-width:550px){.navigation-panel,.navigation-resizer{top:95px}.transport output{font-size:12px}}

/* Dense, neutral workspace with one consistent panel heading rhythm. */
.editor-header{min-height:54px;padding-top:7px;padding-bottom:7px}
.navigation-heading,.inspector-heading{height:42px;min-height:42px;margin:0;padding:0 12px;border-bottom:1px solid var(--ed-border);box-sizing:border-box}
.navigation-panel{padding:0}.navigation-panel .overview{width:calc(100% - 20px);margin:12px 10px;border-radius:2px}
.navigation-details{padding:0 12px 12px}
.preview-panel{padding:0 10px}.preview-tools{min-height:42px;border-bottom:1px solid var(--ed-border);margin-bottom:8px}
.tool-group{border:0;background:transparent;border-radius:2px;padding:0}
.preview-stage{border-radius:2px;padding:10px}.transport{min-height:44px;gap:5px}
.recording-editor button{border-radius:3px}.recording-editor input[type=number],.recording-editor textarea{border-radius:3px}
.inspector-tabs{padding:0 8px;gap:0;min-height:38px}.inspector-tabs button{border-radius:0;border:0;border-bottom:2px solid transparent;min-height:38px;color:#a6a6a6;background:transparent}
.inspector-tabs button.active{color:#ffd9a8;background:transparent;border-color:#f29a38}
.inspector-body{padding:0 12px 16px}.inspector-body h3{margin-top:16px;padding-bottom:8px;border-bottom:1px solid #353535}
.timeline-toolbar{min-height:36px}.timeline-toolbar label{white-space:nowrap;flex-shrink:0}.timeline-toolbar label input{flex:0 0 100px}.timeline-clip,.filmstrip{border-radius:2px}.editor-statusbar{height:var(--ed-status-height)}
.track.keys{min-height:58px}.recording-editor .keys .marker{top:30px;bottom:4px;height:20px;border-radius:3px}
.recording-editor .keys .marker.modifier-key{max-width:none;top:4px;bottom:auto;background:#91b4d91c;border-color:#91b4d955;color:#b7d1ed}
.recording-editor select{border-radius:3px}

/* Camera controls share the left panel; drawing tools belong to the timeline. */
.camera-controls{padding:0 12px 16px;border-top:1px solid var(--ed-border)}
.navigation-heading{position:sticky;top:0;z-index:4;background:var(--ed-panel)}
.camera-controls h3{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:500;color:#d0d0d0;margin:12px 0}
.camera-value{display:flex;align-items:center;gap:7px}.camera-value input{flex:1;min-width:0}.camera-value>span{min-width:20px;color:#999;font:12px Consolas,monospace}
.recording-editor .safe-zone-label{flex-direction:row;align-items:center;justify-content:space-between;margin-bottom:4px}
.safe-zone-label output{font:12px Consolas,monospace;color:#b6d4f5}.camera-hint{font-size:12px;line-height:1.6;color:#929292;margin:4px 0 12px}
.timeline-toolstrip{flex-shrink:0;border-bottom:1px solid var(--ed-border);padding:0 12px;background:#252525}
.timeline-toolstrip .preview-tools{min-height:36px;margin:0;border:0}.timeline-toolstrip .tool-group{gap:3px}
.preview-panel{padding-top:10px}.timeline{min-height:185px}
@media(max-width:550px){.timeline-toolstrip{padding:0 8px}.timeline-toolstrip .preview-tools{min-height:34px}.timeline-toolbar{gap:5px}.timeline-toolbar>button{font-size:12px}.timeline-toolbar>button svg{width:14px}.timeline-toolbar label input{flex-basis:65px}}

/* Quiet gutters keep independent panels distinct without heavy divider chrome. */
.recording-editor{--ed-divider:18px}
.editor-workspace{padding:8px 10px 0}
.editor-header{border-bottom-color:transparent}
.navigation-panel,.preview-panel,.inspector{border:1px solid #303030;border-radius:4px}
.preview-panel{padding:10px 10px 0;background:#1e1e1e}
.preview-stage{border:0;border-radius:2px}
.navigation-heading,.inspector-heading{border-bottom-color:#303030}
.navigation-resizer,.inspector-resizer{background:transparent;color:#8a9bb0}
.navigation-resizer svg,.inspector-resizer svg,.timeline-resizer svg{opacity:0;transition:opacity .12s}
.navigation-resizer:hover,.inspector-resizer:hover,.navigation-resizer:focus-visible,.inspector-resizer:focus-visible{background:#f7b15c12;border-radius:4px}
.navigation-resizer:hover svg,.inspector-resizer:hover svg,.navigation-resizer:focus-visible svg,.inspector-resizer:focus-visible svg,.timeline-resizer:hover svg{opacity:1}
.timeline-resizer{height:18px;min-height:18px;background:transparent;align-self:stretch;margin:0 10px}
.timeline-resizer:hover{background:#f7b15c12;border-radius:4px}
.timeline{margin:0 10px 8px;border:1px solid #303030;border-radius:4px}
.timeline-toolstrip{border-bottom-color:#303030;background:#232323}
.transport{padding-top:8px;padding-bottom:8px}
@media(max-width:800px){.editor-workspace{padding:6px 8px 0}.timeline{margin-left:8px;margin-right:8px}.navigation-resizer,.inspector-resizer{background:#181818}}
@media(max-width:550px){.recording-editor{--ed-divider:18px}.editor-workspace{padding:5px 6px 0}.preview-panel{padding:8px 6px 0}.timeline{margin:0 6px 6px}.timeline-resizer{height:18px;min-height:18px;margin:0 6px}}

/* Timeline geometry represents recorded time, independent of label length. */
.recording-editor .timeline .timeline-clip,.timeline .track-content,.timeline .filmstrip{border-radius:0}
.recording-editor .timeline .clicks .marker{border-radius:50%}
.recording-editor .timeline .keys .marker{min-width:1px;max-width:none;padding:0;border-radius:0;justify-content:flex-start}
.keys .timeline-clip span{display:block;min-width:0;padding:0 4px;white-space:nowrap;text-align:left}

/* Fixed overview, compact scrolling controls, and quiet monochrome actions. */
.navigation-panel{display:flex;flex-direction:column;overflow:hidden}
.navigation-preview{flex-shrink:0;min-width:0}
.navigation-heading{position:static;border:0;min-height:36px;height:36px}
.navigation-panel .overview{margin:0 10px 8px;border:0;background:transparent}
.navigation-panel .overview>div{padding:2px 0 6px;color:#a6a6a6}
.navigation-panel .overview canvas{max-height:150px;object-fit:contain;background:#141414}
.navigation-details{padding:0 12px 10px;color:#858585}
.camera-controls{flex:1;min-height:0;overflow-y:auto;padding:0 12px 12px;border-top:1px solid #303030;overscroll-behavior:contain}
.camera-controls h3{margin:10px 0;color:#aaa}.camera-controls label{margin:8px 0;gap:4px}
.camera-controls .camera-hint{font-size:12px;line-height:1.4;margin:3px 0 8px;color:#858585}
.preview-toolstrip{flex-shrink:0;padding-top:4px}
.preview-toolstrip .preview-tools{min-height:32px;margin:0;border:0}
.preview-toolstrip .tool-group{gap:2px}
.divider-line.vertical{transform:rotate(90deg)}
.navigation-resizer:hover,.inspector-resizer:hover,.timeline-resizer:hover,.navigation-resizer:focus-visible,.inspector-resizer:focus-visible{background:transparent}
.recording-editor .header-actions>button,.recording-editor .tool-group>button,.recording-editor .preview-options>button,.recording-editor .transport>button,.recording-editor .inspector-body>button,.recording-editor .editor-modal button{border:0;box-shadow:none}
.recording-editor button.primary{border:0;background:#343434;color:#eee;box-shadow:none}
.recording-editor button.primary:hover{background:#414141}
.recording-editor .tool-group button.active,.recording-editor .transport>button:is([aria-label="播放"],[aria-label="暂停"]),.recording-editor .preview-options button.active{background:#333;color:#c8d9ee;border:0}
.transport .preview-quality{border-left:0;padding-left:0;margin-left:2px}
@media(max-width:800px){.navigation-panel{display:none}.navigation-open .navigation-panel{display:flex}}

.recording-editor .camera-slider{display:flex;flex-direction:row;justify-content:space-between;align-items:center;margin:10px 0 0;gap:8px}
.camera-slider output{font:12px Consolas,monospace;color:#b6d4f5;white-space:nowrap}
.camera-controls input[type=range]{display:block;cursor:ew-resize}

/* Direct crop controls are an editor overlay; exports always render the project. */
.camera-crop-overlay{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.camera-crop-region{position:absolute;border:1px solid #ffc37a;box-shadow:0 0 0 9999px #0005;cursor:move;touch-action:none;pointer-events:auto}
.camera-crop-region:focus-visible{outline:2px solid #d3e7ff;outline-offset:-3px}
.camera-crop-region>output{position:absolute;right:7px;bottom:5px;color:#e2efff;font:12px Consolas,monospace;background:#111b;padding:2px 4px;pointer-events:none}
.recording-editor .crop-handle{position:absolute;width:10px;height:10px;min-height:0;padding:0;border:1px solid #172233;border-radius:0;background:#b4d6ff;z-index:2}
.crop-handle.nw{left:-1px;top:-1px;cursor:nwse-resize}.crop-handle.ne{right:-1px;top:-1px;cursor:nesw-resize}
.crop-handle.sw{left:-1px;bottom:-1px;cursor:nesw-resize}.crop-handle.se{right:-1px;bottom:-1px;cursor:nwse-resize}
.recording-editor .crop-done{position:absolute;right:6px;top:6px;pointer-events:auto;min-height:26px;padding:3px 6px;border:0;background:#252525e8;color:#d8eaff}
.navigation-preview{display:flex;flex-direction:column;min-height:0;overflow:hidden}
.navigation-preview .navigation-heading,.navigation-preview .navigation-details{flex-shrink:0}
.navigation-panel .navigation-preview .overview{display:flex;flex-direction:column;flex:1;min-height:0;margin-bottom:5px}
.navigation-preview .overview>div{flex-shrink:0}
.navigation-panel .navigation-preview .overview canvas{flex:1;min-height:0;max-height:none;height:0;width:100%;object-fit:contain}
.navigation-height-resizer{display:flex;align-items:center;justify-content:center;flex:0 0 8px;cursor:ns-resize;touch-action:none;background:transparent}
.navigation-height-resizer svg{opacity:0;color:#8a9bb0}.navigation-height-resizer:hover svg,.navigation-height-resizer:focus-visible svg{opacity:1}
.navigation-height-resizer:focus-visible{outline:0}
.transport .preview-toolstrip{flex:0 0 auto;padding:0 5px 0 0;margin-right:2px;border-right:1px solid #333}
.transport .preview-tools{min-height:28px;gap:0}.transport .preview-options{gap:0}
.transport .tool-group button,.transport .preview-options>button{width:26px;min-height:28px;height:28px;padding:4px}
.transport input[aria-label="播放位置"]{order:-1;flex:0 0 100%;width:100%;min-width:0}
.transport{gap:4px;justify-content:flex-start}
.transport output{padding:0 2px}.transport>button{padding:3px 4px}
.timeline-toolbar label>output{font:12px Consolas,monospace;min-width:32px;color:#a6bdd8;text-align:right}

.track-label{gap:3px;padding:0 5px}.track-label>span{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.track-disabled .timeline-clip{opacity:.3}
.audio .track-content{color:#67bba6}.audio-source-clip{height:24px;display:flex;align-items:center;gap:6px;padding:0 6px;margin:3px 0;border:1px solid #31594e;background:#1a332c;color:#8acdbb;overflow:hidden;white-space:nowrap;font-size:12px}
.audio-source-clip span{overflow:hidden;text-overflow:ellipsis}
.empty-audio .track-content{border-color:transparent;display:flex;align-items:center;font-size:12px;color:#777;padding:0 6px}

/* The navigator footer has two compact, independent information columns. */
.navigation-preview .navigation-details{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;padding:6px 10px 8px;flex-shrink:0}
.navigation-details>div{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0}
.navigation-details .navigation-source{border-left:1px solid #333;padding-left:8px}
.navigation-details output{margin:0;font:12px Consolas,monospace;white-space:nowrap;color:#bbcee6}
.navigation-source output{font-family:'Segoe UI',sans-serif;letter-spacing:-.2px}
/* Playback remains centered between tools and preview options. */
.preview-panel{container-type:inline-size}
.transport{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);column-gap:8px;row-gap:4px;align-items:center}
.transport input[aria-label="播放位置"]{grid-column:1/-1;grid-row:1;order:initial;width:100%}
.transport .preview-toolstrip{grid-column:1;grid-row:2;justify-self:start;border:0;padding:0;margin:0;min-width:0}
.transport-center{grid-column:2;grid-row:2;display:flex;align-items:center;justify-content:center;gap:4px}
.transport-right{grid-column:3;grid-row:2;display:flex;align-items:center;justify-content:flex-end;gap:4px;min-width:0}
.transport .transport-center>button,.transport .transport-right>button{border:0;padding:4px;min-height:28px;width:28px;box-shadow:none}
.transport-center>button:is([aria-label="播放"],[aria-label="暂停"]){background:#333;color:#c8d9ee}
.transport-center output{margin:0;padding:0;white-space:nowrap}
.transport .preview-quality{margin:0;padding:0}
@container(max-width:620px){.transport-center{max-width:144px;flex-wrap:wrap;gap:2px}.transport-center output{flex:0 0 100%;text-align:center}.transport .tool-group button,.transport .preview-options>button{width:22px;padding:3px}.transport-right{gap:2px}.transport .transport-right>button{width:22px}}
@container(max-width:440px){.transport{column-gap:4px}.transport .tool-group button,.transport .preview-options>button{width:18px;padding:2px}.transport .tool-group{gap:0}.transport .transport-right>button{width:18px;padding:2px}.transport-right .preview-quality select{width:58px!important}}
@container(max-width:340px){.transport-center{grid-row:3;grid-column:1/-1;justify-self:center;max-width:none;flex-wrap:nowrap}.transport-center output{flex:initial}.transport .preview-toolstrip{grid-column:1/3}}
/* Track rows have their own resize edges, independent of timeline panel height. */
.track:not(.ruler){position:relative;min-height:30px}
.track-height-resizer{position:absolute;left:0;right:0;bottom:-2px;height:5px;z-index:6;cursor:ns-resize;touch-action:none}
.track-height-resizer:hover,.track-height-resizer:focus-visible{background:#f7b15c66;outline:0}
.track-column-resizer{position:absolute;top:36px;bottom:0;width:6px;z-index:8;cursor:ew-resize;touch-action:none;display:flex;align-items:center;justify-content:center}
.track-column-resizer svg{opacity:0;transform:rotate(90deg);color:#a3bfdc}
.track-column-resizer:hover svg,.track-column-resizer:focus-visible svg{opacity:1}
.track-column-resizer:focus-visible{outline:0;background:#f7b15c12}
.footage .track-content{display:flex;align-items:stretch}.footage .filmstrip{height:auto;min-height:42px;flex:1}.filmstrip img{height:100%;align-self:stretch}
.audio .track-content{display:flex;align-items:stretch}.audio-source-clip{height:auto;min-height:24px;flex:1}

.recording-editor .clicks .marker{top:50%;transform:translate(-50%,-50%)}
.empty-audio .track-content{align-items:center}

.inspector-tabs button{min-width:0}
@container(max-width:330px){.inspector-tabs button{flex-direction:row;gap:0}.inspector-tabs button>span{display:none}}
.shortcut-style-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin-top:0}
.recording-editor .shortcut-style-card{display:flex;flex-direction:column;align-items:stretch;gap:0;padding:6px;min-width:0;border:0;background:#292929;color:#b4b4b4;border-radius:3px}
.recording-editor .shortcut-style-card.active{background:#2d3b4b;color:#c8e1ff;border:0}
.recording-editor .shortcut-style-card:hover{background:#353a42}
.shortcut-style-card canvas{display:block;width:100%;height:88px;object-fit:contain;pointer-events:none}
.recording-editor .shortcut-style-card>span{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:24px;font-size:12px;padding:4px 8px;white-space:normal;line-height:18px;color:inherit}
@container(max-width:250px){.shortcut-style-grid{grid-template-columns:1fr}}

.inspector-section{display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden}
.animation-settings-heading{display:flex;align-items:center;justify-content:space-between;gap:8px}
.animation-settings-heading h3{flex:1}.animation-settings-heading button{padding:3px;min-height:26px}
.animation-targets{display:flex;gap:4px;padding:3px;background:#191919;border-radius:3px;margin:6px 0 12px}
.animation-targets button{flex:1;min-width:0;border:0}
.animation-settings .camera-slider{display:flex;flex-direction:row;justify-content:space-between;gap:8px;margin:12px 0 0}
.animation-parameters{min-width:0}.animation-settings input[type=range]{display:block;cursor:ew-resize}
.animation-generation-rules{border-top:1px solid #343434;margin-top:14px;padding-top:10px;font-size:12px;color:#aaa}
.animation-generation-rules summary{cursor:pointer}.draft-note{color:#8d8d8d;font-size:12px;line-height:1.6}
.animation-apply-footer{flex-shrink:0;border-top:1px solid #333;background:#242424;padding:10px 12px;display:flex;flex-direction:column;gap:8px;font-size:12px}
.animation-apply-footer>output{color:#b2cbe9}.animation-apply-footer>div{display:flex;gap:6px}
.animation-apply-footer button{flex:1;min-width:0;border:0;background:#353535;padding:6px 4px;font-size:12px}
.animation-apply-footer>span{font-size:12px;line-height:1.5;color:#919191}
.selection-summary{display:flex;align-items:center;gap:3px;font-size:12px;color:#acc9e9}
.recording-editor .selection-summary button{padding:0;min-height:20px;border:0}
.timeline-scroll{position:relative}.timeline-marquee{position:absolute;pointer-events:none;z-index:10;background:#f7b15c20;border:1px solid #ffc37a}

/* Quiet single-line lanes. The image strip never contributes intrinsic row height. */
.timeline .track:not(.ruler){border-bottom:1px solid #343434;box-sizing:border-box}
.timeline .track .track-content{margin:0 10px 0 0;border:0;border-radius:0;background:transparent;min-height:0;overflow:visible}
.timeline .track-height-resizer{background:transparent;border:0;height:5px;bottom:-3px}
.timeline .track-height-resizer::after{content:'';position:absolute;inset:2px 0 auto;height:1px;background:transparent}
.timeline .track-height-resizer:hover::after,.timeline .track-height-resizer:focus-visible::after{background:#628ab6}
.timeline .footage .track-content{display:block;position:relative;min-height:0;overflow:hidden}
.timeline .footage .filmstrip{position:absolute;inset:4px 0;width:100%;height:auto;min-height:0;display:flex;overflow:hidden;background:#181818}
.timeline .filmstrip img{flex:1 1 0%;min-width:0;height:100%;object-fit:cover;align-self:stretch;border-right:1px solid #181818}
.timeline .track.ruler{height:38px;min-height:38px}
.timeline .ruler .track-content{overflow:hidden}
.timeline .tick{top:6px;height:calc(100% - 6px);border:0;font-size:12px;color:#97979e;padding-left:4px;white-space:nowrap}
.timeline .tick::after{content:'';position:absolute;bottom:0;left:0;height:9px;width:1px;background:#5b5b60}
.timeline .minor-tick{position:absolute;bottom:0;height:5px;width:1px;background:#414146;pointer-events:none}
.timeline .playhead{top:0;bottom:-1px;width:1px;background:#f29a38;z-index:7}
.timeline .ruler .playhead{top:24px}
.timeline .ruler .playhead::before{content:'';position:absolute;width:12px;height:14px;top:-4px;left:-5.5px;background:#f29a38;border:0;border-radius:0;clip-path:polygon(0 0,100% 0,100% 62%,50% 100%,0 62%)}
.recording-editor .transport>input[type=range][min][max]::-webkit-slider-thumb{width:12px;height:14px;margin-top:-6px;border:0;border-radius:0;box-shadow:none;background:#f29a38;clip-path:polygon(0 0,100% 0,100% 62%,50% 100%,0 62%)}
.recording-editor .transport>input[type=range][min][max]::-moz-range-thumb{width:12px;height:14px;border:0;border-radius:0;box-shadow:none;background:#f29a38;clip-path:polygon(0 0,100% 0,100% 62%,50% 100%,0 62%)}
.recording-editor .transport>input[type=range][min][max]::-webkit-slider-runnable-track{height:2px}
/* Inspector parameters share a filled control surface and quiet inline options. */
.inspector-body .parameter-bar{margin:0 0 8px;flex-shrink:0}
.inspector-body .field-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;align-items:center;margin-bottom:0}
.inspector-body .field-pair>.parameter-bar{width:100%}
.inspector-body .field-pair>label{width:100%;margin:0 0 8px;min-width:0}
.inspector-body label:not(.check){font-size:12px;color:#a5a5ae}
.inspector-body label:has(>select){display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
.inspector-body label>select{width:auto;min-width:0;max-width:75%;flex:1;border:0!important;border-radius:7px;background-color:#19191c!important}
.recording-editor .inspector-body label.check{display:flex;align-items:center;justify-content:space-between;flex-direction:row-reverse;margin:0 0 10px;gap:8px;font-size:12px;color:#b6b6be}
.inspector-body input[type=checkbox]{appearance:none;-webkit-appearance:none;width:28px!important;height:16px!important;min-height:16px;padding:0!important;flex-shrink:0;border:0!important;border-radius:20px!important;background:#444!important;position:relative;cursor:pointer}
.inspector-body input[type=checkbox]::after{content:'';position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:#b7b7bd;transition:transform .12s}
.inspector-body input[type=checkbox]:checked{background:#d9d9df!important}
.inspector-body input[type=checkbox]:checked::after{transform:translateX(12px);background:#202023}
.inspector-body input[type=checkbox]:focus-visible{outline:1px solid #f7b15c;outline-offset:3px}
.cursor-style-preview{flex-shrink:0;margin:10px 12px 0;overflow:hidden;border-radius:7px;background:#151518}
.cursor-style-preview canvas{display:block;width:100%;height:96px;cursor:pointer}
.cursor-style-preview>div{display:flex;align-items:center;gap:4px;padding:2px 8px 5px;color:#8e8e98;font-size:12px}
.cursor-style-preview>div>span{margin-right:auto}
.cursor-style-preview button{min-height:24px;padding:2px 8px;font-size:12px}
.cursor-properties{padding-top:12px}
.cursor-properties .click-effect-settings{border-top:1px solid #343437;padding-top:12px;margin-top:4px}
.effect-heading{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px}
.effect-heading h3{margin:0!important;padding:0!important;border:0!important;font-size:12px;color:#d6d6de}
.effect-heading .check{gap:0;margin:0}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;font-size:12px}
.footage-hover-preview{position:fixed;z-index:10000;background:#17171b;border:1px solid #46464d;box-shadow:0 8px 28px #0009;border-radius:5px;overflow:hidden;pointer-events:none;color:#ccc;font:12px 'Segoe UI','Microsoft YaHei',sans-serif}
.footage-hover-preview canvas{display:block;width:100%;height:auto;background:#111}
.footage-hover-preview output{display:block;text-align:center;padding:6px;font-variant-numeric:tabular-nums}
.footage-hover-preview .hover-loading{position:absolute;top:40%;left:0;right:0;text-align:center;color:#999}

.inspector-body label:has(>input[type=color]){display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:8px;background:#19191c;border-radius:7px;height:36px;padding:0 10px}
.inspector-body label>input[type=color]{width:28px;height:20px;border:0;border-radius:4px;background:transparent;padding:0;flex-shrink:0}
.inspector-body label>input[type=color]::-webkit-color-swatch-wrapper{padding:0}
.inspector-body label>input[type=color]::-webkit-color-swatch{border:0;border-radius:4px}
.timeline-toolbar .preview-toolstrip{padding:0;flex-shrink:0}
.timeline-toolbar .preview-tools{padding:0;min-height:32px;gap:4px}
.timeline-toolbar .tool-group{border:0;background:transparent;padding:0;gap:3px}
.timeline-toolbar .tool-group button{width:30px;min-height:30px;padding:5px;border-radius:6px}
.timeline-toolbar .tool-group button>span{display:none}
.inspector-tabs .inspector-dismiss{flex:0 0 28px;order:10}
.timeline .track-label{justify-content:center;text-align:center}
.recording-editor .timeline .track-toggle{display:grid;grid-template-columns:18px minmax(0,1fr) 18px;gap:0;width:auto;height:100%;min-height:0;padding:0 8px;border:0;border-right:1px solid #343b50;border-radius:0;background:#202020;color:var(--track-color);opacity:1;text-align:center}
.timeline .track-toggle>span{grid-column:2;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.recording-editor .timeline .track-toggle[aria-pressed=false]{color:#757575}
.recording-editor .timeline .track-toggle:hover{background:#282828}
.recording-editor .timeline .track-toggle:focus-visible{outline:1px solid #739dce;outline-offset:-2px}
.timeline-toolbar{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center}
.timeline-toolbar .preview-toolstrip{grid-column:2;grid-row:1;justify-self:center}
.timeline-toolbar>.selection-summary{grid-column:1;grid-row:1;justify-self:start;max-width:100%;overflow:hidden;white-space:nowrap}
.timeline-toolbar>label{grid-column:3;grid-row:1;justify-self:end;margin:0}
.timeline-toolbar .preview-tools{position:relative;gap:0}
.timeline-toolbar .preview-options{position:absolute;left:100%;margin-left:4px}
.timeline-toolbar>.timeline-timecode{grid-column:1;grid-row:1;justify-self:start;font:12px Consolas,monospace;white-space:nowrap;color:#ffd9a8;min-width:0}
.timeline-timecode .transport-total{color:#8e9bb6}
.timeline-toolbar>.selection-summary{margin-left:154px;border:0;padding:0}
@media(max-width:760px){.timeline-toolbar>.selection-summary{display:none}}
/* Shared parameter rhythm: 36px controls, 8px between rows. */
.recording-editor .inspector-body{display:grid;grid-auto-rows:max-content;align-content:start;gap:8px;padding:12px}
.recording-editor .inspector-body label,.recording-editor .inspector-body label.check,
.recording-editor .inspector-body .parameter-bar,.recording-editor .inspector-body .field-pair,
.recording-editor .inspector-body .animation-targets,.recording-editor .inspector-body .effect-heading,
.recording-editor .inspector-body>button,.recording-editor .inspector-body p{margin:0}
.recording-editor .inspector-body label{min-height:36px;box-sizing:border-box}
.recording-editor .inspector-body label>select{height:36px;min-height:36px}
.recording-editor .inspector-body .field-pair{align-items:start;gap:8px}
.recording-editor .inspector-body .animation-parameters,.recording-editor .inspector-body .click-effect-settings{display:grid;grid-auto-rows:max-content;gap:8px;min-width:0}
.recording-editor .inspector-body .click-effect-settings{margin:0;padding-top:12px}
.recording-editor .inspector-body h3{margin:0;min-height:28px;padding:0 0 8px;display:flex;align-items:center;gap:8px}
.recording-editor .inspector-body .effect-heading h3{min-height:36px;padding:0}
.recording-editor .inspector-body .animation-targets{height:36px;padding:3px;box-sizing:border-box}
.recording-editor .inspector-body .animation-targets button{min-height:30px}
.recording-editor .inspector-body .animation-generation-rules{margin:0;padding:0;border-top:0}
.recording-editor .inspector-body .animation-generation-rules summary{min-height:36px;line-height:36px}
.recording-editor .inspector-body .animation-generation-rules[open]>:not(summary){margin-top:8px}
.recording-editor .inspector-body .draft-note{line-height:18px}
.timeline-right-controls{grid-column:3;grid-row:1;justify-self:end;display:flex;align-items:center;gap:12px;min-width:0}
.timeline-history{display:flex;align-items:center;gap:2px;padding-right:12px;border-right:1px solid #383838}
.recording-editor .timeline-history button{width:28px;min-height:28px;padding:4px;border:0}
.timeline-right-controls>label{margin:0}
@media(max-width:650px){.timeline-right-controls{gap:6px}.timeline-history{padding-right:6px}.timeline-toolbar .timeline-right-controls label input{flex-basis:55px;width:55px}}
/* Every control owns the same row box, including switches and plain labels. */
.recording-editor .inspector-body label{padding-left:11px;padding-right:10px;border-radius:7px}
.recording-editor .inspector-body label:has(>input[type=color]){padding-left:11px;padding-right:10px}
.recording-editor .inspector-body .parameter-label{min-width:0;line-height:18px}
.recording-editor .inspector-body .effect-heading{padding:0 10px 0 11px;min-height:36px}
.recording-editor .inspector-body .effect-heading label{padding:0}
.recording-editor .inspector-body .parameter-group{display:grid;gap:8px;grid-auto-rows:max-content;min-width:0}
.recording-editor .inspector-body .parameter-group+.parameter-group,
.recording-editor .inspector-body .click-effect-settings,
.recording-editor .inspector-body .cursor-position{border-top:1px solid #343434;padding-top:12px;margin-top:4px}
.recording-editor .inspector-body .animation-parameters{border-top:1px solid #343434;padding-top:12px;margin-top:4px}
.recording-editor .inspector-body .animation-generation-rules{border-top:1px solid #343434;margin-top:4px;padding-top:4px}
.recording-editor .inspector-body .animation-generation-rules summary{padding:0 10px 0 11px}
.recording-editor .inspector-body .draft-note{padding:0 10px 0 11px}
.recording-editor .inspector-body>h3,.recording-editor .animation-settings-heading>h3{padding-left:11px;padding-right:10px}
.cursor-style-preview>div{padding-left:11px;padding-right:10px}
.recording-editor .inspector-body,
.recording-editor .inspector-body .parameter-group,
.recording-editor .inspector-body .animation-parameters,
.recording-editor .inspector-body .click-effect-settings{gap:12px}
.recording-editor .inspector-body{padding-top:16px;padding-bottom:16px}
.recording-editor .inspector-body .animation-parameters,
.recording-editor .inspector-body .click-effect-settings,
.recording-editor .inspector-body .cursor-position{padding-top:16px;margin-top:4px}
.recording-editor .inspector-body .animation-generation-rules[open]>:not(summary){margin-top:12px}
.timeline-toolbar{height:44px;min-height:44px;padding-top:6px;padding-bottom:6px}
.editor-statusbar>.selection-summary{display:flex;align-items:center;gap:6px;flex-shrink:0;margin:0;padding:0 10px;border-left:1px solid #383838;color:#aab9ce;font-size:12px;white-space:nowrap}
.editor-statusbar>.selection-summary button{width:20px;height:20px;min-height:20px;padding:2px}
/* Match dropdown edges to the full-width parameter bars. */
.recording-editor .inspector-body label:has(>select){display:grid;grid-template-columns:72px minmax(0,1fr);gap:8px;padding-right:0}
.recording-editor .inspector-body label>select{width:100%;max-width:none;box-sizing:border-box}
.track.clicks .timeline-clip,.track.motions .timeline-clip{cursor:pointer}
.navigation-panel .selection-properties{flex:1;min-height:0;overflow-y:auto;border-top:1px solid #343434;padding:12px;overscroll-behavior:contain}
.navigation-panel .selection-properties .field-pair{grid-template-columns:minmax(0,1fr)}
.navigation-panel .selection-properties h3{display:flex;flex-wrap:wrap;gap:6px}
.navigation-panel .selection-properties p{overflow-wrap:anywhere;line-height:1.5}
.recording-editor .timeline .track.footage>.track-label,.recording-editor .timeline .track.audio>.track-label{display:grid;grid-template-columns:18px minmax(0,1fr);gap:0;padding:0 12px 0 8px;text-align:right}
.timeline .track.footage>.track-label>span,.timeline .track.audio>.track-label>span{grid-column:2}
.recording-editor .timeline .clicks .marker[data-button=left]{width:6px;height:12px;border-radius:6px 0 0 6px}
.recording-editor .timeline .clicks .marker[data-button=right]{width:6px;height:12px;border-radius:0 6px 6px 0}
.recording-editor .timeline .track>.track-label,.recording-editor .timeline .track.footage>.track-label,.recording-editor .timeline .track.audio>.track-label{padding-left:8px;padding-right:12px;text-align:right}
.recording-editor .timeline .track>.track-label:has(>svg){grid-template-columns:18px minmax(0,1fr)}
.recording-editor .timeline .track>.track-label>span{text-align:right}
.recording-editor .timeline .ruler>.track-label{justify-content:flex-end}
.timeline .track.footage>.track-label>svg{color:#60a5fa}
.timeline .track.audio>.track-label>svg{color:#4ade80}
.selection-details{margin:0;display:grid;gap:10px;padding:0 11px}
.selection-details>div{display:grid;grid-template-columns:auto minmax(0,1fr);gap:12px;align-items:baseline}
.selection-details dt{color:#969ca6}.selection-details dd{margin:0;text-align:right;color:#c5d0df;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.click-effect-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:3px;background:#191919;border-radius:6px}
.recording-editor .click-effect-tabs button{border:0;border-radius:4px;min-height:30px;background:transparent}
.recording-editor .click-effect-tabs button.active{background:#29343f;color:#c5ddfa}
.recording-editor .cursor-properties .click-effect-tabs+.click-effect-settings{border-top:0;padding-top:0;margin-top:0}
.recording-editor .inspector-tabs>button:focus-visible,.recording-editor .click-effect-tabs>button:focus-visible{outline:none;box-shadow:none}
.timeline-ruler-viewport{flex:0 0 38px;min-height:38px;overflow:hidden;background:#202020}
.recording-editor .navigation-panel .selection-properties{padding:12px 10px}
.recording-editor .navigation-panel .selection-properties>h3,.navigation-panel .selection-details{padding-left:0;padding-right:0}
.timeline .footage .filmstrip img{position:absolute;top:0;flex:none;object-fit:contain;object-position:left center;border:0}
.recording-editor .timeline .clicks .marker[data-gesture=wheel-up],.recording-editor .timeline .clicks .marker[data-gesture=wheel-down]{width:9px;height:15px;border-radius:50%;background:linear-gradient(to bottom,#5ed9ba 0%,#5ed9ba20 100%)}
.recording-editor .timeline .clicks .marker[data-gesture=wheel-down]{background:linear-gradient(to top,#5ed9ba 0%,#5ed9ba20 100%)}
.recording-editor .timeline .clicks .marker[data-gesture=double]{box-shadow:3px 0 0 -1px var(--clip-color)}
.recording-editor .timeline .clicks .marker[data-gesture=hold]{height:18px}
.recording-editor .timeline .track:not(.ruler){min-height:30px}
.recording-editor .timeline .track:not(.ruler)>.track-content{overflow:hidden}
</style>
