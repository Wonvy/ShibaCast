<template>
  <section class="recording-editor" :class="{ 'is-exporting': exporting, 'inspector-open': inspectorExpanded, 'navigation-open': navigationExpanded }">
    <header class="editor-header">
      <div class="editor-brand"><ShibaLogo :size="24" /><strong>ShibaCast</strong><span>{{ t('editor.editor') }}</span></div>
      <div class="project-title"><strong>{{ project?.name || t('editor.recordingEditor') }}</strong><small>{{ project ? `${project.source.width} × ${project.source.height} · ${project.source.fps.toFixed(0)} fps` : t('editor.turnARecordingIntoA') }}{{ dirty ? t('editor.unsaved') : '' }}</small></div>
      <div class="header-actions">
        <div v-if="project" class="header-history" role="group" :aria-label="t('editor.undoAndRedo')"><button :title="t('editor.undoCtrlZ')" :aria-label="t('editor.undo')" :disabled="!undoStack.length || exporting" @click="undo"><Undo2 :size="16" /></button><button :title="t('editor.redoCtrlShiftZ')" :aria-label="t('editor.redo')" :disabled="!redoStack.length || exporting" @click="redo"><Redo2 :size="16" /></button></div>
        <button v-if="project" :title="t('editor.toggleNavigator')" :aria-label="t('editor.toggleNavigator')" :class="{ active: showOverview }" @click="toggleNavigation"><Map :size="16" /></button>
        <button :title="t('editor.openRecording')" :aria-label="t('editor.openRecording')" :disabled="busy || exporting" @click="openVideo"><Video :size="16" /></button>
        <button :title="t('editor.openProject')" :aria-label="t('editor.openProject')" :disabled="busy || exporting" @click="openProject"><FolderOpen :size="16" /></button>
        <button :title="t('editor.saveProjectCtrlS')" :aria-label="t('editor.saveProject')" :disabled="!project || busy || exporting" @click="saveProject"><Save :size="16" /></button>
        <button :title="t('editor.exportMp4')" :aria-label="t('editor.exportMp4')" class="primary" :disabled="!project || busy || exporting" @click="exportDialog = true"><FileOutput :size="14" />{{ t('editor.export') }}</button>
      </div>
    </header>
    <div v-if="!project" class="editor-empty"><MousePointer2 class="empty-symbol" :size="64" /><h2>{{ t('editor.startFromYourClicksAnd') }}</h2><p>{{ t('editor.openANewRecordingTo') }}<br>{{ t('editor.seeEveryClickAndShortcut') }}</p><button class="primary" :disabled="busy" @click="openVideo">{{ busy ? t('editor.loading') : t('editor.chooseRecording') }}</button></div>
    <template v-else>
      <div ref="workspace" class="editor-workspace" :class="{ 'navigation-collapsed': !showOverview }" :style="{ '--inspector-width': `${inspectorWidth}px`, '--navigation-width': `${navigationWidth}px` }">
        <aside v-show="showOverview" class="navigation-panel" :aria-label="t('editor.navigatorPanel')">
          <div class="left-tabs" role="tablist" :aria-label="t('media.tabs')"><button v-for="item in leftTabs" :key="item.id" role="tab" :aria-selected="leftTab === item.id" :class="{ active: leftTab === item.id }" @click="leftTab = item.id">{{ t(item.label) }}</button></div>
          <MediaPanel v-if="leftTab !== 'navigator'" :tab="leftTab" :assets="project.assets ?? []" :source-name="project.name" :disabled="exporting" :music="project.music" @add="addPreset" @add-asset="addAsset" @remove-asset="removeAsset" @import="importImages" @import-music="importMusic" @remove-music="removeMusic" @remember="remember" @music="updateMusic" />
          <div v-show="leftTab === 'navigator'" class="navigation-preview" :style="{ height: `${navigationOverviewHeight}px` }">
          <div class="overview" :aria-label="t('editor.fullFrameNavigator')" :title="t('editor.theFrameShowsTheVisible')"><canvas ref="overviewCanvas" :aria-label="t('editor.theFrameShowsTheZoomed')" /></div>
          <div class="navigation-details"><div class="navigation-view"><span>{{ t('editor.currentView') }}</span><output>{{ overviewZoom.toFixed(2) }}×</output></div><div class="navigation-source"><span>{{ t('editor.size2') }}</span><output>{{ project.source.width }} × {{ project.source.height }}</output></div></div>
          </div>
          <div v-show="leftTab === 'navigator'" class="navigation-height-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizeNavigatorHeight')" aria-orientation="horizontal" :title="t('editor.dragToResizeDoubleClick')" @pointerdown="resizeNavigationHeight" @dblclick="setNavigationHeight(200)" @keydown.up.prevent="setNavigationHeight(navigationPreviewHeight - 8)" @keydown.down.prevent="setNavigationHeight(navigationPreviewHeight + 8)"><Minus :size="20" /></div>
          <div v-show="leftTab === 'navigator'" class="inspector-body selection-properties" :aria-label="t('editor.selectedClipProperties')">
            <h3>{{ selectedItems.length > 1 ? t('editor.selectedClips', { count: selectedItems.length }) : selectedItem ? selectedLabel : t('editor.mediaInfo') }}</h3>
            <dl v-if="selectionDetails.length" class="selection-details"><div v-for="detail in selectionDetails" :key="detail.label"><dt>{{ detail.label }}</dt><dd>{{ detail.value }}</dd></div></dl>
          </div>
        </aside>
        <div v-show="showOverview" class="navigation-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizeNavigatorWidth')" aria-orientation="vertical" :title="t('editor.dragToResizeTheNavigator')" @pointerdown="resizeNavigation" @dblclick="setNavigationWidth(200)" @keydown.right.prevent="setNavigationWidth(navigationWidth + 8)" @keydown.left.prevent="setNavigationWidth(navigationWidth - 8)"><Minus class="divider-line vertical" :size="20" /></div>
        <main class="preview-panel">
          <div ref="previewStage" class="preview-stage">
            <div class="preview-frame" :style="previewFrameStyle">
              <video ref="video" class="decode-video" crossorigin="anonymous" :src="videoUrl" preload="auto" @loadeddata="onVideoReady" @timeupdate="onTimeUpdate" @play="playing = true" @pause="playing = false" @ended="playing = false" @seeked="onSeeked" @error="videoError" />
              <canvas ref="canvas" :aria-label="t('editor.previewWithTheZoomTool')" :class="{ drawing: tool !== 'select' }" @pointerdown="canvasDown" @pointermove="canvasMove" @pointerup="canvasUp" @pointercancel="cancelDrawing" @dblclick="canvasDoubleClick" />
              <svg v-if="penDraft" class="pen-overlay" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"><path :d="penPath" /><path class="preview" :d="penPreview" /><circle v-for="(node, index) in penDraft.nodes" :key="index" :cx="node.x * 1000" :cy="node.y * 1000" r="5" :class="{ first: index === 0 }" /></svg>
              <div v-if="layerBox && tool === 'select' && !cropEditing" class="layer-box" :class="{ locked: selectedTextLocked }" :style="layerBox" role="button" tabindex="0" :aria-label="t('layer.box')" :title="textEditStyle ? t('layer.boxText') : t('layer.box')" @pointerdown.stop.prevent="dragLayer" @dblclick.stop="startTextEdit" @keydown="nudgeLayer">
                <textarea v-if="textEditing && selectedAnnotation" ref="textEditor" class="layer-text-editor" :style="textEditStyle ?? undefined" :value="selectedAnnotation.text" maxlength="2000" spellcheck="false" :aria-label="t('editor.textContent')" :title="t('layer.textEditTip')" @input="selectedAnnotation.text = ($event.target as HTMLTextAreaElement).value" @pointerdown.stop @dblclick.stop @keydown.stop="textEditKey" @blur="finishTextEdit()"></textarea>
                <template v-if="!selectedTextLocked"><i v-for="corner in ['nw', 'ne', 'sw', 'se']" :key="corner" class="layer-handle" :class="corner" role="button" :aria-label="t('layer.resize')" :title="t('layer.resize')" @pointerdown.stop.prevent="resizeLayer" /><i v-if="canRotate" class="layer-rotate" role="button" :aria-label="t('layer.rotate')" :title="t('layer.rotate')" @pointerdown.stop.prevent="rotateLayer" /></template>
              </div>
              <template v-if="tool === 'select' && !selectedTextLocked">
                <svg v-if="pathHandles.length" class="pen-overlay handle-lines" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"><line v-for="handle in pathHandles" :key="`${handle.index}-${handle.side}`" :x1="handle.anchor.x * 1000" :y1="handle.anchor.y * 1000" :x2="handle.x * 1000" :y2="handle.y * 1000" /></svg>
                <i v-for="handle in pathHandles" :key="`handle-${handle.index}-${handle.side}`" class="path-handle" :style="{ left: `${handle.x * 100}%`, top: `${handle.y * 100}%` }" role="button" :aria-label="t('layer.handle', { n: handle.index + 1 })" :title="t('layer.handle', { n: handle.index + 1 })" @pointerdown.stop.prevent="dragPathHandle($event, handle.index, handle.side)" />
                <i v-for="(node, index) in pathNodes" :key="`node-${index}`" class="path-node" :style="{ left: `${node.x * 100}%`, top: `${node.y * 100}%` }" role="button" :aria-label="t('layer.node', { n: index + 1 })" :title="t('layer.nodeTip', { n: index + 1 })" @pointerdown.stop.prevent="dragPathNode($event, index)" @dblclick.stop="removePathNode(index)" />
              </template>
              <div v-if="selectionBox" class="selection-box" :style="selectionBox" />
              <div v-if="keyHintEditing && keyHintBox" class="key-hint-box" :style="keyHintBox" role="button" tabindex="0" :aria-label="t('editor.keyHintBox')" :title="t('editor.keyHintBox')" @pointerdown.stop.prevent="dragKeyHint" @wheel.prevent="wheelKeyHint" @keydown="nudgeKeyHint"><i class="key-hint-handle" role="button" :aria-label="t('editor.keyHintResize')" :title="t('editor.keyHintResize')" @pointerdown.stop.prevent="scaleKeyHint" /></div>
              <div v-if="cameraEditing && cropBoxStyle" class="camera-crop-overlay">
                <div class="camera-crop-region" :style="cropBoxStyle" role="button" tabindex="0" :aria-label="t('editor.moveTheCropFrame')" :title="t('editor.dragToMoveTheFrame')" @wheel="clipWheel($event, 'cameras', cameraEditing.id)" @pointerdown.stop.prevent="cropDown($event, 'move')" @keydown="cropKey($event, 'move')">
                  <button v-for="corner in cropCorners" :key="corner.handle" class="crop-handle" :class="corner.handle" :aria-label="t('editor.resizeCropCorner', { corner: corner.label })" :title="t('editor.dragCropCorner', { corner: corner.label })" @pointerdown.stop.prevent="cropDown($event, corner.handle)" @keydown="cropKey($event, corner.handle)" />
                  <output>{{ cameraEditing.zoom.toFixed(2) }}×</output>
                </div>
                <button class="crop-done" :title="t('editor.finishFramingEsc')" :aria-label="t('editor.finishFraming')" @click="finishCropEditing"><Check :size="14" />{{ t('editor.done') }}</button>
              </div>
              <div v-if="!videoReady" class="preview-loading">{{ t('editor.decodingVideo') }}</div>
            </div>
          </div>
          <div class="transport">
            <div class="transport-center" :aria-label="t('editor.playbackControls')">
            <button class="transport-play" :title="playing ? t('editor.pauseSpace') : t('editor.playSpace')" :aria-label="playing ? t('editor.pause') : t('editor.play')" :disabled="!videoReady || exporting" @click="togglePlay"><Pause v-if="playing" :size="16" /><Play v-else :size="16" /></button>
            <button :title="t('editor.stop')" :aria-label="t('editor.stop')" :disabled="!videoReady || exporting" @click="stopPlayback"><Square :size="14" /></button>
            <output class="transport-time" :aria-label="t('editor.currentTimeAndTotalDuration')"><span>{{ clock(time) }}</span><span class="transport-total"> / {{ clock(duration) }}</span><span v-if="hasRemoved" class="transport-trim" :title="t('editor.trimKeptTitle')">{{ t('editor.trimKept', { time: clock(keptDuration) }) }}</span></output>
            </div>
            <input class="transport-seek" :aria-label="t('editor.playbackPosition')" v-range-style type="range" :value="time" min="0" :max="duration" step="0.01" :disabled="exporting" @input="seek(Number(($event.target as HTMLInputElement).value))">
            <div class="transport-right" :aria-label="t('editor.previewOptions')">
            <label class="preview-quality preview-speed" :title="t('editor.playbackSpeed')"><select :aria-label="t('editor.playbackSpeed')" v-model.number="playbackRate"><option :value="0.5">0.5×</option><option :value="1">1×</option><option :value="1.5">1.5×</option><option :value="2">2×</option></select></label>
            <label class="preview-quality" :title="t('editor.previewQuality')"><select :aria-label="t('editor.previewQuality')" v-model="previewQuality" @change="paint"><option value="source">{{ t('editor.source') }}</option><option value="360">360p</option><option value="720">720p</option><option value="1080">1080p</option><option value="1440">2K</option><option value="2160">4K</option></select></label>

            </div>
          </div>
        </main>
        <div class="inspector-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizePropertiesPanel')" aria-orientation="vertical" :title="t('editor.dragToResizeThePanel')" @pointerdown="resizeInspector" @dblclick="setInspectorWidth(288)" @keydown.left.prevent="setInspectorWidth(inspectorWidth + 8)" @keydown.right.prevent="setInspectorWidth(inspectorWidth - 8)"><Minus class="divider-line vertical" :size="20" /></div>
        <aside class="inspector" :aria-label="t('editor.propertiesPanel')">
          <div class="inspector-tabs"><button class="properties-toggle inspector-dismiss" :title="t('editor.hidePropertiesPanel')" :aria-label="t('editor.hidePropertiesPanel')" @click="inspectorExpanded = false"><X :size="15" /></button><button :title="t('editor.zoom')" :aria-label="t('editor.zoom')" :class="{ active: inspector === 'zoom' }" @click="inspector = 'zoom'"><ZoomIn :size="15" /><span>{{ t('editor.zoom') }}</span></button><button :title="t('editor.cursorMotion')" :aria-label="t('editor.cursorMotion')" :class="{ active: inspector === 'motion' }" @click="inspector = 'motion'"><MoveRight :size="15" /><span>{{ t('editor.cursorMotion') }}</span></button><button :title="t('editor.cursor')" :aria-label="t('editor.cursor')" :class="{ active: inspector === 'cursor' }" @click="inspector = 'cursor'"><MousePointer2 :size="15" /><span>{{ t('editor.cursor') }}</span></button><button :title="t('editor.shortcuts')" :aria-label="t('editor.shortcuts')" :class="{ active: inspector === 'keys' }" @click="inspector = 'keys'"><Keyboard :size="15" /><span>{{ t('editor.shortcuts') }}</span></button><button :title="t('layer.tab')" :aria-label="t('layer.tab')" :class="{ active: inspector === 'text' }" @click="inspector = 'text'"><Layers :size="15" /><span>{{ t('layer.tab') }}</span></button></div>
          <div v-if="inspector === 'zoom' || inspector === 'motion'" class="inspector-section">
            <div class="inspector-body animation-settings">
              <div class="animation-settings-heading"><h3>{{ inspector === 'zoom' ? t('editor.zoom') : t('editor.cursorMotion') }}</h3><button :title="t('editor.discardPendingChanges')" :aria-label="t('editor.discardPendingChanges')" @click="resetAnimationDraft"><Undo2 :size="14" /></button></div>
              <label><span class="parameter-label">{{ animationTarget === 'cameras' ? t('editor.zoomPreset') : t('editor.motionPreset') }}</span><select :aria-label="animationTarget === 'cameras' ? t('editor.zoomPreset') : t('editor.motionPreset')" v-model="animationDraft.style" @change="applyStyle"><option value="conservative">{{ animationTarget === 'cameras' ? t('editor.subtleZoom') : t('editor.slowMove') }}</option><option value="natural">{{ animationTarget === 'cameras' ? t('editor.standardZoom') : t('editor.standardSpeed') }}</option><option value="lively">{{ animationTarget === 'cameras' ? t('editor.strongZoomSpring') : t('editor.fastMoveSpring') }}</option></select></label>
              <p class="draft-note preset-description">{{ animationTarget === 'cameras' ? t('editor.zoomSummary', { zoom: animationDraft.zoom.toFixed(1), ms: Math.round(animationDraft.transitionDuration * 1000) }) : t('editor.motionSummary', { ms: Math.round(animationDraft.movementDuration * 1000) }) }} · {{ { linear: t('editor.linear'), easeInOut: t('editor.easeInAndOut'), easeOut: t('editor.easeOut'), spring: t('editor.spring') }[animationDraft.easing] }}</p>
              <section v-if="animationTarget === 'cameras'" class="animation-parameters" :aria-label="t('editor.cameraSettings')">
                <ParameterBar :label="t('editor.zoomLevel')" :range-label="t('editor.automaticZoomLevel')" unit="×"    v-model="animationDraft.zoom" min="1" max="20" step="0.1" @input="markDraftField('zoom')"  />
                <ParameterBar :label="t('editor.smoothing')" :range-label="t('editor.cameraSmoothingMs')" unit="ms"    v-model="cameraTransitionMs" min="0" :max="Math.max(3000, cameraTransitionMs)" step="50"  @input="markDraftField('transitionDuration')" />
                <ParameterBar :label="t('editor.leadTime')" :range-label="t('editor.zoomLeadTimeMs')" unit="ms" v-model="cameraAdvanceMs" min="0" max="5000" step="50" />
                <p class="draft-note">{{ t('editor.startZoomingBeforeTheClick') }}</p>
                
                  <ParameterBar :label="t('editor.safeZone')" :range-label="t('editor.cameraSafeZone')" unit="%"    v-model="cameraSafeZonePercent" min="0" max="90" step="5"  @input="markDraftField('cameraSafeZone')" />
                  <label><span class="parameter-label">{{ t('editor.cameraMode') }}</span><select :aria-label="t('editor.cameraMode')" v-model="animationDraft.cameraMode" @change="markDraftField('cameraMode')"><option value="hold">{{ t('editor.stayZoomedIn') }}</option><option value="auto-return">{{ t('editor.zoomOutWhenIdle') }}</option></select></label>
                  <template v-if="animationDraft.cameraMode === 'auto-return'"><ParameterBar :label="t('editor.holdTime')" :range-label="t('editor.cameraHoldTimeS')" unit="s"    v-model="animationDraft.holdDuration" min="0" :max="Math.max(10, animationDraft.holdDuration)" step="0.1" @input="markDraftField('holdDuration')"  /></template>
                  <p class="draft-note">{{ t('editor.generationRulesUpdateAutomaticClips') }}</p>
                
              </section>
              <section v-else class="animation-parameters" :aria-label="t('editor.cursorMotionSettings')">
                <ParameterBar :label="t('editor.moveTime')" :range-label="t('editor.cursorMoveTime')" unit="s"    v-model="animationDraft.movementDuration" min="0.01" :max="Math.max(3, animationDraft.movementDuration)" step="0.01" @input="markDraftField('movementDuration')"  />
                <ParameterBar :label="t('editor.moveSpeed')" :range-label="t('editor.cursorMoveSpeed')" unit="px/s"    v-model="animationDraft.movementSpeed" min="0" :max="Math.max(10000, animationDraft.movementSpeed)" step="100" @input="markDraftField('movementSpeed')"  />
                <label class="check"><input type="checkbox" v-model="animationDraft.preserveOriginal" @change="markDraftField('preserveOriginal')"><span class="parameter-label">{{ t('editor.keepTheOriginalPath') }}</span></label><p class="draft-note">{{ t('editor.theOriginalPathModeChanges') }}</p>
              </section>
              <label><span class="parameter-label">{{ t('editor.easing') }}</span><select :aria-label="t('editor.animationEasing')" v-model="animationDraft.easing" @change="markDraftField('easing')"><option value="linear">{{ t('editor.linear') }}</option><option value="easeInOut">{{ t('editor.easeInAndOut') }}</option><option value="easeOut">{{ t('editor.easeOut') }}</option><option value="spring">{{ t('editor.spring') }}</option></select></label>
            </div>
            <footer class="animation-apply-footer"><output aria-live="polite">{{ activeDraftFields.length ? t('editor.pendingFields', { count: activeDraftFields.length }) : t('editor.changeASettingThenApply') }} · {{ t('editor.selectedOfKind', { count: selectedAnimationIds.length, kind: animationTarget === 'cameras' ? t('editor.cameraClips') : t('editor.motionClips') }) }}</output><div><button :disabled="!selectedAnimationIds.length || !selectedDraftFields.length || exporting" @click="applyAnimationSettings('selected')">{{ t('editor.applyToSelected') }}</button><button :title="t('editor.updatesOnlyAutomaticClipsOf')" :disabled="exporting" @click="applyAnimationSettings('all')">{{ t('editor.applyToAll') }}</button></div><span>{{ t('editor.applyToAllUpdatesAutomatic') }}</span></footer>
          </div>
          <div v-else-if="inspector === 'cursor'" class="inspector-section cursor-section">
            <div class="cursor-style-preview"><canvas ref="cursorPreviewCanvas" :aria-label="t('editor.cursorStylePreview')" @pointerdown.prevent="previewMouseButton($event)" @contextmenu.prevent /><div><span>{{ t('editor.preview2') }}</span></div></div>
            <div class="inspector-body cursor-properties">

            <h4 class="inspector-group-title">{{ t('editor.pointerGroup') }}</h4>
            <section class="parameter-group cursor-appearance" :aria-label="t('editor.cursorAppearance')">
            <label class="check"><input type="checkbox" v-model="project.cursor.visible" @pointerdown="remember"><span class="parameter-label">{{ t('editor.showCursor') }}</span></label>
            <label><span class="parameter-label">{{ t('editor.appearance') }}</span><select v-model="project.cursor.shape" @focus="remember"><option value="system">{{ t('editor.recordedSystemCursor') }}</option><option value="arrow">{{ t('editor.arrow') }}</option><option value="circle">{{ t('editor.dot') }}</option><option value="crosshair">{{ t('editor.crosshair') }}</option></select></label>
            <div class="field-pair"><ParameterBar :label="t('editor.size')" :range-label="t('editor.cursorSize')" unit="px" v-model="project.cursor.size" min="4" max="256" step="1" @focus="remember" /><label><span class="parameter-label">{{ t('editor.colour') }}</span><input type="color" v-model="project.cursor.color" @focus="remember"></label></div>
            <label class="check"><input type="checkbox" v-model="project.cursor.shadow" @pointerdown="remember"><span class="parameter-label">{{ t('editor.cursorShadow') }}</span></label>
            </section>
            <h4 class="inspector-group-title">{{ t('editor.clickEffects') }}</h4>
            <label class="check"><input type="checkbox" v-model="project.cursor.ripple" @pointerdown="remember"><span class="parameter-label">{{ t('editor.clickRipple') }}</span></label>
            <template v-if="project.cursor.clickEffects">
              <div class="click-effect-tabs" role="tablist" :aria-label="t('editor.mouseButtonStyle')"><button v-for="side in clickEffectSides" :key="side.value" :id="`click-style-tab-${side.value}`" role="tab" :aria-selected="cursorPreviewSide === side.value" :aria-controls="`click-style-panel-${side.value}`" :tabindex="cursorPreviewSide === side.value ? 0 : -1" :class="{ active: cursorPreviewSide === side.value }" @click="cursorPreviewSide = side.value" @keydown.right.prevent="switchClickStyleTab" @keydown.left.prevent="switchClickStyleTab">{{ side.label }}</button></div>
              <section v-for="side in clickEffectSides.filter(side => side.value === cursorPreviewSide)" :key="side.value" :id="`click-style-panel-${side.value}`" role="tabpanel" :aria-labelledby="`click-style-tab-${side.value}`" class="click-effect-settings">
                <div class="effect-heading"><h3>{{ t('editor.sideEffect', { side: side.label }) }}</h3><label class="check"><input type="checkbox" v-model="project.cursor.clickEffects[side.value].enabled" @pointerdown="remember"><span class="sr-only">{{ t('editor.enableSideEffect', { side: side.label }) }}</span></label></div>
                <label><span class="parameter-label">{{ t('editor.style') }}</span><select :aria-label="t('editor.style')" v-model="project.cursor.clickEffects[side.value].style" @focus="remember"><option value="ring">{{ t('editor.expandingRing') }}</option><option value="filled">{{ t('editor.filledHighlight') }}</option><option value="pulse">{{ t('editor.pulsingRing') }}</option></select></label>
                <div class="field-pair"><label><span class="parameter-label">{{ t('editor.colour') }}</span><input type="color" v-model="project.cursor.clickEffects[side.value].color" @focus="remember"></label><ParameterBar  :label="t('editor.size')"  v-model="project.cursor.clickEffects[side.value].size" min="4" max="256" @focus="remember" /></div>
                <div class="field-pair"><ParameterBar  :label="t('editor.duration')" :input-label="t('editor.durationS')" unit="s"  v-model="project.cursor.clickEffects[side.value].duration" min="0.05" max="5" step="0.05" @focus="remember" /><ParameterBar  :label="t('editor.opacity')"  v-model="project.cursor.clickEffects[side.value].opacity" min="0" max="1" step="0.05" @focus="remember" /></div>
              </section>
            </template>

          </div>
          </div>
          <div v-else-if="inspector === 'text'" class="inspector-section layer-section">
            <LayerInspector v-if="selectedAnnotation" :clip="selectedAnnotation" :locked="selectedTextLocked || exporting" :track-name="selectedTextTrackName" :selected-count="selectedLayerClips.length" @remember="remember" @space="setSpace(selectedAnnotation, $event)" @align="alignSelected" @save-preset="savePreset" />
            <p v-else class="draft-note layer-empty">{{ t('layer.noSelection') }}</p>
          </div>
          <div v-else-if="inspector === 'keys'" class="inspector-body shortcut-properties">
            
            <label class="check"><input type="checkbox" v-model="project.cursor.keyHints" @pointerdown="remember"><span class="parameter-label">{{ t('editor.showShortcutHintsOnScreen') }}</span></label>
            <p class="key-hint-target" role="status">{{ selectedKeyIds.length ? t('editor.keyHintTargetSelected', { count: selectedKeyIds.length }) : t('editor.keyHintTargetAll') }}</p>
            <div class="shortcut-style-grid" role="group" :aria-label="t('editor.shortcutHintStyle')">
              <button v-for="style in shortcutStyles" :key="style.value" class="shortcut-style-card" :class="{ active: activeKeyStyle === style.value }" :aria-label="style.label" :aria-pressed="activeKeyStyle === style.value" @click="chooseShortcutStyle(style.value)">
                <canvas :ref="el => drawStyleSample(el, style.value)" aria-hidden="true" />
                <span>{{ style.label }}<Check v-if="activeKeyStyle === style.value" :size="13" /></span>
              </button>
            </div>
            <ParameterBar :label="t('editor.keyHintSize')" :range-label="t('editor.keyHintSizeLabel')" unit="%" v-model="keyHintScalePercent" :min="KEY_HINT_SCALE_MIN * 100" :max="KEY_HINT_SCALE_MAX * 100" step="5" @focus="remember" />
            <button class="key-hint-reset" :disabled="exporting" @click="resetKeyHint">{{ t('editor.keyHintReset') }}</button>
            <p class="draft-note">{{ t('editor.keyHintHelp') }}</p>
          </div>
        </aside>
      </div>
        <div class="timeline-resizer" role="separator" :aria-label="t('editor.resizeTimelineHeight')" aria-orientation="horizontal" @pointerdown="resizeTimeline"><Minus class="divider-line" :size="22" /></div>
      <section class="timeline" :style="{ '--timeline-height': `${timelineHeight}px` }" :aria-label="t('editor.editingTimeline')">
        <div class="timeline-toolbar"><span class="timeline-timecode" aria-hidden="true"></span><div class="preview-toolstrip" :aria-label="t('editor.previewTools')">
          <div class="preview-tools">
            <div class="tool-group" role="toolbar" :aria-label="t('editor.frameTools')">
            <button :title="t('editor.splitTheZoomClipAt')" :aria-label="t('editor.splitZoomClip')" :disabled="!splitCameraTarget || exporting" @click="splitSelectedCamera"><Scissors :size="15" /></button>
            <button :title="t('editor.trimStartHere')" :aria-label="t('editor.trimStartHere')" :disabled="exporting" @click="trimAtPlayhead('start')"><ArrowLeftToLine :size="15" /><span>{{ t('editor.trimStart') }}</span></button>
            <button :title="t('editor.trimEndHere')" :aria-label="t('editor.trimEndHere')" :disabled="exporting" @click="trimAtPlayhead('end')"><ArrowRightToLine :size="15" /><span>{{ t('editor.trimEnd') }}</span></button>
            <button :title="t('editor.cutAdd')" :aria-label="t('editor.cutAdd')" :disabled="exporting" @click="addCut"><ScissorsLineDashed :size="15" /><span>{{ t('editor.cut') }}</span></button>
            <button v-if="trimmed" :title="t('editor.trimClear')" :aria-label="t('editor.trimClear')" :disabled="exporting" @click="clearTrim"><Undo2 :size="15" /></button>
            <button :title="t('editor.preview')" :aria-label="t('editor.preview')" :class="{ active: tool === 'select' }" @click="setTool('select')"><MousePointer2 :size="15" /><span>{{ t('editor.preview') }}</span></button>
            <button :title="t('editor.zoomArea')" :aria-label="t('editor.zoomArea')" :class="{ active: tool === 'zoom' }" @click="setTool('zoom')"><Scan :size="15" /><span>{{ t('editor.zoomArea') }}</span></button>
            <button :title="t('editor.addText')" :aria-label="t('editor.addText')" :class="{ active: tool === 'text' }" @click="setTool('text')"><Type :size="15" /><span>{{ t('editor.text') }}</span></button>
            <span class="tool-separator" aria-hidden="true"></span>
            <button v-for="item in drawTools" :key="item.id" :title="item.id === 'pen' ? t('tool.penTip') : t('tool.drawTip', { name: t(item.label) })" :aria-label="t(item.label)" :class="{ active: tool === item.id }" :disabled="exporting" @click="setTool(item.id)"><component :is="item.icon" :size="15" /></button>
            </div>
            <div class="preview-options">
            <button :title="t('editor.propertiesPanel')" :aria-label="t('editor.properties')" class="properties-toggle" :class="{ active: inspectorExpanded }" @click="inspectorExpanded = !inspectorExpanded"><PanelRight :size="15" /></button>
            </div>
          </div>
        </div><div class="timeline-right-controls"><button class="add-track" :title="t('editor.addTrackTip')" :aria-label="t('editor.addTrack')" :disabled="exporting" @click="addOverlayTrack"><Plus :size="14" /><span>{{ t('editor.trackShort') }}</span></button><label :title="t('editor.timelineZoom')"><input :aria-label="t('editor.timelineZoom')" v-model.number="timelineZoom" v-range-style type="range" min="5" max="800" step="5"><output>{{ Math.round(timelineZoom) }}%</output></label></div></div>
        <div class="track-column-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizeTrackNameColumn')" aria-orientation="vertical" :aria-valuenow="trackLabelWidth" :style="{ left: `${trackLabelWidth - 3}px` }" :title="t('editor.dragToResizeTheName')" @pointerdown.stop="resizeTrackLabels" @dblclick="setTrackLabelWidth(112)" @keydown.left.stop.prevent="setTrackLabelWidth(trackLabelWidth - 8)" @keydown.right.stop.prevent="setTrackLabelWidth(trackLabelWidth + 8)"><Minus class="vertical" :size="18" /></div>
        <div ref="timelineRuler" class="timeline-ruler-viewport" :style="{ width: timelineViewport ? `${timelineViewport}px` : '100%' }" @wheel.prevent="timelineWheel"><div :style="{ width: `${timelineWidth + trackLabelWidth + 10}px`, '--track-label-width': `${trackLabelWidth}px` }">
          <div class="track ruler"><div class="track-label" aria-hidden="true"></div><div class="track-content" @pointerdown="scrub"><i v-for="tick in minorTicks" :key="`minor-${tick}`" class="minor-tick" :style="{ left: `${tick / duration * 100}%` }" /><span v-for="tick in ticks" :key="tick" class="tick" :style="{ left: `${tick / duration * 100}%` }">{{ rulerTime(tick) }}</span><div v-for="gap in removedRanges" :key="gap.start" class="trim-shade" :style="{ left: `${gap.start / duration * 100}%`, width: `${(gap.end - gap.start) / duration * 100}%` }" /><button class="trim-handle start" :style="{ left: `${trimRange.start / duration * 100}%` }" :title="t('editor.trimDragStart')" :aria-label="t('editor.trimDragStart')" :disabled="exporting" @pointerdown.stop.prevent="dragTrim($event, 'start')" /><button class="trim-handle end" :style="{ left: `${trimRange.end / duration * 100}%` }" :title="t('editor.trimDragEnd')" :aria-label="t('editor.trimDragEnd')" :disabled="exporting" @pointerdown.stop.prevent="dragTrim($event, 'end')" /><template v-for="cut in cuts" :key="cut.id"><button class="trim-handle cut" :style="{ left: `${cut.start / duration * 100}%` }" :title="t('editor.cutDragStart')" :aria-label="t('editor.cutDragStart')" :disabled="exporting" @pointerdown.stop.prevent="dragCut($event, cut.id, 'start')" /><button class="trim-handle cut" :style="{ left: `${cut.end / duration * 100}%` }" :title="t('editor.cutDragEnd')" :aria-label="t('editor.cutDragEnd')" :disabled="exporting" @pointerdown.stop.prevent="dragCut($event, cut.id, 'end')" /><button class="cut-restore" :style="{ left: `${(cut.start + cut.end) / 2 / duration * 100}%` }" :title="t('editor.cutRestore')" :aria-label="t('editor.cutRestore')" :disabled="exporting" @pointerdown.stop @click.stop="removeCut(cut.id)"><X :size="11" /></button></template><div v-if="snapGuide !== null" class="snap-guide" :style="{ left: `${snapGuide / duration * 100}%` }" /><div class="playhead" :style="playheadStyle" /></div></div>
        </div></div>
        <div ref="timelineScroll" class="timeline-scroll" @scroll="syncTimelineRuler" tabindex="0" :title="t('editor.dragOnEmptySpaceTo')" @pointerdown="timelineBackgroundDown" @wheel.prevent="timelineWheel"><div class="timeline-inner" :style="{ width: `${timelineWidth + trackLabelWidth + 10}px`, '--track-label-width': `${trackLabelWidth}px` }">

          <div v-for="row in rows" :key="row.key" :data-track="row.key" class="track" :class="[row.kind, { 'track-disabled': !rowEnabled(row), 'track-active': row.kind === 'annotations' && activeTrackId === (row.trackId ?? null), 'track-locked': row.locked }]" :style="{ height: `${trackHeight(row.key)}px` }"><button class="track-label track-toggle" :style="{ '--track-color': row.color }" :aria-label="t('editor.toggleTrackEffect', { action: rowEnabled(row) ? t('editor.hide') : t('editor.show'), name: row.name })" :title="`${row.name} · ${rowEnabled(row) ? t('editor.onClickToTurnOff') : t('editor.offClickToTurnOn')}`" :aria-pressed="rowEnabled(row)" @pointerdown.stop @keydown.space.stop @keydown.enter.stop @click.stop="toggleRow(row)" @contextmenu.prevent.stop="openTrackMenu($event, row)"><component :is="row.locked ? Lock : trackIcons[row.kind]" :size="14" /><span>{{ row.name }}</span></button><div class="track-content">
            <button v-for="item in row.items" :key="item.id" class="timeline-clip" @contextmenu.prevent.stop="openKeyMenu($event, row.kind, item.id)" :data-gesture="'gesture' in item ? item.gesture : undefined" :data-kind="row.kind" :data-id="item.id" :data-button="row.kind === 'clicks' && 'button' in item ? (item.button || 'left') : undefined" :class="{ marker: item.marker, chosen: isSelected(row.kind, item.id), muted: !item.enabled, manual: item.origin === 'manual', 'modifier-key': row.kind === 'keys' && isModifier(item.label) }" :style="{ top: row.kind === 'keys' ? `${keyboardLayout.top[item.id] + Math.max(0, trackHeight('keys') - keyboardLayout.height) / 2}px` : undefined, left: `${item.start / duration * 100}%`, width: row.kind === 'keys' ? `${(item.end - item.start) / duration * 100}%` : item.marker ? undefined : `${Math.max(0.2, (item.end - item.start) / duration * 100)}%`, '--clip-color': item.markerColor || row.color }" :title="row.kind === 'keys' ? `${item.label} · ${clock(item.start)} – ${clock(item.end)} · ${Math.round((item.end - item.start) * 1000)} ms` : `${item.label} · ${clock(item.start)}`" :aria-label="`${row.name} ${item.label} ${clock(item.start)}`" @pointerdown.stop="clipDown($event, row.kind, item.id, 'move')" @click.stop="clipClick($event, row.kind, item.id)" @wheel="clipWheel($event, row.kind, item.id)">
              <i v-if="!item.marker && row.kind !== 'motions'" class="resize-handle left" @pointerdown.stop="clipDown($event, row.kind, item.id, 'start')" /><span><MoveRight v-if="row.kind === 'motions'" :size="14" /><template v-else>{{ item.label }}</template></span><i v-if="!item.marker && row.kind !== 'motions'" class="resize-handle right" @pointerdown.stop="clipDown($event, row.kind, item.id, 'end')" />
            </button><div v-for="gap in removedRanges" :key="gap.start" class="trim-shade" :style="{ left: `${gap.start / duration * 100}%`, width: `${(gap.end - gap.start) / duration * 100}%` }" /><div v-if="snapGuide !== null" class="snap-guide" :style="{ left: `${snapGuide / duration * 100}%` }" /><div class="playhead" :style="playheadStyle" /></div><div class="track-height-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizeTrack', { name: row.name })" aria-orientation="horizontal" :title="t('editor.dragResizeTrack', { name: row.name })" @pointerdown.stop="resizeTrack($event, row.key)" @dblclick="resetTrackHeight(row.key)" @keydown.up.prevent="setTrackHeight(row.key, trackHeight(row.key) - 4)" @keydown.down.prevent="setTrackHeight(row.key, trackHeight(row.key) + 4)" /></div>
          <div v-for="audio in audioTracks" :key="audio.index" :data-track="`audio-${audio.index}`" class="track audio" :style="{ height: `${trackHeight(`audio-${audio.index}`)}px` }"><button class="track-label track-toggle" :style="{ '--track-color': '#67bba6' }" :aria-label="t(audioSetting(audio.index).muted ? 'editor.audioUnmute' : 'editor.audioMute', { label: audio.label })" :title="`${t(audioSetting(audio.index).muted ? 'editor.audioUnmute' : 'editor.audioMute', { label: audio.label })} · ${t('editor.audioPreviewNote')}`" :aria-pressed="!audioSetting(audio.index).muted" :disabled="exporting" @pointerdown.stop @keydown.space.stop @keydown.enter.stop @click.stop="setAudio(audio.index, { muted: !audioSetting(audio.index).muted })"><VolumeX v-if="audioSetting(audio.index).muted" :size="14" /><AudioLines v-else :size="14" /><span>{{ audio.label }}</span></button><div class="track-content" @pointerdown="scrub"><div class="audio-source-clip" :class="{ muted: audioSetting(audio.index).muted }" :title="t('editor.audioTrackTip', { label: audio.label, duration: clock(duration), index: audio.index + 1 })"><AudioLines :size="13" /><span>{{ audio.label }}</span><label class="audio-volume" :title="t('editor.audioPreviewNote')" @pointerdown.stop><input type="range" v-range-style min="0" max="200" step="5" :aria-label="t('editor.audioVolume', { label: audio.label })" :value="Math.round(audioSetting(audio.index).volume * 100)" :disabled="exporting || audioSetting(audio.index).muted" @pointerdown="remember" @input="setAudio(audio.index, { volume: Number(($event.target as HTMLInputElement).value) / 100 }, false)"><output>{{ Math.round(audioSetting(audio.index).volume * 100) }}%</output></label></div><div v-for="gap in removedRanges" :key="gap.start" class="trim-shade" :style="{ left: `${gap.start / duration * 100}%`, width: `${(gap.end - gap.start) / duration * 100}%` }" /><div v-if="snapGuide !== null" class="snap-guide" :style="{ left: `${snapGuide / duration * 100}%` }" /><div class="playhead" :style="playheadStyle" /></div><div class="track-height-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizeTrack', { name: audio.label })" aria-orientation="horizontal" :title="t('editor.dragToResizeTheAudio')" @pointerdown.stop="resizeTrack($event, `audio-${audio.index}`)" @dblclick="resetTrackHeight(`audio-${audio.index}`)" @keydown.up.prevent="setTrackHeight(`audio-${audio.index}`, trackHeight(`audio-${audio.index}`) - 4)" @keydown.down.prevent="setTrackHeight(`audio-${audio.index}`, trackHeight(`audio-${audio.index}`) + 4)" /></div>
          <div v-if="!audioTracks.length" class="track audio empty-audio" data-track="audio-empty" :style="{ height: `${trackHeight('audio-empty')}px` }"><div class="track-label"><AudioLines :size="14" /><span>{{ t('editor.audio') }}</span></div><div class="track-content"><span>{{ t('editor.noAudioRecorded') }}</span></div><div class="track-height-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizeAudioTrackHeight')" aria-orientation="horizontal" @pointerdown.stop="resizeTrack($event, 'audio-empty')" @dblclick="resetTrackHeight('audio-empty')" @keydown.up.prevent="setTrackHeight('audio-empty', trackHeight('audio-empty') - 4)" @keydown.down.prevent="setTrackHeight('audio-empty', trackHeight('audio-empty') + 4)" /></div>
          <div v-if="project.music" class="track audio music-lane" data-track="music" :style="{ height: `${trackHeight('audio-music')}px` }"><div class="track-label"><Music :size="14" /><span>{{ t('editor.music') }}</span></div><div class="track-content"><div class="music-bar" :style="musicBarStyle" :title="project.music.name"><span>{{ project.music.name }}</span></div><div class="playhead" :style="playheadStyle" /></div></div>
          <div class="track footage" data-track="footage" :style="{ height: `${trackHeight('footage')}px` }"><div class="track-label"><Monitor :size="14" /><span>{{ t('editor.screen') }}</span></div><div class="track-content" @pointermove="previewFootage" @pointerleave="hideFootagePreview" @pointerdown="hideFootagePreview(); scrub($event)"><div class="filmstrip"><img v-for="(thumb, i) in thumbnails" :key="thumb.id" :src="thumb.src" :style="{ left: `${thumb.time / duration * 100}%`, width: `${Math.max(1, Math.min((trackHeight('footage') - 8) * project.source.width / project.source.height, ((thumbnails[i + 1]?.time ?? duration) - thumb.time) / duration * timelineWidth))}px` }" :alt="t('editor.thumbnailAlt', { time: clock(thumb.time) })" draggable="false"><span v-if="!thumbnails.length">{{ project.name }} · {{ clock(duration) }}</span></div><div v-for="gap in removedRanges" :key="gap.start" class="trim-shade" :style="{ left: `${gap.start / duration * 100}%`, width: `${(gap.end - gap.start) / duration * 100}%` }" /><div v-if="snapGuide !== null" class="snap-guide" :style="{ left: `${snapGuide / duration * 100}%` }" /><div class="playhead" :style="playheadStyle" /></div><div class="track-height-resizer" role="separator" tabindex="0" :aria-label="t('editor.resizeScreenTrackHeight')" aria-orientation="horizontal" :title="t('editor.dragToResizeTheScreen')" @pointerdown.stop="resizeTrack($event, 'footage')" @dblclick="resetTrackHeight('footage')" @keydown.up.prevent="setTrackHeight('footage', trackHeight('footage') - 4)" @keydown.down.prevent="setTrackHeight('footage', trackHeight('footage') + 4)" /></div>
        </div><div v-if="marqueeStyle" class="timeline-marquee" :style="marqueeStyle" /></div>
      </section>
    </template>
    <footer class="editor-statusbar" :aria-label="t('editor.editorStatusBar')">
      <div class="status-feedback" :class="{ error: messageError && message }" role="status" :title="message || toolHint">
        <LoaderCircle v-if="busy || exporting || savingDraft" class="spin" :size="13" /><CircleCheck v-else-if="!messageError" :size="13" /><CircleAlert v-else :size="13" />
        <span v-if="busy || exporting">{{ busy ? t('editor.loadingSource') : t('editor.exportingPercent', { percent: Math.floor(exportProgress * 100) }) }}</span><span v-else-if="message">{{ message }}</span><span v-else>{{ project ? toolHint : t('editor.readyOpenARecordingTo') }}</span>
        <button v-if="message" :aria-label="t('editor.dismissMessage')" @click="message = ''; messageError = false"><X :size="12" /></button>
      </div>
      <span v-if="selectedItems.length" class="selection-summary">{{ t('editor.selectedCount', { count: selectedItems.length }) }}<button :title="t('editor.clearSelectionEsc')" :aria-label="t('editor.clearSelection')" @click="clearSelection"><X :size="12" /></button></span>
      <div v-if="project" class="status-metrics">
        <span class="status-camera" :title="t('editor.currentZoomLevel')"><ZoomIn :size="12" />{{ overviewZoom.toFixed(2) }}×</span>
      </div>
      <span v-if="project" class="status-save" :class="{ pending: dirty && !draftSaved }"><span class="save-dot" />{{ savingDraft ? t('editor.autosaving') : dirty ? draftSaved ? t('editor.autosaved') : t('editor.unsavedChanges') : t('editor.projectReady') }}</span>
      <button class="status-shortcuts" :title="t('editor.shortcutList')" :aria-label="t('editor.shortcutList')" aria-haspopup="dialog" @click="shortcutHelp = true"><Keyboard :size="13" />{{ t('editor.shortcuts') }}</button>
    </footer>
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
      <template v-if="exporting"><progress :value="exportProgress" max="1" /><p>{{ Math.floor(exportProgress * 100) }}% {{ exportProgress >= 1 ? t(exportFormat === 'gif' ? 'editor.convertingToGif' : 'editor.finishingEncodingAndAudio') : t('editor.renderingFrames') }}<template v-if="exportProgress < 1"> · {{ exportTimeLeft }}</template></p><p class="muted">{{ t('editor.theExportIncludesTheCurrent') }}</p><button @click="abortExport">{{ t('editor.cancelExport') }}</button></template>
      <template v-else><div class="export-presets" role="group" :aria-label="t('editor.exportPresets')"><button v-for="preset in exportPresets" :key="preset.id" type="button" :class="{ active: activePreset === preset.id }" @click="applyExportPreset(preset)"><strong>{{ t(preset.label) }}</strong><small>{{ preset.resolution === 'source' ? t('editor.sourceSize') : preset.resolution + 'p' }} · {{ preset.fps }} fps</small></button></div>
      <label><span class="parameter-label">{{ t('editor.exportFormat') }}</span><select v-model="exportFormat"><option value="mp4">{{ t('editor.formatMp4') }}</option><option value="gif">{{ t('editor.formatGif') }}</option></select></label><label><span class="parameter-label">{{ t('editor.resolution') }}</span><select v-model="exportResolution"><option v-if="exportFormat === 'mp4'" value="source">{{ t('editor.sourceSize') }}</option><option value="480">480p</option><option value="720">720p</option><option value="1080">1080p</option><template v-if="exportFormat === 'mp4'"><option value="1440">2K · 1440p</option><option value="2160">4K · 2160p</option></template></select></label><label><span class="parameter-label">{{ t('editor.frameRate') }}</span><select v-model.number="exportFps"><option v-for="rate in exportFormat === 'gif' ? [10, 15, 20] : [24, 30, 60]" :key="rate" :value="rate">{{ rate }} fps</option></select></label><p v-if="exportFormat === 'gif'" class="muted">{{ t('editor.gifHint') }}</p><label v-else><span class="parameter-label">{{ t('editor.audio') }}</span><select v-model="exportAudio"><option value="mix">{{ t('editor.mixSystemAudioAndMicrophone') }}</option><option value="separate">{{ t('editor.keepSeparateTracks') }}</option><option value="none">{{ t('editor.noAudio') }}</option></select></label><p v-if="project?.music && exportFormat !== 'gif' && exportAudio !== 'none'" class="muted">{{ t('editor.musicMixNote') }}</p><p class="muted">{{ t('editor.keepsTheOriginalAspectRatio') }}</p><div class="header-actions"><button @click="exportDialog = false">{{ t('editor.cancel') }}</button><button class="primary" @click="runExport">{{ t('editor.chooseLocationAndExport') }}</button></div></template>
    </div></div>
  </section>
</template>

<script setup lang="ts">
import ParameterBar from "@/shared/components/ParameterBar.vue"
import { vRangeStyle } from "@/shared/ui/range-style"
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Music, Layers, Circle, MoveUpRight, Highlighter, Grid3x3, PenTool, Plus, Lock, ArrowLeftToLine, ArrowRightToLine, ScissorsLineDashed, VolumeX, Map, Scissors, MousePointer2, Monitor, Video, Scan, MousePointerClick, Keyboard, Type, MoveRight, AudioLines, X, Play, Pause, Square, Undo2, Redo2, ZoomIn, FolderOpen, Save, FileOutput, Clapperboard, PanelRight, SlidersHorizontal, Sparkles, Minus, Check, LoaderCircle, CircleCheck, CircleAlert, Clock3 } from '@lucide/vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import { isMac } from '@/shared/platform'
import { t, locale } from '@/shared/i18n'
import ShibaLogo from '@/shared/components/ShibaLogo.vue'
import { createProject, regenerate, renderFrame, sampleFrame, cameraForRect, formatShortcut, setShortcutPlatform, setEngineTranslator, clickLabel, mouseTrackEvents, mouseTrackColor, prepareCursorImages, keyIntervals, cameraCropRect, adjustCameraCrop, type CropHandle, applyAnimationPatch, type AnimationTarget, type AnimationPatch, drawShortcutHint, resolveKeyHint, sampleShortcutKeys, DEFAULT_KEY_HINT_LAYOUT, type ShortcutStyle } from '@/shared/editor/engine'
import { clamp, makeId, validateProject, keptSegments, segmentsDuration, outputToSourceTime, musicPlayLength, audioVolumes, allAnnotations, findAnnotation, MAX_OVERLAY_TRACKS, type AnnotationClip, setValidationLanguage, KEY_HINT_SCALE_MIN, KEY_HINT_SCALE_MAX, type KeyHintLayout, type EditorProject, type Point, type RawMouseEvent, type RawKeyEvent } from '@/shared/editor/model'
import { loadSource, loadProjectFile, saveProjectFile, type EditorSourceInfo } from '@/shared/editor/ipc'
import { exportCanvasVideo } from '@/shared/editor/export'
import { useTrimCutsSnap } from '../editor/trimCutsSnap'
import { useLayerEditing, isShapeTool, layerLabel, type ShapeTool } from '../editor/layerEditing'
import { saveCustomPreset } from '../editor/presets'
import { useBackgroundMusic } from '../editor/backgroundMusic'
import MediaPanel from '../editor/MediaPanel.vue'
import LayerInspector from '../editor/LayerInspector.vue'
import { bindVideoFrameClock, sourceFrameTime } from '@/shared/editor/video-clock'

const props = withDefaults(defineProps<{ videoPath?: string; mouseDataPath?: string | null }>(), { videoPath: '', mouseDataPath: null })
const trackIcons = { clicks: MousePointerClick, motions: MousePointer2, cameras: ZoomIn, annotations: Type, keys: Keyboard }
type TrackKind = 'clicks' | 'motions' | 'cameras' | 'annotations' | 'keys'
type Selection = { kind: TrackKind; id: string }
const project = ref<EditorProject | null>(null)
const projectPath = ref('')
const video = ref<HTMLVideoElement | null>(null), canvas = ref<HTMLCanvasElement | null>(null)
const overviewCanvas = ref<HTMLCanvasElement | null>(null), showOverview = ref(localStorage.getItem('editor_show_navigator') === 'true'), overviewZoom = ref(1)
const previewQuality = ref(localStorage.getItem('editor_preview_quality') || '720')
const previewStage = ref<HTMLElement | null>(null), stageSize = ref({ width: 640, height: 360 })
let stageObserver: ResizeObserver | undefined
const time = ref(0), playing = ref(false), videoReady = ref(false), busy = ref(false), dirty = ref(false)
const presentedTime = ref(0)
let stopFrameClock: (() => void) | undefined
const message = ref(''), messageError = ref(false)
const inspector = ref<'zoom' | 'motion' | 'cursor' | 'keys' | 'text'>('zoom')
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
const tool = ref<'select' | 'zoom' | 'text' | ShapeTool | 'pen'>('select')
// 预览区上方的绘制工具（更多形状和标注在左侧媒体栏里）
const drawTools: { id: ShapeTool | 'pen'; label: string; icon: typeof Square }[] = [
  { id: 'rect', label: 'tool.rect', icon: Square }, { id: 'ellipse', label: 'tool.ellipse', icon: Circle }, { id: 'arrow', label: 'tool.arrow', icon: MoveUpRight },
  { id: 'highlight', label: 'tool.highlight', icon: Highlighter }, { id: 'mosaic', label: 'tool.mosaic', icon: Grid3x3 }, { id: 'pen', label: 'tool.pen', icon: PenTool },
]
// 左侧面板的标签：导航（原来的全景和选中信息）和媒体栏的四页
type LeftTab = 'navigator' | 'text' | 'shape' | 'mark' | 'assets'
const leftTabs: { id: LeftTab; label: string }[] = [
  { id: 'navigator', label: 'media.tabNavigator' }, { id: 'text', label: 'media.tabText' }, { id: 'shape', label: 'media.tabShape' }, { id: 'mark', label: 'media.tabMark' }, { id: 'assets', label: 'media.tabAssets' },
]
const leftTab = ref<LeftTab>('navigator')
watch(leftTab, () => nextTick(paint))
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
  { value: 'dark', label: t('editor.darkPill') }, { value: 'keycaps-dark', label: t('editor.darkKeycaps') },
  { value: 'keycaps-light', label: t('editor.lightKeycaps') }, { value: 'minimal', label: t('editor.minimalText') },
  { value: 'glass', label: t('editor.styleGlass') }, { value: 'gradient', label: t('editor.styleGradient') },
  { value: 'neon', label: t('editor.styleNeon') }, { value: 'keycaps-3d', label: t('editor.styleKeycaps3d') },
  { value: 'keycaps-accent', label: t('editor.styleKeycapsAccent') }, { value: 'outline', label: t('editor.styleOutline') },
]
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
  && (inspector.value === 'keys' || selectedKeyIds.value.length > 0))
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
function updateKeyHintBox(ctx: CanvasRenderingContext2D, p: EditorProject, width: number, height: number) {
  if (!keyHintEditing.value) { keyHintBox.value = null; return }
  const frame = sampleFrame(p, presentedTime.value)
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
function drawStyleSample(element: unknown, style: ShortcutStyle) {
  if (!(element instanceof HTMLCanvasElement)) return
  nextTick(() => {
    if (!element.isConnected) return
    const width = Math.max(80, element.clientWidth), height = 64, dpr = window.devicePixelRatio || 1
    element.width = Math.round(width * dpr); element.height = Math.round(height * dpr)
    const ctx = element.getContext('2d')
    if (ctx) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width, height); drawShortcutHint(ctx, sampleShortcutKeys(), style, width, height, { x: 0.5, y: 0.7, scale: 1 }) }
  })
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
// 预览播放速度（只影响预览）
const playbackRate = ref(1)
watch([playbackRate, video], () => { if (video.value) video.value.playbackRate = playbackRate.value })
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
const cameraEditing = computed(() => cropEditing.value && selectedItems.value.length <= 1 && !marquee.value && tool.value === 'select' && !playing.value && !exporting.value && project.value?.trackVisibility?.cameras !== false ? selectedCamera.value : undefined)
const cropCorners: { handle: CropHandle; label: string }[] = [{ handle: 'nw', label: t('editor.topLeft') }, { handle: 'ne', label: t('editor.topRight') }, { handle: 'sw', label: t('editor.bottomLeft') }, { handle: 'se', label: t('editor.bottomRight') }]
const cropBoxStyle = computed(() => {
  const camera = cameraEditing.value
  if (!camera) return null
  const r = cameraCropRect(camera)
  return { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` }
})
const selectedAnnotationHome = computed(() => selection.value?.kind === 'annotations' && project.value ? findAnnotation(project.value, selection.value.id) : null)
const selectedAnnotation = computed(() => selectedAnnotationHome.value?.clip)
/** 选中的文字所在的轨道是否锁定 */
const selectedTextLocked = computed(() => !!selectedAnnotationHome.value?.track?.locked)
const selectedTextTrackName = computed(() => selectedAnnotationHome.value?.track?.name ?? t('editor.text'))
const textXPercent = computed({ get: () => Math.round((selectedAnnotation.value?.x ?? 0.5) * 100), set: value => { if (selectedAnnotation.value) selectedAnnotation.value.x = clamp(value / 100) } })
const textYPercent = computed({ get: () => Math.round((selectedAnnotation.value?.y ?? 0.5) * 100), set: value => { if (selectedAnnotation.value) selectedAnnotation.value.y = clamp(value / 100) } })
const selectedKey = computed(() => selection.value?.kind === 'keys' ? keyboardMarkers.value.find(x => x.id === selection.value!.id) : undefined)
const selectedClip = computed(() => selectedMotion.value || selectedCamera.value || selectedAnnotation.value)
const selectedItem = computed(() => selectedClick.value || selectedClip.value || selectedKey.value)
const selectedLabel = computed(() => ({ clicks: t('editor.mouseClick'), motions: t('editor.cursorMotion'), cameras: t('editor.cameraZoom'), annotations: t('editor.textCaption'), keys: t('editor.shortcuts') })[selection.value?.kind || 'clicks'])
const selectionDetails = computed(() => {
  const details: { label: string; value: string }[] = []
  const add = (label: string, value: string) => details.push({ label, value })
  if (selectedItems.value.length > 1) {
    for (const [kind, label] of [['cameras', t('editor.zoom')], ['clicks', t('editor.cursor')], ['keys', t('editor.shortcuts')], ['annotations', t('editor.text')]] as const) {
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
    { ...fixed, key: 'clicks', kind: 'clicks' as TrackKind, name: t('editor.cursor'), color: '#5f93ff', items: mouseEventsForTrack.value.map(x => ({ ...x, start: x.time, end: x.time, label: clickLabel(x), marker: true, markerColor: mouseTrackColor(x) })) },
    { ...fixed, key: 'keys', kind: 'keys' as TrackKind, name: t('editor.shortcuts'), color: '#f0c575', items: keyboardMarkers.value.map(x => ({ ...x, start: x.time, end: x.end, enabled: true, origin: 'source', label: formatShortcut(x.key), marker: true, markerColor: isModifier(x.key) ? '#91b4d9' : '' })) },
    // 用户添加的图层轨道：越靠上的行越在上层，都在内置“文字”轨道之上
    ...[...(p.overlayTracks ?? [])].reverse().map(track => ({ kind: 'annotations' as TrackKind, key: `overlay:${track.id}`, trackId: track.id as string | undefined, locked: track.locked, name: track.name, color: '#f2a65a', items: track.clips.map(x => clip(x, layerLabel(x, t))) })),
    { ...fixed, key: 'annotations', kind: 'annotations' as TrackKind, name: t('editor.text'), color: '#f28cb9', items: p.annotations.map(x => clip(x, layerLabel(x, t))) },
  ]
})
function readTrackHeights(): Record<string, number> {
  try {
    const saved = JSON.parse(localStorage.getItem('editor_track_heights') || '{}')
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
    return Object.fromEntries(Object.entries(saved).filter(([key, value]) => /^(cameras|clicks|motions|keys|annotations|footage|audio-(\d+|empty)|overlay:[\w-]+)$/.test(key) && typeof value === 'number' && Number.isFinite(value)).map(([key, value]) => [key, clamp(value as number, 30, 320)]))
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
  return track && !track.locked ? track.clips : project.value!.annotations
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
  const available = (p.overlayTracks ?? []).find(track => !track.locked && free(track.clips))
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
  video.value?.pause(); remember()
  const start = Math.min(time.value, duration.value - 0.01)
  const clip: AnnotationClip = { id: makeId(), start, end: Math.min(duration.value, start + 3), x: 0.5, y: 0.5, text: t('editor.typeYourCaptionHere'), color: '#ffffff', fontSize: 36, origin: 'manual', enabled: true }
  annotationTarget(trackId ?? null).push(clip)
  activeTrackId.value = trackId ?? null
  selectedItems.value = [{ kind: 'annotations', id: clip.id }]; selection.value = selectedItems.value[0]
  inspector.value = 'text'; inspectorExpanded.value = true; paint()
}
// 图层片段在预览区里的编辑（添加、点选、变换、画形状、钢笔、图片素材）：逻辑在 ../editor/layerEditing.ts
/** 所有选中的图层片段（锁定轨道上的不算） */
const selectedLayerClips = computed(() => {
  const p = project.value
  if (!p) return []
  return selectedItems.value.filter(item => item.kind === 'annotations').map(item => findAnnotation(p, item.id)).filter(home => home && !home.track?.locked).map(home => home!.clip)
})
const { addPreset, setSpace, layerBox, textEditStyle, updateLayerBox, canRotate, dragLayer, resizeLayer, rotateLayer, hitTest, createShape,
  alignSelected, pathHandles, dragPathHandle, removePathNode,
  penDraft, penDown, penMove, penUp, cancelPen, finishPen, penPath, penPreview, pathNodes, dragPathNode, prepareImages, importImages, addAsset, removeAsset } = useLayerEditing({
  project, time, presentedTime, duration, exporting, canvas,
  selected: computed(() => selectedAnnotation.value), selectedLocked: computed(() => selectedTextLocked.value), selectedClips: selectedLayerClips,
  target: (start, end) => freeAnnotationTarget(start, end), select: id => selectLayer(id), seek: value => seek(value),
  pause: () => video.value?.pause(), remember: () => remember(), paint: () => paint(), notify: (text, error) => notify(text, error), t,
  startPointerOperation: (move, onFinish) => startPointerOperation(move, onFinish),
})
// 背景音乐：导入、预览时跟着播放、导出参数（逻辑在 ../editor/backgroundMusic.ts）
const { importMusic, updateMusic, removeMusic, musicForExport } = useBackgroundMusic({ project, time, playing, playbackRate, exporting, segments, remember: () => remember(), notify: (text, error) => notify(text, error), t })
/** 时间轴上音乐条的位置：从成片开头铺到音乐结束的地方 */
const musicBarStyle = computed(() => {
  const music = project.value?.music
  if (!music || !duration.value) return {}
  const start = segments.value[0]?.start ?? 0, end = outputToSourceTime(segments.value, musicPlayLength(music, segmentsDuration(segments.value)))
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
  inspector.value = 'text'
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
  if (kind === 'annotations' && project.value) { activeTrackId.value = findAnnotation(project.value, id)?.track?.id ?? null; inspector.value = 'text' }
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
    if (selected.kind === 'keys') continue
    if (selected.kind === 'annotations') {
      const home = findAnnotation(p, selected.id)
      if (home && !home.track?.locked) home.list.splice(home.list.indexOf(home.clip), 1)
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
    selectedItems.value = selectedItems.value.filter(item => item.kind === 'keys' ? next.originalKeys.some(key => key.id === item.id) : next[item.kind].some(clip => clip.id === item.id))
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
function seek(value: number) { time.value = clamp(value, 0, duration.value); if (video.value && Number.isFinite(time.value)) video.value.currentTime = Math.min(time.value, Math.max(0, duration.value - 0.00001)); paint() }
function onTimeUpdate() { if (video.value && !playing.value && !video.value.seeking) time.value = video.value.currentTime }
function onSeeked() { if (video.value) { presentedTime.value = sourceFrameTime(video.value.currentTime, project.value?.source.fps || 30); paint() } }
function stopPlayback() { video.value?.pause(); cropEditing.value = false; seek(trimRange.value.start) }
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
  if (ctx) { renderFrame(ctx, v, cameraEditing.value ? { ...p, cameras: [] } : p, presentedTime.value); updateKeyHintBox(ctx, p, width, height); updateLayerBox(ctx, width, height) }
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
function videoError() { videoReady.value = false; notify(t('editor.theVideoCannotBeDecoded'), true) }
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
  if (exporting.value || !videoReady.value) return
  if (tool.value === 'select') {
    // 选择工具：点中画面上的图层片段就选中它，并可以直接拖动
    if (cropEditing.value) return
    const id = hitTest(e)
    if (id) { selectLayer(id); nextTick(() => { paint(); if (layerBox.value) dragLayer(e) }) }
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
  cropEditing.value = false; inspector.value = 'text'; inspectorExpanded.value = true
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
    if (old) { Object.assign(old, { x: c.x, y: c.y, zoom: c.zoom, origin: 'manual' }); selection.value = { kind: 'cameras', id: old.id } }
    else { p.cameras.push(c); selection.value = { kind: 'cameras', id: c.id } }
  } else {
    const start = Math.min(time.value, duration.value - 0.01)
    const c = { id: makeId(), start, end: Math.min(duration.value, start + 3), ...b, text: t('editor.typeYourCaptionHere'), color: '#ffffff', fontSize: 36, origin: 'manual' as const, enabled: true }
    freeAnnotationTarget(c.start, c.end).push(c); selection.value = { kind: 'annotations', id: c.id }; inspector.value = 'text'; inspectorExpanded.value = true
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
  type DragItem = { clip: AnnotationClip | EditorProject['cameras'][number]; start: number; end: number }
  const items = (edge === 'move' ? selectedItems.value : [{ kind, id }]).flatMap((selected): DragItem[] => {
    if (selected.kind === 'keys' || selected.kind === 'clicks' || selected.kind === 'motions') return []
    if (selected.kind === 'annotations') {
      const home = findAnnotation(p, selected.id)
      return home && !home.track?.locked ? [{ clip: home.clip, start: home.clip.start, end: home.clip.end }] : []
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
async function installProject(p: EditorProject) {
  hideFootagePreview(); hoverVideo?.removeAttribute('src'); hoverVideo = undefined
  await prepareCursorImages(p)
  // 工程里用到的图片素材要先加载好才能画出来
  void prepareImages(p)
  suppressWatch = true; cropEditing.value = false; timelineZoom.value = 100; video.value?.pause(); project.value = p; selectedItems.value = []; draftFields.value = new Set(); loadAnimationDraft(); time.value = 0; videoReady.value = false; selection.value = null; thumbnails.value = []; undoStack.value = []; redoStack.value = []; dirty.value = false; if (!exportSettingsRestored) exportFps.value = p.source.fps > 30 ? 60 : 30
  nextTick(() => { suppressWatch = false; if (video.value?.readyState && video.value.readyState >= 2) { video.value.currentTime = 0; onVideoReady() } })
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
  const gif = exportFormat.value === 'gif'
  const path = await save({ title: t(gif ? 'editor.exportGifChooseANew' : 'editor.exportMp4ChooseANew'), defaultPath: p.source.path.replace(/\.[^.]+$/, '') + (gif ? '-edited.gif' : '-edited.mp4'), filters: [{ name: t(gif ? 'editor.gifImage' : 'editor.mp4Video'), extensions: [gif ? 'gif' : 'mp4'] }] })
  if (!path) return
  video.value?.pause(); exportDialog.value = false; exporting.value = true; exportProgress.value = 0; exportStartedAt.value = Date.now(); exportController = new AbortController()
  const target = Number(exportResolution.value)
  const landscape = p.source.width >= p.source.height
  const maxWidth = landscape ? target * 16 / 9 : target, maxHeight = landscape ? target : target * 16 / 9
  const scale = exportResolution.value === 'source' ? 1 : Math.min(maxWidth / p.source.width, maxHeight / p.source.height)
  const width = Math.max(2, Math.floor(p.source.width * scale / 2) * 2), height = Math.max(2, Math.floor(p.source.height * scale / 2) * 2)
  try {
    await prepareCursorImages(p)
    await prepareImages(p)
    const output = await exportCanvasVideo({ sourcePath: p.source.path, outputPath: path, width, height, fps: exportFps.value, audioMode: gif ? 'none' : exportAudio.value, audioSegments: hasRemoved.value ? segments.value.map(segment => [segment.start, segment.end] as [number, number]) : [], audioVolumes: audioVolumes(audioTracks.value.length, p.audio), music: gif ? undefined : musicForExport() }, segments.value, (ctx, v, t) => renderFrame(ctx, v, p, t), value => { exportProgress.value = value }, exportController.signal)
    notify(t('editor.exportDone', { path: output }))
  } catch (e) { notify(exportController.signal.aborted ? t('editor.exportCancelledTheUnfinishedFile') : t('editor.exportFailed', { error: String(e) }), !exportController.signal.aborted) }
  finally { exporting.value = false; exportController = undefined; paint() }
}
function abortExport() { exportController?.abort() }
function onKeydown(e: KeyboardEvent) {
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
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && (e.target as HTMLElement).closest('.timeline')) { e.preventDefault(); selectedItems.value = rows.value.flatMap(row => row.items.map(item => ({ kind: row.kind, id: item.id }))); selection.value = selectedItems.value[0] || null; inspector.value = 'zoom'; inspectorExpanded.value = true }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject() }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelection() }
  else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key.toLowerCase() === 'c' || e.key.toLowerCase() === 'x')) { if (copySelection(e.key.toLowerCase() === 'x')) e.preventDefault() }
  else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'v') { if (pasteClips()) e.preventDefault() }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo() }
  else if (e.code === 'Space') { e.preventDefault(); togglePlay() }
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelection() }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'i' || e.key === 'I' || e.key === 'o' || e.key === 'O')) { e.preventDefault(); trimAtPlayhead(e.key.toLowerCase() === 'i' ? 'start' : 'end') }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'x') { e.preventDefault(); addCut() }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); video.value?.pause(); seek(time.value + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : 1 / project.value.source.fps)) }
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
    if (playing.value) {
      time.value = mediaTime
      // 遇到剪掉的部分就跳到下一段保留的内容；后面没有了就停在终点
      if (hasRemoved.value) {
        const next = nextKeptTime(mediaTime)
        if (next === null) { element.pause(); seek(trimRange.value.end) }
        else if (next > mediaTime + 0.0005) { element.currentTime = next; time.value = next }
      }
    }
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

<style scoped src="./RecordingEditor.css"></style>
