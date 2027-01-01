<template>
  <div class="inspector-section scene3d-section">
    <div class="inspector-body scene3d-properties">
      <!-- 选中了时间轴上的角度片段：先调它 -->
      <div v-if="selectedClip" class="clip-editor-card">
        <div class="clip-card-header">
          <strong>{{ t('editor.scene3dSelectedClip') }}</strong>
          <button type="button" class="clip-delete-btn" :disabled="disabled" :title="t('common.delete')" @click="emit('removeClip')">
            {{ t('common.delete') }}
          </button>
        </div>
        <div class="motion-pills" role="radiogroup" :aria-label="t('editor.scene3dClipPose')">
          <button
            v-for="pose in clipPoses"
            :key="pose.id"
            type="button"
            :class="{ active: selectedClip.preset === pose.id }"
            :disabled="disabled"
            @click="emit('clipPreset', pose.id)"
          >{{ t(pose.label) }}</button>
        </div>
        <div class="clip-pair">
          <ParameterBar
            :label="t('editor.scene3dRotateX')"
            unit="°"
            :model-value="selectedClip.rotateX"
            min="-45"
            max="45"
            step="1"
            @focus="emit('remember')"
            @update:model-value="emit('updateClip', { preset: 'custom', rotateX: $event })"
          />
          <ParameterBar
            :label="t('editor.scene3dRotateY')"
            unit="°"
            :model-value="selectedClip.rotateY"
            min="-45"
            max="45"
            step="1"
            @focus="emit('remember')"
            @update:model-value="emit('updateClip', { preset: 'custom', rotateY: $event })"
          />
        </div>
        <div class="clip-pair">
          <ParameterBar
            :label="t('editor.scene3dOffsetX')"
            unit="%"
            :model-value="Math.round((selectedClip.offsetX ?? scene.offsetX ?? 0) * 100)"
            min="-65"
            max="65"
            step="1"
            @focus="emit('remember')"
            @update:model-value="emit('updateClip', { preset: 'custom', offsetX: $event / 100 })"
          />
          <ParameterBar
            :label="t('editor.scene3dOffsetY')"
            unit="%"
            :model-value="Math.round((selectedClip.offsetY ?? scene.offsetY ?? 0) * 100)"
            min="-65"
            max="65"
            step="1"
            @focus="emit('remember')"
            @update:model-value="emit('updateClip', { preset: 'custom', offsetY: $event / 100 })"
          />
        </div>
        <ParameterBar
          :label="t('editor.smoothing')"
          unit="ms"
          :model-value="Math.round(selectedClip.transitionIn * 1000)"
          min="0"
          :max="Math.max(100, Math.floor((selectedClip.end - selectedClip.start) * 500))"
          step="50"
          @focus="emit('remember')"
          @update:model-value="emit('updateClip', { transitionIn: $event / 1000, transitionOut: $event / 1000 })"
        />
      </div>

      <!-- 1. 立体角度：点一个效果，再拉程度；也可以直接在画面上拖 -->
      <section class="scene-card look-card">
        <div class="card-header-row">
          <span class="card-title">{{ t('editor.scene3dSectionView') }}</span>
          <button v-if="scene.enabled" type="button" class="look-reset" :disabled="disabled" :title="t('editor.scene3dResetTip')" @click="emit('reset')">{{ t('editor.scene3dReset') }}</button>
        </div>

        <template v-for="group in lookGroups" :key="group.label">
          <span class="backdrop-label">{{ t(group.label) }}</span>
          <div class="scene3d-preset-grid" role="group" :aria-label="t(group.label)">
            <button
              v-for="preset in group.items"
              :key="preset.id"
              type="button"
              class="scene3d-preset-card"
              :class="{ active: activePreset === preset.id }"
              :aria-pressed="activePreset === preset.id"
              :title="t(preset.tip)"
              :disabled="disabled"
              @click="emit('preset', preset.id)"
            >
              <span class="scene3d-mini-stage" aria-hidden="true">
                <i class="scene3d-mini-screen" :class="preset.animClass" :style="{ transform: preset.previewTransform }" />
              </span>
              <span class="scene3d-preset-name">{{ t(preset.label) }}</span>
            </button>
          </div>
        </template>

        <ParameterBar
          v-if="currentMotion !== 'none'"
          :label="t('editor.scene3dMotionStrength')"
          unit="%"
          :model-value="Math.round((scene.motionStrength ?? 0.65) * 100)"
          min="10"
          max="100"
          step="5"
          @focus="emit('remember')"
          @update:model-value="emit('update', { enabled: true, motionStrength: $event / 100 })"
        />
        <ParameterBar
          v-else-if="activePreset !== 'off'"
          :label="t('editor.scene3dTilt')"
          unit="%"
          :model-value="tiltPercent(scene)"
          min="5"
          max="100"
          step="1"
          @focus="emit('remember')"
          @update:model-value="emit('update', tiltTo(scene, $event))"
        />
        <p class="look-hint">{{ t(softened ? 'editor.scene3dSoftHint' : activePreset === 'custom' ? 'editor.scene3dCustomHint' : 'editor.scene3dDragHint') }}</p>
      </section>

      <!-- 2. 舞台背景与窗口套壳 -->
      <section class="scene-card backdrop-block">
        <div class="backdrop-header">
          <span class="card-title">{{ t('editor.scene3dBackdrop') }}</span>
          <div class="backdrop-swatches" role="radiogroup" :aria-label="t('editor.scene3dBackdrop')">
            <button
              v-for="item in presetBackdrops"
              :key="item.id"
              type="button"
              class="backdrop-swatch"
              :class="{ active: scene.enabled && scene.backdrop === item.id }"
              :style="{ background: item.preview }"
              :title="t(item.label)"
              :aria-label="t(item.label)"
              :disabled="disabled"
              @click="selectBackdrop(item.id)"
            />
          </div>
        </div>

        <div class="motion-pills backdrop-mode-pills" role="radiogroup" :aria-label="t('editor.scene3dBackdrop')">
          <button
            type="button"
            role="radio"
            :aria-checked="isPresetBackdrop"
            :class="{ active: isPresetBackdrop }"
            :disabled="disabled"
            @click="selectBackdropMode('preset')"
          >{{ t('editor.scene3dBackdropModePreset') }}</button>
          <button
            type="button"
            role="radio"
            :aria-checked="scene.backdrop === 'wallpaper'"
            :class="{ active: scene.backdrop === 'wallpaper' }"
            :disabled="disabled"
            @click="selectBackdropMode('wallpaper')"
          >{{ t('editor.scene3dBackdropModeWallpaper') }}</button>
          <button
            type="button"
            role="radio"
            :aria-checked="scene.backdrop === 'solid'"
            :class="{ active: scene.backdrop === 'solid' }"
            :disabled="disabled"
            @click="selectBackdropMode('solid')"
          >{{ t('editor.scene3dBackdropModeSolid') }}</button>
          <button
            type="button"
            role="radio"
            :aria-checked="scene.backdrop === 'gradient'"
            :class="{ active: scene.backdrop === 'gradient' }"
            :disabled="disabled"
            @click="selectBackdropMode('gradient')"
          >{{ t('editor.scene3dBackdropModeGradient') }}</button>
          <button
            type="button"
            role="radio"
            :aria-checked="scene.backdrop === 'image'"
            :class="{ active: scene.backdrop === 'image' }"
            :disabled="disabled"
            @click="selectBackdropMode('image')"
          >{{ t('editor.scene3dBackdropModeImage') }}</button>
        </div>

        <!-- 内置背景 -->
        <div v-if="scene.backdrop === 'wallpaper'" class="wallpaper-picker">
          <template v-for="group in wallpaperGroups" :key="group.label">
            <span class="wallpaper-group">{{ t(group.label) }}</span>
            <div class="wallpaper-grid" role="radiogroup" :aria-label="t(group.label)">
              <button
                v-for="item in group.items"
                :key="item.id"
                type="button"
                role="radio"
                class="wallpaper-tile"
                :class="{ active: currentWallpaper === item.id }"
                :aria-checked="currentWallpaper === item.id"
                :aria-label="t(`editor.wallpaper.${item.id}`)"
                :title="t(`editor.wallpaper.${item.id}`)"
                :disabled="disabled"
                @click="selectWallpaper(item.id)"
              ><canvas :ref="el => drawWallpaperSwatch(el, item.id)" aria-hidden="true" /></button>
            </div>
          </template>
        </div>

        <!-- 自定义纯色 -->
        <div v-if="scene.backdrop === 'solid'" class="backdrop-custom-row">
          <label class="color-chip-field">
            <span>{{ t('editor.scene3dBgColor') }}</span>
            <input
              type="color"
              class="backdrop-color-picker"
              :value="scene.backgroundColor"
              :disabled="disabled"
              :aria-label="t('editor.scene3dBgColor')"
              @focus="emit('remember')"
              @input="updateBackdropPatch({ backgroundColor: ($event.target as HTMLInputElement).value })"
            >
          </label>
        </div>

        <!-- 自定义双色渐变 -->
        <template v-else-if="scene.backdrop === 'gradient'">
          <div class="backdrop-gradient-colors">
            <label class="color-chip-field">
              <span>{{ t('editor.scene3dBgColorStart') }}</span>
              <input
                type="color"
                class="backdrop-color-picker"
                :value="scene.backgroundColor"
                :disabled="disabled"
                :aria-label="t('editor.scene3dBgColorStart')"
                @focus="emit('remember')"
                @input="updateBackdropPatch({ backgroundColor: ($event.target as HTMLInputElement).value })"
              >
            </label>
            <label class="color-chip-field">
              <span>{{ t('editor.scene3dBgColorEnd') }}</span>
              <input
                type="color"
                class="backdrop-color-picker"
                :value="scene.backgroundColorEnd ?? '#1e293b'"
                :disabled="disabled"
                :aria-label="t('editor.scene3dBgColorEnd')"
                @focus="emit('remember')"
                @input="updateBackdropPatch({ backgroundColorEnd: ($event.target as HTMLInputElement).value })"
              >
            </label>
          </div>
          <ParameterBar
            :label="t('editor.scene3dBgAngle')"
            unit="°"
            :model-value="Math.round(scene.backgroundAngle ?? 135)"
            min="0"
            max="360"
            step="5"
            @focus="emit('remember')"
            @update:model-value="updateBackdropPatch({ backgroundAngle: $event })"
          />
        </template>

        <!-- 自定义背景图片 -->
        <template v-else-if="scene.backdrop === 'image'">
          <div class="backdrop-image-actions">
            <button
              type="button"
              class="bg-image-pick-btn"
              :disabled="disabled"
              :title="displayBackdropImageName || t('editor.scene3dBgChooseImage')"
              @click="emit('pickBackdropImage')"
            >
              <ImagePlus :size="14" />
              <span>{{ displayBackdropImageName || t('editor.scene3dBgChooseImage') }}</span>
            </button>
            <button
              v-if="scene.backgroundImage"
              type="button"
              class="bg-image-clear-btn"
              :disabled="disabled"
              @click="emit('clearBackdropImage')"
            >{{ t('editor.scene3dBgClearImage') }}</button>
          </div>
          <div class="wallpaper-picker">
            <span class="wallpaper-group">{{ t('editor.systemWallpapers') }}</span>
            <div v-if="systemWallpapers?.length" class="wallpaper-grid system" role="radiogroup" :aria-label="t('editor.systemWallpapers')">
              <button
                v-for="item in systemWallpapers"
                :key="item.path"
                type="button"
                role="radio"
                class="wallpaper-tile"
                :class="{ active: backdropImagePath === item.path }"
                :aria-checked="backdropImagePath === item.path"
                :aria-label="item.name"
                :title="item.current ? t('editor.currentWallpaper', { name: item.name }) : item.name"
                :disabled="disabled"
                @click="emit('pickSystemWallpaper', item.path)"
              ><canvas :ref="el => drawWallpaperThumb(el, item.path)" aria-hidden="true" /></button>
            </div>
            <p v-else class="wallpaper-empty">{{ t(systemWallpapers ? 'editor.systemWallpapersNone' : 'editor.systemWallpapersLoading') }}</p>
          </div>
          <div class="clip-pair">
            <ParameterBar
              :label="t('editor.scene3dBgBlur')"
              unit="px"
              :model-value="Math.round(scene.backgroundBlur ?? 0)"
              min="0"
              max="48"
              step="1"
              @focus="emit('remember')"
              @update:model-value="updateBackdropPatch({ backgroundBlur: $event })"
            />
            <ParameterBar
              :label="t('editor.scene3dBgDim')"
              unit="%"
              :model-value="Math.round((scene.backgroundDim ?? 0.2) * 100)"
              min="0"
              max="85"
              step="5"
              @focus="emit('remember')"
              @update:model-value="updateBackdropPatch({ backgroundDim: $event / 100 })"
            />
          </div>
        </template>

        <div class="card-divider" />

        <!-- 窗口顶栏装饰套壳（2×2 网格，避免窄栏下折行错位） -->
        <div class="card-header-row">
          <span class="backdrop-label">{{ t('editor.scene3dWindowFrame') }}</span>
        </div>
        <div class="window-frame-grid" role="radiogroup" :aria-label="t('editor.scene3dWindowFrame')">
          <button
            v-for="item in windowFrames"
            :key="item.id"
            type="button"
            role="radio"
            :aria-checked="(scene.windowFrame ?? 'none') === item.id"
            :class="{ active: (scene.windowFrame ?? 'none') === item.id }"
            :disabled="disabled"
            @click="selectWindowFrame(item.id)"
          >{{ t(item.label) }}</button>
        </div>
        <ParameterBar
          v-if="scene.enabled"
          :label="t('editor.scene3dRadius')"
          unit="px"
          :model-value="scene.cornerRadius"
          min="0"
          max="64"
          step="1"
          @focus="emit('remember')"
          @update:model-value="emit('update', { cornerRadius: $event })"
          />
      </section>

      <!-- 3. 画布大小与比例 -->
      <section class="scene-card canvas-size-block">
        <div class="canvas-size-header">
          <span class="card-title">{{ t('editor.canvasSize') }}</span>
          <div class="canvas-size-meta">
            <output class="canvas-dims-badge">{{ canvasDims.width }} × {{ canvasDims.height }}</output>
            <button
              type="button"
              class="canvas-swap-btn"
              :title="t('editor.canvasSwap')"
              :aria-label="t('editor.canvasSwap')"
              :disabled="disabled"
              @click="emit('swapCanvas')"
            >
              <RefreshCw :size="12" />
            </button>
          </div>
        </div>

        <div class="canvas-preset-grid" role="radiogroup" :aria-label="t('editor.canvasSize')">
          <button
            v-for="item in canvasPresets"
            :key="item.id"
            type="button"
            role="radio"
            class="canvas-preset-btn"
            :class="{ active: activeCanvasPreset === item.id }"
            :aria-checked="activeCanvasPreset === item.id"
            :disabled="disabled"
            @click="emit('selectCanvasPreset', item.id)"
          >
            <span class="canvas-ratio-glyph" :style="{ width: `${item.gw}px`, height: `${item.gh}px` }" aria-hidden="true" />
            <span>{{ t(item.shortLabel) }}</span>
          </button>
        </div>

        <div v-if="activeCanvasPreset !== 'source'" class="canvas-fit-row">
          <span class="backdrop-label">{{ t('editor.canvasFitMode') }}</span>
          <div class="motion-pills canvas-fit-switch" role="radiogroup" :aria-label="t('editor.canvasFitMode')">
            <button
              type="button"
              role="radio"
              :aria-checked="canvasFit === 'contain'"
              :class="{ active: canvasFit === 'contain' }"
              :disabled="disabled"
              @click="emit('remember'); emit('updateCanvas', { fit: 'contain' })"
            >{{ t('editor.canvasFitContain') }}</button>
            <button
              type="button"
              role="radio"
              :aria-checked="canvasFit === 'cover'"
              :class="{ active: canvasFit === 'cover' }"
              :disabled="disabled"
              @click="emit('remember'); emit('updateCanvas', { fit: 'cover' })"
            >{{ t('editor.canvasFitCover') }}</button>
          </div>
        </div>

        <div v-if="activeCanvasPreset === 'custom'" class="canvas-custom-inputs">
          <label class="canvas-dim-field">
            <span>{{ t('editor.canvasWidth') }}</span>
            <input
              type="number"
              min="256"
              max="7680"
              step="2"
              :value="canvasDims.width"
              :aria-label="t('editor.canvasWidth')"
              :disabled="disabled"
              @focus="emit('remember')"
              @change="onCustomDimChange('width', ($event.target as HTMLInputElement).value)"
            >
          </label>
          <span class="canvas-dim-sep" aria-hidden="true">×</span>
          <label class="canvas-dim-field">
            <span>{{ t('editor.canvasHeight') }}</span>
            <input
              type="number"
              min="256"
              max="7680"
              step="2"
              :value="canvasDims.height"
              :aria-label="t('editor.canvasHeight')"
              :disabled="disabled"
              @focus="emit('remember')"
              @change="onCustomDimChange('height', ($event.target as HTMLInputElement).value)"
            >
          </label>
        </div>
      </section>

      <button type="button" class="add-clip-btn" :disabled="disabled" @click="emit('addClip')">
        + {{ t('editor.scene3dAddClip') }}
      </button>

      <!-- 4. 片尾 3D 品牌落版卡 -->
      <section class="scene-card outro-block">
        <label class="check outro-toggle">
          <input
            type="checkbox"
            :checked="Boolean(outroCard?.enabled)"
            :disabled="disabled"
            @pointerdown="emit('remember')"
            @change="emit('updateOutro', { enabled: ($event.target as HTMLInputElement).checked })"
          >
          <span class="parameter-label">{{ t('editor.outroEnable') }}</span>
        </label>

        <div v-if="outroCard?.enabled" class="outro-fields">
          <div class="motion-pills" role="radiogroup" :aria-label="t('editor.outroStyle')">
            <button
              type="button"
              role="radio"
              :aria-checked="(outroCard.style ?? 'stack') === 'stack'"
              :class="{ active: (outroCard.style ?? 'stack') === 'stack' }"
              :disabled="disabled"
              @click="emit('remember'); emit('updateOutro', { style: 'stack' })"
            >{{ t('editor.outroStyleStack') }}</button>
            <button
              type="button"
              role="radio"
              :aria-checked="outroCard.style === 'clean'"
              :class="{ active: outroCard.style === 'clean' }"
              :disabled="disabled"
              @click="emit('remember'); emit('updateOutro', { style: 'clean' })"
            >{{ t('editor.outroStyleClean') }}</button>
          </div>

          <div class="outro-input-pair">
            <input
              type="text"
              class="outro-text-input badge-input"
              maxlength="24"
              :value="outroCard.badge"
              :placeholder="t('editor.outroBadge')"
              :aria-label="t('editor.outroBadge')"
              :disabled="disabled"
              @focus="emit('remember')"
              @input="emit('updateOutro', { badge: ($event.target as HTMLInputElement).value })"
            >
            <input
              type="text"
              class="outro-text-input"
              maxlength="80"
              :value="outroCard.title"
              :placeholder="t('editor.outroMainTitle')"
              :aria-label="t('editor.outroMainTitle')"
              :disabled="disabled"
              @focus="emit('remember')"
              @input="emit('updateOutro', { title: ($event.target as HTMLInputElement).value })"
            >
          </div>

          <input
            type="text"
            class="outro-text-input"
            maxlength="120"
            :value="outroCard.subtitle"
            :placeholder="t('editor.outroSubtitle')"
            :aria-label="t('editor.outroSubtitle')"
            :disabled="disabled"
            @focus="emit('remember')"
            @input="emit('updateOutro', { subtitle: ($event.target as HTMLInputElement).value })"
          >

          <ParameterBar
            :label="t('editor.outroDuration')"
            unit="s"
            :model-value="Number(outroCard.duration.toFixed(1))"
            min="1.5"
            max="6"
            step="0.5"
            @focus="emit('remember')"
            @update:model-value="emit('updateOutro', { duration: $event })"
          />
        </div>
      </section>

      <!-- 5. 不常用的细调（默认折叠） -->
      <details class="more-details">
        <summary>{{ t('editor.moreSettings') }}</summary>
        <div class="more-details-body">
          <div class="clip-pair">
            <ParameterBar
              :label="t('editor.scene3dOffsetX')"
              unit="%"
              :model-value="Math.round((scene.offsetX ?? 0) * 100)"
              min="-65"
              max="65"
              step="1"
              @focus="emit('remember')"
              @update:model-value="updateStageOffset('offsetX', $event / 100)"
            />
            <ParameterBar
              :label="t('editor.scene3dOffsetY')"
              unit="%"
              :model-value="Math.round((scene.offsetY ?? 0) * 100)"
              min="-65"
              max="65"
              step="1"
              @focus="emit('remember')"
              @update:model-value="updateStageOffset('offsetY', $event / 100)"
            />
          </div>
          <ParameterBar
            v-if="currentMotion !== 'none'"
            :label="t('editor.scene3dMotionSpeed')"
            unit="×"
            :model-value="Number((scene.motionSpeed ?? 1).toFixed(2))"
            min="0.3"
            max="2.5"
            step="0.1"
            @focus="emit('remember')"
            @update:model-value="emit('update', { enabled: true, motionSpeed: $event })"
          />
          <ParameterBar
            :label="t('editor.scene3dFollow')"
            unit="%"
            :model-value="Math.round(scene.followIntensity * 100)"
            min="0"
            max="100"
            step="5"
            @focus="emit('remember')"
            @update:model-value="emit('update', { enabled: true, followIntensity: $event / 100 })"
          />
          <ParameterBar
            :label="t('editor.scene3dRotateX')"
            unit="°"
            :model-value="scene.rotateX"
            min="-45"
            max="45"
            step="1"
            @focus="emit('remember')"
            @update:model-value="emit('update', { enabled: true, preset: 'custom', rotateX: $event })"
          />
          <ParameterBar
            :label="t('editor.scene3dRotateY')"
            unit="°"
            :model-value="scene.rotateY"
            min="-45"
            max="45"
            step="1"
            @focus="emit('remember')"
            @update:model-value="emit('update', { enabled: true, preset: 'custom', rotateY: $event })"
          />
          <ParameterBar
            :label="t('editor.scene3dRotateZ')"
            unit="°"
            :model-value="scene.rotateZ"
            min="-30"
            max="30"
            step="1"
            @focus="emit('remember')"
            @update:model-value="emit('update', { enabled: true, preset: 'custom', rotateZ: $event })"
          />
          <div class="projection-row">
            <span class="backdrop-label">{{ t('editor.scene3dProjection') }}</span>
            <div class="motion-pills proj-switch" role="radiogroup" :aria-label="t('editor.scene3dProjection')">
              <button
                type="button"
                role="radio"
                :aria-checked="!scene.orthographic"
                :class="{ active: !scene.orthographic }"
                :disabled="disabled"
                @click="emit('remember'); emit('update', { enabled: true, orthographic: false })"
              >{{ t('editor.cubePersp') }}</button>
              <button
                type="button"
                role="radio"
                :aria-checked="Boolean(scene.orthographic)"
                :class="{ active: Boolean(scene.orthographic) }"
                :disabled="disabled"
                @click="emit('remember'); emit('update', { enabled: true, orthographic: true })"
              >{{ t('editor.cubeOrtho') }}</button>
            </div>
          </div>
          <ParameterBar
            v-if="!scene.orthographic"
            :label="t('editor.scene3dPerspective')"
            unit="%"
            :model-value="Math.round((2600 - scene.perspective) / 21)"
            min="0"
            max="100"
            step="1"
            @focus="emit('remember')"
            @update:model-value="emit('update', { enabled: true, preset: 'custom', perspective: 2600 - $event * 21 })"
          />
          <ParameterBar
            :label="t('editor.scene3dScale')"
            unit="%"
            :model-value="Math.round(scene.scale * 100)"
            min="50"
            max="100"
            step="1"
            @focus="emit('remember')"
            @update:model-value="emit('update', { enabled: true, preset: 'custom', scale: $event / 100 })"
          />
          <ParameterBar
            :label="t('editor.scene3dShadow')"
            unit="%"
            :model-value="Math.round(scene.shadow * 100)"
            min="0"
            max="100"
            step="5"
            @focus="emit('remember')"
            @update:model-value="emit('update', { shadow: $event / 100 })"
          />
          <label class="check">
            <input
              type="checkbox"
              :checked="Boolean(scene.straightenOnZoom)"
              :disabled="disabled"
              @pointerdown="emit('remember')"
              @change="emit('update', { straightenOnZoom: ($event.target as HTMLInputElement).checked })"
            >
            <span class="parameter-label">{{ t('editor.scene3dFlattenOnZoom') }}</span>
          </label>
          <label class="check">
            <input
              type="checkbox"
              :checked="scene.bezel"
              :disabled="disabled"
              @pointerdown="emit('remember')"
              @change="emit('update', { bezel: ($event.target as HTMLInputElement).checked })"
            >
            <span class="parameter-label">{{ t('editor.scene3dBezel') }}</span>
          </label>
        </div>
      </details>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { ImagePlus, RefreshCw } from '@lucide/vue'
import { t } from '@/shared/i18n'
import ParameterBar from '@/shared/components/ParameterBar.vue'
import { FLAT_STAGE_POSE, tiltPercent, tiltTo } from '@/shared/editor/scene3d'
import { WALLPAPERS, drawWallpaperSwatch, wallpaperInfo } from '@/shared/editor/wallpapers'
import { drawWallpaperThumb, loadSystemWallpapers, systemWallpapers } from './systemWallpapers'
import type {
  CanvasPresetId,
  CanvasSettings,
  OutroCardSettings,
  Scene3DBackdrop,
  Scene3DClip,
  Scene3DClipPreset,
  Scene3DMotionMode,
  Scene3DPresetId,
  Scene3DSettings,
  Scene3DWindowFrame,
} from '@/shared/editor/model'

const props = defineProps<{
  scene: Scene3DSettings
  canvas?: CanvasSettings
  canvasDims: { width: number; height: number }
  activePreset: Scene3DPresetId
  selectedClip?: Scene3DClip
  /** 播放位置正在放大，角度被自动减弱 */
  softened?: boolean
  backdropImageName?: string
  backdropImagePath?: string
  outroCard?: OutroCardSettings
  disabled: boolean
}>()

const emit = defineEmits<{
  remember: []
  update: [patch: Partial<Scene3DSettings>]
  updateCanvas: [patch: Partial<CanvasSettings>]
  selectCanvasPreset: [preset: CanvasPresetId]
  swapCanvas: []
  preset: [id: Exclude<Scene3DPresetId, 'custom'>]
  reset: []
  addClip: []
  updateClip: [patch: Partial<Scene3DClip>]
  clipPreset: [preset: Exclude<Scene3DClipPreset, 'custom'>]
  removeClip: []
  pickBackdropImage: []
  pickSystemWallpaper: [path: string]
  clearBackdropImage: []
  updateOutro: [patch: Partial<OutroCardSettings>]
}>()

const displayBackdropImageName = computed(() => {
  const raw = props.backdropImageName?.trim() || ''
  if (!raw) return ''
  if (/^(data:|png;base64,|jpeg;base64,|webp;base64,)/i.test(raw) || raw.length > 80) {
    return t('editor.scene3dBackdropImage')
  }
  return raw
})

const canvasPresets: Array<{ id: CanvasPresetId; shortLabel: string; gw: number; gh: number }> = [
  { id: 'source', shortLabel: 'editor.canvasPresetSource', gw: 14, gh: 9 },
  { id: '16:9', shortLabel: 'editor.canvasPreset16x9', gw: 16, gh: 9 },
  { id: '9:16', shortLabel: 'editor.canvasPreset9x16', gw: 9, gh: 15 },
  { id: '1:1', shortLabel: 'editor.canvasPreset1x1', gw: 12, gh: 12 },
  { id: '4:3', shortLabel: 'editor.canvasPreset4x3', gw: 13, gh: 10 },
  { id: '3:4', shortLabel: 'editor.canvasPreset3x4', gw: 10, gh: 13 },
  { id: '21:9', shortLabel: 'editor.canvasPreset21x9', gw: 18, gh: 8 },
  { id: 'custom', shortLabel: 'editor.canvasPresetCustom', gw: 12, gh: 10 },
]

const activeCanvasPreset = computed<CanvasPresetId>(() => props.canvas?.preset ?? 'source')
const canvasFit = computed(() => (props.canvas?.fit === 'cover' ? 'cover' : 'contain'))

function onCustomDimChange(field: 'width' | 'height', raw: string) {
  const num = Number(raw)
  if (!Number.isFinite(num)) return
  const clamped = Math.max(256, Math.min(7680, Math.round(num / 2) * 2))
  emit('updateCanvas', {
    preset: 'custom',
    width: field === 'width' ? clamped : props.canvasDims.width,
    height: field === 'height' ? clamped : props.canvasDims.height,
  })
}

interface Look { id: Exclude<Scene3DPresetId, 'custom'>; label: string; tip: string; previewTransform: string; animClass?: string }
const lookGroups: Array<{ label: string; items: Look[] }> = [
  {
    label: 'editor.scene3dStillGroup',
    items: [
      { id: 'off', label: 'editor.scene3dPresetOff', tip: 'editor.scene3dPresetOffTip', previewTransform: 'none' },
      { id: 'left', label: 'editor.scene3dPresetLeft', tip: 'editor.scene3dPresetLeftTip', previewTransform: 'perspective(70px) rotateY(22deg) rotateX(6deg) scale(0.88)' },
      { id: 'right', label: 'editor.scene3dPresetRight', tip: 'editor.scene3dPresetRightTip', previewTransform: 'perspective(70px) rotateY(-22deg) rotateX(6deg) scale(0.88)' },
      { id: 'isometric', label: 'editor.scene3dPresetIsometric', tip: 'editor.scene3dPresetIsometricTip', previewTransform: 'perspective(70px) rotateX(26deg) rotateY(-16deg) rotateZ(3deg) scale(0.86)' },
    ],
  },
  {
    label: 'editor.scene3dMovingGroup',
    items: [
      { id: 'cinema', label: 'editor.scene3dPresetCinema', tip: 'editor.scene3dMotionCinemaDesc', previewTransform: 'perspective(70px) rotateY(20deg) rotateX(8deg) scale(0.88)', animClass: 'anim-cinema' },
      { id: 'orbit', label: 'editor.scene3dPresetOrbit', tip: 'editor.scene3dMotionOrbitDesc', previewTransform: 'perspective(70px) rotateY(-16deg) rotateX(14deg) scale(0.86)', animClass: 'anim-orbit' },
      { id: 'swing', label: 'editor.scene3dPresetSwing', tip: 'editor.scene3dMotionSwingDesc', previewTransform: 'perspective(70px) rotateY(18deg) rotateX(7deg) scale(0.86)', animClass: 'anim-cinema' },
      { id: 'intro', label: 'editor.scene3dPresetIntro', tip: 'editor.scene3dMotionIntroDesc', previewTransform: 'perspective(70px) rotateX(22deg) rotateY(18deg) scale(0.85)', animClass: 'anim-intro' },
    ],
  },
]

const clipPoses: Array<{ id: Exclude<Scene3DClipPreset, 'custom'>; label: string }> = [
  { id: 'left', label: 'editor.scene3dClipLeft' },
  { id: 'right', label: 'editor.scene3dClipRight' },
  { id: 'isometric', label: 'editor.scene3dClipIso' },
  { id: 'float', label: 'editor.scene3dClipFloat' },
  { id: 'flat', label: 'editor.scene3dClipFlat' },
]

const currentMotion = computed<Scene3DMotionMode>(() => props.scene.motion ?? 'none')
const presetBackdrops: Array<{ id: Scene3DBackdrop; label: string; preview: string }> = [
  { id: 'obsidian', label: 'editor.scene3dBackdropObsidian', preview: 'linear-gradient(135deg, #1a1b22, #090a0d)' },
  { id: 'midnight', label: 'editor.scene3dBackdropMidnight', preview: 'linear-gradient(135deg, #1e3a5f, #090d1a)' },
  { id: 'aurora', label: 'editor.scene3dBackdropAurora', preview: 'linear-gradient(135deg, #3b1d5e, #0d1f26)' },
  { id: 'slate', label: 'editor.scene3dBackdropSlate', preview: 'linear-gradient(135deg, #323642, #14161b)' },
  { id: 'warm', label: 'editor.scene3dBackdropWarm', preview: 'linear-gradient(135deg, #422918, #120c09)' },
  { id: 'ice', label: 'editor.scene3dBackdropIce', preview: 'linear-gradient(135deg, #bfdbfe, #eff6ff)' },
  { id: 'cloud', label: 'editor.scene3dBackdropCloud', preview: 'linear-gradient(135deg, #e2e8f0, #ffffff)' },
  { id: 'sand', label: 'editor.scene3dBackdropSand', preview: 'linear-gradient(135deg, #fde68a, #fffbeb)' },
]

const windowFrames: Array<{ id: Scene3DWindowFrame; label: string }> = [
  { id: 'none', label: 'editor.scene3dFrameNone' },
  { id: 'minimal', label: 'editor.scene3dFrameMinimal' },
  { id: 'macos-light', label: 'editor.scene3dFrameMacLight' },
  { id: 'macos-dark', label: 'editor.scene3dFrameMacDark' },
]

function selectWindowFrame(windowFrame: Scene3DWindowFrame) {
  emit('remember')
  if (windowFrame !== 'none' && !props.scene.enabled) {
    updateBackdropPatch({ windowFrame })
    return
  }
  emit('update', { windowFrame })
}

const isPresetBackdrop = computed(() => !['solid', 'gradient', 'image', 'wallpaper'].includes(props.scene.backdrop))
const wallpaperGroups = ([['editor.wallpaperGradients', 'gradient'], ['editor.wallpaperWaves', 'waves'], ['editor.wallpaperSilk', 'silk']] as const)
  .map(([label, group]) => ({ label, items: WALLPAPERS.filter(item => item.group === group) }))
const currentWallpaper = computed(() => wallpaperInfo(props.scene.wallpaper).id)
// 用到“图片”背景时才去读系统壁纸文件夹
watch(() => props.scene.backdrop === 'image', shown => { if (shown) void loadSystemWallpapers() }, { immediate: true })

function buildStageBackdropPatch(patch: Partial<Scene3DSettings>): Partial<Scene3DSettings> {
  if (!props.scene.enabled) {
    return {
      enabled: true,
      ...FLAT_STAGE_POSE,
      scale: Math.min(props.scene.scale || 0.88, 0.88),
      ...patch,
    }
  }
  return patch
}

function updateBackdropPatch(patch: Partial<Scene3DSettings>) {
  emit('update', buildStageBackdropPatch(patch))
}

function selectBackdrop(backdrop: Scene3DBackdrop) {
  emit('remember')
  updateBackdropPatch({ backdrop })
}

function selectWallpaper(wallpaper: string) {
  emit('remember')
  updateBackdropPatch({ backdrop: 'wallpaper', wallpaper })
}

function selectBackdropMode(mode: 'preset' | 'wallpaper' | 'solid' | 'gradient' | 'image') {
  emit('remember')
  if (mode === 'preset') {
    updateBackdropPatch({ backdrop: isPresetBackdrop.value ? props.scene.backdrop : 'obsidian' })
    return
  }
  if (mode === 'wallpaper') {
    updateBackdropPatch({ backdrop: 'wallpaper', wallpaper: currentWallpaper.value })
    return
  }
  if (mode === 'gradient') {
    updateBackdropPatch({
      backdrop: 'gradient',
      backgroundColor: props.scene.backgroundColor === '#0c0d12' ? '#0f172a' : props.scene.backgroundColor,
      backgroundColorEnd: props.scene.backgroundColorEnd || '#312e81',
      backgroundAngle: props.scene.backgroundAngle ?? 135,
    })
    return
  }
  updateBackdropPatch({ backdrop: mode })
}

function updateStageOffset(axis: 'offsetX' | 'offsetY', value: number) {
  if (!props.scene.enabled) {
    emit('update', {
      enabled: true,
      ...FLAT_STAGE_POSE,
      [axis]: value,
    })
    return
  }
  emit('update', { [axis]: value })
}
</script>

<style scoped>
.inspector-section {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}

.inspector-body {
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-auto-rows: max-content;
  align-content: start;
  gap: 8px;
  padding: 10px;
}

.scene-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px;
  background: var(--ed-surface, #16161d);
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065));
  border-radius: 10px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.025);
}

.card-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.card-title {
  font-size: 12px;
  font-weight: 600;
  color: #c2c5d4;
  white-space: nowrap;
}

.card-divider {
  height: 1px;
  margin: 1px 0;
  background: var(--ed-border, rgba(255, 255, 255, 0.06));
}

.scene3d-preset-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}

.canvas-size-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}
.canvas-size-meta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}
.canvas-dims-badge {
  padding: 2px 7px;
  border-radius: 6px;
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.06));
  background: var(--ed-well, #0d0d12);
  color: #cfd4e2;
  font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}
.canvas-swap-btn {
  width: 24px;
  height: 24px;
  min-height: 24px;
  padding: 0;
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.08));
  border-radius: 6px;
  background: var(--ed-well, #0d0d12);
  color: #a4a7b5;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: border-color 0.14s, color 0.14s, background 0.14s;
}
.canvas-swap-btn:hover:not(:disabled) {
  border-color: rgba(242, 154, 56, 0.45);
  color: #ffe2ba;
  background: #1f1f2a;
}
.canvas-preset-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}
.canvas-preset-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  min-height: 46px;
  padding: 5px 2px;
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.06));
  border-radius: 7px;
  background: var(--ed-well, #0e0e13);
  color: #9b9eaa;
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.14s, background 0.14s, color 0.14s, box-shadow 0.14s;
}
.canvas-preset-btn:hover:not(:disabled) {
  background: #1a1a24;
  border-color: rgba(255, 255, 255, 0.14);
  color: #eef0f6;
}
.canvas-preset-btn.active {
  background: rgba(242, 154, 56, 0.14);
  border-color: rgba(242, 154, 56, 0.55);
  color: #ffe2ba;
  font-weight: 500;
  box-shadow: 0 0 0 1px rgba(242, 154, 56, 0.15);
}
.canvas-preset-btn > span:last-child {
  max-width: 100%;
  padding: 0 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.canvas-ratio-glyph {
  display: block;
  border: 1.5px solid currentColor;
  border-radius: 2px;
  opacity: 0.85;
  flex-shrink: 0;
}
.canvas-fit-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.canvas-fit-switch {
  width: 152px;
}
.canvas-custom-inputs {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 6px;
}
.canvas-dim-field {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 8px;
  border-radius: 7px;
  background: var(--ed-well, #0e0e13);
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.08));
  color: #8f92a0;
  font-size: 12px;
}
.canvas-dim-field input {
  width: 100%;
  min-width: 0;
  border: 0 !important;
  padding: 0 !important;
  background: transparent !important;
  color: #eef0f6 !important;
  text-align: right;
  font: 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}
.canvas-dim-field input:focus {
  outline: none;
}
.canvas-dim-sep {
  color: #707382;
  font-size: 12px;
}

.scene3d-preset-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 0;
  min-height: 58px;
  padding: 7px 4px 6px;
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.06));
  border-radius: 8px;
  background: var(--ed-well, #0e0e13);
  color: #9ea1ae;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.14s, color 0.14s, border-color 0.14s, box-shadow 0.14s;
}
.scene3d-preset-card:hover:not(:disabled) {
  background: #1b1b25;
  color: #f4f5fa;
  border-color: rgba(255, 255, 255, 0.14);
}
.scene3d-preset-card.active,
.scene3d-preset-card.active:hover:not(:disabled) {
  background: rgba(242, 154, 56, 0.14);
  border-color: rgba(242, 154, 56, 0.55);
  color: #ffe2ba;
  box-shadow: 0 0 0 1px rgba(242, 154, 56, 0.15);
}

.look-reset {
  padding: 2px 6px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #a4a7b5;
  font-size: 12px;
  cursor: pointer;
}
.look-reset:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.06);
  color: #ffe2ba;
}
.look-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: #8b8e9d;
}

.scene3d-mini-stage {
  display: grid;
  place-items: center;
  width: 40px;
  height: 24px;
}
.scene3d-mini-screen {
  position: relative;
  display: block;
  width: 34px;
  height: 21px;
  border-radius: 3.5px;
  border: 1.5px solid currentColor;
  background: linear-gradient(155deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.03));
  overflow: hidden;
  transition: transform 0.18s ease;
}
.scene3d-mini-screen::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 4px;
  background: currentColor;
  opacity: 0.24;
}

.scene3d-preset-card:hover .anim-cinema,
.scene3d-preset-card.active .anim-cinema {
  animation: mini-cinema 3.4s ease-in-out infinite;
}
.scene3d-preset-card:hover .anim-orbit,
.scene3d-preset-card.active .anim-orbit {
  animation: mini-orbit 3.6s ease-in-out infinite;
}
.scene3d-preset-card:hover .anim-intro,
.scene3d-preset-card.active .anim-intro {
  animation: mini-intro 3.2s ease-out infinite;
}

@keyframes mini-cinema {
  0%, 100% { transform: perspective(70px) rotateY(22deg) rotateX(8deg) scale(0.86); }
  50% { transform: perspective(70px) rotateY(-18deg) rotateX(5deg) scale(0.9); }
}
@keyframes mini-orbit {
  0%, 100% { transform: perspective(70px) rotateY(16deg) rotateX(12deg) scale(0.87); }
  50% { transform: perspective(70px) rotateY(-16deg) rotateX(-6deg) scale(0.87); }
}
@keyframes mini-intro {
  0% { transform: perspective(70px) rotateX(24deg) rotateY(20deg) scale(0.82); }
  55%, 100% { transform: perspective(70px) rotateX(0deg) rotateY(0deg) scale(0.94); }
}

.scene3d-preset-name {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  line-height: 1.2;
}

/* 运镜与模式分段条 */
.motion-pills {
  display: flex;
  gap: 2px;
  padding: 2px;
  min-width: 0;
  background: var(--ed-well, #0d0d12);
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.06));
  border-radius: 7px;
}
.motion-pills button {
  flex: 1;
  min-width: 0;
  min-height: 26px;
  padding: 2px 4px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #9093a2;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.14s, color 0.14s;
}
.motion-pills button:hover:not(:disabled) {
  color: #eceef5;
  background: rgba(255, 255, 255, 0.035);
}
.motion-pills button.active {
  background: #272734;
  color: #f6f7fb;
  font-weight: 500;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
}

/* 窗口套壳 2×2 整齐网格（彻底解决窄栏内 macOS 浅色/深色 换行错乱） */
.window-frame-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding: 3px;
  background: var(--ed-well, #0d0d12);
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.06));
  border-radius: 8px;
}
.window-frame-grid button {
  min-width: 0;
  min-height: 28px;
  padding: 4px 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: #9497a6;
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  transition: background 0.14s, color 0.14s, border-color 0.14s;
}
.window-frame-grid button:hover:not(:disabled) {
  color: #eef0f6;
  background: rgba(255, 255, 255, 0.045);
}
.window-frame-grid button.active {
  background: #272734;
  border-color: rgba(255, 255, 255, 0.1);
  color: #f6f7fb;
  font-weight: 500;
}

/* 舞台背景色板、自定义渐变与图片上传、投影切换 */
.projection-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 34px;
  padding: 0 2px;
}
.backdrop-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}
.backdrop-custom-row,
.backdrop-gradient-colors,
.backdrop-image-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.color-chip-field {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 32px;
  padding: 0 9px;
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065));
  border-radius: 7px;
  background: var(--ed-well, #0e0e13);
  color: #b4b7c4;
  font-size: 12px;
  cursor: pointer;
}
.bg-image-pick-btn {
  flex: 1;
  min-width: 0;
  max-width: 100%;
  min-height: 32px;
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 10px;
  border: 1px solid var(--ed-border-strong, rgba(255, 255, 255, 0.1));
  border-radius: 7px;
  background: var(--ed-well, #0e0e13);
  color: #d8dae6;
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.14s, background 0.14s;
}
.bg-image-pick-btn:hover:not(:disabled) {
  background: #1c1c26;
  border-color: rgba(242, 154, 56, 0.48);
}
.bg-image-pick-btn span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bg-image-clear-btn {
  flex-shrink: 0;
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.08));
  border-radius: 7px;
  background: var(--ed-well, #0e0e13);
  color: #a4a7b5;
  font-size: 12px;
  cursor: pointer;
}
.bg-image-clear-btn:hover:not(:disabled) {
  color: #fca5a5;
  border-color: rgba(239, 68, 68, 0.38);
}
.proj-switch {
  width: 128px;
}
.backdrop-label {
  font-size: 12px;
  color: var(--ed-text-soft, #a4a7b5);
  white-space: nowrap;
}
.backdrop-swatches {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 5px;
}
.backdrop-swatch {
  width: 17px;
  height: 17px;
  min-height: 17px;
  padding: 0;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.2);
  cursor: pointer;
  transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
}
.backdrop-swatch:hover:not(:disabled) {
  transform: scale(1.14);
  border-color: rgba(255, 255, 255, 0.45);
}
.backdrop-swatch.active {
  border-color: #f29a38;
  box-shadow: 0 0 0 2px rgba(242, 154, 56, 0.32);
}
.wallpaper-picker {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.wallpaper-group {
  font-size: 12px;
  color: var(--ed-text-soft, #a4a7b5);
}
.wallpaper-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}
.wallpaper-grid.system {
  max-height: 168px;
  padding: 2px;
  margin: -2px;
  overflow-y: auto;
}
.wallpaper-tile {
  min-width: 0;
  min-height: 0;
  padding: 0;
  aspect-ratio: 8 / 5;
  overflow: hidden;
  border: 1.5px solid rgba(255, 255, 255, 0.14);
  border-radius: 7px;
  background: var(--ed-well, #0d0d12);
  cursor: pointer;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.wallpaper-tile canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.wallpaper-tile:hover:not(:disabled) {
  border-color: rgba(255, 255, 255, 0.45);
}
.wallpaper-tile.active {
  border-color: #f29a38;
  box-shadow: 0 0 0 2px rgba(242, 154, 56, 0.32);
}
.wallpaper-empty {
  margin: 0;
  font-size: 12px;
  color: var(--ed-muted, #7d8090);
}
.backdrop-color-picker {
  width: 22px;
  height: 18px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 4px;
  background: transparent;
  cursor: pointer;
}

/* 时间轴局部三维片段卡片 */
.clip-editor-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
  padding: 10px;
  border-radius: 10px;
  background: rgba(56, 189, 248, 0.08);
  border: 1px solid rgba(56, 189, 248, 0.3);
}
.clip-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.clip-card-header strong {
  font-size: 12px;
  font-weight: 600;
  color: #bae6fd;
}
.clip-delete-btn {
  min-height: 24px;
  padding: 2px 8px;
  border: 0;
  border-radius: 5px;
  background: rgba(239, 68, 68, 0.15);
  color: #fca5a5;
  font-size: 12px;
  cursor: pointer;
}
.clip-delete-btn:hover:not(:disabled) {
  background: rgba(239, 68, 68, 0.25);
}
.clip-pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 6px;
}

.add-clip-btn {
  width: 100%;
  min-height: 34px;
  padding: 6px 10px;
  border: 1px dashed rgba(255, 255, 255, 0.16);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.02);
  color: #b0b3c2;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.14s, color 0.14s, background 0.14s;
}
.add-clip-btn:hover:not(:disabled) {
  background: rgba(56, 189, 248, 0.09);
  border-color: rgba(56, 189, 248, 0.45);
  color: #e0f2fe;
}

.inspector-body :deep(.parameter-bar) {
  height: 34px;
  margin: 0;
  border-radius: 7px;
}

/* 进阶微调折叠卡 */
.more-details {
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065));
  border-radius: 10px;
  background: var(--ed-surface, #16161d);
  overflow: hidden;
}
.more-details summary {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  list-style: none;
  padding: 9px 11px;
  color: #a4a7b5;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  transition: color 0.14s, background 0.14s;
}
.more-details summary::-webkit-details-marker { display: none; }
.more-details summary::after {
  content: '';
  width: 6px;
  height: 6px;
  margin-right: 2px;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: rotate(-45deg);
  opacity: 0.72;
  transition: transform 0.16s ease, opacity 0.14s ease;
}
.more-details[open] summary {
  color: #eef0f6;
  border-bottom: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065));
}
.more-details[open] summary::after {
  transform: rotate(45deg);
  opacity: 1;
}
.more-details summary:hover {
  color: #f4f5fa;
  background: rgba(255, 255, 255, 0.03);
}
.more-details-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 7px;
  padding: 9px;
}

.inspector-body label.check {
  display: flex;
  flex-direction: row-reverse;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 34px;
  min-height: 34px;
  margin: 0;
  padding: 0 10px;
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.065));
  border-radius: 7px;
  background: var(--ed-control, #17171f);
  color: #c4c7d4;
  font-size: 12px;
  cursor: pointer;
}
.outro-block label.outro-toggle {
  border: 0;
  background: transparent;
  padding: 0 2px;
  height: 24px;
  min-height: 24px;
  font-weight: 600;
  color: #c6c9d6;
}
.inspector-body input[type='checkbox'] {
  appearance: none;
  -webkit-appearance: none;
  width: 28px !important;
  height: 16px !important;
  padding: 0 !important;
  margin: 0;
  border: 0 !important;
  border-radius: 20px !important;
  background: #363642 !important;
  position: relative;
  cursor: pointer;
  transition: background 0.14s ease;
}
.inspector-body input[type='checkbox']::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #c2c4d0;
  transition: transform 0.14s ease, background 0.14s ease;
}
.inspector-body input[type='checkbox']:checked {
  background: #f29a38 !important;
}
.inspector-body input[type='checkbox']:checked::after {
  transform: translateX(12px);
  background: #1a1106;
}

.scene3d-reset {
  width: 100%;
  min-height: 34px;
  padding: 5px 10px;
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.08));
  border-radius: 7px;
  background: var(--ed-well, #0e0e13);
  color: #b6b9c8;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.14s, color 0.14s, border-color 0.14s;
}
.scene3d-reset:hover:not(:disabled) {
  background: #20202b;
  border-color: rgba(255, 255, 255, 0.16);
  color: #f4f5fa;
}

.outro-fields {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding-top: 4px;
  border-top: 1px solid var(--ed-border, rgba(255, 255, 255, 0.06));
}
.outro-input-pair {
  display: grid;
  grid-template-columns: 78px minmax(0, 1fr);
  gap: 6px;
}
.outro-text-input {
  width: 100%;
  min-width: 0;
  height: 32px;
  padding: 0 9px;
  border: 1px solid var(--ed-border, rgba(255, 255, 255, 0.08));
  border-radius: 7px;
  background: var(--ed-well, #0e0e13);
  color: #eef0f6;
  font-size: 12px;
  box-sizing: border-box;
  transition: border-color 0.14s;
}
.outro-text-input:focus {
  outline: none;
  border-color: rgba(242, 154, 56, 0.58);
}
</style>
