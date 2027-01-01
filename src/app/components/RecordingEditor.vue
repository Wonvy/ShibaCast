<template>
  <section class="recording-editor" :class="{ 'is-exporting': exporting, 'inspector-open': inspectorExpanded, 'navigation-open': navigationExpanded }">
    <header
      class="editor-header"
      data-tauri-drag-region
      @mousedown="startWindowDrag"
      @dblclick="handleTitlebarDblClick($event, true)"
    >
      <div class="editor-brand">
        <ShibaLogo :size="20" />
        <strong class="header-project-name">{{ project?.name || t('editor.recordingEditor') }}</strong>
        <span v-if="dirty" class="unsaved-dot" :title="t('editor.unsavedChanges')" />
        <span v-if="project" class="header-meta-pill">{{ canvasDims.width }}×{{ canvasDims.height }} · {{ Math.round(project.source.fps) }} fps</span>
      </div>
      <div class="header-actions">
        <button v-if="project" type="button" class="header-pill" :title="t('editor.toggleNavigator')" :aria-label="t('editor.toggleNavigator')" :class="{ active: showOverview }" @click="toggleNavigation"><PanelLeft :size="15" /><span>{{ t('editor.assetsPanel') }}</span></button>
        <div v-if="project" class="header-history" role="group" :aria-label="t('editor.undoAndRedo')">
          <button type="button" :title="t('editor.undoCtrlZ')" :aria-label="t('editor.undo')" :disabled="!undoStack.length || exporting" @click="undo"><Undo2 :size="15" /></button>
          <button type="button" :title="t('editor.redoCtrlShiftZ')" :aria-label="t('editor.redo')" :disabled="!redoStack.length || exporting" @click="redo"><Redo2 :size="15" /></button>
        </div>
        <button ref="fileMenuBtn" type="button" class="header-pill" :class="{ active: fileMenuOpen }" :aria-expanded="fileMenuOpen" aria-haspopup="menu" :disabled="busy || exporting" @click="toggleFileMenu">
          <FolderOpen :size="14" /><span>{{ t('editor.fileMenu') }}</span><ChevronDown :size="13" />
        </button>
        <button type="button" :title="t('editor.exportMp4')" :aria-label="t('editor.exportMp4')" class="primary export-cta" :disabled="!project || busy || exporting" @click="exportDialog = true"><FileOutput :size="14" /><span>{{ t('editor.export') }}</span></button>
        <WindowControls show-maximize />
      </div>
    </header>

    <div v-if="!project" class="editor-empty">
      <MousePointer2 class="empty-symbol" :size="52" />
      <h2>{{ t('editor.startFromYourClicksAnd') }}</h2>
      <p>{{ t('editor.openANewRecordingTo') }}<br>{{ t('editor.seeEveryClickAndShortcut') }}</p>
      <button type="button" class="primary" :disabled="busy" @click="openVideo">{{ busy ? t('editor.loading') : t('editor.chooseRecording') }}</button>
    </div>

    <template v-else>
      <div ref="workspace" class="editor-workspace" :class="{ 'navigation-collapsed': !showOverview }" :style="{ '--inspector-width': `${inspectorWidth}px`, '--navigation-width': `${navigationWidth}px` }">
        <aside v-show="showOverview" class="navigation-panel" :aria-label="t('editor.navigatorPanel')">
          <div class="left-tabs" role="tablist" :aria-label="t('media.tabs')">
            <button v-for="item in leftTabs" :key="item.id" type="button" role="tab" :aria-selected="leftTab === item.id" :class="{ active: leftTab === item.id }" @click="leftTab = item.id">{{ t(item.label) }}</button>
          </div>
          <MediaPanel v-if="leftTab !== 'navigator' && leftTab !== 'music' && leftTab !== 'subtitle'" :tab="leftTab" :assets="project.assets ?? []" :source-name="project.name" :disabled="exporting" @add="addPreset" @add-asset="addAsset" @remove-asset="removeAsset" @import="importImages" />
          <div v-else-if="leftTab === 'subtitle'" class="music-scroll"><SubtitlePanel :cues="subtitles.cues.value" :current="subtitles.currentCue.value" :disabled="exporting" :locked="!!subtitles.track.value?.locked" :edited="timelineEdited" @import="subtitles.importSubtitles" @add="subtitles.addCue" @export="subtitles.exportSubtitles" @clear="clearSubtitles" @remember="remember" @look="subtitles.setLook" @shift="subtitles.shiftAll" @go="goToCue" @text="subtitles.setText" @time="subtitles.setTime" @split="subtitles.splitCue" @merge="subtitles.mergeNext" @remove="subtitles.removeCue" /></div>
          <div v-else-if="leftTab === 'music'" class="music-scroll"><SoundPanel :sounds="sounds" :selected="selectedSound" :disabled="exporting" :total="duration" @import="addSounds" @select="selectSound($event, true)" @remember="remember" @update="updateSound" @split="splitSound" @remove="removeSound" /><MusicPanel :music="project.music" :disabled="exporting" :playing="playing" :adding="addingMusic" @remember="remember" @music="updateMusic" @remove-music="removeMusic" @import-music="importMusic" @use-track="useLibraryTrack" @preview="video?.pause()" @failed="name => notify(t('media.trackFailed', { name }), true)" /></div>
          <div v-show="leftTab === 'navigator'" class="navigation-preview" :style="{ height: `${navigationOverviewHeight}px` }">
            <div class="overview" :aria-label="t('editor.fullFrameNavigator')" :title="t('editor.theFrameShowsTheVisible')"><canvas ref="overviewCanvas" :aria-label="t('editor.theFrameShowsTheZoomed')" /></div>
            <div class="navigation-details"><div class="navigation-view"><span>{{ t('editor.currentView') }}</span><output>{{ overviewZoom.toFixed(2) }}×</output></div><div class="navigation-source"><span>{{ t('editor.size2') }}</span><output>{{ canvasDims.width }} × {{ canvasDims.height }}</output></div></div>
          </div>
          <div v-show="leftTab === 'navigator'" class="navigation-height-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizeNavigatorHeight')" aria-orientation="horizontal" :title="t('editor.dragToResizeDoubleClick')" @pointerdown="resizeNavigationHeight" @dblclick="setNavigationHeight(200)" @keydown.up.prevent="setNavigationHeight(navigationPreviewHeight - 8)" @keydown.down.prevent="setNavigationHeight(navigationPreviewHeight + 8)"><Minus :size="20" /></div>
          <div v-show="leftTab === 'navigator'" class="inspector-body selection-properties" :aria-label="t('editor.selectedClipProperties')">
            <h3>{{ selectedItems.length > 1 ? t('editor.selectedClips', { count: selectedItems.length }) : selectedItem ? selectedLabel : t('editor.mediaInfo') }}</h3>
            <dl v-if="selectionDetails.length" class="selection-details"><div v-for="detail in selectionDetails" :key="detail.label"><dt>{{ detail.label }}</dt><dd>{{ detail.value }}</dd></div></dl>
          </div>
        </aside>
        <div v-show="showOverview" class="navigation-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizeNavigatorWidth')" aria-orientation="vertical" :title="t('editor.dragToResizeTheNavigator')" @pointerdown="resizeNavigation" @dblclick="setNavigationWidth(200)" @keydown.right.prevent="setNavigationWidth(navigationWidth + 8)" @keydown.left.prevent="setNavigationWidth(navigationWidth - 8)"><Minus class="divider-line vertical" :size="20" /></div>

        <main class="preview-panel">
          <!-- 画面工具条：固定在预览区上方，不压住正在编辑的画面 -->
          <div class="stage-bar" role="toolbar" :aria-label="t('editor.stageBar')">
            <div class="stage-mode-switch" role="group">
              <button
                type="button"
                :class="{ active: stageDragMode === 'orbit' }"
                :aria-label="t('editor.stageDragOrbitTip')"
                :title="t('editor.stageDragOrbitTip')"
                :disabled="exporting || tool !== 'select'"
                @click="stageDragMode = 'orbit'"
              ><Rotate3d :size="14" /></button>
              <button
                type="button"
                :class="{ active: stageDragMode === 'move', offset: hasStageOffset }"
                :aria-label="t('editor.stageDragMoveTip')"
                :title="t('editor.stageDragMoveTip')"
                :disabled="exporting || tool !== 'select'"
                @click="stageDragMode = 'move'"
                @dblclick.stop="resetStageOffset"
              ><Move :size="14" /></button>
            </div>
            <button
              v-if="project"
              ref="canvasMenuBtn"
              type="button"
              class="stage-canvas-trigger"
              :class="{ active: canvasMenuOpen || canvasPresetId !== 'source' }"
              :aria-expanded="canvasMenuOpen"
              aria-haspopup="dialog"
              :aria-label="t('editor.canvasSize')"
              :title="t('editor.canvasSizeTip')"
              :disabled="exporting"
              @click="toggleCanvasMenu"
            >
              <span class="stage-canvas-glyph" :style="stageCanvasGlyphStyle" aria-hidden="true" />
              <span>{{ canvasTriggerLabel }}</span>
              <ChevronDown :size="12" class="stage-canvas-chevron" :class="{ open: canvasMenuOpen }" />
            </button>
            <button
              v-if="isViewportTransformed"
              type="button"
              class="view-zoom-badge"
              :title="t('editor.resetViewZoomTip')"
              @click="resetViewZoom"
            >{{ Math.round(viewZoom * 100) }}%</button>
            <template v-if="cameraEditing && cropBoxStyle">
              <span class="stage-bar-hint">{{ t('editor.cropHint') }}</span>
              <button class="crop-done" :title="t('editor.finishFramingEsc')" :aria-label="t('editor.finishFraming')" @click="finishCropEditing"><Check :size="14" />{{ t('editor.done') }}</button>
            </template>
          </div>
          <div ref="previewStage" class="preview-stage" :class="{ panning: isPanningView }" @wheel.prevent="onPreviewWheel" @pointerdown="onPreviewStagePointerDown">
            <div class="preview-frame" :style="previewFrameStyle">
              <video ref="video" class="decode-video" crossorigin="anonymous" :src="videoUrl" preload="auto" @loadeddata="onVideoReady" @timeupdate="onTimeUpdate" @play="playing = true" @pause="playing = false" @ended="playing = false" @seeked="onSeeked" @error="videoError" />
              <canvas ref="canvas" :aria-label="t('editor.previewWithTheZoomTool')" :class="{ drawing: tool !== 'select', orbitable: canOrbit3DInPreview && stageDragMode === 'orbit' && !isPanningView && !isMovingStage, orbiting: isOrbiting3D, movable: canOrbit3DInPreview && stageDragMode === 'move' && !isPanningView, moving: isMovingStage }" @pointerdown="canvasDown" @pointermove="canvasMove" @pointerup="canvasUp" @pointercancel="cancelDrawing" @dblclick="canvasDoubleClick" />
              <div v-if="stageSnapGuides.x" class="stage-snap-line vertical" aria-hidden="true" />
              <div v-if="stageSnapGuides.y" class="stage-snap-line horizontal" aria-hidden="true" />
              <svg v-if="penDraft" class="pen-overlay" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"><path :d="penPath" /><path class="preview" :d="penPreview" /><circle v-for="(node, index) in penDraft.nodes" :key="index" :cx="node.x * 1000" :cy="node.y * 1000" r="5" :class="{ first: index === 0 }" /></svg>
              <div v-if="layerBox && tool === 'select' && !cropEditing" class="layer-box" :class="{ locked: selectedTextLocked, tilted: layerQuad }" :style="layerBox" role="button" tabindex="0" :aria-label="t('layer.box')" :title="textEditStyle ? t('layer.boxText') : t('layer.box')" @pointerdown.stop.prevent="dragLayer" @dblclick.stop="startTextEdit" @keydown="nudgeLayer">
                <textarea v-if="textEditing && selectedAnnotation" ref="textEditor" class="layer-text-editor" :style="textEditStyle ?? undefined" :value="selectedAnnotation.text" maxlength="2000" spellcheck="false" :aria-label="t('editor.textContent')" :title="t('layer.textEditTip')" @input="selectedAnnotation.text = ($event.target as HTMLTextAreaElement).value" @pointerdown.stop @dblclick.stop @keydown.stop="textEditKey" @blur="finishTextEdit()"></textarea>
                <svg v-if="layerQuad" class="layer-outline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon :points="layerQuad.points" /></svg>
                <template v-if="!selectedTextLocked"><i v-for="corner in (['nw', 'ne', 'sw', 'se'] as const)" :key="corner" class="layer-handle" :class="corner" :style="layerQuad?.corners[corner]" role="button" :aria-label="t('layer.resize')" :title="t('layer.resize')" @pointerdown.stop.prevent="resizeLayer" /><i v-if="canRotate" class="layer-rotate" :style="layerQuad?.rotate" role="button" :aria-label="t('layer.rotate')" :title="t('layer.rotate')" @pointerdown.stop.prevent="rotateLayer" /></template>
              </div>
              <template v-if="tool === 'select' && !selectedTextLocked">
                <svg v-if="pathHandles.length" class="pen-overlay handle-lines" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"><line v-for="handle in pathHandles" :key="`${handle.index}-${handle.side}`" :x1="handle.anchor.x * 1000" :y1="handle.anchor.y * 1000" :x2="handle.x * 1000" :y2="handle.y * 1000" /></svg>
                <i v-for="handle in pathHandles" :key="`handle-${handle.index}-${handle.side}`" class="path-handle" :style="{ left: `${handle.x * 100}%`, top: `${handle.y * 100}%` }" role="button" :aria-label="t('layer.handle', { n: handle.index + 1 })" :title="t('layer.handle', { n: handle.index + 1 })" @pointerdown.stop.prevent="dragPathHandle($event, handle.index, handle.side)" />
                <i v-for="(node, index) in pathNodes" :key="`node-${index}`" class="path-node" :style="{ left: `${node.x * 100}%`, top: `${node.y * 100}%` }" role="button" :aria-label="t('layer.node', { n: index + 1 })" :title="t('layer.nodeTip', { n: index + 1 })" @pointerdown.stop.prevent="dragPathNode($event, index)" @dblclick.stop="removePathNode(index)" />
              </template>
              <div v-if="selectionBox" class="selection-box" :style="selectionBox" />
              <div v-if="keyHintEditing && keyHintBox" class="key-hint-box" :style="keyHintBox" role="button" tabindex="0" :aria-label="t('editor.keyHintBox')" :title="t('editor.keyHintBox')" @pointerdown.stop.prevent="dragKeyHint" @wheel.stop.prevent="wheelKeyHint" @keydown="nudgeKeyHint"><i class="key-hint-handle" role="button" :aria-label="t('editor.keyHintResize')" :title="t('editor.keyHintResize')" @pointerdown.stop.prevent="scaleKeyHint" /></div>
              <div v-if="cameraEditing && cropBoxStyle" class="camera-crop-overlay">
                <div class="camera-crop-region" :style="cropBoxStyle" role="button" tabindex="0" :aria-label="t('editor.moveTheCropFrame')" :title="t('editor.dragToMoveTheFrame')" @wheel.stop.prevent="clipWheel($event, 'cameras', cameraEditing.id)" @pointerdown.stop.prevent="cropDown($event, 'move')" @keydown="cropKey($event, 'move')">
                  <button v-for="corner in cropCorners" :key="corner.handle" class="crop-handle" :class="corner.handle" :aria-label="t('editor.resizeCropCorner', { corner: corner.label })" :title="t('editor.dragCropCorner', { corner: corner.label })" @pointerdown.stop.prevent="cropDown($event, corner.handle)" @keydown="cropKey($event, corner.handle)" />
                  <output>{{ cameraEditing.zoom.toFixed(2) }}×</output>
                </div>
              </div>
              <div v-if="!videoReady" class="preview-loading">{{ t('editor.decodingVideo') }}</div>
            </div>

            <!-- 右上角三维交互导航立方体（支持拖拽旋转、点击朝向面回正、点击三维顶点切换正交等轴测） -->
            <ViewCube3D
              v-if="showViewCube3D"
              :rotate-x="cubeDisplayPose.rotateX"
              :rotate-y="cubeDisplayPose.rotateY"
              :rotate-z="cubeDisplayPose.rotateZ"
              :orthographic="cubeDisplayPose.orthographic"
              :enabled="cubeDisplayPose.enabled"
              :disabled="exporting"
              @remember="remember"
              @drag-pose="applyInteractiveDragPose3D"
              @snap-pose="tweenToPose3D"
            />

            <!-- 绘制/标注工具激活时的轻巧底部操作指引 -->
            <div v-if="tool !== 'select'" class="stage-tool-hint" role="status" @pointerdown.stop>
              <span class="stage-tool-dot" aria-hidden="true" />
              <span>{{ toolHint }}</span>
              <button type="button" class="stage-tool-exit" @click="setTool('select')">{{ t('editor.toolExit') }}</button>
            </div>

            <!-- 极简悬浮轻提示：仅在加载、导出或发生操作反馈时短暂浮现，平时零打扰 -->
            <div v-if="busy || exporting || (message && toastVisible)" class="floating-toast" :class="{ error: messageError }" role="status">
              <LoaderCircle v-if="busy || exporting" class="spin" :size="13" />
              <CircleAlert v-else-if="messageError" :size="13" />
              <CircleCheck v-else :size="13" />
              <span>{{ busy ? t('editor.loadingSource') : exporting ? t('editor.exportingPercent', { percent: Math.floor(exportProgress * 100) }) : message }}</span>
              <button v-if="message && !busy && !exporting" type="button" :aria-label="t('editor.dismissMessage')" @click="message = ''; toastVisible = false"><X :size="12" /></button>
            </div>
          </div>
        </main>

        <div class="inspector-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizePropertiesPanel')" aria-orientation="vertical" :title="t('editor.dragToResizeThePanel')" @pointerdown="resizeInspector" @dblclick="setInspectorWidth(300)" @keydown.left.prevent="setInspectorWidth(inspectorWidth + 8)" @keydown.right.prevent="setInspectorWidth(inspectorWidth - 8)"><Minus class="divider-line vertical" :size="20" /></div>

        <aside class="inspector" :aria-label="t('editor.propertiesPanel')">
          <div class="inspector-tabs">
            <button type="button" class="properties-toggle inspector-dismiss" :title="t('editor.hidePropertiesPanel')" :aria-label="t('editor.hidePropertiesPanel')" @click="inspectorExpanded = false"><X :size="15" /></button>
            <button type="button" :class="{ active: inspector === 'scene3d' }" @click="openScene3DTab"><Box :size="14" /><span>{{ t('editor.scene3d') }}</span></button>
            <button type="button" :class="{ active: inspector === 'zoom' }" @click="inspector = 'zoom'"><ZoomIn :size="14" /><span>{{ t('editor.tabCamera') }}</span></button>
            <button type="button" :class="{ active: inspector === 'cursor' }" @click="inspector = 'cursor'"><MousePointer2 :size="14" /><span>{{ t('editor.tabCursor') }}</span></button>
            <button type="button" :class="{ active: inspector === 'overlay' }" @click="inspector = 'overlay'"><Layers :size="14" /><span>{{ t('editor.tabOverlay') }}</span></button>
          </div>

          <!-- 1. 三维舞台与自动运镜（含画布比例设置） -->
          <Scene3DInspector
            v-if="inspector === 'scene3d'"
            :scene="scene3d"
            :canvas="project.canvas"
            :canvas-dims="canvasDims"
            :active-preset="activeScene3DPreset"
            :softened="scene3dSoftened"
            :selected-clip="selectedScene3DClip"
            :backdrop-image-name="backdropImageName"
            :backdrop-image-path="backdropImageAsset?.path"
            :outro-card="outroCard"
            :disabled="exporting"
            @remember="remember"
            @update="updateScene3D"
            @update-canvas="updateCanvas"
            @select-canvas-preset="selectCanvasPreset"
            @swap-canvas="swapCanvasOrientation"
            @preset="chooseScene3DPreset"
            @reset="resetScene3D"
            @add-clip="addScene3DClipAtPlayhead"
            @update-clip="updateSelectedScene3DClip"
            @clip-preset="applySelectedScene3DClipPreset"
            @remove-clip="deleteSelection"
            @pick-backdrop-image="chooseScene3DBackdropImage"
            @pick-system-wallpaper="chooseSystemWallpaper"
            @clear-backdrop-image="clearScene3DBackdropImage"
            @update-outro="updateOutroCard"
          />

          <!-- 2. 镜头与缩放（即时生效，并集成选中的变速片段与剪切平滑转场） -->
          <div v-else-if="inspector === 'zoom'" class="inspector-section">
            <div class="inspector-body">
              <div v-if="selectedSpeedClip" class="speed-editor-card">
                <div class="speed-card-header">
                  <strong>{{ t('editor.speedRate') }} · {{ selectedSpeedClip.speed }}×</strong>
                  <button type="button" class="micro-clear-btn" :disabled="exporting" @click="deleteSelection">{{ t('common.delete') }}</button>
                </div>
                <div class="pill-segments" role="radiogroup" :aria-label="t('editor.speedRate')">
                  <button
                    v-for="rate in [1.5, 2, 3, 4, 8]"
                    :key="rate"
                    type="button"
                    :class="{ active: Math.abs(selectedSpeedClip.speed - rate) < 0.05 }"
                    :disabled="exporting"
                    @click="updateSelectedSpeedClip({ speed: rate })"
                  >{{ rate }}×</button>
                </div>
                <label class="check">
                  <input
                    type="checkbox"
                    :checked="selectedSpeedClip.motionBlur !== false"
                    :disabled="exporting"
                    @pointerdown="remember"
                    @change="updateSelectedSpeedClip({ motionBlur: ($event.target as HTMLInputElement).checked })"
                  >
                  <span class="parameter-label">{{ t('editor.speedMotionBlur') }}</span>
                </label>
              </div>

              <div v-if="selectedCameraIds.length" class="key-hint-target-bar">
                <span class="key-hint-target">{{ t('editor.cameraTargetSelected', { count: selectedCameraIds.length }) }}</span>
                <button type="button" class="micro-clear-btn" @click="clearSelection">{{ t('editor.clearSelection') }}</button>
              </div>
              <section class="inspector-card">
                <div class="inspector-card-title">{{ t('editor.cameraSectionBasic') }}</div>
                <div class="pill-segments" role="radiogroup" :aria-label="t('editor.zoomPreset')">
                  <button v-for="preset in cameraStyleOptions" :key="preset.value" type="button" :class="{ active: project.settings.style === preset.value }" @click="applyCameraStyleLive(preset.value)">{{ t(preset.label) }}</button>
                </div>
                <ParameterBar :label="t('editor.zoomLevel')" :range-label="t('editor.automaticZoomLevel')" unit="×" :model-value="activeCameraZoom" min="1" max="6" step="0.1" @focus="remember" @update:model-value="updateCameraZoomLive" />
                <label class="check">
                  <input type="checkbox" :checked="project.settings.cameraMode === 'auto-return'" @pointerdown="remember" @change="updateCameraPatchLive({ cameraMode: ($event.target as HTMLInputElement).checked ? 'auto-return' : 'hold' })">
                  <span class="parameter-label">{{ t('editor.autoReturnIdle') }}</span>
                </label>
              </section>

              <section v-if="cuts.length" class="inspector-card">
                <div class="inspector-card-title">{{ t('editor.cutTransition') }}</div>
                <div class="pill-segments" role="radiogroup" :aria-label="t('editor.cutTransition')">
                  <button
                    v-for="tr in cutTransitionChoices"
                    :key="tr.id"
                    type="button"
                    :class="{ active: (project.cutTransition ?? 'none') === tr.id }"
                    :disabled="exporting"
                    @click="setCutTransition(tr.id)"
                  >{{ t(tr.label) }}</button>
                </div>
              </section>

              <details class="more-details">
                <summary>{{ t('editor.moreSettings') }}</summary>
                <div class="more-details-body">
                  <ParameterBar :label="t('editor.smoothing')" :range-label="t('editor.cameraSmoothingMs')" unit="ms" :model-value="Math.round(project.settings.transitionDuration * 1000)" min="0" max="2000" step="50" @focus="remember" @update:model-value="updateCameraPatchLive({ transitionDuration: $event / 1000 })" />
                  <ParameterBar :label="t('editor.leadTime')" :range-label="t('editor.zoomLeadTimeMs')" unit="ms" :model-value="Math.round((project.settings.cameraAdvance ?? 0) * 1000)" min="0" max="2000" step="50" @focus="remember" @update:model-value="updateCameraPatchLive({ cameraAdvance: $event / 1000 })" />
                  <ParameterBar :label="t('editor.safeZone')" :range-label="t('editor.cameraSafeZone')" unit="%" :model-value="Math.round((project.settings.cameraSafeZone ?? 0.6) * 100)" min="0" max="90" step="5" @focus="remember" @update:model-value="updateCameraPatchLive({ cameraSafeZone: $event / 100 })" />
                  <ParameterBar v-if="project.settings.cameraMode === 'auto-return'" :label="t('editor.holdTime')" :range-label="t('editor.cameraHoldTimeS')" unit="s" :model-value="project.settings.holdDuration" min="0" max="10" step="0.1" @focus="remember" @update:model-value="updateCameraPatchLive({ holdDuration: $event })" />
                  <label><span class="parameter-label">{{ t('editor.easing') }}</span><select :aria-label="t('editor.animationEasing')" :value="project.settings.easing" @focus="remember" @change="updateCameraPatchLive({ easing: ($event.target as HTMLSelectElement).value as any })"><option value="easeInOut">{{ t('editor.easeInAndOut') }}</option><option value="easeOut">{{ t('editor.easeOut') }}</option><option value="spring">{{ t('editor.spring') }}</option><option value="linear">{{ t('editor.linear') }}</option></select></label>
                </div>
              </details>
            </div>
          </div>

          <!-- 3. 光标与轨迹平滑（合并原“鼠标”与“鼠标运动”两页） -->
          <div v-else-if="inspector === 'cursor'" class="inspector-section cursor-section">
            <div class="cursor-style-preview"><canvas ref="cursorPreviewCanvas" :aria-label="t('editor.cursorStylePreview')" @pointerdown.prevent="previewMouseButton($event)" @contextmenu.prevent /></div>
            <div class="inspector-body cursor-properties">
              <section class="inspector-card">
                <div class="inspector-card-title">{{ t('editor.cursorSectionPointer') }}</div>
                <div class="shortcut-style-grid cursor-shape-grid" role="group" :aria-label="t('editor.cursorAppearance')">
                  <button v-for="shape in cursorShapes" :key="shape.value" type="button" class="shortcut-style-card" :class="{ active: project.cursor.shape === shape.value }" :aria-label="shape.label" :aria-pressed="project.cursor.shape === shape.value" :disabled="exporting" @click="chooseCursorShape(shape.value)" @pointerenter="playSample($event, (el, press) => paintCursorSample(el, shape.value, press))">
                    <canvas :ref="el => drawCursorSample(el, shape.value)" aria-hidden="true" />
                    <span>{{ shape.label }}<Check v-if="project.cursor.shape === shape.value" :size="13" /></span>
                  </button>
                </div>
                <label class="check"><input type="checkbox" v-model="project.cursor.visible" @pointerdown="remember"><span class="parameter-label">{{ t('editor.showCursor') }}</span></label>
                <ParameterBar :label="t('editor.size')" :range-label="t('editor.cursorSize')" unit="px" v-model="project.cursor.size" min="8" max="120" step="1" @focus="remember" />
                <label class="check"><input type="checkbox" v-model="project.cursor.ripple" @pointerdown="remember"><span class="parameter-label">{{ t('editor.clickRipple') }}</span></label>
              </section>

              <section class="inspector-card">
                <div class="inspector-card-title">{{ t('editor.smoothMove') }}</div>
                <div class="pill-segments" role="radiogroup" :aria-label="t('editor.motionPreset')">
                  <button v-for="mode in motionModeOptions" :key="mode.id" type="button" :class="{ active: activeMotionMode === mode.id }" @click="applyMotionModeLive(mode.id)">{{ t(mode.label) }}</button>
                </div>
              </section>

              <section class="inspector-card">
                <div class="inspector-card-title">{{ t('editor.sfxGroup') }}</div>
                <label class="check">
                  <input
                    type="checkbox"
                    :checked="autoSfx.enabled"
                    :disabled="exporting"
                    @pointerdown="remember"
                    @change="updateAutoSfx({ enabled: ($event.target as HTMLInputElement).checked })"
                  >
                  <span class="parameter-label">{{ t('editor.sfxEnable') }}</span>
                </label>
                <template v-if="autoSfx.enabled">
                  <div class="pill-segments" role="group" :aria-label="t('editor.sfxGroup')">
                    <button
                      type="button"
                      :class="{ active: autoSfx.typing }"
                      :aria-pressed="autoSfx.typing"
                      @click="remember(); updateAutoSfx({ typing: !autoSfx.typing })"
                    >{{ t('editor.sfxTyping') }}</button>
                    <button
                      type="button"
                      :class="{ active: autoSfx.clicks }"
                      :aria-pressed="autoSfx.clicks"
                      @click="remember(); updateAutoSfx({ clicks: !autoSfx.clicks })"
                    >{{ t('editor.sfxClicks') }}</button>
                    <button
                      type="button"
                      :class="{ active: autoSfx.whoosh }"
                      :aria-pressed="autoSfx.whoosh"
                      @click="remember(); updateAutoSfx({ whoosh: !autoSfx.whoosh })"
                    >{{ t('editor.sfxWhoosh') }}</button>
                  </div>
                  <ParameterBar
                    :label="t('editor.sfxVolume')"
                    unit="%"
                    :model-value="Math.round(autoSfx.volume * 100)"
                    min="5"
                    max="120"
                    step="5"
                    @focus="remember"
                    @update:model-value="updateAutoSfx({ volume: $event / 100 })"
                  />
                  <ParameterBar
                    v-if="autoSfx.whoosh"
                    :label="t('editor.sfxWhooshVolume')"
                    unit="%"
                    :model-value="Math.round((autoSfx.whooshVolume ?? DEFAULT_WHOOSH_VOLUME) * 100)"
                    min="0"
                    max="100"
                    step="5"
                    @focus="remember"
                    @update:model-value="updateAutoSfx({ whooshVolume: $event / 100 })"
                  />
                </template>
              </section>

              <details class="more-details">
                <summary>{{ t('editor.moreSettings') }}</summary>
                <div class="more-details-body">
                  <label><span class="parameter-label">{{ t('editor.colour') }}</span><input type="color" v-model="project.cursor.color" @focus="remember"></label>
                  <label class="check"><input type="checkbox" v-model="project.cursor.shadow" @pointerdown="remember"><span class="parameter-label">{{ t('editor.cursorShadow') }}</span></label>
                  <ParameterBar v-if="!project.settings.preserveOriginal" :label="t('editor.moveTime')" :range-label="t('editor.cursorMoveTime')" unit="s" :model-value="project.settings.movementDuration" min="0.05" max="1.5" step="0.05" @focus="remember" @update:model-value="updateMotionPatchLive({ movementDuration: $event, movementSpeed: 0 })" />

                  <template v-if="project.cursor.ripple && project.cursor.clickEffects">
                    <div class="click-effect-tabs" role="tablist" :aria-label="t('editor.mouseButtonStyle')">
                      <button v-for="side in clickEffectSides" :key="side.value" :id="`click-style-tab-${side.value}`" type="button" role="tab" :aria-selected="cursorPreviewSide === side.value" :class="{ active: cursorPreviewSide === side.value }" @click="cursorPreviewSide = side.value">{{ side.label }}</button>
                    </div>
                    <section v-for="side in clickEffectSides.filter(side => side.value === cursorPreviewSide)" :key="side.value" class="click-effect-settings">
                      <div class="effect-heading"><h3>{{ t('editor.sideEffect', { side: side.label }) }}</h3><label class="check"><input type="checkbox" v-model="project.cursor.clickEffects[side.value].enabled" @pointerdown="remember"></label></div>
                      <label><span class="parameter-label">{{ t('editor.style') }}</span><select v-model="project.cursor.clickEffects[side.value].style" @focus="remember"><option value="ring">{{ t('editor.expandingRing') }}</option><option value="filled">{{ t('editor.filledHighlight') }}</option><option value="pulse">{{ t('editor.pulsingRing') }}</option></select></label>
                      <div class="field-pair"><label><span class="parameter-label">{{ t('editor.colour') }}</span><input type="color" v-model="project.cursor.clickEffects[side.value].color" @focus="remember"></label><ParameterBar :label="t('editor.size')" v-model="project.cursor.clickEffects[side.value].size" min="8" max="160" @focus="remember" /></div>
                      <div class="field-pair"><ParameterBar :label="t('editor.duration')" unit="s" v-model="project.cursor.clickEffects[side.value].duration" min="0.05" max="3" step="0.05" @focus="remember" /><ParameterBar :label="t('editor.opacity')" v-model="project.cursor.clickEffects[side.value].opacity" min="0" max="1" step="0.05" @focus="remember" /></div>
                    </section>
                  </template>
                </div>
              </details>
            </div>
          </div>

          <!-- 4. 叠加元素（合并“文字与标注”和“快捷键提示”） -->
          <div v-else-if="inspector === 'overlay'" class="inspector-section layer-section">
            <div class="overlay-subtabs">
              <div class="pill-segments">
                <button type="button" :class="{ active: overlaySubTab === 'layer' }" @click="overlaySubTab = 'layer'">{{ t('editor.overlayLayer') }}</button>
                <button type="button" :class="{ active: overlaySubTab === 'keys' }" @click="overlaySubTab = 'keys'">{{ t('editor.overlayKeys') }}</button>
              </div>
            </div>

            <template v-if="overlaySubTab === 'layer'">
              <LayerInspector v-if="selectedAnnotation" :clip="selectedAnnotation" :locked="selectedTextLocked || exporting" :track-name="selectedTextTrackName" :selected-count="selectedLayerClips.length" @remember="remember" @space="setSpace(selectedAnnotation, $event)" @align="alignSelected" @save-preset="savePreset" />
              <div v-else class="overlay-empty-actions">
                <div class="overlay-empty-card">
                  <p class="draft-note">{{ t('layer.noSelection') }}</p>
                  <button type="button" class="quick-action-btn emphasis" :disabled="exporting" @click="addTextToTrack(activeTrackId ?? undefined)"><Type :size="14" /><span>{{ t('editor.quickAddText') }}</span></button>
                  <button type="button" class="quick-action-btn" :disabled="exporting" @click="showOverview = true; leftTab = 'text'"><Sparkles :size="14" /><span>{{ t('editor.openMediaPresets') }}</span></button>
                  <button type="button" class="quick-action-btn" :disabled="exporting" @click="addOverlayTrack"><Plus :size="14" /><span>{{ t('editor.addTrack') }}</span></button>
                </div>
              </div>
            </template>

            <div v-else class="inspector-body shortcut-properties">
              <div v-if="selectedKeyIds.length" class="key-hint-target-bar">
                <span class="key-hint-target">{{ t('editor.keyHintTargetSelected', { count: selectedKeyIds.length }) }}</span>
                <button type="button" class="micro-clear-btn" @click="clearSelection">{{ t('editor.clearSelection') }}</button>
              </div>
              <label class="check"><input type="checkbox" v-model="project.cursor.keyHints" @pointerdown="remember"><span class="parameter-label">{{ t('editor.showShortcutHintsOnScreen') }}</span></label>
              <div class="shortcut-style-grid" role="group" :aria-label="t('editor.shortcutHintStyle')">
                <button v-for="style in shortcutStyles" :key="style.value" type="button" class="shortcut-style-card" :class="{ active: activeKeyStyle === style.value }" :aria-label="style.label" :aria-pressed="activeKeyStyle === style.value" @click="chooseShortcutStyle(style.value)" @pointerenter="playSample($event, (el, press) => paintStyleSample(el, style.value, press))">
                  <canvas :ref="el => drawStyleSample(el, style.value)" aria-hidden="true" />
                  <span>{{ style.label }}<Check v-if="activeKeyStyle === style.value" :size="13" /></span>
                </button>
              </div>
              <ParameterBar :label="t('editor.keyHintSize')" :range-label="t('editor.keyHintSizeLabel')" unit="%" v-model="keyHintScalePercent" :min="KEY_HINT_SCALE_MIN * 100" :max="KEY_HINT_SCALE_MAX * 100" step="5" @focus="remember" />
              <button type="button" class="key-hint-reset" :disabled="exporting" @click="resetKeyHint">{{ t('editor.keyHintReset') }}</button>
            </div>
          </div>
        </aside>
      </div>

      <div class="timeline-resizer" role="separator" :aria-label="t('editor.resizeTimelineHeight')" aria-orientation="horizontal" @pointerdown="resizeTimeline"><Minus class="divider-line" :size="20" /></div>

      <!-- 极简时间轴：单行融合控制条 + 清爽秒级刻度 + 默认双核心轨（画面 + 镜头） -->
      <section class="timeline" :style="{ '--timeline-height': `${timelineHeight}px` }" :aria-label="t('editor.editingTimeline')">
        <div class="timeline-toolbar">
          <div class="toolbar-left" role="toolbar" :aria-label="t('editor.frameTools')">
            <button type="button" class="tool-pill" :title="`${t('editor.preview')} (V)`" :class="{ active: tool === 'select' }" @click="setTool('select')"><MousePointer2 :size="14" /><span>{{ t('editor.preview') }}</span></button>
            <button type="button" class="tool-pill" :title="`${t('editor.zoomArea')} (Z)`" :class="{ active: tool === 'zoom' }" @click="setTool(tool === 'zoom' ? 'select' : 'zoom')"><Scan :size="14" /><span>{{ t('editor.zoomArea') }}</span></button>
            <button type="button" class="tool-pill" :title="`${t('editor.addText')} (T)`" :class="{ active: tool === 'text' }" @click="setTool(tool === 'text' ? 'select' : 'text')"><Type :size="14" /><span>{{ t('editor.text') }}</span></button>

            <button ref="drawMenuBtn" type="button" class="tool-pill" :title="t('editor.annotateMenu')" :class="{ active: isDrawToolActive || drawMenuOpen }" :aria-expanded="drawMenuOpen" aria-haspopup="menu" :disabled="exporting" @click="toggleDrawMenu">
              <component :is="activeDrawToolIcon" :size="14" /><span>{{ t('editor.annotateMenu') }}</span><ChevronDown :size="12" />
            </button>

            <span class="tool-separator" aria-hidden="true" />
            <button type="button" class="icon-tool" :title="t('editor.cutAdd')" :aria-label="t('editor.cutAdd')" :disabled="exporting" @click="addCut"><ScissorsLineDashed :size="14" /></button>
            <button type="button" class="icon-tool" :title="t('editor.speedAddTip')" :aria-label="t('editor.speedAdd')" :disabled="exporting" @click="addSpeedClipAtPlayhead"><FastForward :size="14" /></button>
            <button v-if="splitCameraTarget" type="button" class="icon-tool" :title="t('editor.splitTheZoomClipAt')" :aria-label="t('editor.splitZoomClip')" :disabled="exporting" @click="splitSelectedCamera"><Scissors :size="14" /></button>
            <button v-if="trimmed" type="button" class="icon-tool" :title="t('editor.trimClear')" :aria-label="t('editor.trimClear')" :disabled="exporting" @click="clearTrim"><Undo2 :size="14" /></button>
            <button v-if="hasDeletableSelection" type="button" class="icon-tool danger" :title="`${t('editor.keyDelete')} (Del)`" :aria-label="t('editor.keyDelete')" :disabled="exporting" @click="deleteSelection"><Trash2 :size="14" /></button>
          </div>

          <div class="toolbar-center" :aria-label="t('editor.playbackControls')">
            <button type="button" class="icon-tool frame-step" :title="t('editor.previousFrame')" :aria-label="t('editor.previousFrame')" :disabled="!videoReady || exporting" @click="stepFrames(-1)"><StepBack :size="14" /></button>
            <button type="button" class="play-pill" :title="playing ? t('editor.pauseSpace') : t('editor.playSpace')" :aria-label="playing ? t('editor.pause') : t('editor.play')" :disabled="!videoReady || exporting" @click="togglePlay">
              <Pause v-if="playing" :size="15" /><Play v-else :size="15" />
            </button>
            <button type="button" class="icon-tool frame-step" :title="t('editor.nextFrame')" :aria-label="t('editor.nextFrame')" :disabled="!videoReady || exporting" @click="stepFrames(1)"><StepForward :size="14" /></button>
            <output class="transport-time" :aria-label="t('editor.currentTimeAndTotalDuration')">
              <span>{{ shortClock(time) }}</span><span class="transport-total"> / {{ shortClock(duration) }}</span>
              <span v-if="hasRemoved" class="transport-trim" :title="t('editor.trimKeptTitle')">{{ t('editor.trimKept', { time: shortClock(keptDuration) }) }}</span>
            </output>
            <button type="button" class="speed-pill" :title="t('editor.playbackSpeed')" @click="cyclePlaybackRate">{{ playbackRate }}×</button>
          </div>

          <div class="toolbar-right">
            <button type="button" class="chip-toggle" :class="{ active: showEventTracks }" :title="t('editor.eventTracksTip')" @click="showEventTracks = !showEventTracks">
              <MousePointerClick :size="13" /><span>{{ t('editor.eventTracks') }}</span>
            </button>
            <button v-if="hasVisibleAnnotations" type="button" class="chip-toggle" :title="t('editor.addTrackTip')" :disabled="exporting" @click="addOverlayTrack">
              <Plus :size="13" /><span>{{ t('editor.trackShort') }}</span>
            </button>
            <label class="zoom-slider-wrap" :title="t('editor.timelineZoom')">
              <ZoomIn :size="13" />
              <input :aria-label="t('editor.timelineZoom')" v-model.number="timelineZoom" v-range-style type="range" min="20" max="600" step="5">
            </label>
            <button type="button" :title="t('editor.propertiesPanel')" :aria-label="t('editor.properties')" class="properties-toggle icon-tool" :class="{ active: inspectorExpanded }" @click="inspectorExpanded = !inspectorExpanded"><PanelRight :size="15" /></button>
          </div>
        </div>

        <div class="track-column-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizeTrackNameColumn')" aria-orientation="vertical" :aria-valuenow="trackLabelWidth" :style="{ left: `${trackLabelWidth - 3}px` }" :title="t('editor.dragToResizeTheName')" @pointerdown.stop="resizeTrackLabels" @dblclick="setTrackLabelWidth(88)" @keydown.left.stop.prevent="setTrackLabelWidth(trackLabelWidth - 8)" @keydown.right.stop.prevent="setTrackLabelWidth(trackLabelWidth + 8)"><Minus class="vertical" :size="18" /></div>

        <div ref="timelineRuler" class="timeline-ruler-viewport" :style="{ width: timelineViewport ? `${timelineViewport}px` : '100%' }" @wheel.prevent="timelineWheel">
          <div :style="{ width: `${timelineWidth + trackLabelWidth + 10}px`, '--track-label-width': `${trackLabelWidth}px` }">
            <div class="track ruler">
              <div class="track-label" aria-hidden="true"></div>
              <div class="track-content" @pointerdown="scrub">
                <i v-for="tick in minorTicks" :key="`minor-${tick}`" class="minor-tick" :style="{ left: `${tick / duration * 100}%` }" />
                <span v-for="tick in ticks" :key="tick" class="tick" :style="{ left: `${tick / duration * 100}%` }">{{ rulerTime(tick) }}</span>
                <div v-for="gap in removedRanges" :key="gap.start" class="trim-shade" :style="{ left: `${gap.start / duration * 100}%`, width: `${(gap.end - gap.start) / duration * 100}%` }" />
                <button class="trim-handle start" :style="{ left: `${trimRange.start / duration * 100}%` }" :title="t('editor.trimDragStart')" :aria-label="t('editor.trimDragStart')" :disabled="exporting" @pointerdown.stop.prevent="dragTrim($event, 'start')" />
                <button class="trim-handle end" :style="{ left: `${trimRange.end / duration * 100}%` }" :title="t('editor.trimDragEnd')" :aria-label="t('editor.trimDragEnd')" :disabled="exporting" @pointerdown.stop.prevent="dragTrim($event, 'end')" />
                <template v-for="cut in cuts" :key="cut.id">
                  <button class="trim-handle cut" :style="{ left: `${cut.start / duration * 100}%` }" :title="t('editor.cutDragStart')" :aria-label="t('editor.cutDragStart')" :disabled="exporting" @pointerdown.stop.prevent="dragCut($event, cut.id, 'start')" />
                  <button class="trim-handle cut" :style="{ left: `${cut.end / duration * 100}%` }" :title="t('editor.cutDragEnd')" :aria-label="t('editor.cutDragEnd')" :disabled="exporting" @pointerdown.stop.prevent="dragCut($event, cut.id, 'end')" />
                  <button class="cut-restore" :style="{ left: `${(cut.start + cut.end) / 2 / duration * 100}%` }" :title="t('editor.cutRestore')" :aria-label="t('editor.cutRestore')" :disabled="exporting" @pointerdown.stop @click.stop="removeCut(cut.id)"><X :size="11" /></button>
                </template>
                <div v-if="snapGuide !== null" class="snap-guide" :style="{ left: `${snapGuide / duration * 100}%` }" />
                <div class="playhead" :style="playheadStyle" />
              </div>
            </div>
          </div>
        </div>

        <div ref="timelineScroll" class="timeline-scroll" @scroll="syncTimelineRuler" tabindex="0" :title="t('editor.dragOnEmptySpaceTo')" @pointerdown="timelineBackgroundDown" @wheel.prevent="timelineWheel">
          <div class="timeline-inner" :style="{ width: `${timelineWidth + trackLabelWidth + 10}px`, '--track-label-width': `${trackLabelWidth}px` }">
            <!-- 1. 主画面胶片轨置顶 -->
            <div class="track footage" data-track="footage" :style="{ height: `${trackHeight('footage')}px` }">
              <div class="track-label"><Monitor :size="13" /><span>{{ t('editor.screen') }}</span></div>
              <div class="track-content" @pointermove="previewFootage" @pointerleave="hideFootagePreview" @pointerdown="hideFootagePreview(); scrub($event)">
                <div class="filmstrip">
                  <img v-for="tile in filmTiles" :key="tile.index" :src="tile.src" :style="{ left: `${tile.left}%`, width: `${tile.width}%` }" :alt="t('editor.thumbnailAlt', { time: clock(tile.time) })" draggable="false">
                  <span v-if="!thumbnails.length">{{ project.name }} · {{ shortClock(duration) }}</span>
                </div>
                <div v-for="gap in removedRanges" :key="gap.start" class="trim-shade" :style="{ left: `${gap.start / duration * 100}%`, width: `${(gap.end - gap.start) / duration * 100}%` }" />
                <div v-if="snapGuide !== null" class="snap-guide" :style="{ left: `${snapGuide / duration * 100}%` }" />
                <div class="playhead" :style="playheadStyle" />
              </div>
              <div class="track-height-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizeScreenTrackHeight')" aria-orientation="horizontal" @pointerdown.stop="resizeTrack($event, 'footage')" @dblclick="resetTrackHeight('footage')" />
            </div>

            <!-- 2. 镜头与按需显示的标注 / 键鼠事件轨 -->
            <div v-for="row in visibleRows" :key="row.key" :data-track="row.key" class="track" :class="[row.kind, { 'track-disabled': !rowEnabled(row), 'track-active': row.kind === 'annotations' && activeTrackId === (row.trackId ?? null), 'track-locked': row.locked }]" :style="{ height: `${trackHeight(row.key)}px` }">
              <button class="track-label track-toggle" :style="{ '--track-color': row.color }" :aria-label="t('editor.toggleTrackEffect', { action: rowEnabled(row) ? t('editor.hide') : t('editor.show'), name: row.name })" :title="`${row.name} · ${rowEnabled(row) ? t('editor.onClickToTurnOff') : t('editor.offClickToTurnOn')}`" :aria-pressed="rowEnabled(row)" @pointerdown.stop @keydown.space.stop @keydown.enter.stop @click.stop="toggleRow(row)" @contextmenu.prevent.stop="openTrackMenu($event, row)">
                <component :is="row.locked ? Lock : trackIcons[row.kind]" :size="13" /><span>{{ row.name }}</span>
              </button>
              <div class="track-content">
                <button v-for="item in row.items" :key="item.id" class="timeline-clip" @contextmenu.prevent.stop="openKeyMenu($event, row.kind, item.id)" :data-gesture="'gesture' in item ? item.gesture : undefined" :data-kind="row.kind" :data-id="item.id" :data-button="row.kind === 'clicks' && 'button' in item ? (item.button || 'left') : undefined" :class="{ marker: item.marker, chosen: isSelected(row.kind, item.id), muted: !item.enabled, manual: item.origin === 'manual', 'modifier-key': row.kind === 'keys' && isModifier(item.label) }" :style="{ top: row.kind === 'keys' ? `${keyboardLayout.top[item.id] + Math.max(0, trackHeight('keys') - keyboardLayout.height) / 2}px` : undefined, left: `${item.start / duration * 100}%`, width: row.kind === 'keys' ? `${(item.end - item.start) / duration * 100}%` : item.marker ? undefined : `${Math.max(0.2, (item.end - item.start) / duration * 100)}%`, '--clip-color': item.markerColor || row.color }" :title="row.kind === 'keys' ? `${item.label} · ${clock(item.start)} – ${clock(item.end)} · ${Math.round((item.end - item.start) * 1000)} ms` : `${item.label} · ${clock(item.start)}`" :aria-label="`${row.name} ${item.label} ${clock(item.start)}`" @pointerdown.stop="clipDown($event, row.kind, item.id, 'move')" @click.stop="clipClick($event, row.kind, item.id)" @wheel="clipWheel($event, row.kind, item.id)">
                  <i v-if="!item.marker && row.kind !== 'motions'" class="resize-handle left" @pointerdown.stop="clipDown($event, row.kind, item.id, 'start')" /><span><MoveRight v-if="row.kind === 'motions'" :size="14" /><template v-else>{{ item.label }}</template></span><i v-if="!item.marker && row.kind !== 'motions'" class="resize-handle right" @pointerdown.stop="clipDown($event, row.kind, item.id, 'end')" />
                </button>
                <div v-for="gap in removedRanges" :key="gap.start" class="trim-shade" :style="{ left: `${gap.start / duration * 100}%`, width: `${(gap.end - gap.start) / duration * 100}%` }" />
                <div v-if="snapGuide !== null" class="snap-guide" :style="{ left: `${snapGuide / duration * 100}%` }" />
                <div class="playhead" :style="playheadStyle" />
              </div>
              <div class="track-height-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizeTrack', { name: row.name })" aria-orientation="horizontal" @pointerdown.stop="resizeTrack($event, row.key)" @dblclick="resetTrackHeight(row.key)" />
            </div>

            <!-- 3. 音轨与背景音乐：仅在真有音频或音乐时才展示，彻底告别空白“未录制音频”占位行 -->
            <div v-for="audio in audioTracks" :key="audio.index" :data-track="`audio-${audio.index}`" class="track audio" :style="{ height: `${trackHeight(`audio-${audio.index}`)}px` }">
              <button class="track-label track-toggle" :style="{ '--track-color': '#67bba6' }" :aria-label="t(audioSetting(audio.index).muted ? 'editor.audioUnmute' : 'editor.audioMute', { label: audio.label })" :aria-pressed="!audioSetting(audio.index).muted" :disabled="exporting" @pointerdown.stop @click.stop="setAudio(audio.index, { muted: !audioSetting(audio.index).muted })">
                <VolumeX v-if="audioSetting(audio.index).muted" :size="13" /><AudioLines v-else :size="13" /><span>{{ audio.label }}</span>
              </button>
              <div class="track-content" @pointerdown="scrub">
                <div class="audio-source-clip" :class="{ muted: audioSetting(audio.index).muted }">
                  <AudioLines :size="13" /><span>{{ audio.label }}</span>
                  <label class="audio-volume" @pointerdown.stop>
                    <input type="range" v-range-style min="0" max="200" step="5" :aria-label="t('editor.audioVolume', { label: audio.label })" :value="Math.round(audioSetting(audio.index).volume * 100)" :disabled="exporting || audioSetting(audio.index).muted" @pointerdown="remember" @input="setAudio(audio.index, { volume: Number(($event.target as HTMLInputElement).value) / 100 }, false)">
                    <output>{{ Math.round(audioSetting(audio.index).volume * 100) }}%</output>
                  </label>
                </div>
                <div v-for="gap in removedRanges" :key="gap.start" class="trim-shade" :style="{ left: `${gap.start / duration * 100}%`, width: `${(gap.end - gap.start) / duration * 100}%` }" />
                <div v-if="snapGuide !== null" class="snap-guide" :style="{ left: `${snapGuide / duration * 100}%` }" />
                <div class="playhead" :style="playheadStyle" />
              </div>
            </div>

            <div v-if="sounds.length" class="track audio sound-lane" data-track="sounds" :style="{ height: `${soundRows * 32 + 4}px` }">
              <div class="track-label"><AudioLines :size="13" /><span>{{ t('sound.track') }}</span></div>
              <div class="track-content" @pointerdown="scrub">
                <div v-for="item in soundLayout" :key="item.sound.id" class="music-bar sound-bar" role="button" tabindex="0" :class="{ chosen: selectedSoundId === item.sound.id, muted: item.sound.muted }" :style="{ left: `${item.start / duration * 100}%`, width: `${(item.end - item.start) / duration * 100}%`, top: `${item.row * 32 + 2}px` }" :title="item.sound.name" :aria-label="item.sound.name" @pointerdown.stop="selectSound(item.sound.id); dragSound($event, item.sound.id, 'move', timelineWidth / duration)" @keydown.enter.stop.prevent="selectSound(item.sound.id)">
                  <WaveformCanvas v-if="item.levels" :levels="item.levels" color="rgba(122, 167, 255, 0.6)" /><span>{{ item.sound.name }}</span>
                  <i class="sound-edge left" @pointerdown.stop="selectSound(item.sound.id); dragSound($event, item.sound.id, 'start', timelineWidth / duration)" /><i class="sound-edge right" @pointerdown.stop="selectSound(item.sound.id); dragSound($event, item.sound.id, 'end', timelineWidth / duration)" />
                </div>
                <div class="playhead" :style="playheadStyle" />
              </div>
            </div>

            <div v-if="project.music" class="track audio music-lane" data-track="music" :style="{ height: `${trackHeight('audio-music')}px` }">
              <div class="track-label"><Music :size="13" /><span>{{ t('editor.music') }}</span></div>
              <div class="track-content"><div class="music-bar" :style="musicBarStyle" :title="project.music.name"><WaveformCanvas v-if="timelineLevels" :levels="timelineLevels" /><span>{{ project.music.name }}</span></div><div class="playhead" :style="playheadStyle" /></div>
            </div>
          </div>
          <div v-if="marqueeStyle" class="timeline-marquee" :style="marqueeStyle" />
        </div>
      </section>
    </template>
    <Teleport to="body">
      <div v-if="fileMenuOpen" class="editor-context-backdrop" @pointerdown="fileMenuOpen = false" @contextmenu.prevent="fileMenuOpen = false">
        <div class="floating-popover" role="menu" :aria-label="t('editor.fileMenu')" :style="popoverPos" @pointerdown.stop>
          <button type="button" role="menuitem" @click="fileMenuOpen = false; openVideo()"><Video :size="14" /><span>{{ t('editor.openRecording') }}</span></button>
          <button type="button" role="menuitem" @click="fileMenuOpen = false; openProject()"><FolderOpen :size="14" /><span>{{ t('editor.openProject') }}</span></button>
          <button type="button" role="menuitem" :disabled="!project" @click="fileMenuOpen = false; saveProject()"><Save :size="14" /><span>{{ t('editor.saveProject') }}</span><kbd>Ctrl+S</kbd></button>
          <div class="popover-divider" />
          <label class="popover-select-row">
            <span>{{ t('editor.previewQuality') }}</span>
            <select :aria-label="t('editor.previewQuality')" v-model="previewQuality" @change="paint">
              <option value="source">{{ t('editor.source') }}</option>
              <option value="720">720p</option>
              <option value="1080">1080p</option>
              <option value="360">360p</option>
            </select>
          </label>
          <button type="button" role="menuitem" @click="fileMenuOpen = false; shortcutHelp = true"><Keyboard :size="14" /><span>{{ t('editor.shortcutList') }}</span></button>
        </div>
      </div>
    </Teleport>
    <Teleport to="body">
      <div v-if="canvasMenuOpen && project" class="editor-context-backdrop" @pointerdown="canvasMenuOpen = false" @contextmenu.prevent="canvasMenuOpen = false">
        <div class="floating-popover canvas-popover" role="dialog" :aria-label="t('editor.canvasSize')" :style="popoverPos" @pointerdown.stop>
          <div class="canvas-pop-header">
            <strong>{{ t('editor.canvasSize') }}</strong>
            <div class="canvas-pop-meta">
              <output>{{ canvasDims.width }} × {{ canvasDims.height }}</output>
              <button type="button" class="canvas-pop-swap" :title="t('editor.canvasSwap')" :aria-label="t('editor.canvasSwap')" @click="swapCanvasOrientation">
                <RefreshCw :size="12" />
              </button>
            </div>
          </div>
          <div class="canvas-pop-grid" role="radiogroup" :aria-label="t('editor.canvasSize')">
            <button
              v-for="item in stageCanvasPresets"
              :key="item.id"
              type="button"
              role="radio"
              class="canvas-pop-card"
              :class="{ active: canvasPresetId === item.id }"
              :aria-checked="canvasPresetId === item.id"
              @click="selectCanvasPreset(item.id)"
            >
              <span class="canvas-pop-glyph" :style="{ width: `${item.gw}px`, height: `${item.gh}px` }" aria-hidden="true" />
              <span>{{ t(item.label) }}</span>
              <small>{{ item.dims }}</small>
            </button>
          </div>
          <div class="popover-divider" />
          <div class="canvas-pop-row">
            <span>{{ t('editor.canvasFitMode') }}</span>
            <div class="canvas-pop-fit" role="radiogroup" :aria-label="t('editor.canvasFitMode')">
              <button type="button" role="radio" :aria-checked="canvasDims.fit === 'contain'" :class="{ active: canvasDims.fit === 'contain' }" @click="remember(); updateCanvas({ fit: 'contain' })">{{ t('editor.canvasFitContain') }}</button>
              <button type="button" role="radio" :aria-checked="canvasDims.fit === 'cover'" :class="{ active: canvasDims.fit === 'cover' }" @click="remember(); updateCanvas({ fit: 'cover' })">{{ t('editor.canvasFitCover') }}</button>
            </div>
          </div>
          <div class="canvas-pop-custom">
            <label>
              <span>{{ t('editor.canvasWidth') }}</span>
              <input type="number" min="256" max="7680" step="2" :value="canvasDims.width" :aria-label="t('editor.canvasWidth')" @focus="remember" @change="setCustomCanvasDim('width', ($event.target as HTMLInputElement).value)">
            </label>
            <span class="canvas-pop-x" aria-hidden="true">×</span>
            <label>
              <span>{{ t('editor.canvasHeight') }}</span>
              <input type="number" min="256" max="7680" step="2" :value="canvasDims.height" :aria-label="t('editor.canvasHeight')" @focus="remember" @change="setCustomCanvasDim('height', ($event.target as HTMLInputElement).value)">
            </label>
          </div>
        </div>
      </div>
    </Teleport>
    <Teleport to="body">
      <div v-if="drawMenuOpen" class="editor-context-backdrop" @pointerdown="drawMenuOpen = false" @contextmenu.prevent="drawMenuOpen = false">
        <div class="floating-popover draw-popover" role="menu" :aria-label="t('editor.annotateMenu')" :style="popoverPos" @pointerdown.stop>
          <button v-for="item in drawTools" :key="item.id" type="button" role="menuitem" :class="{ active: tool === item.id }" @click="drawMenuOpen = false; setTool(item.id)">
            <component :is="item.icon" :size="14" /><span>{{ t(item.label) }}</span>
          </button>
        </div>
      </div>
    </Teleport>
    <Teleport to="body"><div v-if="footageHover" class="footage-hover-preview" role="img" :aria-label="t('editor.screenTrackPreview')" :style="{ left: `${footageHover.x}px`, top: `${footageHover.y}px`, width: `${footageHover.width}px` }"><canvas ref="footageHoverCanvas" :style="{ aspectRatio: `${project?.source.width || 16} / ${project?.source.height || 9}`, visibility: footageHoverReady ? 'visible' : 'hidden' }" /><span v-if="!footageHoverReady" class="hover-loading">{{ t('editor.loadingFrame') }}</span><output>{{ clock(footageHover.time) }}</output></div></Teleport>
    <Teleport to="body"><div v-if="keyMenu" class="editor-context-backdrop" @pointerdown="keyMenu = null" @contextmenu.prevent="keyMenu = null"><div class="editor-context-menu" role="menu" :aria-label="t('editor.keyMenu')" :style="{ left: `${keyMenu.x}px`, top: `${keyMenu.y}px` }" @pointerdown.stop>
      <button role="menuitem" :disabled="selectedKeyIds.length < 2" @click="syncKeyHint('selected')">{{ t('editor.keyMenuSyncSelected', { count: selectedKeyIds.length }) }}</button>
      <button role="menuitem" @click="syncKeyHint('all')">{{ t('editor.keyMenuSyncAll') }}</button>
      <button role="menuitem" @click="syncKeyHint('reset')">{{ t('editor.keyMenuReset') }}</button>
    </div></div></Teleport>
    <Teleport to="body"><div v-if="trackMenu" class="editor-context-backdrop" @pointerdown="trackMenu = null" @contextmenu.prevent="trackMenu = null"><div class="editor-context-menu" role="menu" :aria-label="t('editor.trackMenu')" :style="{ left: `${trackMenu.x}px`, top: `${trackMenu.y}px` }" @pointerdown.stop>
      <input v-if="trackMenu.trackId" class="track-name-input" type="text" maxlength="40" :aria-label="t('editor.trackName')" :value="overlayTrack(trackMenu.trackId)?.name" @change="renameTrack(trackMenu.trackId, ($event.target as HTMLInputElement).value)" @keydown.enter.prevent="($event.target as HTMLInputElement).blur(); trackMenu = null" @keydown.stop>
      <button role="menuitem" :disabled="trackMenu.locked" @click="addTextToTrack(trackMenu.trackId)">{{ t('editor.trackAddText') }}</button>
      <template v-if="trackMenu.trackId">
        <button role="menuitem" :disabled="!canMoveTrack(trackMenu.trackId, 1)" @click="moveTrack(trackMenu.trackId, 1)">{{ t('editor.trackMoveUp') }}</button>
        <button role="menuitem" :disabled="!canMoveTrack(trackMenu.trackId, -1)" @click="moveTrack(trackMenu.trackId, -1)">{{ t('editor.trackMoveDown') }}</button>
        <button role="menuitem" @click="toggleTrackLock(trackMenu.trackId)">{{ trackMenu.locked ? t('editor.trackUnlock') : t('editor.trackLock') }}</button>
        <button role="menuitem" class="danger" @click="deleteTrack(trackMenu.trackId)">{{ t('editor.trackDelete') }}</button>
      </template>
    </div></div></Teleport>
    <div v-if="shortcutHelp" class="editor-modal-backdrop" @click.self="shortcutHelp = false" @keydown.esc.stop="shortcutHelp = false"><div class="editor-modal shortcut-help" role="dialog" aria-modal="true" :aria-label="t('editor.shortcutList')">
      <h2>{{ t('editor.shortcutList') }}</h2>
      <dl><div v-for="row in shortcutRows" :key="row.label"><dt>{{ row.label }}</dt><dd><kbd v-for="key in row.keys" :key="key">{{ key }}</kbd></dd></div></dl>
      <div class="modal-actions"><button ref="shortcutHelpClose" class="primary" @click="shortcutHelp = false">{{ t('editor.close') }}</button></div>
    </div></div>
    <div v-if="exportDialog || exporting" class="editor-modal-backdrop"><div class="editor-modal">
      <h2>{{ exporting ? t('editor.exporting') : t('editor.exportTitle') }}</h2>
      <template v-if="exporting"><progress :value="exportProgress" max="1" /><p>{{ Math.floor(exportProgress * 100) }}% {{ exportProgress >= 1 ? t(exportFormat === 'gif' ? 'editor.convertingToGif' : 'editor.finishingEncodingAndAudio') : t('editor.renderingFrames') }}<template v-if="exportProgress < 1"> · {{ exportTimeLeft }}</template></p><p class="muted">{{ t('editor.theExportIncludesTheCurrent') }}</p><div class="header-actions"><button @click="abortExport">{{ t('editor.cancelExport') }}</button></div></template>
      <template v-else><div class="export-presets" role="group" :aria-label="t('editor.exportPresets')"><button v-for="preset in exportPresets" :key="preset.id" type="button" :class="{ active: activePreset === preset.id }" @click="applyExportPreset(preset)"><strong>{{ t(preset.label) }}</strong><small>{{ preset.resolution === 'source' ? t('editor.sourceSize') : preset.resolution + 'p' }} · {{ preset.fps }} fps</small></button></div>
      <label><span class="parameter-label">{{ t('editor.exportFormat') }}</span><select v-model="exportFormat"><option value="mp4">{{ t('editor.formatMp4') }}</option><option value="gif">{{ t('editor.formatGif') }}</option></select></label><label><span class="parameter-label">{{ t('editor.resolution') }}</span><select v-model="exportResolution"><option v-if="exportFormat === 'mp4'" value="source">{{ t('editor.sourceSize') }}</option><option value="480">480p</option><option value="720">720p</option><option value="1080">1080p</option><template v-if="exportFormat === 'mp4'"><option value="1440">2K · 1440p</option><option value="2160">4K · 2160p</option></template></select></label><label><span class="parameter-label">{{ t('editor.frameRate') }}</span><select v-model.number="exportFps"><option v-for="rate in exportFormat === 'gif' ? [10, 15, 20] : [24, 30, 60]" :key="rate" :value="rate">{{ rate }} fps</option></select></label><p v-if="exportFormat === 'gif'" class="muted">{{ t('editor.gifHint') }}</p><label v-else><span class="parameter-label">{{ t('editor.audio') }}</span><select v-model="exportAudio"><option value="mix">{{ t('editor.mixSystemAudioAndMicrophone') }}</option><option value="separate">{{ t('editor.keepSeparateTracks') }}</option><option value="none">{{ t('editor.noAudio') }}</option></select></label><p v-if="(project?.music || project?.sounds?.length) && exportFormat !== 'gif' && exportAudio !== 'none'" class="muted">{{ t('editor.musicMixNote') }}</p><p class="muted">{{ t('editor.exportCanvasNote', { width: exportOutputDims.width, height: exportOutputDims.height }) }}</p><div class="header-actions"><button @click="exportDialog = false">{{ t('editor.cancel') }}</button><button class="primary" @click="runExport">{{ t('editor.chooseLocationAndExport') }}</button></div></template>
    </div></div>
  </section>
</template>

<script setup lang="ts">
import ParameterBar from "@/shared/components/ParameterBar.vue"
import { vRangeStyle } from "@/shared/ui/range-style"
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { Box, StepBack, StepForward, ChevronDown, PanelLeft, Music, Layers, Circle, MoveUpRight, Highlighter, Grid3x3, PenTool, Plus, Lock, ArrowLeftToLine, ArrowRightToLine, ScissorsLineDashed, FastForward, Focus, VolumeX, Map, Scissors, MousePointer2, Monitor, Video, Scan, MousePointerClick, Keyboard, Type, MoveRight, Move, Rotate3d, RefreshCw, AudioLines, X, Play, Pause, Square, Undo2, Redo2, ZoomIn, FolderOpen, Save, FileOutput, Clapperboard, PanelRight, SlidersHorizontal, Sparkles, Minus, Check, LoaderCircle, CircleCheck, CircleAlert, Clock3, Trash2 } from '@lucide/vue'
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import { isMac } from '@/shared/platform'
import { t, locale } from '@/shared/i18n'
import ShibaLogo from '@/shared/components/ShibaLogo.vue'
import WindowControls from '@/shared/components/WindowControls.vue'
import { handleTitlebarDblClick, startWindowDrag } from '@/shared/windowFrame'
import { createProject, regenerate, renderFrame, renderOutroFrame, applyCutTransitionComposite, sampleFrame, cameraForRect, formatShortcut, setShortcutPlatform, setEngineTranslator, clickLabel, mouseTrackEvents, mouseTrackColor, prepareCursorImages, keyIntervals, cameraCropRect, adjustCameraCrop, type CropHandle, applyAnimationPatch, type AnimationTarget, type AnimationPatch, drawShortcutHint, resolveKeyHint, sampleShortcutKeys, DEFAULT_KEY_HINT_LAYOUT, type ShortcutStyle, type CursorShape, drawCursorShape, applyScene3DPreset, createScene3DClip, applyScene3DClipPreset, frameProjector3D, stageCropRect, adjustStageCrop, cameraForStageRect, displayToSourceNormalized } from '@/shared/editor/engine'
import { clamp, makeId, validateProject, keptSegments, expandTimedSegments, playbackSpeedAt, segmentsDuration, outputToSourceTime, sourceToOutputTime, musicPlayLength, audioVolumes, allAnnotations, findAnnotation, MAX_OVERLAY_TRACKS, type AnnotationClip, setValidationLanguage, KEY_HINT_SCALE_MIN, KEY_HINT_SCALE_MAX, type KeyHintLayout, type EditorProject, type Point, type RawMouseEvent, type RawKeyEvent, defaultScene3D, defaultAutoSfx, DEFAULT_WHOOSH_VOLUME, defaultOutroCard, defaultCanvas, resolveCanvasDimensions, computeVideoContentRect, CANVAS_PRESET_DIMENSIONS, type AutoSfxSettings, type CanvasPresetId, type CanvasSettings, type CutTransition, type OutroCardSettings, type Scene3DClip, type Scene3DClipPreset, type Scene3DPresetId, type Scene3DSettings, type SpeedClip, type ProjectAsset, type CursorSnapshot } from '@/shared/editor/model'
import type { SharpPointerSource } from '@/shared/editor/pointerImage'
import { buildExportSfxWavBase64, collectProjectSfxEvents, createLiveSfxPlayer } from '@/shared/editor/sfx'
import { loadSource, loadProjectFile, saveProjectFile, type EditorSourceInfo } from '@/shared/editor/ipc'
import { exportCanvasVideo } from '@/shared/editor/export'
import { useTrimCutsSnap } from '../editor/trimCutsSnap'
import { useLayerEditing, isShapeTool, layerLabel, type ShapeTool } from '../editor/layerEditing'
import { saveCustomPreset } from '../editor/presets'
import { useBackgroundMusic } from '../editor/backgroundMusic'
import { useSoundClips } from '../editor/soundClips'
import { useSubtitleTrack } from '../editor/subtitleTrack'
import SoundPanel from '../editor/SoundPanel.vue'
import SubtitlePanel from '../editor/SubtitlePanel.vue'
import MediaPanel from '../editor/MediaPanel.vue'
import MusicPanel from '../editor/MusicPanel.vue'
import WaveformCanvas from '../editor/WaveformCanvas.vue'
import { isSystemWallpaper } from '../editor/systemWallpapers'
import LayerInspector from '../editor/LayerInspector.vue'
import Scene3DInspector from '../editor/Scene3DInspector.vue'
import { FLAT_STAGE_POSE, activeLook3D, flattenScene3D } from '@/shared/editor/scene3d'
import ViewCube3D, { type CubeSnapPose } from '../editor/ViewCube3D.vue'
import { bindVideoFrameClock, sourceFrameTime } from '@/shared/editor/video-clock'

const props = withDefaults(defineProps<{ videoPath?: string; mouseDataPath?: string | null }>(), { videoPath: '', mouseDataPath: null })
const trackIcons = { clicks: MousePointerClick, motions: MousePointer2, cameras: ZoomIn, scene3d: Box, speed: FastForward, annotations: Type, keys: Keyboard }
type TrackKind = 'clicks' | 'motions' | 'cameras' | 'scene3d' | 'speed' | 'annotations' | 'keys'
type Selection = { kind: TrackKind; id: string }
const project = ref<EditorProject | null>(null)
// 原始鼠标和按键记录有成千上万条，录好后从不改动：不做响应式，否则每次编辑都要把它们整个遍历一遍，拖动会卡。
watch(project, () => {
  const p = toRaw(project.value)
  if (p) { markRaw(p.originalEvents); markRaw(p.originalKeys) }
}, { flush: 'sync' })
const projectPath = ref('')
const video = ref<HTMLVideoElement | null>(null), canvas = ref<HTMLCanvasElement | null>(null)
const overviewCanvas = ref<HTMLCanvasElement | null>(null), showOverview = ref(localStorage.getItem('editor_show_navigator') === 'true'), overviewZoom = ref(1)
const previewQuality = ref(localStorage.getItem('editor_preview_quality') || '720')
const previewStage = ref<HTMLElement | null>(null), stageSize = ref({ width: 640, height: 360 })
let stageObserver: ResizeObserver | undefined
const time = ref(0), playing = ref(false), videoReady = ref(false), busy = ref(false), dirty = ref(false)
const presentedTime = ref(0), displayRenderTime = ref(0)
let stopFrameClock: (() => void) | undefined
let lastPresentedWallMs = 0
let playbackSmoothRaf = 0
const message = ref(''), messageError = ref(false), toastVisible = ref(false)
let toastTimer: ReturnType<typeof setTimeout> | undefined
const inspector = ref<'scene3d' | 'zoom' | 'cursor' | 'overlay'>('scene3d')
const overlaySubTab = ref<'layer' | 'keys'>('layer')
const fileMenuOpen = ref(false), drawMenuOpen = ref(false), canvasMenuOpen = ref(false)
const fileMenuBtn = ref<HTMLButtonElement | null>(null), drawMenuBtn = ref<HTMLButtonElement | null>(null), canvasMenuBtn = ref<HTMLButtonElement | null>(null)
const popoverPos = ref<Record<string, string>>({})
const showEventTracks = ref(false)
function closePopovers() { fileMenuOpen.value = false; drawMenuOpen.value = false; canvasMenuOpen.value = false }
function toggleFileMenu() {
  drawMenuOpen.value = false; canvasMenuOpen.value = false
  if (fileMenuOpen.value) { fileMenuOpen.value = false; return }
  const rect = fileMenuBtn.value?.getBoundingClientRect()
  if (rect) {
    popoverPos.value = {
      top: `${Math.round(rect.bottom + 6)}px`,
      right: `${Math.max(8, Math.round(window.innerWidth - rect.right))}px`,
    }
  }
  fileMenuOpen.value = true
}
function toggleCanvasMenu() {
  fileMenuOpen.value = false; drawMenuOpen.value = false
  if (canvasMenuOpen.value) { canvasMenuOpen.value = false; return }
  const rect = canvasMenuBtn.value?.getBoundingClientRect()
  if (rect) {
    popoverPos.value = {
      top: `${Math.round(rect.bottom + 6)}px`,
      left: `${Math.max(8, Math.min(window.innerWidth - 310, Math.round(rect.left)))}px`,
    }
  }
  canvasMenuOpen.value = true
}
function toggleDrawMenu() {
  fileMenuOpen.value = false; canvasMenuOpen.value = false
  if (drawMenuOpen.value) { drawMenuOpen.value = false; return }
  const rect = drawMenuBtn.value?.getBoundingClientRect()
  if (rect) {
    popoverPos.value = {
      bottom: `${Math.max(8, Math.round(window.innerHeight - rect.top + 6))}px`,
      left: `${Math.max(8, Math.round(rect.left))}px`,
    }
  }
  drawMenuOpen.value = true
}

// ---------- 输出画布大小与比例（横屏 / 竖屏 / 方形 / 经典 / 超宽 / 自定义） ----------
const canvasDims = computed(() =>
  project.value
    ? resolveCanvasDimensions(project.value)
    : { width: 1920, height: 1080, aspect: 16 / 9, isCustomAspect: false, fit: 'contain' as const },
)
const canvasPresetId = computed<CanvasPresetId>(() => project.value?.canvas?.preset ?? 'source')
const stageCanvasPresets = computed<Array<{ id: CanvasPresetId; label: string; dims: string; gw: number; gh: number }>>(() => {
  const srcW = Math.round(project.value?.source.width || 1920)
  const srcH = Math.round(project.value?.source.height || 1080)
  return [
    { id: 'source', label: 'editor.canvasPresetSourceFull', dims: `${srcW}×${srcH}`, gw: 15, gh: 10 },
    { id: '16:9', label: 'editor.canvasPreset16x9', dims: '1920×1080', gw: 16, gh: 9 },
    { id: '9:16', label: 'editor.canvasPreset9x16', dims: '1080×1920', gw: 9, gh: 16 },
    { id: '1:1', label: 'editor.canvasPreset1x1', dims: '1080×1080', gw: 12, gh: 12 },
    { id: '4:3', label: 'editor.canvasPreset4x3', dims: '1440×1080', gw: 14, gh: 10 },
    { id: '3:4', label: 'editor.canvasPreset3x4', dims: '1080×1440', gw: 10, gh: 14 },
    { id: '21:9', label: 'editor.canvasPreset21x9', dims: '2560×1080', gw: 18, gh: 8 },
  ]
})
const canvasTriggerLabel = computed(() => {
  const id = canvasPresetId.value
  if (id === 'source') return t('editor.canvasPresetSource')
  if (id === '16:9') return t('editor.canvasPreset16x9')
  if (id === '9:16') return t('editor.canvasPreset9x16')
  if (id === '1:1') return t('editor.canvasPreset1x1')
  if (id === '4:3') return t('editor.canvasPreset4x3')
  if (id === '3:4') return t('editor.canvasPreset3x4')
  if (id === '21:9') return t('editor.canvasPreset21x9')
  return `${canvasDims.value.width}×${canvasDims.value.height}`
})
const stageCanvasGlyphStyle = computed(() => {
  const a = canvasDims.value.aspect
  if (a >= 1) return { width: `${Math.round(clamp(10 * a, 10, 16))}px`, height: '10px' }
  return { width: `${Math.round(clamp(13 * a, 7, 11))}px`, height: '13px' }
})
function updateCanvas(patch: Partial<CanvasSettings>) {
  const p = project.value
  if (!p || exporting.value) return
  const base = p.canvas ?? defaultCanvas(p.source)
  const next: CanvasSettings = { ...base, ...patch }
  next.width = clamp(Math.round(next.width / 2) * 2, 256, 7680)
  next.height = clamp(Math.round(next.height / 2) * 2, 256, 7680)
  p.canvas = next
  paint()
}
function selectCanvasPreset(preset: CanvasPresetId) {
  const p = project.value
  if (!p || exporting.value) return
  remember()
  if (preset === 'source') {
    p.canvas = defaultCanvas(p.source)
  } else if (preset === 'custom') {
    const dims = canvasDims.value
    p.canvas = { ...(p.canvas ?? defaultCanvas(p.source)), preset: 'custom', width: dims.width, height: dims.height }
  } else {
    const dim = CANVAS_PRESET_DIMENSIONS[preset]
    p.canvas = { ...(p.canvas ?? defaultCanvas(p.source)), preset, width: dim.width, height: dim.height }
  }
  paint()
}
function swapCanvasOrientation() {
  const p = project.value
  if (!p || exporting.value) return
  remember()
  const { width, height, fit } = canvasDims.value
  const nextW = height, nextH = width
  const matched = (Object.entries(CANVAS_PRESET_DIMENSIONS) as Array<[Exclude<CanvasPresetId, 'source' | 'custom'>, { width: number; height: number }]>)
    .find(([, d]) => d.width === nextW && d.height === nextH)?.[0]
  p.canvas = {
    preset: matched ?? 'custom',
    width: clamp(Math.round(nextW / 2) * 2, 256, 7680),
    height: clamp(Math.round(nextH / 2) * 2, 256, 7680),
    fit,
  }
  paint()
}
function setCustomCanvasDim(field: 'width' | 'height', raw: string) {
  const num = Number(raw)
  if (!Number.isFinite(num)) return
  const clamped = clamp(Math.round(num / 2) * 2, 256, 7680)
  updateCanvas({
    preset: 'custom',
    width: field === 'width' ? clamped : canvasDims.value.width,
    height: field === 'height' ? clamped : canvasDims.value.height,
  })
}
function computeExportSize(p: EditorProject, resolution: string): { width: number; height: number } {
  const dims = resolveCanvasDimensions(p)
  if (resolution === 'source') {
    return {
      width: Math.max(2, Math.floor(dims.width / 2) * 2),
      height: Math.max(2, Math.floor(dims.height / 2) * 2),
    }
  }
  const target = Number(resolution) || Math.min(dims.width, dims.height)
  const shortEdge = Math.min(dims.width, dims.height)
  const maxLong = 7680
  const rawScale = target / Math.max(1, shortEdge)
  const scale = Math.min(rawScale, maxLong / Math.max(1, Math.max(dims.width, dims.height)))
  return {
    width: Math.max(2, Math.floor((dims.width * scale) / 2) * 2),
    height: Math.max(2, Math.floor((dims.height * scale) / 2) * 2),
  }
}
const exportOutputDims = computed(() =>
  project.value ? computeExportSize(project.value, exportResolution.value) : { width: 1920, height: 1080 },
)

const scene3d = computed<Scene3DSettings>(() => project.value?.scene3d ?? defaultScene3D())
const backdropImageName = computed(() => {
  const id = project.value?.scene3d?.backgroundImage
  if (!id) return ''
  return project.value?.assets?.find(asset => asset.id === id)?.name ?? ''
})
const backdropImageAsset = computed(() => project.value?.assets?.find(asset => asset.id === project.value?.scene3d?.backgroundImage))
const activeScene3DPreset = computed<Scene3DPresetId>(() => activeLook3D(project.value?.scene3d))
function updateScene3D(patch: Partial<Scene3DSettings>) {
  const p = project.value
  if (!p || exporting.value) return
  p.scene3d = { ...(p.scene3d ?? defaultScene3D()), ...patch }
  paint()
}
async function chooseScene3DBackdropImage() {
  const p = project.value
  if (!p || exporting.value) return
  const asset = await importSingleImageAsset()
  if (asset) setScene3DBackdropImage(p, asset)
}
async function chooseSystemWallpaper(path: string) {
  const p = project.value
  if (!p || exporting.value || (p.scene3d?.backdrop === 'image' && backdropImageAsset.value?.path === path)) return
  const previous = backdropImageAsset.value, asset = await addImageAssetFromPath(path)
  if (!asset || project.value !== p) return
  setScene3DBackdropImage(p, asset)
  // 一张张试壁纸时，不把试过的都留在素材里；放到画面上用着的、自己导入的不动
  if (previous && previous.id !== asset.id && isSystemWallpaper(previous.path) && !allAnnotations(p).some(clip => clip.asset === previous.id)) p.assets = p.assets?.filter(item => item.id !== previous.id)
}
function setScene3DBackdropImage(p: EditorProject, asset: ProjectAsset) {
  const base = p.scene3d ?? defaultScene3D()
  const wasEnabled = base.enabled
  p.scene3d = {
    ...base,
    enabled: true,
    ...(wasEnabled ? {} : FLAT_STAGE_POSE),
    scale: wasEnabled ? base.scale : Math.min(base.scale || 0.88, 0.88),
    backdrop: 'image',
    backgroundImage: asset.id,
  }
  paint()
}
function clearScene3DBackdropImage() {
  const p = project.value
  if (!p?.scene3d || exporting.value) return
  remember()
  delete p.scene3d.backgroundImage
  if (p.scene3d.backdrop === 'image') p.scene3d.backdrop = 'obsidian'
  paint()
}
function chooseScene3DPreset(id: Exclude<Scene3DPresetId, 'custom'>) {
  const p = project.value
  if (!p || exporting.value) return
  remember()
  p.scene3d = id === 'off' ? flattenScene3D(p.scene3d) : applyScene3DPreset(p.scene3d, id)
  paint()
}
const outroCard = computed<OutroCardSettings>(() => project.value?.outroCard ?? defaultOutroCard(project.value?.name || 'ShibaCast'))
const autoSfx = computed<AutoSfxSettings>(() => project.value?.sfx ?? defaultAutoSfx())
const cutTransitionChoices: Array<{ id: CutTransition; label: string }> = [
  { id: 'none', label: 'editor.cutTransNone' },
  { id: 'slide', label: 'editor.cutTransSlide' },
  { id: 'fade', label: 'editor.cutTransFade' },
  { id: 'zoom', label: 'editor.cutTransZoom' },
]

let outroPreviewRaf = 0
const outroPreviewProgress = ref<number | null>(null)

function updateOutroCard(patch: Partial<OutroCardSettings>) {
  const p = project.value
  if (!p || exporting.value) return
  const prevEnabled = Boolean(p.outroCard?.enabled)
  const next = { ...(p.outroCard ?? defaultOutroCard(p.name)), ...patch }
  p.outroCard = next
  cancelAnimationFrame(outroPreviewRaf)
  if (next.enabled && (!prevEnabled || patch.style !== undefined)) {
    // 刚开启或切换片尾动画风格时，在预览画布上即时播放一次片尾 3D 演示
    video.value?.pause()
    const startAt = performance.now()
    const durMs = Math.min(2400, Math.max(1200, next.duration * 750))
    const step = (now: number) => {
      if (unmounted || !project.value?.outroCard?.enabled) { outroPreviewProgress.value = null; return }
      const u = clamp((now - startAt) / durMs, 0, 1)
      outroPreviewProgress.value = u
      paint()
      if (u < 1) outroPreviewRaf = requestAnimationFrame(step)
    }
    outroPreviewRaf = requestAnimationFrame(step)
  } else if (!next.enabled) {
    outroPreviewProgress.value = null
    paint()
  } else {
    if (outroPreviewProgress.value !== null) outroPreviewProgress.value = 0.85
    paint()
  }
}

function updateAutoSfx(patch: Partial<AutoSfxSettings>) {
  const p = project.value
  if (!p || exporting.value) return
  p.sfx = { ...(p.sfx ?? defaultAutoSfx()), ...patch }
}

function setCutTransition(mode: CutTransition) {
  const p = project.value
  if (!p || exporting.value) return
  remember()
  p.cutTransition = mode
  paint()
}

function addSpeedClipAtPlayhead() {
  const p = project.value
  if (!p || exporting.value) return
  video.value?.pause()
  remember()
  const start = clamp(time.value, 0, Math.max(0, duration.value - 0.3))
  const len = Math.max(0.3, Math.min(2.2, duration.value - start))
  const clip: SpeedClip = {
    id: makeId(),
    start,
    end: start + len,
    speed: 3,
    motionBlur: true,
    origin: 'manual',
    enabled: true,
  }
  ;(p.speedClips ??= []).push(clip)
  p.speedClips.sort((a, b) => a.start - b.start)
  if (p.trackVisibility?.speed === false) p.trackVisibility.speed = true
  selectedItems.value = [{ kind: 'speed', id: clip.id }]
  selection.value = selectedItems.value[0]
  inspector.value = 'zoom'
  inspectorExpanded.value = true
  paint()
}

function updateSelectedSpeedClip(patch: Partial<SpeedClip>) {
  const clip = selectedSpeedClip.value
  if (!clip || exporting.value) return
  remember()
  Object.assign(clip, patch, { origin: 'manual' as const })
  paint()
}

const liveSfxPlayer = createLiveSfxPlayer()
const compiledLiveSfxEvents = computed(() =>
  project.value ? collectProjectSfxEvents(project.value, segments.value) : [],
)
let lastSfxOutTime = -1
let previewTrailCanvas: HTMLCanvasElement | null = null
let previewTrailReady = false
let previewCutOutgoingCanvas: HTMLCanvasElement | null = null
let previewCutJumpAt = -Infinity

function resetScene3D() {
  const p = project.value
  if (!p || exporting.value) return
  remember()
  delete p.scene3d
  paint()
}
function scene3DClipLabel(clip: Scene3DClip) {
  const key = clip.preset && clip.preset !== 'custom'
    ? ({ left: 'editor.scene3dClipLeft', right: 'editor.scene3dClipRight', isometric: 'editor.scene3dClipIso', float: 'editor.scene3dClipFloat', flat: 'editor.scene3dClipFlat' }[clip.preset])
    : null
  return key ? t(key) : `${Math.round(clip.rotateY)}° / ${Math.round(clip.rotateX)}°`
}
function addScene3DClipAtPlayhead() {
  const p = project.value
  if (!p || exporting.value) return
  video.value?.pause()
  remember()
  const start = clamp(time.value, 0, Math.max(0, duration.value - 0.3))
  const len = Math.max(0.3, Math.min(2.4, duration.value - start))
  // 根据已有片段交替左右视角，让连续添加的三维片段自带丰富节奏
  const count = p.scene3dClips?.length ?? 0
  const preset: Exclude<Scene3DClipPreset, 'custom'> = count % 2 === 0 ? 'left' : 'right'
  const clip = createScene3DClip(start, len, preset)
  ;(p.scene3dClips ??= []).push(clip)
  p.scene3dClips.sort((a, b) => a.start - b.start)
  if (p.trackVisibility?.scene3d === false) p.trackVisibility.scene3d = true
  selectedItems.value = [{ kind: 'scene3d', id: clip.id }]
  selection.value = selectedItems.value[0]
  inspector.value = 'scene3d'
  paint()
}
function updateSelectedScene3DClip(patch: Partial<Scene3DClip>) {
  const clip = selectedScene3DClip.value
  if (!clip || exporting.value) return
  Object.assign(clip, patch, { origin: 'manual' as const })
  const maxHalf = (clip.end - clip.start) / 2
  clip.transitionIn = clamp(clip.transitionIn, 0, maxHalf)
  clip.transitionOut = clamp(clip.transitionOut, 0, maxHalf)
  paint()
}
function applySelectedScene3DClipPreset(preset: Exclude<Scene3DClipPreset, 'custom'>) {
  const clip = selectedScene3DClip.value
  if (!clip || exporting.value) return
  remember()
  Object.assign(clip, applyScene3DClipPreset(clip, preset))
  paint()
}

// ---------- 预览区直接拖拽三维旋转 / 录屏位置移动 & 三维导航立方体（ViewCube）交互 ----------
const stageDragMode = ref<'orbit' | 'move'>('orbit')
const isOrbiting3D = ref(false)
const isMovingStage = ref(false)
const stageSnapGuides = ref({ x: false, y: false })
let cubeTweenRaf = 0

const showViewCube3D = computed(() =>
  Boolean(project.value) &&
  (inspector.value === 'scene3d' || Boolean(project.value?.scene3d?.enabled) || Boolean(project.value?.scene3dClips?.length)),
)

const canOrbit3DInPreview = computed(() =>
  tool.value === 'select' &&
  !cropEditing.value &&
  !exporting.value &&
  videoReady.value &&
  (stageDragMode.value === 'move' || inspector.value === 'scene3d' || Boolean(project.value?.scene3d?.enabled) || Boolean(selectedScene3DClip.value)),
)

const editableClipAtPlayhead3D = computed(() => {
  const clip = selectedScene3DClip.value
  if (!clip || !clip.enabled) return undefined
  return presentedTime.value >= clip.start && presentedTime.value <= clip.end ? clip : undefined
})

const cubeDisplayPose = computed(() => {
  const p = project.value
  if (!p) return { rotateX: 0, rotateY: 0, rotateZ: 0, orthographic: false, enabled: false }
  const proj = frameProjector3D(p, displayRenderTime.value, 1920, 1080)
  if (proj) {
    return {
      rotateX: proj.pose.rotateX,
      rotateY: proj.pose.rotateY,
      rotateZ: proj.pose.rotateZ,
      orthographic: proj.pose.orthographic,
      enabled: true,
    }
  }
  return {
    rotateX: 0,
    rotateY: 0,
    rotateZ: 0,
    orthographic: Boolean(p.scene3d?.orthographic),
    enabled: false,
  }
})

/** 播放位置正处在放大镜头里，固定角度被自动减弱了：面板上说明一下，免得以为没生效。 */
const scene3dSoftened = computed(() => {
  const scene = project.value?.scene3d
  if (!scene?.enabled || (scene.motion ?? 'none') !== 'none' || editableClipAtPlayhead3D.value) return false
  return scene.straightenOnZoom && activeScene3DPreset.value !== 'off' && sampleFrame(project.value!, displayRenderTime.value).camera.zoom > 1.05
})
/** 切到三维面板时收起放大框，否则在画面上拖动调的是放大框，不是角度。 */
function openScene3DTab() {
  inspector.value = 'scene3d'
  if (cropEditing.value) { cropEditing.value = false; paint() }
}
function writeInteractivePose3D(next: { rotateX: number; rotateY: number; rotateZ?: number; orthographic?: boolean; stopAutoMotion?: boolean }) {
  const p = project.value
  if (!p || exporting.value) return
  const clip = editableClipAtPlayhead3D.value
  if (clip) {
    clip.preset = 'custom'
    clip.origin = 'manual'
    clip.rotateX = clamp(next.rotateX, -45, 45)
    clip.rotateY = clamp(next.rotateY, -45, 45)
    if (next.rotateZ !== undefined) clip.rotateZ = clamp(next.rotateZ, -30, 30)
    if (next.orthographic !== undefined) clip.orthographic = next.orthographic
    paint()
    return
  }
  const base = p.scene3d ?? defaultScene3D()
  const motion = next.stopAutoMotion
    ? 'none'
    : (base.motion === 'orbit' ? 'orbit' : 'none')
  p.scene3d = {
    ...base,
    enabled: true,
    preset: 'custom',
    motion,
    rotateX: clamp(next.rotateX, -45, 45),
    rotateY: clamp(next.rotateY, -45, 45),
    rotateZ: next.rotateZ !== undefined ? clamp(next.rotateZ, -30, 30) : base.rotateZ,
    orthographic: next.orthographic !== undefined ? next.orthographic : base.orthographic,
  }
  paint()
}

function applyInteractiveDragPose3D(pose: { rotateX: number; rotateY: number }) {
  cancelAnimationFrame(cubeTweenRaf)
  writeInteractivePose3D({ rotateX: pose.rotateX, rotateY: pose.rotateY })
}

function tweenToPose3D(target: CubeSnapPose) {
  const p = project.value
  if (!p || exporting.value) return
  cancelAnimationFrame(cubeTweenRaf)
  video.value?.pause()
  remember()
  const from = cubeDisplayPose.value
  const startX = from.enabled ? from.rotateX : 0
  const startY = from.enabled ? from.rotateY : 0
  const startZ = from.enabled ? from.rotateZ : 0
  const startAt = performance.now()
  const dur = 190

  const step = (now: number) => {
    if (unmounted) return
    const raw = clamp((now - startAt) / dur, 0, 1)
    const eased = 1 - Math.pow(1 - raw, 3)
    writeInteractivePose3D({
      rotateX: Number((startX + (target.rotateX - startX) * eased).toFixed(2)),
      rotateY: Number((startY + (target.rotateY - startY) * eased).toFixed(2)),
      rotateZ: Number((startZ + (target.rotateZ - startZ) * eased).toFixed(2)),
      orthographic: target.orthographic,
      stopAutoMotion: true,
    })
    if (raw < 1) cubeTweenRaf = requestAnimationFrame(step)
  }
  cubeTweenRaf = requestAnimationFrame(step)
}

function startPreview3DOrbit(e: PointerEvent) {
  const p = project.value
  if (!p || exporting.value || e.button !== 0) return
  cancelAnimationFrame(cubeTweenRaf)
  const startClientX = e.clientX
  const startClientY = e.clientY
  const initial = cubeDisplayPose.value
  const baseX = initial.enabled ? initial.rotateX : 0
  const baseY = initial.enabled ? initial.rotateY : 0
  let moved = false

  startPointerOperation(
    ev => {
      const dx = ev.clientX - startClientX
      const dy = ev.clientY - startClientY
      if (!moved && Math.hypot(dx, dy) < 3) return
      if (!moved) {
        moved = true
        isOrbiting3D.value = true
        video.value?.pause()
        remember()
      }
      let nextY = clamp(baseY + dx * 0.22, -45, 45)
      let nextX = clamp(baseX - dy * 0.22, -45, 45)
      if (ev.shiftKey) {
        nextY = Math.round(nextY / 5) * 5
        nextX = Math.round(nextX / 5) * 5
      } else {
        nextY = Math.round(nextY * 2) / 2
        nextX = Math.round(nextX * 2) / 2
        // 快转正时自动吸附，不用一点点对齐；按住 Alt 可以微调
        if (!ev.altKey) {
          if (Math.abs(nextY) < 2.5) nextY = 0
          if (Math.abs(nextX) < 2.5) nextX = 0
        }
      }
      writeInteractivePose3D({ rotateX: nextX, rotateY: nextY })
    },
    () => {
      isOrbiting3D.value = false
    },
  )
}

const hasStageOffset = computed(() => {
  const p = project.value
  if (!p) return false
  const clip = editableClipAtPlayhead3D.value
  const ox = clip?.offsetX ?? p.scene3d?.offsetX ?? 0
  const oy = clip?.offsetY ?? p.scene3d?.offsetY ?? 0
  return Math.abs(ox) > 0.004 || Math.abs(oy) > 0.004
})

function writeInteractiveStageOffset(offsetX: number, offsetY: number) {
  const p = project.value
  if (!p || exporting.value) return
  const clip = editableClipAtPlayhead3D.value
  if (clip) {
    clip.preset = 'custom'
    clip.origin = 'manual'
    clip.offsetX = clamp(Number(offsetX.toFixed(4)), -0.75, 0.75)
    clip.offsetY = clamp(Number(offsetY.toFixed(4)), -0.75, 0.75)
    paint()
    return
  }
  const base = p.scene3d ?? defaultScene3D()
  const wasEnabled = base.enabled
  p.scene3d = {
    ...base,
    enabled: true,
    ...(wasEnabled ? {} : FLAT_STAGE_POSE),
    offsetX: clamp(Number(offsetX.toFixed(4)), -0.75, 0.75),
    offsetY: clamp(Number(offsetY.toFixed(4)), -0.75, 0.75),
  }
  paint()
}

function resetStageOffset() {
  if (!project.value || exporting.value || !hasStageOffset.value) return
  video.value?.pause()
  remember()
  writeInteractiveStageOffset(0, 0)
}

function startPreviewStageMove(e: PointerEvent) {
  const p = project.value, el = canvas.value
  if (!p || !el || exporting.value) return
  cancelAnimationFrame(cubeTweenRaf)
  const rect = el.getBoundingClientRect()
  if (rect.width < 10 || rect.height < 10) return
  const startClientX = e.clientX
  const startClientY = e.clientY
  const clip = editableClipAtPlayhead3D.value
  const baseOx = clip?.offsetX ?? p.scene3d?.offsetX ?? 0
  const baseOy = clip?.offsetY ?? p.scene3d?.offsetY ?? 0
  let moved = false

  startPointerOperation(
    ev => {
      const dx = ev.clientX - startClientX
      const dy = ev.clientY - startClientY
      if (!moved && Math.hypot(dx, dy) < 3) return
      if (!moved) {
        moved = true
        isMovingStage.value = true
        video.value?.pause()
        remember()
      }
      let nextX = clamp(baseOx + dx / rect.width, -0.75, 0.75)
      let nextY = clamp(baseOy + dy / rect.height, -0.75, 0.75)
      if (ev.shiftKey) {
        if (Math.abs(dx) >= Math.abs(dy)) nextY = baseOy
        else nextX = baseOx
      }
      let snapX = false, snapY = false
      if (!ev.altKey) {
        if (Math.abs(nextX) < 0.014) { nextX = 0; snapX = true }
        if (Math.abs(nextY) < 0.014) { nextY = 0; snapY = true }
      }
      stageSnapGuides.value = { x: snapX, y: snapY }
      writeInteractiveStageOffset(nextX, nextY)
    },
    () => {
      isMovingStage.value = false
      stageSnapGuides.value = { x: false, y: false }
    },
  )
}
function toggleScene3DQuick() {
  const p = project.value
  if (!p || exporting.value) return
  inspector.value = 'scene3d'
  inspectorExpanded.value = true
  remember()
  if (p.scene3d?.enabled) {
    p.scene3d.enabled = false
    p.scene3d.preset = 'off'
  } else {
    const preset = p.scene3d?.preset && p.scene3d.preset !== 'off' && p.scene3d.preset !== 'custom' ? p.scene3d.preset : 'left'
    p.scene3d = p.scene3d?.preset === 'custom' ? { ...p.scene3d, enabled: true } : applyScene3DPreset(p.scene3d, preset)
  }
  paint()
}
const inspectorExpanded = ref(false), timelineHeight = ref(204), savingDraft = ref(false), draftSaved = ref(false)
const workspace = ref<HTMLElement | null>(null), workspaceHeight = ref(window.innerHeight * .5)
const navigationPreviewHeight = ref(clamp(Number(localStorage.getItem('editor_navigation_height')) || 200, 120, 600))
const navigationOverviewHeight = computed(() => clamp(navigationPreviewHeight.value, 120, Math.max(120, (compactWorkspace.value ? window.innerHeight - 140 : workspaceHeight.value) - 150)))
const navigationWidth = ref(clamp(Number(localStorage.getItem('editor_navigation_width')) || 200, 150, 360))
const navigationExpanded = ref(false), compactWorkspace = ref(window.innerWidth <= 800)
let workspaceObserver: ResizeObserver | undefined
const inspectorWidth = ref(clamp(Number(localStorage.getItem('editor_inspector_width')) || 300, 220, 560))
const selection = ref<Selection | null>(null), selectedItems = ref<Selection[]>([])
const marquee = ref<{ startX: number; startY: number; endX: number; endY: number } | null>(null)
let cancelMarquee: (() => void) | undefined
const animationTarget = computed<AnimationTarget>(() => inspector.value === 'cursor' ? 'motions' : 'cameras')
const animationDraft = ref<EditorProject['settings']>({ style: 'natural', zoom: 1.8, transitionDuration: .45, cameraSafeZone: .6, cameraMode: 'hold', holdDuration: 1.5, movementDuration: .4, movementSpeed: 0, easing: 'easeInOut', preserveOriginal: false })
const draftFields = ref<Set<keyof AnimationPatch>>(new Set())
const activeDraftFields = computed(() => [...draftFields.value].filter(key => (animationTarget.value === 'cameras' ? ['style', 'zoom', 'transitionDuration', 'cameraAdvance', 'easing', 'cameraSafeZone', 'cameraMode', 'holdDuration'] : ['style', 'movementDuration', 'movementSpeed', 'easing', 'preserveOriginal']).includes(key)))
const selectedDraftFields = computed(() => activeDraftFields.value.filter(key => (animationTarget.value === 'cameras' ? ['zoom', 'transitionDuration', 'cameraAdvance', 'easing'] : ['movementDuration', 'movementSpeed', 'easing']).includes(key)))
const selectedAnimationIds = computed(() => selectedItems.value.filter(item => item.kind === animationTarget.value && project.value?.[animationTarget.value].some(clip => clip.id === item.id)).map(item => item.id))
const marqueeStyle = computed(() => marquee.value ? { left: `${Math.min(marquee.value.startX, marquee.value.endX)}px`, top: `${Math.min(marquee.value.startY, marquee.value.endY)}px`, width: `${Math.abs(marquee.value.endX - marquee.value.startX)}px`, height: `${Math.abs(marquee.value.endY - marquee.value.startY)}px` } : null)
const cropEditing = ref(false)
const tool = ref<'select' | 'zoom' | 'text' | ShapeTool | 'pen'>('select')
// 预览区上方的绘制工具（更多形状和标注在左侧媒体栏里）
const drawTools: { id: ShapeTool | 'pen'; label: string; icon: typeof Square }[] = [
  { id: 'card', label: 'tool.card', icon: Focus },
  { id: 'rect', label: 'tool.rect', icon: Square }, { id: 'ellipse', label: 'tool.ellipse', icon: Circle }, { id: 'arrow', label: 'tool.arrow', icon: MoveUpRight },
  { id: 'highlight', label: 'tool.highlight', icon: Highlighter }, { id: 'mosaic', label: 'tool.mosaic', icon: Grid3x3 }, { id: 'pen', label: 'tool.pen', icon: PenTool },
]
const isDrawToolActive = computed(() => drawTools.some(item => item.id === tool.value))
const activeDrawToolIcon = computed(() => drawTools.find(item => item.id === tool.value)?.icon ?? PenTool)

const cameraStyleOptions = [
  { value: 'conservative' as const, label: 'editor.styleGentle' },
  { value: 'natural' as const, label: 'editor.styleStandard' },
  { value: 'lively' as const, label: 'editor.styleDynamic' },
]
const motionModeOptions = [
  { id: 'conservative' as const, label: 'editor.styleGentle' },
  { id: 'natural' as const, label: 'editor.styleStandard' },
  { id: 'lively' as const, label: 'editor.styleDynamic' },
  { id: 'original' as const, label: 'editor.pathOriginal' },
]
const activeMotionMode = computed(() => project.value?.settings.preserveOriginal ? 'original' : (project.value?.settings.style ?? 'natural'))
const selectedCameraIds = computed(() => selectedItems.value.filter(item => item.kind === 'cameras' && project.value?.cameras.some(c => c.id === item.id)).map(item => item.id))
const activeCameraZoom = computed(() => selectedCamera.value?.zoom ?? project.value?.settings.zoom ?? 1.8)

function applyCameraStyleLive(style: 'conservative' | 'natural' | 'lively') {
  const presets = {
    conservative: { style, zoom: 1.4, transitionDuration: 0.6, holdDuration: 1.5, easing: 'easeInOut' as const },
    natural: { style, zoom: 1.8, transitionDuration: 0.45, holdDuration: 1.8, easing: 'easeInOut' as const },
    lively: { style, zoom: 2.2, transitionDuration: 0.3, holdDuration: 1.1, easing: 'spring' as const },
  }
  remember()
  updateCameraPatchLive(presets[style], true)
}
function updateCameraZoomLive(zoom: number) {
  updateCameraPatchLive({ zoom })
}
function updateCameraPatchLive(patch: AnimationPatch, forceAll = false) {
  const p = project.value
  if (!p || exporting.value) return
  try {
    const scope = !forceAll && selectedCameraIds.value.length ? selectedCameraIds.value : undefined
    project.value = applyAnimationPatch(p, 'cameras', patch, scope)
    paint()
  } catch (error) { notify(String(error), true) }
}
function applyMotionModeLive(mode: 'conservative' | 'natural' | 'lively' | 'original') {
  remember()
  if (mode === 'original') {
    updateMotionPatchLive({ preserveOriginal: true })
    return
  }
  const presets = {
    conservative: { style: mode, preserveOriginal: false, movementDuration: 0.45, movementSpeed: 0, easing: 'easeInOut' as const },
    natural: { style: mode, preserveOriginal: false, movementDuration: 0.35, movementSpeed: 0, easing: 'easeInOut' as const },
    lively: { style: mode, preserveOriginal: false, movementDuration: 0.22, movementSpeed: 0, easing: 'spring' as const },
  }
  updateMotionPatchLive(presets[mode])
}
function updateMotionPatchLive(patch: AnimationPatch) {
  const p = project.value
  if (!p || exporting.value) return
  try {
    project.value = applyAnimationPatch(p, 'motions', patch, undefined)
    paint()
  } catch (error) { notify(String(error), true) }
}
// 左侧面板的标签：导航（原来的全景和选中信息）和媒体栏的五页
type LeftTab = 'navigator' | 'text' | 'shape' | 'mark' | 'assets' | 'subtitle' | 'music'
const leftTabs: { id: LeftTab; label: string }[] = [
  { id: 'navigator', label: 'media.tabNavigator' }, { id: 'text', label: 'media.tabText' }, { id: 'shape', label: 'media.tabShape' }, { id: 'mark', label: 'media.tabMark' }, { id: 'assets', label: 'media.tabAssets' }, { id: 'subtitle', label: 'subtitle.tab' }, { id: 'music', label: 'media.tabMusic' },
]
const leftTab = ref<LeftTab>('navigator')
watch(leftTab, () => nextTick(paint))
const drawing = ref<{ start: Point; end: Point } | null>(null)
const timelineZoom = ref(100), thumbnails = ref<{ id: string; time: number; src: string }[]>([])
const trackLabelWidth = ref(clamp(Number(localStorage.getItem('editor_track_label_width')) || 88, 72, 260))
const trackHeights = ref<Record<string, number>>(readTrackHeights())
const timelineScroll = ref<HTMLElement | null>(null)
const timelineRuler = ref<HTMLDivElement | null>(null)
function syncTimelineRuler() { if (timelineRuler.value && timelineScroll.value) timelineRuler.value.scrollLeft = timelineScroll.value.scrollLeft }
const timelineViewport = ref(0)
let timelineObserver: ResizeObserver | undefined
const shortcutStyles: { value: ShortcutStyle; label: string }[] = [
  { value: 'dark', label: t('editor.darkPill') }, { value: 'keycaps-dark', label: t('editor.darkKeycaps') },
  { value: 'keycaps-light', label: t('editor.lightKeycaps') }, { value: 'minimal', label: t('editor.minimalText') },
  { value: 'glass', label: t('editor.styleGlass') }, { value: 'gradient', label: t('editor.styleGradient') },
  { value: 'neon', label: t('editor.styleNeon') }, { value: 'keycaps-3d', label: t('editor.styleKeycaps3d') },
  { value: 'keycaps-accent', label: t('editor.styleKeycapsAccent') }, { value: 'outline', label: t('editor.styleOutline') },
  { value: 'keycaps-pbt', label: t('editor.styleKeycapsPbt') }, { value: 'keycaps-mech', label: t('editor.styleKeycapsMech') },
  { value: 'keycaps-rgb', label: t('editor.styleKeycapsRgb') }, { value: 'keycaps-crystal', label: t('editor.styleKeycapsCrystal') },
  { value: 'keycaps-candy', label: t('editor.styleKeycapsCandy') }, { value: 'keycaps-metal', label: t('editor.styleKeycapsMetal') },
  { value: 'keycaps-pixel', label: t('editor.styleKeycapsPixel') },
]
const cursorShapes: { value: CursorShape; label: string }[] = [
  { value: 'system', label: t('editor.recordedSystemCursor') }, { value: 'arrow', label: t('editor.arrow') },
  { value: 'circle', label: t('editor.dot') }, { value: 'crosshair', label: t('editor.crosshair') },
  { value: 'arrow-3d', label: t('editor.cursorArrow3d') }, { value: 'hand-3d', label: t('editor.cursorHand3d') },
  { value: 'mouse-3d', label: t('editor.cursorMouse3d') }, { value: 'orb', label: t('editor.cursorOrb') },
  { value: 'arrow-neon', label: t('editor.cursorNeon') }, { value: 'arrow-pixel', label: t('editor.cursorPixel') },
]
function chooseCursorShape(shape: CursorShape) {
  const p = project.value
  if (!p || exporting.value || p.cursor.shape === shape) return
  remember(); p.cursor.shape = shape
}
function chooseShortcutStyle(style: ShortcutStyle) {
  const p = project.value
  if (!p || exporting.value || activeKeyStyle.value === style) return
  remember()
  // 选中了快捷键时只改选中的，否则改全部
  if (selectedKeyIds.value.length) { const overrides = (p.keyHintOverrides ||= {}); for (const id of selectedKeyIds.value) overrides[id] = { ...overrides[id], style } }
  else p.cursor.keyHintStyle = style
  paint()
}
// ---------- 快捷键提示的位置和大小 ----------
// 没有选中快捷键时调整的是全局设置；在时间轴上选中了某几个快捷键时，只调整它们自己的单独设置。
const selectedKeyIds = computed(() => selectedItems.value.filter(item => item.kind === 'keys').map(item => item.id))
/** 当前画面上显示的提示属于哪一次按键；没有按键时是选中的第一个快捷键。 */
const shownKeyOwner = ref<string | undefined>()
const keyHintOwner = computed(() => selectedKeyIds.value[0] ?? shownKeyOwner.value)
const activeKeyStyle = computed(() => project.value ? resolveKeyHint(project.value, selectedKeyIds.value[0]).style : 'dark')
const keyHintEditing = computed(() => !!project.value?.cursor.keyHints && tool.value === 'select' && !cropEditing.value && !exporting.value
  && ((inspector.value === 'overlay' && overlaySubTab.value === 'keys') || selectedKeyIds.value.length > 0))
/** 提示在预览画面里的位置（百分比），用来摆放可拖动的框。 */
const keyHintBox = ref<{ left: string; top: string; width: string; height: string } | null>(null)
function currentKeyHintLayout(): KeyHintLayout {
  return project.value ? resolveKeyHint(project.value, keyHintOwner.value).layout ?? DEFAULT_KEY_HINT_LAYOUT : DEFAULT_KEY_HINT_LAYOUT
}
function applyKeyHint(patch: Partial<KeyHintLayout>) {
  const p = project.value
  if (!p) return
  const next = { ...currentKeyHintLayout(), ...patch }
  next.x = clamp(next.x); next.y = clamp(next.y); next.scale = clamp(next.scale, KEY_HINT_SCALE_MIN, KEY_HINT_SCALE_MAX)
  if (selectedKeyIds.value.length) { const overrides = (p.keyHintOverrides ||= {}); for (const id of selectedKeyIds.value) overrides[id] = { ...overrides[id], ...next } }
  else p.cursor.keyHintLayout = next
  paint()
}
function resetKeyHint() {
  const p = project.value
  if (!p || exporting.value) return
  remember()
  if (selectedKeyIds.value.length) {
    for (const id of selectedKeyIds.value) delete p.keyHintOverrides?.[id]
    if (p.keyHintOverrides && !Object.keys(p.keyHintOverrides).length) delete p.keyHintOverrides
  } else delete p.cursor.keyHintLayout
  paint()
}
const keyHintScalePercent = computed({
  get: () => { void project.value?.cursor.keyHintLayout; void project.value?.keyHintOverrides; return Math.round(currentKeyHintLayout().scale * 100) },
  set: value => applyKeyHint({ scale: value / 100 }),
})
/** 在画完一帧之后调用：算出提示框的位置；当前没有按键时画一个半透明的示例，方便摆位置。 */
function updateKeyHintBox(ctx: CanvasRenderingContext2D, p: EditorProject, width: number, height: number, renderTime = presentedTime.value) {
  if (!keyHintEditing.value) { keyHintBox.value = null; return }
  const frame = sampleFrame(p, renderTime)
  shownKeyOwner.value = frame.keyOwner
  const owner = frame.keys.length ? frame.keyOwner : keyHintOwner.value, hint = resolveKeyHint(p, owner)
  let rect
  if (frame.keys.length) rect = drawShortcutHint(ctx, frame.keys, hint.style, width, height, hint.layout, true)
  else { ctx.save(); ctx.globalAlpha = .55; rect = drawShortcutHint(ctx, sampleShortcutKeys(), hint.style, width, height, hint.layout); ctx.restore() }
  keyHintBox.value = rect ? { left: `${rect.x / width * 100}%`, top: `${rect.y / height * 100}%`, width: `${rect.width / width * 100}%`, height: `${rect.height / height * 100}%` } : null
}
// 在挂载后才开始监听：这里引用的一些状态声明在后面
onMounted(() => { watch(keyHintEditing, () => nextTick(paint)) })
function dragKeyHint(e: PointerEvent) {
  const frame = canvas.value?.getBoundingClientRect()
  if (!frame || exporting.value) return
  video.value?.pause(); remember()
  const start = currentKeyHintLayout()
  startPointerOperation(event => {
    let x = start.x + (event.clientX - e.clientX) / frame.width
    // 靠近水平居中时对齐到正中
    if (!event.altKey && Math.abs(x - 0.5) < 0.012) x = 0.5
    applyKeyHint({ x, y: start.y + (event.clientY - e.clientY) / frame.height })
  })
}
function scaleKeyHint(e: PointerEvent) {
  const box = (e.currentTarget as HTMLElement).parentElement?.getBoundingClientRect()
  if (!box || exporting.value) return
  video.value?.pause(); remember()
  // 以提示的底边中点为基准缩放（位置记录的就是这个点）
  const anchor = { x: box.left + box.width / 2, y: box.bottom }, start = currentKeyHintLayout().scale
  const reach = Math.max(8, Math.hypot(e.clientX - anchor.x, e.clientY - anchor.y))
  startPointerOperation(event => applyKeyHint({ scale: start * Math.hypot(event.clientX - anchor.x, event.clientY - anchor.y) / reach }))
}
let lastKeyHintWheel = 0
function wheelKeyHint(e: WheelEvent) {
  if (exporting.value) return
  // 连续滚动只记一步撤销
  if (performance.now() - lastKeyHintWheel > 600) remember()
  lastKeyHintWheel = performance.now()
  applyKeyHint({ scale: currentKeyHintLayout().scale * (e.deltaY < 0 ? 1.06 : 1 / 1.06) })
}
function nudgeKeyHint(e: KeyboardEvent) {
  const step = e.shiftKey ? 0.05 : 0.01
  const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
  if (!move || exporting.value) return
  e.preventDefault(); e.stopPropagation(); remember()
  const layout = currentKeyHintLayout()
  applyKeyHint({ x: layout.x + move[0], y: layout.y + move[1] })
}
// 时间轴上快捷键的右键菜单：把这一个的位置、大小和样式同步给其它快捷键
const keyMenu = ref<{ x: number; y: number; id: string } | null>(null)
function openKeyMenu(e: MouseEvent, kind: TrackKind, id: string) {
  if (kind !== 'keys' || exporting.value) return
  // 右键点的不在已选范围内时，先改成只选它
  if (!isSelected(kind, id)) selectItem(kind, id)
  keyMenu.value = { x: Math.min(e.clientX, window.innerWidth - 300), y: Math.min(e.clientY, window.innerHeight - 130), id }
}
function syncKeyHint(scope: 'selected' | 'all' | 'reset') {
  const p = project.value, menu = keyMenu.value
  keyMenu.value = null
  if (!p || !menu || exporting.value) return
  remember()
  const source = resolveKeyHint(p, menu.id), layout = source.layout ?? DEFAULT_KEY_HINT_LAYOUT
  if (scope === 'all') {
    // 全部同步：直接变成全局设置，个别设置不再需要
    p.cursor.keyHintLayout = { ...layout }; p.cursor.keyHintStyle = source.style; delete p.keyHintOverrides
  } else if (scope === 'selected') {
    const overrides = (p.keyHintOverrides ||= {})
    for (const id of selectedKeyIds.value) overrides[id] = { ...layout, style: source.style }
  } else {
    for (const id of new Set([menu.id, ...selectedKeyIds.value])) delete p.keyHintOverrides?.[id]
    if (p.keyHintOverrides && !Object.keys(p.keyHintOverrides).length) delete p.keyHintOverrides
  }
  paint()
}
// ---------- 样式卡片：平时是弹起的样子，鼠标移上去演示一次按下和弹起 ----------
function prepareSample(element: HTMLCanvasElement) {
  const width = Math.max(80, element.clientWidth), height = 64, dpr = window.devicePixelRatio || 1
  element.width = Math.round(width * dpr); element.height = Math.round(height * dpr)
  const ctx = element.getContext('2d')
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0)
  return { ctx, width, height }
}
function paintStyleSample(element: HTMLCanvasElement, style: ShortcutStyle, press: number) {
  const { ctx, width, height } = prepareSample(element)
  if (ctx) drawShortcutHint(ctx, sampleShortcutKeys(), style, width, height, { x: 0.5, y: 0.7, scale: 1 }, false, () => press)
}
function paintCursorSample(element: HTMLCanvasElement, shape: CursorShape, press: number) {
  const { ctx, width, height } = prepareSample(element)
  if (!ctx) return
  const size = 30, centered = shape === 'circle' || shape === 'crosshair' || shape === 'orb'
  ctx.translate(width / 2 - (centered ? 0 : shape === 'mouse-3d' ? size * .88 : shape === 'hand-3d' ? size * .15 : size * .42), height / 2 - (centered ? 0 : shape === 'hand-3d' ? size * .66 : shape === 'mouse-3d' ? size * .9 : size * .56))
  ctx.shadowColor = '#00000099'; ctx.shadowBlur = size / 3; ctx.shadowOffsetY = size / 8
  drawCursorShape(ctx, shape, size, project.value?.cursor.color ?? '#ffffff', { left: press, right: 0, middle: 0 })
}
// 界面每次刷新（播放时每帧）都会走到这里：内容和宽度没变就不重画，也不会打断正在演示的动画
function drawSample(element: unknown, look: string, draw: (element: HTMLCanvasElement) => void) {
  if (!(element instanceof HTMLCanvasElement)) return
  void nextTick(() => {
    const drawn = `${look}|${element.clientWidth}|${window.devicePixelRatio}`
    if (!element.isConnected || element.dataset.drawn === drawn) return
    element.dataset.drawn = drawn; draw(element)
  })
}
const drawStyleSample = (element: unknown, style: ShortcutStyle) => drawSample(element, `${style}|${sampleShortcutKeys()}`, el => paintStyleSample(el, style, 0))
const drawCursorSample = (element: unknown, shape: CursorShape) => drawSample(element, `${shape}|${project.value?.cursor.color}`, el => paintCursorSample(el, shape, 0))
let sampleRun = 0
function playSample(event: PointerEvent, draw: (element: HTMLCanvasElement, press: number) => void) {
  const element = (event.currentTarget as HTMLElement).querySelector('canvas')
  if (!element || exporting.value) return
  const run = ++sampleRun, started = performance.now()
  const step = (now: number) => {
    if (!element.isConnected || unmounted) return
    // 80 毫秒按下，停 260 毫秒，再用 160 毫秒弹起；移到别的卡片上时直接回到弹起
    const at = now - started, press = run !== sampleRun ? 0 : at < 340 ? clamp(at / 80) : clamp(1 - (at - 340) / 160)
    draw(element, press)
    if (run === sampleRun && at < 500) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}
const clickEffectSides = [{ value: 'left' as const, label: t('editor.leftButton') }, { value: 'right' as const, label: t('editor.rightButton') }]
const undoStack = ref<string[]>([]), redoStack = ref<string[]>([])
const exportDialog = ref(false), exporting = ref(false), exportProgress = ref(0)
const exportResolution = ref('source'), exportFps = ref(30), exportAudio = ref<'mix' | 'separate' | 'none'>('mix')
// 导出格式和预设。上次用的设置记在本机，下次打开导出窗口时沿用。
const exportFormat = ref<'mp4' | 'gif'>('mp4')
interface ExportPreset { id: string; label: string; format: 'mp4' | 'gif'; resolution: string; fps: number }
const exportPresets: ExportPreset[] = [
  { id: 'quality', label: 'editor.presetQuality', format: 'mp4', resolution: 'source', fps: 60 },
  { id: 'balanced', label: 'editor.presetBalanced', format: 'mp4', resolution: '1080', fps: 30 },
  { id: 'small', label: 'editor.presetSmall', format: 'mp4', resolution: '720', fps: 24 },
  { id: 'gif', label: 'editor.presetGif', format: 'gif', resolution: '720', fps: 15 },
]
const activePreset = computed(() => exportPresets.find(preset => preset.format === exportFormat.value && preset.resolution === exportResolution.value && preset.fps === exportFps.value)?.id)
function applyExportPreset(preset: ExportPreset) { exportFormat.value = preset.format; exportResolution.value = preset.resolution; exportFps.value = preset.fps }
let exportSettingsRestored = false
try {
  const saved = JSON.parse(localStorage.getItem('editor_export_settings') || 'null')
  if (saved && (saved.format === 'mp4' || saved.format === 'gif') && typeof saved.resolution === 'string' && Number.isFinite(saved.fps)) {
    exportFormat.value = saved.format; exportResolution.value = saved.resolution; exportFps.value = saved.fps
    if (['mix', 'separate', 'none'].includes(saved.audio)) exportAudio.value = saved.audio
    exportSettingsRestored = true
  }
} catch { /* 设置损坏时用默认值 */ }
// 换格式时，把不适用的分辨率和帧率换成该格式的常用值
watch(exportFormat, format => {
  const rates = format === 'gif' ? [10, 15, 20] : [24, 30, 60]
  if (!rates.includes(exportFps.value)) exportFps.value = format === 'gif' ? 15 : 30
  if (format === 'gif' && !['480', '720', '1080'].includes(exportResolution.value)) exportResolution.value = '720'
}, { immediate: true, flush: 'sync' })
watch([exportFormat, exportResolution, exportFps, exportAudio], () => localStorage.setItem('editor_export_settings', JSON.stringify({ format: exportFormat.value, resolution: exportResolution.value, fps: exportFps.value, audio: exportAudio.value })))
// 预计剩余时间：按已经渲染的进度和用掉的时间估算
const exportStartedAt = ref(0)
const exportTimeLeft = computed(() => {
  const elapsed = (Date.now() - exportStartedAt.value) / 1000
  if (exportProgress.value < 0.03 || elapsed < 2) return t('editor.timeLeftEstimating')
  const left = Math.max(1, Math.round(elapsed * (1 - exportProgress.value) / exportProgress.value))
  return left < 60 ? t('editor.timeLeftSeconds', { seconds: left }) : t('editor.timeLeftMinutes', { minutes: Math.floor(left / 60), seconds: left % 60 })
})
let exportController: AbortController | undefined, autosaveTimer: ReturnType<typeof setTimeout> | undefined
let loadGeneration = 0, thumbnailVideo: HTMLVideoElement | undefined, unmounted = false, suppressWatch = false
const duration = computed(() => project.value?.source.duration || 1)
// 裁剪开头和结尾、从中间剪掉片段、拖动时的吸附和参考线：逻辑在 ../editor/trimCutsSnap.ts
const { trimRange, trimmed, trimAtPlayhead, clearTrim, dragTrim, cuts, segments, keptDuration, hasRemoved, removedRanges, addCut, removeCut, dragCut, nextKeptTime, snapGuide, snapTargets, nearestSnap, snapValue } = useTrimCutsSnap({
  project, duration, time, exporting, timelineWidth: computed(() => timelineWidth.value),
  keyTimes: () => keyboardMarkers.value.map(key => key.time),
  pause: () => video.value?.pause(), remember: () => remember(), seek: value => seek(value),
  startPointerOperation: (move, onFinish) => startPointerOperation(move, onFinish),
})
// 音轨的音量和静音：导出时生效。预览里网页播放器只能播第一条音轨，所以只把第一条的设置用在预览上。
function audioSetting(index: number) { return project.value?.audio?.[index] ?? { volume: 1, muted: false } }
function setAudio(index: number, patch: Partial<{ volume: number; muted: boolean }>, undoable = true) {
  const p = project.value
  if (!p || exporting.value) return
  if (undoable) remember()
  ;(p.audio ||= {})[index] = { ...audioSetting(index), ...patch }
}
watch([() => project.value?.audio, video], () => { const first = audioSetting(audioTracks.value[0]?.index ?? 0); if (video.value) { video.value.muted = first.muted; video.value.volume = clamp(first.volume) } }, { deep: true })
// 快捷键列表
const shortcutHelp = ref(false), shortcutHelpClose = ref<HTMLButtonElement | null>(null)
watch(shortcutHelp, open => { if (open) void nextTick(() => shortcutHelpClose.value?.focus()) })
const shortcutRows = computed(() => {
  const mod = isMac ? '⌘' : 'Ctrl'
  return [
    { label: t('editor.keyPlay'), keys: ['Space'] },
    { label: t('editor.keyViewZoom'), keys: [t('editor.keyScroll'), '+', '-', '0'] },
    { label: t('editor.keyQuickTools'), keys: ['V', 'M', 'Z', 'T'] },
    { label: t('editor.keyStep'), keys: ['←', '→'] },
    { label: t('editor.keyJump'), keys: ['Home', 'End'] },
    { label: t('editor.keyTrim'), keys: ['I', 'O'] },
    { label: t('editor.keyCut'), keys: ['X'] },
    { label: t('editor.keyDelete'), keys: ['Delete', '⌫'] },
    { label: t('editor.keyDuplicate'), keys: [`${mod}+D`] },
    { label: t('editor.keyCopyPaste'), keys: [`${mod}+C`, `${mod}+X`, `${mod}+V`] },
    { label: t('editor.keyUndo'), keys: [`${mod}+Z`, `${mod}+Shift+Z`] },
    { label: t('editor.keySave'), keys: [`${mod}+S`] },
    { label: t('editor.keySelectAll'), keys: [`${mod}+A`] },
    { label: t('editor.keyEscape'), keys: ['Esc'] },
    { label: t('editor.keyTimelineZoom'), keys: [`${mod}+${t('editor.keyScroll')}`] },
    { label: t('editor.keySnapOff'), keys: [`${isMac ? '⌥' : 'Alt'}+${t('editor.keyDrag')}`] },
  ]
})
// 预览播放速度（叠加区间变速片段倍速）
const playbackRate = ref(1)
const effectivePreviewPlaybackRate = computed(() => {
  const p = project.value
  const speeds = p?.trackVisibility?.speed === false ? [] : (p?.speedClips ?? [])
  const segSpeed = playbackSpeedAt(time.value, speeds).speed
  return clamp(playbackRate.value * segSpeed, 0.25, 16)
})
watch([effectivePreviewPlaybackRate, video], () => {
  if (video.value) video.value.playbackRate = effectivePreviewPlaybackRate.value
})
function cyclePlaybackRate() {
  const steps = [1, 1.5, 2, 0.5]
  playbackRate.value = steps[(steps.indexOf(playbackRate.value) + 1) % steps.length]
}

// ---------- 预览视图画布缩放与平移（仅放大检视窗口，不破坏原片构图；Alt+滚轮调整三维舞台占比） ----------
const viewZoom = ref(1)
const viewPan = ref({ x: 0, y: 0 })
const isPanningView = ref(false)
const isViewportTransformed = computed(() => Math.abs(viewZoom.value - 1) > 0.01 || Math.hypot(viewPan.value.x, viewPan.value.y) > 1.5)

function clampViewPan(zoom: number, panX: number, panY: number) {
  const maxX = Math.max(120, stageSize.value.width * Math.max(0.45, (zoom - 1) * 0.65))
  const maxY = Math.max(90, stageSize.value.height * Math.max(0.45, (zoom - 1) * 0.65))
  return { x: clamp(panX, -maxX, maxX), y: clamp(panY, -maxY, maxY) }
}

function zoomPreviewViewport(nextRaw: number, offsetX = 0, offsetY = 0) {
  const prev = viewZoom.value
  const next = Math.abs(nextRaw - 1) < 0.03 ? 1 : clamp(Number(nextRaw.toFixed(3)), 0.5, 4)
  if (next === prev) return
  const ratio = next / prev
  const panX = offsetX - ratio * (offsetX - viewPan.value.x)
  const panY = offsetY - ratio * (offsetY - viewPan.value.y)
  viewZoom.value = next
  viewPan.value = next === 1 ? { x: 0, y: 0 } : clampViewPan(next, panX, panY)
}

function resetViewZoom() {
  viewZoom.value = 1
  viewPan.value = { x: 0, y: 0 }
}

function onPreviewWheel(e: WheelEvent) {
  const p = project.value
  if (!p || exporting.value) return
  // Alt + 滚轮：在三维模式下直接无级调节三维屏幕在成片舞台中的占比（50%–105%）
  if (e.altKey && (p.scene3d?.enabled || inspector.value === 'scene3d')) {
    const base = p.scene3d ?? defaultScene3D()
    const delta = -Math.sign(e.deltaY || e.deltaX) * 0.03
    if (!delta) return
    updateScene3D({ enabled: true, preset: 'custom', scale: clamp(Number((base.scale + delta).toFixed(2)), 0.5, 1.05) })
    return
  }
  // 框选编辑单个镜头片段时，不带 Ctrl 的滚轮直接调整该片段放大倍率
  if (cameraEditing.value && !e.ctrlKey && !e.metaKey) {
    clipWheel(e, 'cameras', cameraEditing.value.id)
    return
  }
  const stage = previewStage.value
  if (!stage) return
  const rect = stage.getBoundingClientRect()
  const ox = e.clientX - (rect.left + rect.width / 2)
  const oy = e.clientY - (rect.top + rect.height / 2)
  const factor = Math.exp(-clamp(e.deltaY || e.deltaX, -120, 120) * 0.0022)
  zoomPreviewViewport(viewZoom.value * factor, ox, oy)
}

function onPreviewStagePointerDown(e: PointerEvent) {
  if (exporting.value || !project.value) return
  // 鼠标中键拖拽，或按住 Alt + 左键拖拽：任意倍率下自由平移预览检视窗口
  if (e.button === 1 || (e.button === 0 && e.altKey)) {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX, startY = e.clientY
    const originPan = { ...viewPan.value }
    isPanningView.value = true
    startPointerOperation(
      ev => {
        viewPan.value = clampViewPan(viewZoom.value, originPan.x + (ev.clientX - startX), originPan.y + (ev.clientY - startY))
      },
      () => { isPanningView.value = false },
    )
  }
}

const previewFrameStyle = computed(() => {
  const aspect = canvasDims.value.aspect
  const baseW = Math.max(1, Math.min(stageSize.value.width - 24, (stageSize.value.height - 24) * aspect))
  const transformed = Math.abs(viewZoom.value - 1) > 0.001 || Math.abs(viewPan.value.x) > 0.5 || Math.abs(viewPan.value.y) > 0.5
  return {
    width: `${baseW}px`,
    aspectRatio: String(aspect),
    transform: transformed ? `translate(${viewPan.value.x}px, ${viewPan.value.y}px) scale(${viewZoom.value})` : undefined,
  }
})
const videoUrl = computed(() => project.value ? convertFileSrc(project.value.source.path) : '')
const timelineWidth = computed(() => Math.max(20, (timelineViewport.value - trackLabelWidth.value - 10) * timelineZoom.value / 100))
/** 胶片轨铺满缩略图：按当前宽度排满一格一格的画面，每格取时间上最近的一张。 */
const filmTiles = computed(() => {
  const p = project.value, images = thumbnails.value
  if (!p || !images.length) return []
  const height = Math.max(12, trackHeight('footage') - 8)
  const count = Math.min(400, Math.max(1, Math.round(timelineWidth.value / Math.max(16, height * p.source.width / p.source.height))))
  const width = 100 / count
  return Array.from({ length: count }, (_, index) => {
    const at = (index + 0.5) / count * duration.value
    const nearest = images.reduce((best, item) => Math.abs(item.time - at) < Math.abs(best.time - at) ? item : best)
    return { index, left: index * width, width, src: nearest.src, time: nearest.time }
  })
})
const playheadStyle = computed(() => ({ left: `${time.value / duration.value * 100}%` }))
const rulerStep = computed(() => { const raw = 110 * duration.value / timelineWidth.value, unit = 10 ** Math.floor(Math.log10(Math.max(.0001, raw))); return ([1, 2, 5, 10].find(n => n * unit >= raw) || 10) * unit })
const ticks = computed(() => Array.from({ length: Math.floor(duration.value / rulerStep.value) + 1 }, (_, i) => i * rulerStep.value))
const minorTicks = computed(() => Array.from({ length: Math.min(10000, Math.floor(duration.value / (rulerStep.value / 10))) + 1 }, (_, i) => i * rulerStep.value / 10).filter((_, i) => i % 10 !== 0))
function rulerTime(seconds: number) {
  const step = rulerStep.value
  const m = Math.floor(seconds / 60)
  const s = seconds - m * 60
  if (step < 1) return `${m}:${s.toFixed(1).padStart(4, '0')}`
  return `${m}:${Math.round(s).toString().padStart(2, '0')}`
}
const toolHint = computed(() => tool.value === 'pen' ? t('tool.penTip') : isShapeTool(tool.value) ? t('tool.drawTip', { name: t(`layer.shape.${tool.value}`) }) : ({ select: t('editor.clickTheTimelineToJump'), zoom: t('editor.dragToSelectAnArea'), text: t('editor.clickThePictureToPlace') })[tool.value])
const selectionBox = computed(() => {
  const d = drawing.value
  return d && (tool.value === 'zoom' || isShapeTool(tool.value)) ? { left: `${Math.min(d.start.x, d.end.x) * 100}%`, top: `${Math.min(d.start.y, d.end.y) * 100}%`, width: `${Math.abs(d.end.x - d.start.x) * 100}%`, height: `${Math.abs(d.end.y - d.start.y) * 100}%` } : null
})
const audioTracks = computed(() => project.value?.source.audioTracks || [])
const mouseEventsForTrack = computed(() => project.value ? mouseTrackEvents(project.value) : [])
const selectedClick = computed(() => selection.value?.kind === 'clicks' ? mouseEventsForTrack.value.find(x => x.id === selection.value!.id) : undefined)
const selectedMotion = computed(() => selection.value?.kind === 'motions' ? project.value?.motions.find(x => x.id === selection.value!.id) : undefined)
const selectedCamera = computed(() => selection.value?.kind === 'cameras' ? project.value?.cameras.find(x => x.id === selection.value!.id) : undefined)
const selectedScene3DClip = computed(() => selection.value?.kind === 'scene3d' ? project.value?.scene3dClips?.find(x => x.id === selection.value!.id) : undefined)
const selectedSpeedClip = computed(() => selection.value?.kind === 'speed' ? project.value?.speedClips?.find(x => x.id === selection.value!.id) : undefined)
const cameraEditing = computed(() => cropEditing.value && selectedItems.value.length <= 1 && !marquee.value && tool.value === 'select' && !playing.value && !exporting.value && project.value?.trackVisibility?.cameras !== false ? selectedCamera.value : undefined)
const cropCorners: { handle: CropHandle; label: string }[] = [{ handle: 'nw', label: t('editor.topLeft') }, { handle: 'ne', label: t('editor.topRight') }, { handle: 'sw', label: t('editor.bottomLeft') }, { handle: 'se', label: t('editor.bottomRight') }]
/** 调整放大框时的三维舞台：画面按未放大显示，和预览里画的一致；平面画面时为 null。 */
const cropStage = computed(() => {
  const p = project.value
  return cameraEditing.value && p ? frameProjector3D({ ...p, cameras: [] }, displayRenderTime.value, canvasDims.value.width, canvasDims.value.height) : null
})
const cropBoxStyle = computed(() => {
  const camera = cameraEditing.value, p = project.value
  if (!camera || !p) return null
  if (cropStage.value) {
    const box = stageCropRect(cropStage.value, camera)
    return { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%` }
  }
  const r = cameraCropRect(camera)
  const dims = canvasDims.value
  const content = computeVideoContentRect(dims.width, dims.height, p.source.width / Math.max(1, p.source.height), dims.fit)
  const left = (content.x + r.x * content.w) / dims.width
  const top = (content.y + r.y * content.h) / dims.height
  const width = (r.width * content.w) / dims.width
  const height = (r.height * content.h) / dims.height
  return { left: `${left * 100}%`, top: `${top * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` }
})
const selectedAnnotationHome = computed(() => selection.value?.kind === 'annotations' && project.value ? findAnnotation(project.value, selection.value.id) : null)
const selectedAnnotation = computed(() => selectedAnnotationHome.value?.clip)
/** 选中的文字所在的轨道是否锁定 */
const selectedTextLocked = computed(() => !!selectedAnnotationHome.value?.track?.locked)
const selectedTextTrackName = computed(() => selectedAnnotationHome.value?.track?.name ?? t('editor.text'))
const textXPercent = computed({ get: () => Math.round((selectedAnnotation.value?.x ?? 0.5) * 100), set: value => { if (selectedAnnotation.value) selectedAnnotation.value.x = clamp(value / 100) } })
const textYPercent = computed({ get: () => Math.round((selectedAnnotation.value?.y ?? 0.5) * 100), set: value => { if (selectedAnnotation.value) selectedAnnotation.value.y = clamp(value / 100) } })
const selectedKey = computed(() => selection.value?.kind === 'keys' ? keyboardMarkers.value.find(x => x.id === selection.value!.id) : undefined)
const selectedClip = computed(() => selectedMotion.value || selectedCamera.value || selectedScene3DClip.value || selectedSpeedClip.value || selectedAnnotation.value)
const hasDeletableSelection = computed(() => selectedItems.value.some(item => item.kind !== 'keys' && item.kind !== 'clicks' && item.kind !== 'motions'))
const selectedItem = computed(() => selectedClick.value || selectedClip.value || selectedKey.value)
const selectedLabel = computed(() => ({ clicks: t('editor.mouseClick'), motions: t('editor.cursorMotion'), cameras: t('editor.cameraZoom'), scene3d: t('editor.scene3dClipLabel'), speed: t('editor.speedTrack'), annotations: t('editor.textCaption'), keys: t('editor.shortcuts') })[selection.value?.kind || 'clicks'])
const selectionDetails = computed(() => {
  const details: { label: string; value: string }[] = []
  const add = (label: string, value: string) => details.push({ label, value })
  if (selectedItems.value.length > 1) {
    for (const [kind, label] of [['cameras', t('editor.zoom')], ['scene3d', t('editor.scene3d')], ['clicks', t('editor.cursor')], ['keys', t('editor.shortcuts')], ['annotations', t('editor.text')]] as const) {
      const count = selectedItems.value.filter(item => item.kind === kind).length
      if (count) add(label, t('editor.countUnit', { count }))
    }
    return details
  }
  const item = selectedItem.value
  if (!item) {
    const p = project.value
    if (p) {
      add(t('editor.name'), p.name)
      add(t('editor.duration'), clock(p.source.duration))
      add(t('editor.resolution'), `${p.source.width} × ${p.source.height}`)
      add(t('editor.frameRate'), `${p.source.fps.toFixed(2).replace(/\.?0+$/, '')} fps`)
    }
    return details
  }
  add(t('editor.origin'), 'origin' in item ? item.origin === 'auto' ? t('editor.automatic') : t('editor.manual') : t('editor.recordedEvent'))
  if ('enabled' in item) add(t('editor.status'), item.enabled ? t('editor.on') : t('editor.off'))
  const key = selectedKey.value, click = selectedClick.value, clip = selectedClip.value, camera = selectedCamera.value, annotation = selectedAnnotation.value
  if (key) { add(t('editor.shortcuts'), formatShortcut(key.key)); add(t('editor.pressed'), clock(key.time)); add(t('editor.released'), clock(key.end)); add(t('editor.heldFor'), `${Math.round((key.end - key.time) * 1000)} ms`) }
  if (click) { add(t('editor.action'), clickLabel(click)); if (click.end !== undefined) add(t('editor.heldFor'), `${Math.round((click.end - click.time) * 1000)} ms`); if (click.delta) add(t('editor.scrollAmount'), String(click.delta)); add(t('editor.time'), clock(click.time)); add(t('editor.positionX'), `${(click.x * 100).toFixed(1)}%`); add(t('editor.positionY'), `${(click.y * 100).toFixed(1)}%`) }
  if (clip) { add(t('editor.start'), clock(clip.start)); add(t('editor.end'), clock(clip.end)); add(t('editor.duration'), `${(clip.end - clip.start).toFixed(2)} s`) }
  if (camera) { add(t('editor.centreX'), `${(camera.x * 100).toFixed(1)}%`); add(t('editor.centreY'), `${(camera.y * 100).toFixed(1)}%`); add(t('editor.zoomLevel'), `${camera.zoom.toFixed(2)}×`); add(t('editor.zoomInTransition'), `${Math.round(camera.transitionIn * 1000)} ms`); add(t('editor.zoomOutTransition'), `${Math.round(camera.transitionOut * 1000)} ms`) }
  if (annotation) { add(t('editor.text'), annotation.text); add(t('editor.fontSize'), `${annotation.fontSize} px`); add(t('editor.colour'), annotation.color) }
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
      top[event.id] = 3 + (laneOffset + lane) * 20
    }
    laneOffset += Math.max(1, occupied.length)
  }
  return { top, height: laneOffset * 20 + 6 }
})
const rows = computed(() => {
  const p = project.value!
  const clip = (x: { id: string; start: number; end: number; enabled: boolean; origin: string }, label: string) => ({ ...x, label, marker: false, markerColor: '' })
  const fixed = { trackId: undefined as string | undefined, locked: false }
  return [
    { ...fixed, kind: 'cameras' as TrackKind, key: 'cameras', name: t('editor.zoom'), color: '#a78bfa', items: p.cameras.map(x => clip(x, `${x.zoom.toFixed(1)}×`)) },
    { ...fixed, kind: 'scene3d' as TrackKind, key: 'scene3d', name: t('editor.scene3dTrack'), color: '#38bdf8', items: (p.scene3dClips ?? []).map(x => clip(x, scene3DClipLabel(x))) },
    { ...fixed, kind: 'speed' as TrackKind, key: 'speed', name: t('editor.speedTrack'), color: '#34d399', items: (p.speedClips ?? []).map(x => clip(x, `${x.speed}×`)) },
    { ...fixed, key: 'clicks', kind: 'clicks' as TrackKind, name: t('editor.cursor'), color: '#5f93ff', items: mouseEventsForTrack.value.map(x => ({ ...x, start: x.time, end: x.time, label: clickLabel(x), marker: true, markerColor: mouseTrackColor(x) })) },
    { ...fixed, key: 'keys', kind: 'keys' as TrackKind, name: t('editor.shortcuts'), color: '#f0c575', items: keyboardMarkers.value.map(x => ({ ...x, start: x.time, end: x.end, enabled: true, origin: 'source', label: formatShortcut(x.key), marker: true, markerColor: isModifier(x.key) ? '#91b4d9' : '' })) },
    // 用户添加的图层轨道：越靠上的行越在上层，都在内置“文字”轨道之上
    ...[...(p.overlayTracks ?? [])].reverse().map(track => ({ kind: 'annotations' as TrackKind, key: `overlay:${track.id}`, trackId: track.id as string | undefined, locked: track.locked, name: track.name, color: '#f2a65a', items: track.clips.map(x => clip(x, layerLabel(x, t))) })),
    { ...fixed, key: 'annotations', kind: 'annotations' as TrackKind, name: t('editor.text'), color: '#f28cb9', items: p.annotations.map(x => clip(x, layerLabel(x, t))) },
  ]
})
const hasVisibleAnnotations = computed(() => {
  const p = project.value
  if (!p) return false
  return allAnnotations(p).length > 0 || (p.overlayTracks?.length ?? 0) > 0 || tool.value === 'text' || isDrawToolActive.value || (inspector.value === 'overlay' && overlaySubTab.value === 'layer')
})
const visibleRows = computed(() => rows.value.filter(row => {
  if (row.kind === 'cameras') return true
  if (row.kind === 'scene3d') return (project.value?.scene3dClips?.length ?? 0) > 0
  if (row.kind === 'speed') return (project.value?.speedClips?.length ?? 0) > 0
  if (row.kind === 'annotations') return hasVisibleAnnotations.value
  if (row.kind === 'clicks' || row.kind === 'keys') return showEventTracks.value || (inspector.value === 'overlay' && overlaySubTab.value === 'keys' && row.kind === 'keys')
  return true
}))
function readTrackHeights(): Record<string, number> {
  try {
    const saved = JSON.parse(localStorage.getItem('editor_track_heights') || '{}')
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
    return Object.fromEntries(Object.entries(saved).filter(([key, value]) => /^(cameras|scene3d|speed|clicks|motions|keys|annotations|footage|audio-(\d+|empty)|overlay:[\w-]+)$/.test(key) && typeof value === 'number' && Number.isFinite(value)).map(([key, value]) => [key, clamp(value as number, 30, 320)]))
  } catch { return {} }
}
function trackHeight(kind: string) {
  const defaultHeight = kind === 'keys' ? Math.max(46, keyboardLayout.value.height) : kind === 'footage' ? 47 : kind.startsWith('audio-') ? 36 : 30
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
// ---------- 图层轨道 ----------
type TimelineRow = { kind: TrackKind; key: string; trackId?: string; locked: boolean; name: string }
/** 文字工具和“添加文字”把新片段放进哪条轨道；null 表示内置“文字”轨道。 */
const activeTrackId = ref<string | null>(null)
const overlayTrack = (id?: string | null) => id ? project.value?.overlayTracks?.find(track => track.id === id) : undefined
function rowEnabled(row: TimelineRow) { return row.trackId ? overlayTrack(row.trackId)?.visible !== false : trackEnabled(row.kind) }
function toggleRow(row: TimelineRow) {
  const track = overlayTrack(row.trackId)
  if (!row.trackId) { toggleTrack(row.kind); return }
  if (!track || exporting.value) return
  remember(); track.visible = !track.visible; paint()
}
function addOverlayTrack() {
  const p = project.value
  if (!p || exporting.value) return
  const tracks = (p.overlayTracks ??= [])
  if (tracks.length >= MAX_OVERLAY_TRACKS) { notify(t('editor.trackLimit', { count: MAX_OVERLAY_TRACKS }), true); return }
  remember()
  // 名称里的序号取“还没用过的最小数字”，删掉中间的轨道后不会重名
  let n = tracks.length + 1
  const names = new Set(tracks.map(track => track.name))
  while (names.has(t('editor.layerName', { n }))) n++
  const track = { id: makeId(), name: t('editor.layerName', { n }), visible: true, locked: false, clips: [] as AnnotationClip[] }
  tracks.push(track); activeTrackId.value = track.id
}
const trackMenu = ref<{ x: number; y: number; trackId?: string; locked: boolean } | null>(null)
function openTrackMenu(e: MouseEvent, row: TimelineRow) {
  // 只有放文字的轨道有菜单（内置“文字”轨道只能添加文字）
  if (row.kind !== 'annotations' || exporting.value) return
  trackMenu.value = { x: Math.min(e.clientX, window.innerWidth - 240), y: Math.min(e.clientY, window.innerHeight - 230), trackId: row.trackId, locked: row.locked }
  activeTrackId.value = row.trackId ?? null
}
function renameTrack(id: string | undefined, name: string) {
  const track = overlayTrack(id), next = name.trim().slice(0, 40)
  if (!track || !next || next === track.name || exporting.value) return
  remember(); track.name = next
}
function canMoveTrack(id: string | undefined, delta: number) {
  const tracks = project.value?.overlayTracks ?? [], index = tracks.findIndex(track => track.id === id)
  return index >= 0 && index + delta >= 0 && index + delta < tracks.length
}
/** delta 为 1 是上移一层（更靠上），-1 是下移。 */
function moveTrack(id: string | undefined, delta: number) {
  const tracks = project.value?.overlayTracks
  trackMenu.value = null
  if (!tracks || !canMoveTrack(id, delta) || exporting.value) return
  remember()
  const index = tracks.findIndex(track => track.id === id)
  const [track] = tracks.splice(index, 1)
  tracks.splice(index + delta, 0, track); paint()
}
function toggleTrackLock(id: string | undefined) {
  const track = overlayTrack(id)
  trackMenu.value = null
  if (!track || exporting.value) return
  remember(); track.locked = !track.locked
}
function deleteTrack(id: string | undefined) {
  const p = project.value, track = overlayTrack(id)
  trackMenu.value = null
  if (!p?.overlayTracks || !track || exporting.value) return
  remember()
  const removed = new Set(track.clips.map(clip => clip.id))
  selectedItems.value = selectedItems.value.filter(item => item.kind !== 'annotations' || !removed.has(item.id))
  if (selection.value?.kind === 'annotations' && removed.has(selection.value.id)) selection.value = selectedItems.value[0] ?? null
  p.overlayTracks = p.overlayTracks.filter(item => item.id !== id)
  if (!p.overlayTracks.length) delete p.overlayTracks
  if (activeTrackId.value === id) activeTrackId.value = null
  paint()
}
/** 新的文字片段放进哪个列表：当前轨道（存在且没锁定）或内置“文字”轨道。 */
function annotationTarget(trackId: string | null = activeTrackId.value): AnnotationClip[] {
  const track = overlayTrack(trackId)
  return track && !track.locked && !track.subtitle ? track.clips : project.value!.annotations
}
/**
 * 给一段新片段找地方：当前轨道在这段时间是空的就放进去；否则从下到上找一条空着的图层轨道；都占着就新建一条。
 * 这样连着添加几个片段时，它们各占一行，不会在同一条轨道上叠在一起看不清。
 */
function freeAnnotationTarget(start: number, end: number): AnnotationClip[] {
  const p = project.value!
  const free = (clips: AnnotationClip[]) => !clips.some(clip => clip.start < end && start < clip.end)
  const preferred = annotationTarget()
  if (free(preferred)) return preferred
  const available = (p.overlayTracks ?? []).find(track => !track.locked && !track.subtitle && free(track.clips))
  if (available) { activeTrackId.value = available.id; return available.clips }
  if ((p.overlayTracks?.length ?? 0) >= MAX_OVERLAY_TRACKS) return preferred
  const tracks = (p.overlayTracks ??= [])
  let n = tracks.length + 1
  const names = new Set(tracks.map(track => track.name))
  while (names.has(t('editor.layerName', { n }))) n++
  const track = { id: makeId(), name: t('editor.layerName', { n }), visible: true, locked: false, clips: [] as AnnotationClip[] }
  tracks.push(track); activeTrackId.value = track.id
  return track.clips
}
/** 把图层片段移到另一条轨道（`row` 是时间轴上那一行的标识：内置文字轨道或某条图层轨道）。锁定的轨道不接收。 */
function moveClipsToRow(ids: string[], row: string) {
  const p = project.value
  if (!p || (row !== 'annotations' && !row.startsWith('overlay:'))) return
  const track = row === 'annotations' ? undefined : overlayTrack(row.slice('overlay:'.length))
  if (row !== 'annotations' && (!track || track.locked)) return
  const destination = track ? track.clips : p.annotations
  for (const id of ids) {
    const home = findAnnotation(p, id)
    if (!home || home.list === destination || home.track?.locked) continue
    home.list.splice(home.list.indexOf(home.clip), 1); destination.push(home.clip)
  }
  activeTrackId.value = track?.id ?? null; paint()
}
/** 复制选中的图层片段：放在原片段之后（放不下就从同一时间开始），自动分到空着的轨道。 */
function duplicateSelection() {
  const p = project.value
  if (!p || exporting.value) return
  const sources = selectedItems.value.filter(item => item.kind === 'annotations').map(item => findAnnotation(p, item.id)?.clip).filter((clip): clip is AnnotationClip => !!clip)
  if (!sources.length) return
  remember()
  const copies = sources.map(source => {
    const length = source.end - source.start, start = source.end + length <= duration.value ? source.end : source.start
    const copy: AnnotationClip = { ...JSON.parse(JSON.stringify(source)), id: makeId(), start, end: Math.min(duration.value, start + length) }
    // 同一时间的副本稍微错开一点，不会正好盖在原片段上看不出来
    if (start === source.start) { copy.x = clamp(copy.x + 0.03); copy.y = clamp(copy.y + 0.03) }
    freeAnnotationTarget(copy.start, copy.end).push(copy)
    return copy
  })
  selectedItems.value = copies.map(copy => ({ kind: 'annotations' as TrackKind, id: copy.id })); selection.value = selectedItems.value[0]
  notify(t('editor.duplicated', { count: copies.length })); paint()
}
function addTextToTrack(trackId: string | undefined) {
  const p = project.value
  trackMenu.value = null
  if (!p || exporting.value || overlayTrack(trackId)?.locked) return
  if (overlayTrack(trackId)?.subtitle) { video.value?.pause(); subtitles.addCue(); return }
  video.value?.pause(); remember()
  const start = Math.min(time.value, duration.value - 0.01)
  const clip: AnnotationClip = { id: makeId(), start, end: Math.min(duration.value, start + 3), x: 0.5, y: 0.5, text: t('editor.typeYourCaptionHere'), color: '#ffffff', fontSize: 36, origin: 'manual', enabled: true }
  annotationTarget(trackId ?? null).push(clip)
  activeTrackId.value = trackId ?? null
  selectedItems.value = [{ kind: 'annotations', id: clip.id }]; selection.value = selectedItems.value[0]
  inspector.value = 'overlay'; overlaySubTab.value = 'layer'; inspectorExpanded.value = true; paint()
}
// 图层片段在预览区里的编辑（添加、点选、变换、画形状、钢笔、图片素材）：逻辑在 ../editor/layerEditing.ts
/** 所有选中的图层片段（锁定轨道上的不算） */
const selectedLayerClips = computed(() => {
  const p = project.value
  if (!p) return []
  return selectedItems.value.filter(item => item.kind === 'annotations').map(item => findAnnotation(p, item.id)).filter(home => home && !home.track?.locked).map(home => home!.clip)
})
const { addPreset, setSpace, layerBox, layerQuad, textEditStyle, updateLayerBox, canRotate, dragLayer, resizeLayer, rotateLayer, hitTest, createShape,
  alignSelected, pathHandles, dragPathHandle, removePathNode,
  penDraft, penDown, penMove, penUp, cancelPen, finishPen, penPath, penPreview, pathNodes, dragPathNode, prepareImages, importImages, importSingleImageAsset, addImageAssetFromPath, addAsset, removeAsset } = useLayerEditing({
  project, time, presentedTime, duration, exporting, canvas,
  selected: computed(() => selectedAnnotation.value), selectedLocked: computed(() => selectedTextLocked.value), selectedClips: selectedLayerClips,
  target: (start, end) => freeAnnotationTarget(start, end), select: id => selectLayer(id), seek: value => seek(value),
  pause: () => video.value?.pause(), remember: () => remember(), paint: () => paint(), notify: (text, error) => notify(text, error), t,
  startPointerOperation: (move, onFinish) => startPointerOperation(move, onFinish),
})
// 背景音乐：导入、预览时跟着播放、导出参数（逻辑在 ../editor/backgroundMusic.ts）
const { useLibraryTrack, addingMusic, prepareMusic, musicSpan, timelineLevels, importMusic, updateMusic, removeMusic, musicForExport } = useBackgroundMusic({ project, time, playing, playbackRate, exporting, segments, remember: () => remember(), notify: (text, error) => notify(text, error), t })
// 字幕和声音片段（逻辑在 ../editor/subtitleTrack.ts、../editor/soundClips.ts）
const activeSpeedClips = () => project.value?.trackVisibility?.speed === false ? [] : (project.value?.speedClips ?? [])
/** 剪过或变过速：成片里的时间和原始录屏对不上 */
const timelineEdited = computed(() => hasRemoved.value || activeSpeedClips().some(clip => clip.enabled && Math.abs(clip.speed - 1) > 1e-4))
const subtitles = useSubtitleTrack({ project, time, duration, exporting, segments, speeds: activeSpeedClips, select: id => selectLayer(id), seek: value => { video.value?.pause(); seek(value) }, remember: () => remember(), paint: () => paint(), notify: (text, error) => notify(text, error), t })
function goToCue(id: string) {
  const cue = subtitles.cues.value.find(item => item.id === id)
  if (!cue || exporting.value) return
  selectedSoundId.value = null
  if (time.value < cue.start || time.value >= cue.end) { video.value?.pause(); seek(Math.min(cue.end, cue.start + 0.01)) }
  if (!subtitles.track.value?.locked) selectLayer(id)
}
function clearSubtitles() { clearSelection(); activeTrackId.value = null; subtitles.clearCues() }
const selectedSoundId = ref<string | null>(null)
const { sounds, selectedSound, soundLayout, soundRows, importSounds, updateSound, removeSound, splitSound, dragSound, soundsForExport } = useSoundClips({
  project, time, duration, playing, playbackRate, exporting, segments, speeds: activeSpeedClips,
  outro: () => project.value?.outroCard?.enabled ? Math.max(0, project.value.outroCard.duration) : 0,
  selected: selectedSoundId, remember: () => remember(), notify: (text, error) => notify(text, error), t,
  startPointerOperation: (move, onFinish) => startPointerOperation(move, onFinish),
})
/** reveal：从左侧面板选的，把时间轴滚到能看见它的地方；在时间轴上点的不滚，免得拖动时跳走 */
function selectSound(id: string, reveal = false) {
  clearSelection(); selectedSoundId.value = id; leftTab.value = 'music'
  if (reveal) nextTick(() => document.querySelector('.sound-bar.chosen')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
}
async function addSounds() {
  const before = sounds.value.length
  await importSounds()
  if (sounds.value.length > before && selectedSoundId.value) selectSound(selectedSoundId.value, true)
}
// 声音和画面上的片段同一时间只选中一边，删除键才知道该删哪个
watch(selectedItems, items => { if (items.length) selectedSoundId.value = null })
/** 时间轴上音乐条的位置：从成片开头铺到音乐结束的地方 */
const musicBarStyle = computed(() => {
  const span = musicSpan.value
  if (!span || !duration.value) return {}
  const { start, end } = span
  return { left: `${start / duration.value * 100}%`, width: `${Math.max(0, end - start) / duration.value * 100}%` }
})
// ---------- 在预览里直接改文字 ----------
const textEditing = ref(false), textEditor = ref<HTMLTextAreaElement | null>(null)
let textBeforeEdit = ''
function startTextEdit() {
  const clip = selectedAnnotation.value
  if (!clip || (clip.kind ?? 'text') !== 'text' || selectedTextLocked.value || exporting.value) return
  video.value?.pause(); remember(); textBeforeEdit = clip.text; textEditing.value = true
  nextTick(() => { textEditor.value?.focus(); textEditor.value?.select() })
}
/** 结束编辑。取消、或者删空了，就恢复成编辑前的文字（空文字的片段在画面上看不见，也点不到）。 */
function finishTextEdit(cancel = false) {
  if (!textEditing.value) return
  textEditing.value = false
  const clip = selectedAnnotation.value
  if (clip && (cancel || !clip.text.trim())) clip.text = textBeforeEdit
  // 什么都没改：开始编辑时记的那一步撤销是多余的，去掉
  if (project.value && undoStack.value[undoStack.value.length - 1] === JSON.stringify(project.value)) undoStack.value.pop()
  paint()
}
function textEditKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); finishTextEdit(true) }
  else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); finishTextEdit() }
}
watch(() => selectedAnnotation.value?.id, () => { textEditing.value = false })

// ---------- 复制、剪切、粘贴图层片段；保存为预设 ----------
let layerClipboard: AnnotationClip[] = []
function copySelection(cut = false): boolean {
  const p = project.value
  if (!p || exporting.value) return false
  const homes = selectedItems.value.filter(item => item.kind === 'annotations').map(item => findAnnotation(p, item.id)).filter(home => !!home).map(home => home!)
  if (!homes.length) return false
  layerClipboard = JSON.parse(JSON.stringify(homes.map(home => home.clip)))
  if (cut) {
    const removable = homes.filter(home => !home.track?.locked)
    if (removable.length) { remember(); for (const home of removable) home.list.splice(home.list.indexOf(home.clip), 1); selection.value = null; paint() }
  }
  notify(t('editor.copied', { count: layerClipboard.length }))
  return true
}
/** 粘贴到播放头：最早的那个片段从播放头开始，其余的保持原来的先后间隔。 */
function pasteClips(): boolean {
  const p = project.value
  if (!p || exporting.value) return false
  // 图片片段要用到工程里的素材：素材已经不在了的不贴
  const sources = layerClipboard.filter(clip => !clip.asset || (p.assets ?? []).some(asset => asset.id === clip.asset))
  if (!sources.length) return false
  video.value?.pause(); remember()
  const first = Math.min(...sources.map(clip => clip.start)), limit = Math.max(0, duration.value - 0.05)
  const existing = allAnnotations(p)
  const copies = sources.map(source => {
    const start = Math.min(limit, Math.max(0, time.value + source.start - first))
    const copy: AnnotationClip = { ...JSON.parse(JSON.stringify(source)), id: makeId(), start, end: Math.min(duration.value, start + (source.end - source.start)) }
    // 正好盖在同一位置的片段上时错开一点，看得出来多了一个
    if (existing.some(other => other.x === copy.x && other.y === copy.y && other.start < copy.end && copy.start < other.end)) { copy.x = clamp(copy.x + 0.03); copy.y = clamp(copy.y + 0.03) }
    freeAnnotationTarget(copy.start, copy.end).push(copy)
    return copy
  })
  selectedItems.value = copies.map(copy => ({ kind: 'annotations' as TrackKind, id: copy.id })); selection.value = selectedItems.value[0]
  inspector.value = 'overlay'; overlaySubTab.value = 'layer'
  notify(t('editor.pasted', { count: copies.length })); paint()
  return true
}
function savePreset() {
  const clip = selectedAnnotation.value
  if (!clip) return
  const name = layerLabel(clip, t).split('\n')[0].trim().slice(0, 16) || t('media.customPreset')
  if (saveCustomPreset(name, clip)) notify(t('media.presetSaved', { name }))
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
    const label = String((tracks[index] as { label?: string } | undefined)?.label || t('editor.audioTrackN', { index: index + 1 }))
    return { index, label: label === 'system' ? t('editor.systemAudio') : label === 'microphone' ? t('editor.microphone') : label }
  })
}
function notify(text: string, error = false) {
  message.value = text
  messageError.value = error
  toastVisible.value = Boolean(text)
  clearTimeout(toastTimer)
  if (text && !error) {
    toastTimer = setTimeout(() => { toastVisible.value = false }, 2600)
  }
}
function clock(seconds: number, precise = true) { const s = Math.max(0, seconds); return `${Math.floor(s / 60).toString().padStart(2, '0')}:${(precise ? (s % 60).toFixed(2) : Math.floor(s % 60).toString()).padStart(precise ? 5 : 2, '0')}` }
function shortClock(seconds: number) { const s = Math.max(0, Math.floor(seconds)); return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}` }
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
  if (kind === 'cameras' || kind === 'speed') { tool.value = 'select'; inspector.value = 'zoom' }
  if (kind === 'scene3d') { tool.value = 'select'; inspector.value = 'scene3d' }
  if (kind === 'keys') { inspector.value = 'overlay'; overlaySubTab.value = 'keys' }
  if (kind === 'annotations' && project.value) { activeTrackId.value = findAnnotation(project.value, id)?.track?.id ?? null; inspector.value = 'overlay'; overlaySubTab.value = 'layer' }
  navigationExpanded.value = true
  const item = selectedItem.value
  if (item && !additive) seek('time' in item ? item.time : item.start)
}
function clipClick(e: MouseEvent, kind: TrackKind, id: string) { if (e.detail === 0) selectItem(kind, id, e.ctrlKey || e.metaKey || e.shiftKey) }
function deleteSelection() {
  const p = project.value
  if (!p) return
  const deletable = selectedItems.value.filter(item => item.kind !== 'keys' && item.kind !== 'clicks' && item.kind !== 'motions')
  // 锁定轨道里的片段不能删：全都删不了时说明原因，选择保持不变
  const editable = deletable.filter(item => item.kind !== 'annotations' || !findAnnotation(p, item.id)?.track?.locked)
  if (!editable.length) { if (deletable.length) notify(t('editor.trackLockedTip'), true); return }
  remember()
  for (const selected of editable) {
    if (selected.kind === 'keys' || selected.kind === 'clicks' || selected.kind === 'motions') continue
    if (selected.kind === 'annotations') {
      const home = findAnnotation(p, selected.id)
      if (home && !home.track?.locked) home.list.splice(home.list.indexOf(home.clip), 1)
      continue
    }
    if (selected.kind === 'scene3d') {
      if (p.scene3dClips) {
        const idx = p.scene3dClips.findIndex(item => item.id === selected.id)
        if (idx >= 0) p.scene3dClips.splice(idx, 1)
        if (!p.scene3dClips.length) delete p.scene3dClips
      }
      continue
    }
    if (selected.kind === 'speed') {
      if (p.speedClips) {
        const idx = p.speedClips.findIndex(item => item.id === selected.id)
        if (idx >= 0) p.speedClips.splice(idx, 1)
        if (!p.speedClips.length) delete p.speedClips
      }
      continue
    }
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
    selectedItems.value = selectedItems.value.filter(item => item.kind === 'keys' ? next.originalKeys.some(key => key.id === item.id) : item.kind === 'scene3d' ? (next.scene3dClips ?? []).some(clip => clip.id === item.id) : item.kind === 'speed' ? (next.speedClips ?? []).some(clip => clip.id === item.id) : next[item.kind].some(clip => clip.id === item.id))
    selection.value = selectedItems.value.find(item => item.id === selection.value?.id && item.kind === selection.value.kind) || selectedItems.value[0] || null
    notify(scope === 'selected' ? t('editor.appliedToTheSelectedClips') : t('editor.updatedTheAutomaticClipsOf'))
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
function setTool(value: typeof tool.value) { cropEditing.value = false; video.value?.pause(); tool.value = value; drawing.value = null; cancelPen() }
function seek(value: number) {
  cancelAnimationFrame(outroPreviewRaf)
  outroPreviewProgress.value = null
  previewTrailReady = false
  previewCutJumpAt = -Infinity
  time.value = clamp(value, 0, duration.value)
  if (video.value && Number.isFinite(time.value)) video.value.currentTime = Math.min(time.value, Math.max(0, duration.value - 0.00001))
  paint()
}
function onTimeUpdate() { if (video.value && !playing.value && !video.value.seeking) time.value = video.value.currentTime }
// 打开工程时视频可能还在跳转，画面没就绪；等跳到开头再算就绪
function onSeeked() { if (!videoReady.value && video.value && video.value.readyState >= 2) onVideoReady(); else if (video.value) { presentedTime.value = sourceFrameTime(video.value.currentTime, project.value?.source.fps || 30); paint() } }
function stopPlayback() { video.value?.pause(); cropEditing.value = false; seek(trimRange.value.start) }
function stepFrames(count: number) {
  if (!project.value) return
  video.value?.pause()
  seek(time.value + count / project.value.source.fps)
}
async function togglePlay() { if (!video.value) return; cropEditing.value = false; if (video.value.paused) { { const next = nextKeptTime(time.value); if (next === null || time.value >= trimRange.value.end - 0.01) seek(segments.value[0].start); else if (next > time.value + 0.0005) seek(next) } video.value.playbackRate = playbackRate.value; try { await video.value.play() } catch (e) { notify(String(e), true) } } else video.value.pause() }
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
  const fit = Math.min(1, 40 / Math.max(effectSize * 1.2, p.cursor.size * (p.cursor.shape === 'mouse-3d' ? 1.9 : 1.2))), scale = 1920 / width * fit
  const state = cursorPreviewState.value, event = { id: 'preview-pointer', time: 0, eventType: 'move', x: .5, y: .5, cursorState: state?.state, cursorImage: state?.image }
  const preview: EditorProject = { ...p, source: { ...p.source, width, height, duration: 10 }, settings: { ...p.settings, preserveOriginal: true }, trackVisibility: {},
    originalEvents: [event], originalKeys: [], motions: [], cameras: [], annotations: [], clicks: [{ id: 'preview-click', time: 0, x: .5, y: .5, button: side, enabled: true, origin: 'manual' }],
    cursor: { ...p.cursor, size: p.cursor.size * scale, keyHints: false, clickEffects: effects ? { left: { ...effects.left, size: effects.left.size * scale }, right: { ...effects.right, size: effects.right.size * scale } } : undefined } }
  const ctx = canvas.getContext('2d')
  // 至少播到指针弹起来为止，否则波纹时长设得很短时看不到完整的按下动作
  const elapsed = (now - cursorPreviewEpoch) / 1000, effectDuration = Math.max(.35, effects?.[side].duration || .5)
  const active = elapsed < effectDuration
  if (ctx) renderFrame(ctx, background, preview, active ? elapsed : effectDuration + 1)
  canvas.dataset.effect = side; canvas.dataset.shape = p.cursor.shape
  if (active) cursorPreviewRaf = requestAnimationFrame(paintCursorPreview)
}
function resetCursorPreview() { cursorPreviewEpoch = -Infinity; cancelAnimationFrame(cursorPreviewRaf); if (cursorPreviewCanvas.value) cursorPreviewRaf = requestAnimationFrame(paintCursorPreview) }
watch([() => project.value?.cursor, cursorPreviewSide, cursorPreviewState, inspectorWidth], resetCursorPreview, { deep: true })
watch(cursorPreviewCanvas, resetCursorPreview)
function paint(renderTime?: number | Event) {
  const p = project.value, el = canvas.value, v = video.value
  if (!p || !el || !v || v.readyState < 2 || v.seeking) return
  const sampleTime = typeof renderTime === 'number' && Number.isFinite(renderTime) ? renderTime : presentedTime.value
  displayRenderTime.value = sampleTime
  const dims = resolveCanvasDimensions(p)
  const target = Number(previewQuality.value) || Math.min(dims.width, dims.height)
  const scale = Math.min(1, target / Math.min(dims.width, dims.height))
  const width = Math.max(2, Math.round(dims.width * scale)), height = Math.max(2, Math.round(dims.height * scale))
  if (el.width !== width || el.height !== height) { el.width = width; el.height = height }
  const ctx = el.getContext('2d')
  if (ctx) {
    if (outroPreviewProgress.value !== null && p.outroCard?.enabled) {
      renderOutroFrame(ctx, p, outroPreviewProgress.value, width, height)
      keyHintBox.value = null
      layerBox.value = null
    } else {
      renderFrame(ctx, v, cameraEditing.value ? { ...p, cameras: [] } : p, sampleTime)
      // 实时预览剪切转场（跨越被剪掉的区间后 0.28s 内平滑衔接）
      const cutElapsed = (performance.now() - previewCutJumpAt) / 1000
      if (playing.value && previewCutOutgoingCanvas && p.cutTransition && p.cutTransition !== 'none' && cutElapsed >= 0 && cutElapsed < 0.28) {
        applyCutTransitionComposite(ctx, previewCutOutgoingCanvas, p.cutTransition, cutElapsed / 0.28, width, height)
      }
      // 实时预览区间快进动态模糊
      const speeds = p.trackVisibility?.speed === false ? [] : (p.speedClips ?? [])
      const spd = playbackSpeedAt(sampleTime, speeds)
      if (playing.value && spd.speed > 1.35 && spd.motionBlur) {
        previewTrailCanvas ??= document.createElement('canvas')
        if (previewTrailCanvas.width !== width || previewTrailCanvas.height !== height) {
          previewTrailCanvas.width = width
          previewTrailCanvas.height = height
          previewTrailReady = false
        }
        const tCtx = previewTrailCanvas.getContext('2d')
        if (tCtx) {
          if (previewTrailReady) {
            ctx.save()
            ctx.globalAlpha = clamp((spd.speed - 1.2) * 0.12, 0.14, 0.38)
            ctx.drawImage(previewTrailCanvas, 0, 0)
            ctx.restore()
          }
          tCtx.clearRect(0, 0, width, height)
          tCtx.drawImage(el, 0, 0)
          previewTrailReady = true
        }
      } else {
        previewTrailReady = false
      }
      updateKeyHintBox(ctx, p, width, height, sampleTime)
      updateLayerBox(ctx, width, height)
    }
  }
  const overview = overviewCanvas.value, camera = cameraEditing.value ? { x: cameraCropRect(cameraEditing.value).x + .5 / cameraEditing.value.zoom, y: cameraCropRect(cameraEditing.value).y + .5 / cameraEditing.value.zoom, zoom: cameraEditing.value.zoom } : sampleFrame(p, sampleTime).camera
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
function videoError() { videoReady.value = false; notify(t('editor.theVideoCannotBeDecoded'), true) }
function finishCropEditing() {
  const clip = cameraEditing.value
  cropEditing.value = false
  if (clip) seek(Math.min(clip.end - .0001, Math.max(time.value, clip.start + clip.transitionIn)))
  else paint()
}
function cropDown(e: PointerEvent, handle: CropHandle) {
  const clip = cameraEditing.value, element = canvas.value, p = project.value
  if (!clip || !element || !p || !videoReady.value || e.button !== 0) return
  video.value?.pause()
  const bounds = element.getBoundingClientRect(), initial = { x: clip.x, y: clip.y, zoom: clip.zoom }
  const dims = canvasDims.value
  const stage = cropStage.value
  const content = stage ? { w: dims.width, h: dims.height } : computeVideoContentRect(dims.width, dims.height, p.source.width / Math.max(1, p.source.height), dims.fit)
  const contentW = bounds.width * (content.w / dims.width)
  const contentH = bounds.height * (content.h / dims.height)
  const startX = e.clientX, startY = e.clientY
  let changed = false
  startPointerOperation(event => {
    if (Math.hypot(event.clientX - startX, event.clientY - startY) < 2) return
    if (!changed) { remember(); changed = true }
    const delta = { x: (event.clientX - startX) / Math.max(1, contentW), y: (event.clientY - startY) / Math.max(1, contentH) }
    Object.assign(clip, stage ? adjustStageCrop(stage, initial, handle, delta) : adjustCameraCrop(initial, handle, delta), { origin: 'manual' })
    paint()
  })
}
function cropKey(e: KeyboardEvent, handle: CropHandle) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishCropEditing(); return }
  const clip = cameraEditing.value, p = project.value
  if (!clip || !p || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault(); e.stopPropagation(); remember()
  const step = e.shiftKey ? 10 : 1
  const delta = { x: (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0) / p.source.width,
    y: (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0) / p.source.height }
  Object.assign(clip, cropStage.value ? adjustStageCrop(cropStage.value, clip, handle, delta) : adjustCameraCrop(clip, handle, delta), { origin: 'manual' })
  paint()
}
function displayPoint(e: PointerEvent): Point { const r = canvas.value!.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) } }
function sourcePoint(point: Point): Point {
  if (!project.value || cameraEditing.value) return point
  const p = displayToSourceNormalized(project.value, presentedTime.value, point)
  return { x: clamp(p.x), y: clamp(p.y) }
}
function canvasDown(e: PointerEvent) {
  if (exporting.value || !videoReady.value) return
  if (e.button === 1 || (e.button === 0 && e.altKey)) return
  if (tool.value === 'select') {
    if (cropEditing.value) return
    // 右键拖拽，或 Ctrl/⌘ + 左键拖拽：随时在成片舞台中直接移动录屏画面的位置
    if (e.button === 2 || (e.button === 0 && (e.ctrlKey || e.metaKey))) {
      e.preventDefault()
      startPreviewStageMove(e)
      return
    }
    if (e.button !== 0) return
    // 选择工具：点中画面上的图层片段就选中它，并可以直接拖动；空白区域按当前模式旋转三维或移动录屏位置
    const id = hitTest(e)
    if (id) { selectLayer(id); nextTick(() => { paint(); if (layerBox.value) dragLayer(e) }); return }
    if (canOrbit3DInPreview.value) {
      if (stageDragMode.value === 'move') startPreviewStageMove(e)
      else startPreview3DOrbit(e)
    }
    return
  }
  video.value?.pause()
  if (tool.value === 'pen') { penDown(e); canvas.value?.setPointerCapture(e.pointerId); return }
  const p = displayPoint(e); drawing.value = { start: p, end: p }; canvas.value?.setPointerCapture(e.pointerId)
}
function canvasMove(e: PointerEvent) { if (tool.value === 'pen') penMove(e); else if (drawing.value) drawing.value.end = displayPoint(e) }
function cancelDrawing() { drawing.value = null }
function canvasDoubleClick() { if (tool.value === 'pen' && finishPen()) tool.value = 'select' }
/** 选中一个图层片段但不移动播放头（在预览里点选、或刚添加时用）。 */
function selectLayer(id: string) {
  selectedItems.value = [{ kind: 'annotations', id }]; selection.value = selectedItems.value[0]
  if (project.value) activeTrackId.value = findAnnotation(project.value, id)?.track?.id ?? null
  cropEditing.value = false; inspector.value = 'overlay'; overlaySubTab.value = 'layer'; inspectorExpanded.value = true
}
function nudgeLayer(e: KeyboardEvent) {
  const clip = selectedAnnotation.value, step = e.shiftKey ? 0.05 : 0.005
  const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
  if (!clip || !move || selectedTextLocked.value || exporting.value) return
  e.preventDefault(); e.stopPropagation(); remember()
  clip.x = clamp(clip.x + move[0]); clip.y = clamp(clip.y + move[1]); paint()
}
function canvasUp(e: PointerEvent) {
  if (tool.value === 'pen') { penUp(); return }
  const p = project.value, d = drawing.value
  if (!p || !d) return
  d.end = displayPoint(e); const a = sourcePoint(d.start), b = sourcePoint(d.end)
  if (isShapeTool(tool.value)) {
    // 形状工具：按拖出来的范围建一个形状（太小的忽略），然后回到选择工具
    createShape(tool.value, d.start, d.end)
    drawing.value = null; tool.value = 'select'; navigationExpanded.value = true; paint()
    return
  }
  remember()
  if (tool.value === 'zoom') {
    if (Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01) { drawing.value = null; return }
    const rect = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
    const old = selectedCamera.value
    const start = old?.start ?? Math.max(0, Math.min(time.value, duration.value - 0.01))
    const c = cameraForRect(rect, start, old ? old.end - old.start : Math.min(3, duration.value - start), p.source.width / p.source.height)
    // 三维舞台上按屏幕上框出的范围取景：放大后看到的就是框里的画面
    const stage = frameProjector3D(p, presentedTime.value, canvasDims.value.width, canvasDims.value.height)
    if (stage) {
      const w = Math.abs(d.end.x - d.start.x), h = Math.abs(d.end.y - d.start.y), size = Math.max(w, h)
      Object.assign(c, cameraForStageRect(stage, (d.start.x + d.end.x - size) / 2, (d.start.y + d.end.y - size) / 2, size))
    }
    if (old) { Object.assign(old, { x: c.x, y: c.y, zoom: c.zoom, origin: 'manual' }); selection.value = { kind: 'cameras', id: old.id } }
    else { p.cameras.push(c); selection.value = { kind: 'cameras', id: c.id } }
  } else {
    const start = Math.min(time.value, duration.value - 0.01)
    const c = { id: makeId(), start, end: Math.min(duration.value, start + 3), ...b, text: t('editor.typeYourCaptionHere'), color: '#ffffff', fontSize: 36, origin: 'manual' as const, enabled: true }
    freeAnnotationTarget(c.start, c.end).push(c); selection.value = { kind: 'annotations', id: c.id }; inspector.value = 'overlay'; overlaySubTab.value = 'layer'; inspectorExpanded.value = true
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
  localStorage.setItem('editor_show_navigator', String(showOverview.value))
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
  type DragItem = { clip: AnnotationClip | EditorProject['cameras'][number] | Scene3DClip | SpeedClip; start: number; end: number }
  const items = (edge === 'move' ? selectedItems.value : [{ kind, id }]).flatMap((selected): DragItem[] => {
    if (selected.kind === 'keys' || selected.kind === 'clicks' || selected.kind === 'motions') return []
    if (selected.kind === 'annotations') {
      const home = findAnnotation(p, selected.id)
      return home && !home.track?.locked ? [{ clip: home.clip, start: home.clip.start, end: home.clip.end }] : []
    }
    if (selected.kind === 'scene3d') {
      const clip = p.scene3dClips?.find(item => item.id === selected.id)
      return clip ? [{ clip, start: clip.start, end: clip.end }] : []
    }
    if (selected.kind === 'speed') {
      const clip = p.speedClips?.find(item => item.id === selected.id)
      return clip ? [{ clip, start: clip.start, end: clip.end }] : []
    }
    const clip = p[selected.kind].find(item => item.id === selected.id)
    return clip ? [{ clip, start: clip.start, end: clip.end }] : []
  })
  const startX = e.clientX, minimum = Math.min(...items.map(item => item.start)), maximum = Math.max(...items.map(item => item.end))
  const targets = snapTargets(new Set(items.map(item => item.clip.id)))
  let moved = false
  // 拖到哪条轨道上方：松手时把图层片段移到那条轨道（只对整体移动的图层片段有效）
  let hoverRow: string | null = null
  startPointerOperation(event => {
    if (Math.abs(event.clientX - startX) < 3 && Math.abs(event.clientY - e.clientY) < 6) return
    if (!moved) { remember(); moved = true }
    if (edge === 'move' && kind === 'annotations') hoverRow = (document.elementFromPoint(event.clientX, event.clientY)?.closest('.track[data-track]') as HTMLElement | null)?.dataset.track ?? null
    const raw = (event.clientX - startX) / timelineWidth.value * duration.value
    let delta = raw
    if (edge === 'move') {
      // 整体移动：哪个片段的哪条边离目标最近，就让那条边对齐
      let best: { shift: number; guide: number } | null = null
      if (!event.altKey) for (const item of items) for (const side of [item.start, item.end]) {
        const guide = nearestSnap(side + raw, targets)
        if (guide !== null && (!best || Math.abs(guide - side - raw) < Math.abs(best.shift))) best = { shift: guide - side - raw, guide }
      }
      const snapped = clamp(raw + (best?.shift ?? 0), -minimum, duration.value - maximum)
      // 被时间轴两端挡住、没能对齐时，不显示参考线
      snapGuide.value = best && Math.abs(snapped - raw - best.shift) < 1e-6 ? best.guide : null
      delta = snapped
    }
    for (const item of items) {
      item.clip.origin = 'manual'
      if (edge === 'move') { item.clip.start = item.start + delta; item.clip.end = item.end + delta }
      else if (edge === 'start') item.clip.start = clamp(snapValue(item.start + raw, targets, event.altKey), 0, item.end - .01)
      else item.clip.end = clamp(snapValue(item.end + raw, targets, event.altKey), item.start + .01, duration.value)
    }
    paint()
  }, () => { snapGuide.value = null; if (moved && hoverRow) moveClipsToRow(items.map(item => item.clip.id), hoverRow); if (moved) for (const { clip } of items) if ('transitionIn' in clip) { clip.transitionIn = Math.min(clip.transitionIn, clip.end - clip.start); clip.transitionOut = Math.min(clip.transitionOut, clip.end - clip.start - clip.transitionIn) } })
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
  } catch (e) { notify(t('editor.autosaveFailed', { error: String(e) }), true) }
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
    next.source.audioTracks = source.audioTracks; projectPath.value = defaultPath; await installProject(next); notify(restored ? t('editor.restoredTheSavedProject') : t('editor.automaticAnimationCreated'))
  } catch (e) { if (generation === loadGeneration) notify(t('editor.loadFailed', { error: String(e) }), true) }
  finally { if (generation === loadGeneration) busy.value = false }
}
/** 系统指针的高清图；同一种指针只问一次 */
const sharpPointers: Record<string, Promise<CursorSnapshot | null>> = {}
const sharpPointer: SharpPointerSource = state => {
  const known = sharpPointers[state] ?? invoke<CursorSnapshot | null>('get_sharp_cursor', { cursorState: state }).catch(() => null)
  sharpPointers[state] = known
  return known
}
async function installProject(p: EditorProject) {
  hideFootagePreview(); hoverVideo?.removeAttribute('src'); hoverVideo = undefined
  await prepareCursorImages(p, sharpPointer)
  // 工程里用到的图片素材要先加载好才能画出来
  void prepareImages(p)
  suppressWatch = true; cropEditing.value = false; resetViewZoom(); timelineZoom.value = 100; video.value?.pause(); project.value = p; selectedItems.value = []; draftFields.value = new Set(); loadAnimationDraft(); time.value = 0; videoReady.value = false; selection.value = null; thumbnails.value = []; undoStack.value = []; redoStack.value = []; dirty.value = false; if (!exportSettingsRestored) exportFps.value = p.source.fps > 30 ? 60 : 30
  void prepareMusic()
  nextTick(() => { suppressWatch = false; const v = video.value; if (!v || v.readyState < 1) return; v.currentTime = 0; if (v.readyState >= 2) onVideoReady() })
}
async function openVideo() { const path = await open({ title: t('editor.chooseAShibacastRecording'), multiple: false, filters: [{ name: t('editor.recording'), extensions: ['mp4', 'mkv'] }] }); if (typeof path === 'string') await loadVideo(path) }
async function openProject() {
  const path = await open({ title: t('editor.openRecordingProject'), multiple: false, filters: [{ name: t('editor.shibacastProject'), extensions: ['json'] }] })
  if (typeof path !== 'string') return
  await flushAutosave(); busy.value = true
  try {
    const p = validateProject(await loadProjectFile(path))
    let info: EditorSourceInfo, relinked = false
    try { info = await loadSource(p.source.path) }
    catch (e) {
      // 工程只保存视频的路径；视频被移动或改名后，让用户重新指定它的位置。
      // 后端的这条报错有中英文两个版本，两种都要认
      if (!/找不到视频文件|Video file not found/.test(String(e))) throw e
      const name = p.source.path.split(/[\\/]/).pop() || p.source.path
      const located = await open({ title: t('editor.locateRecording', { name }), multiple: false, filters: [{ name: t('editor.recording'), extensions: ['mp4', 'mkv'] }] })
      if (typeof located !== 'string') throw new Error(t('editor.recordingMissing', { path: p.source.path }))
      info = await loadSource(located); p.source.path = info.videoPath; relinked = true
    }
    applyShortcutPlatform(info)
    p.source.audioTracks = sourceAudioTracks(info); projectPath.value = path; await installProject(p)
    notify(relinked ? t('editor.relinkedTheRecordingSaveThe') : t('editor.projectOpened'))
  } catch (e) { notify(t('editor.openProjectFailed', { error: String(e) }), true) } finally { busy.value = false }
}
// 让编辑引擎里的文字（点击名称、报错）也跟随界面语言
setEngineTranslator((key, _fallback, params) => t(key, params))
// 工程文件校验的报错跟随界面语言
watch(locale, code => setValidationLanguage(code !== 'zh-CN'), { immediate: true })
// 快捷键提示里的修饰键名称跟随录制所在的系统；旧录屏没有这项信息时按当前系统处理。
function applyShortcutPlatform(info: EditorSourceInfo) {
  const recorded = typeof info.capture?.platform === 'string' ? info.capture.platform : null
  setShortcutPlatform(recorded ?? (isMac ? 'macos' : null))
}
async function saveProject() {
  if (!project.value) return
  try {
    const p = validateProject(project.value), snapshot = JSON.stringify(p)
    const path = await save({ title: t('editor.saveRecordingProject'), defaultPath: projectPath.value || `${p.source.path}.shibacast.json`, filters: [{ name: t('editor.shibacastProject'), extensions: ['json'] }] })
    if (!path) return
    projectPath.value = await saveProjectFile(path, p)
    await saveProjectFile(`${p.source.path}.autosave.shibacast.json`, p)
    if (JSON.stringify(project.value) === snapshot) dirty.value = false
    notify(draftFields.value.size ? t('editor.projectSavedPendingSettingsHave') : t('editor.projectSavedTheOriginalVideo'))
  } catch (e) { notify(t('editor.saveProjectFailed', { error: String(e) }), true) }
}
async function generateThumbnails() {
  const p = project.value; if (!p) return
  const generation = loadGeneration
  thumbnailVideo?.removeAttribute('src'); thumbnailVideo = document.createElement('video')
  const v = thumbnailVideo; v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'
  const wait = (event: string, action: () => void) => new Promise<void>((resolve, reject) => {
    const finish = (ok: boolean) => { clearTimeout(timer); v.removeEventListener(event, done); v.removeEventListener('error', fail); ok ? resolve() : reject(new Error(t('editor.couldNotDecodeThumbnails'))) }
    const done = () => finish(true), fail = () => finish(false), timer = setTimeout(fail, 8000)
    v.addEventListener(event, done, { once: true }); v.addEventListener('error', fail, { once: true }); action()
  })
  try {
    await wait('loadeddata', () => { v.src = convertFileSrc(p.source.path); v.load() })
    // 均匀取样，张数固定：长视频和点击很多的录屏也不会解码太久
    const samples = Math.min(16, Math.max(4, Math.ceil(p.source.duration * 2))), images: { id: string; time: number; src: string }[] = []
    const c = document.createElement('canvas'); c.width = 160; c.height = Math.round(160 * p.source.height / p.source.width); const ctx = c.getContext('2d')!
    for (let i = 0; i < samples; i++) {
      if (generation !== loadGeneration || unmounted || thumbnailVideo !== v) return
      const t = Math.min(p.source.duration - 0.001, Math.max(0, (i + 0.5) / samples * p.source.duration))
      if (Math.abs(v.currentTime - t) > 0.0001) await wait('seeked', () => { v.currentTime = t })
      ctx.drawImage(v, 0, 0, c.width, c.height); images.push({ id: `film-${i}`, time: t, src: c.toDataURL('image/jpeg', 0.65) }); thumbnails.value = [...images]
    }
  } catch { /* Preview/export remain usable if thumbnail decoding is unavailable. */ }
  finally { v.removeAttribute('src'); v.load() }
}
async function runExport() {
  if (!project.value) return
  let p: EditorProject
  try { p = validateProject(project.value) } catch (e) { notify(String(e), true); return }
  const gif = exportFormat.value === 'gif'
  const path = await save({ title: t(gif ? 'editor.exportGifChooseANew' : 'editor.exportMp4ChooseANew'), defaultPath: p.source.path.replace(/\.[^.]+$/, '') + (gif ? '-edited.gif' : '-edited.mp4'), filters: [{ name: t(gif ? 'editor.gifImage' : 'editor.mp4Video'), extensions: [gif ? 'gif' : 'mp4'] }] })
  if (!path) return
  video.value?.pause(); exportDialog.value = false; exporting.value = true; exportProgress.value = 0; exportStartedAt.value = Date.now(); exportController = new AbortController()
  const { width, height } = computeExportSize(p, exportResolution.value)
  try {
    await prepareCursorImages(p, sharpPointer)
    await prepareImages(p)
    await prepareMusic(p)
    const activeSpeedClips = p.trackVisibility?.speed === false ? [] : (p.speedClips ?? [])
    const hasSpeedRamps = activeSpeedClips.some(c => c.enabled && Math.abs(c.speed - 1) > 1e-4)
    const timedAudio = hasSpeedRamps
      ? expandTimedSegments(segments.value, activeSpeedClips).map(s => [s.start, s.end, s.speed] as [number, number, number])
      : undefined
    const outroLen = p.outroCard?.enabled ? Math.max(0, p.outroCard.duration) : 0
    const totalOutDuration = segmentsDuration(segments.value, activeSpeedClips, outroLen)
    const sfxWavBase64 = !gif && exportAudio.value !== 'none'
      ? buildExportSfxWavBase64(p, totalOutDuration, segments.value, activeSpeedClips)
      : undefined
    const output = await exportCanvasVideo(
      {
        sourcePath: p.source.path,
        outputPath: path,
        width,
        height,
        fps: exportFps.value,
        audioMode: gif ? 'none' : exportAudio.value,
        audioSegments: hasRemoved.value ? segments.value.map(segment => [segment.start, segment.end] as [number, number]) : [],
        ...(timedAudio ? { audioTimedSegments: timedAudio } : {}),
        audioVolumes: audioVolumes(audioTracks.value.length, p.audio),
        music: gif ? undefined : musicForExport(),
        ...(!gif && exportAudio.value !== 'none' && sounds.value.length ? { sounds: soundsForExport() } : {}),
        ...(sfxWavBase64 ? { sfxWavBase64 } : {}),
      },
      segments.value,
      (ctx, v, t) => renderFrame(ctx, v, p, t),
      value => { exportProgress.value = value },
      exportController.signal,
      {
        speedClips: activeSpeedClips,
        cutTransition: p.cutTransition,
        outroCard: p.outroCard,
        renderOutro: (ctx, progress) => renderOutroFrame(ctx, p, progress, width, height),
      },
    )
    notify(t('editor.exportDone', { path: output }))
  } catch (e) { notify(exportController.signal.aborted ? t('editor.exportCancelledTheUnfinishedFile') : t('editor.exportFailed', { error: String(e) }), !exportController.signal.aborted) }
  finally { exporting.value = false; exportController = undefined; paint() }
}
function abortExport() { exportController?.abort() }
function onKeydown(e: KeyboardEvent) {
  if (fileMenuOpen.value || drawMenuOpen.value || canvasMenuOpen.value) { if (e.key === 'Escape') { e.preventDefault(); closePopovers() } return }
  if (keyMenu.value) { if (e.key === 'Escape') { e.preventDefault(); keyMenu.value = null } return }
  if (trackMenu.value) { if (e.key === 'Escape') { e.preventDefault(); trackMenu.value = null } return }
  // 钢笔画到一半：回车完成，Esc 取消
  if (penDraft.value && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); if (e.key === 'Enter') finishPen(); else cancelPen(); tool.value = 'select'; return }
  if (e.key === 'Escape' && tool.value !== 'select' && !drawing.value) { e.preventDefault(); setTool('select'); return }
  // 快捷键列表打开时，只响应 Esc 关闭
  if (shortcutHelp.value) { if (e.key === 'Escape') { e.preventDefault(); shortcutHelp.value = false } return }
  if ((e.target as HTMLElement).closest('input,textarea,select') || exporting.value || !project.value) return
  if (e.key === 'Escape' && marquee.value) { e.preventDefault(); cancelMarquee?.() }
  else if (e.key === 'Escape' && selectedItems.value.length > 1) { e.preventDefault(); clearSelection() }
  else if (e.key === 'Escape' && cropEditing.value) { e.preventDefault(); finishCropEditing() }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && (e.target as HTMLElement).closest('.timeline')) { e.preventDefault(); selectedItems.value = visibleRows.value.flatMap(row => row.items.map(item => ({ kind: row.kind, id: item.id }))); selection.value = selectedItems.value[0] || null; inspector.value = 'zoom'; inspectorExpanded.value = true }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject() }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelection() }
  else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key.toLowerCase() === 'c' || e.key.toLowerCase() === 'x')) { if (copySelection(e.key.toLowerCase() === 'x')) e.preventDefault() }
  else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'v') { if (pasteClips()) e.preventDefault() }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo() }
  else if (e.key === '=' || e.key === '+') { e.preventDefault(); zoomPreviewViewport(viewZoom.value * 1.2) }
  else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomPreviewViewport(viewZoom.value / 1.2) }
  else if (e.key === '0') { e.preventDefault(); resetViewZoom() }
  else if (e.code === 'Space') { e.preventDefault(); togglePlay() }
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (selectedSoundId.value) removeSound(selectedSoundId.value); else deleteSelection() }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'v') { e.preventDefault(); setTool('select'); stageDragMode.value = 'orbit' }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'm') { e.preventDefault(); setTool('select'); stageDragMode.value = stageDragMode.value === 'move' ? 'orbit' : 'move' }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); setTool(tool.value === 'zoom' ? 'select' : 'zoom') }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 't') { e.preventDefault(); setTool(tool.value === 'text' ? 'select' : 'text') }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'i' || e.key === 'I' || e.key === 'o' || e.key === 'O')) { e.preventDefault(); trimAtPlayhead(e.key.toLowerCase() === 'i' ? 'start' : 'end') }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'x') { e.preventDefault(); addCut() }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); addSpeedClipAtPlayhead() }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); if (e.shiftKey) { video.value?.pause(); seek(time.value + (e.key === 'ArrowRight' ? 1 : -1)) } else stepFrames(e.key === 'ArrowRight' ? 1 : -1) }
  else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); seek(e.key === 'Home' ? trimRange.value.start : trimRange.value.end) }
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
let stageRaf = 0, workspaceRaf = 0, timelineRaf = 0
watch(previewStage, stage => {
  stageObserver?.disconnect(); cancelAnimationFrame(stageRaf)
  if (!stage) return
  stageObserver = new ResizeObserver(entries => {
    const r = entries[0]?.contentRect
    if (!r) return
    const nextW = r.width + 24, nextH = r.height + 24
    cancelAnimationFrame(stageRaf)
    stageRaf = requestAnimationFrame(() => {
      if (!unmounted && (stageSize.value.width !== nextW || stageSize.value.height !== nextH)) {
        stageSize.value = { width: nextW, height: nextH }
      }
    })
  })
  stageObserver.observe(stage)
})
watch(cameraEditing, () => nextTick(paint))
watch(previewQuality, value => { localStorage.setItem('editor_preview_quality', value); paint() })
watch(workspace, element => {
  workspaceObserver?.disconnect(); cancelAnimationFrame(workspaceRaf)
  if (!element) return
  compactWorkspace.value = element.clientWidth <= 800
  workspaceHeight.value = element.clientHeight
  workspaceObserver = new ResizeObserver(() => {
    cancelAnimationFrame(workspaceRaf)
    workspaceRaf = requestAnimationFrame(() => {
      if (unmounted || !workspace.value) return
      compactWorkspace.value = element.clientWidth <= 800
      workspaceHeight.value = element.clientHeight
    })
  })
  workspaceObserver.observe(element)
})
function stopSmoothPlaybackLoop() {
  if (playbackSmoothRaf) {
    cancelAnimationFrame(playbackSmoothRaf)
    playbackSmoothRaf = 0
  }
}
function tickSmoothPlayback(now: number) {
  playbackSmoothRaf = 0
  const p = project.value, v = video.value
  if (unmounted || !playing.value || exporting.value || !p || !v || v.paused || v.seeking) return
  const fps = Math.max(15, p.source.fps || 30)
  // 在两次解码视频帧之间按高刷屏幕垂直同步做亚帧插值（上限 ~1.15 帧），让 30fps 素材的三维旋转、缩放与光标轨迹达到 60/120/144Hz 原生丝滑
  const maxLead = 1.15 / fps
  const elapsedSec = lastPresentedWallMs > 0 ? Math.max(0, (now - lastPresentedWallMs) / 1000) * playbackRate.value : 0
  if (elapsedSec > 0.002) {
    const smoothTime = clamp(presentedTime.value + Math.min(elapsedSec, maxLead), presentedTime.value, trimRange.value.end)
    if (Math.abs(smoothTime - displayRenderTime.value) > 0.0005) {
      paint(smoothTime)
    }
  }
  playbackSmoothRaf = requestAnimationFrame(tickSmoothPlayback)
}
watch(playing, isPlaying => {
  stopSmoothPlaybackLoop()
  if (isPlaying) {
    cancelAnimationFrame(outroPreviewRaf)
    outroPreviewProgress.value = null
    const p = project.value
    const speeds = p?.trackVisibility?.speed === false ? [] : (p?.speedClips ?? [])
    lastSfxOutTime = sourceToOutputTime(segments.value, time.value, speeds)
    lastPresentedWallMs = performance.now()
    playbackSmoothRaf = requestAnimationFrame(tickSmoothPlayback)
  } else {
    previewTrailReady = false
    displayRenderTime.value = presentedTime.value
    paint(presentedTime.value)
  }
})
watch(video, element => {
  stopFrameClock?.()
  if (element) stopFrameClock = bindVideoFrameClock(element, mediaTime => {
    presentedTime.value = mediaTime
    lastPresentedWallMs = performance.now()
    if (playing.value) {
      time.value = mediaTime
      const p = project.value
      const speeds = p?.trackVisibility?.speed === false ? [] : (p?.speedClips ?? [])
      if (p?.sfx?.enabled) {
        const curOut = sourceToOutputTime(segments.value, mediaTime, speeds)
        liveSfxPlayer.triggerWindow(compiledLiveSfxEvents.value, lastSfxOutTime, curOut, p.sfx.volume)
        lastSfxOutTime = curOut
      }
      // 遇到剪掉的部分就跳到下一段保留的内容；后面没有了就播放片尾品牌卡（若开启）或停在终点
      if (hasRemoved.value) {
        const next = nextKeptTime(mediaTime)
        if (next === null) {
          element.pause()
          seek(trimRange.value.end)
        } else if (next > mediaTime + 0.0005) {
          if (p?.cutTransition && p.cutTransition !== 'none' && canvas.value) {
            previewCutOutgoingCanvas ??= document.createElement('canvas')
            previewCutOutgoingCanvas.width = canvas.value.width
            previewCutOutgoingCanvas.height = canvas.value.height
            previewCutOutgoingCanvas.getContext('2d')?.drawImage(canvas.value, 0, 0)
            previewCutJumpAt = performance.now()
          }
          element.currentTime = next
          time.value = next
          lastSfxOutTime = sourceToOutputTime(segments.value, next, speeds)
        }
      }
    }
    paint(mediaTime)
  }, project.value?.source.fps || 30)
})
watch(timelineScroll, element => {
  timelineObserver?.disconnect(); cancelAnimationFrame(timelineRaf)
  if (!element) return
  timelineViewport.value = element.clientWidth
  timelineObserver = new ResizeObserver(() => {
    cancelAnimationFrame(timelineRaf)
    timelineRaf = requestAnimationFrame(() => {
      if (!unmounted && timelineScroll.value && timelineViewport.value !== element.clientWidth) {
        timelineViewport.value = element.clientWidth
      }
    })
  })
  timelineObserver.observe(element)
})
function preventInterfaceZoom(e: WheelEvent) { if (e.ctrlKey || e.metaKey) e.preventDefault() }
onMounted(() => { window.addEventListener('keydown', onKeydown); window.addEventListener('wheel', preventInterfaceZoom, { passive: false, capture: true }) })
onBeforeUnmount(() => { unmounted = true; clearTimeout(toastTimer); hideFootagePreview(); hoverVideo?.removeAttribute('src'); stopSmoothPlaybackLoop(); cancelAnimationFrame(outroPreviewRaf); liveSfxPlayer.dispose(); cancelAnimationFrame(cursorPreviewRaf); cancelAnimationFrame(cubeTweenRaf); cancelAnimationFrame(stageRaf); cancelAnimationFrame(workspaceRaf); cancelAnimationFrame(timelineRaf); loadGeneration++; abortExport(); dragCleanup?.(); stageObserver?.disconnect(); timelineObserver?.disconnect(); workspaceObserver?.disconnect(); stopFrameClock?.(); window.removeEventListener('keydown', onKeydown); window.removeEventListener('wheel', preventInterfaceZoom, true); flushAutosave(); thumbnailVideo?.removeAttribute('src') })
</script>

<style scoped src="../editor/styles/layout.css"></style>
<style scoped src="../editor/styles/stage.css"></style>
<style scoped src="../editor/styles/inspector.css"></style>
<style scoped src="../editor/styles/timeline.css"></style>
