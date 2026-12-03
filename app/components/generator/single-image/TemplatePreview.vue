<script setup lang="ts">
import type {
  GeneratedVideoResult,
  GeneratorLifecycleState,
  SelectedInputImage,
  SingleImageTemplateConfig,
} from './types'

const props = withDefaults(defineProps<{
  template: SingleImageTemplateConfig
  state: GeneratorLifecycleState
  selectedImage?: SelectedInputImage | null
  result?: GeneratedVideoResult | null
  allowSampleSelect?: boolean
}>(), {
  selectedImage: null,
  result: null,
  allowSampleSelect: false,
})

const emit = defineEmits<{
  'use-sample-image': []
  'media-spec': [spec: { durationSeconds: number, resolution: string }]
}>()

const showExample = ref(false)
watch(() => props.result?.generationId, () => { showExample.value = false })
function mediaSpec(event: Event) {
  const el = event.currentTarget as HTMLVideoElement
  if (isCompleted.value && Number.isFinite(el.duration) && el.duration > 0 && el.videoWidth && el.videoHeight) {
    emit('media-spec', { durationSeconds: el.duration, resolution: `${el.videoWidth} × ${el.videoHeight}` })
  }
}
const videoEl = ref<HTMLVideoElement | null>(null)
const isPlaying = ref(false)
const videoRevealed = ref(false)
const loadFailed = ref(false)
const manualPaused = ref(false)
const reducedMotion = ref(false)
const viewingOriginalSample = ref(false)

let observer: IntersectionObserver | undefined
let frameCallbackId: number | undefined
let rafId: number | undefined

const isProcessing = computed(() =>
  props.state === 'payment_pending'
  || props.state === 'queued'
  || ['generating', 'saving', 'recovering', 'needs_review', 'preparing'].includes(props.state),
)

const isCompleted = computed(() =>
  props.state === 'completed' && Boolean(props.result) && !showExample.value,
)

const activeVideoUrl = computed(() =>
  isCompleted.value && props.result ? props.result.videoUrl : props.template.previewVideoUrl,
)

const activePosterUrl = computed(() =>
  isCompleted.value ? props.result?.posterUrl : (!showExample.value && !props.template.previewVideoUrl && props.selectedImage?.previewUrl) || props.template.previewPosterUrl,
)

const aspectCss = computed(() => {
  const ratioSource = props.template.aspectRatio
  const parts = ratioSource.split(':').map(Number)
  const w = parts[0]
  const h = parts[1]
  return w && h ? `${w} / ${h}` : '9 / 16'
})

const processingLabel = computed(() => {
  switch (props.state) {
    case 'payment_pending': return 'PAYMENT PENDING'
    case 'preparing': return 'PREPARING'
    case 'saving': return 'SAVING'
    case 'recovering': return 'RECOVERING'
    case 'needs_review': return 'AWAITING REVIEW'
    case 'queued': return 'QUEUED'
    case 'generating': return 'GENERATING'
    default: return 'PROCESSING'
  }
})

const topBadgeLabel = computed(() => {
  if (viewingOriginalSample.value) {
    return isCompleted.value ? 'YOUR INPUT IMAGE' : 'SAMPLE PHOTO'
  }
  if (isCompleted.value) {
    return props.result?.isPreviewMock ? 'GENERATED VIDEO · PREVIEW' : 'YOUR REEL'
  }
  if (props.template.previewVideoUrl) return 'TEMPLATE EXAMPLE'
  return props.selectedImage && !showExample.value ? 'YOUR INPUT IMAGE' : 'SAMPLE VIDEO COMING SOON'
})

const comparisonPhotoUrl = computed(() => {
  if (isCompleted.value) return props.selectedImage?.previewUrl
  return props.template.sampleInputImage?.url
})

function cancelPendingReveal(el = videoEl.value) {
  if (el && frameCallbackId !== undefined && typeof el.cancelVideoFrameCallback === 'function') {
    el.cancelVideoFrameCallback(frameCallbackId)
  }
  if (rafId !== undefined) {
    cancelAnimationFrame(rafId)
  }
  frameCallbackId = undefined
  rafId = undefined
}

function revealFrame() {
  videoRevealed.value = true
}

function onVideoPlaying() {
  isPlaying.value = true
  loadFailed.value = false
  const el = videoEl.value
  if (!el) return
  cancelPendingReveal()
  if (typeof el.requestVideoFrameCallback === 'function') {
    frameCallbackId = el.requestVideoFrameCallback(revealFrame)
  }
  else {
    rafId = requestAnimationFrame(revealFrame)
  }
}

function onVideoPause() {
  isPlaying.value = false
}

function onVideoError() {
  isPlaying.value = false
  videoRevealed.value = false
  loadFailed.value = true
}

async function startPlayback() {
  const el = videoEl.value
  if (!el || loadFailed.value || isProcessing.value) return
  try {
    el.muted = true
    await el.play()
  }
  catch {
    isPlaying.value = false
  }
}

function togglePlayback() {
  const el = videoEl.value
  if (!el) return
  if (loadFailed.value) {
    loadFailed.value = false
    el.load()
    manualPaused.value = false
    void startPlayback()
    return
  }
  if (el.paused) {
    manualPaused.value = false
    void startPlayback()
  }
  else {
    manualPaused.value = true
    el.pause()
  }
}

onMounted(() => {
  reducedMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  observer = new IntersectionObserver(([entry]) => {
    const el = videoEl.value
    if (!el || entry?.target !== el) return
    if (entry.isIntersecting) {
      if (!isCompleted.value && !reducedMotion.value && !manualPaused.value && !loadFailed.value && !isProcessing.value) {
        void startPlayback()
      }
    }
    else if (!el.paused) {
      el.pause()
    }
  }, { threshold: 0.25 })

  watch([videoEl, activeVideoUrl], ([el], previous) => {
    observer?.disconnect()
    if (previous?.[0] && previous[0] !== el) previous[0].pause()
    cancelPendingReveal(previous?.[0] ?? el)
    viewingOriginalSample.value = false
    isPlaying.value = false
    videoRevealed.value = false
    loadFailed.value = false
    manualPaused.value = false
    if (el) observer?.observe(el)
  }, { immediate: true, flush: 'post' })
})

onBeforeUnmount(() => {
  observer?.disconnect()
  cancelPendingReveal()
  const el = videoEl.value
  if (el) {
    el.pause()
    el.removeAttribute('src')
    el.load()
  }
})
</script>

<template>
  <figure class="cinema-preview" :aria-label="isCompleted ? 'Generated video output' : template.previewVideoUrl ? 'Template video example' : 'Template cover'">
    <!-- Cinema Frame: Viewport-bounded height, native aspect ratio, zero dimming -->
    <div class="cinema-frame" :style="{ aspectRatio: aspectCss }">
      <span class="corner corner-tl" aria-hidden="true" />
      <span class="corner corner-tr" aria-hidden="true" />
      <span class="corner corner-bl" aria-hidden="true" />
      <span class="corner corner-br" aria-hidden="true" />

      <div class="cinema-viewport" :class="{ 'is-result': isCompleted }">
        <!-- MODE 1: PROCESSING / DEVELOPING STATE (Stable dimensions, zero layout jump) -->
        <template v-if="isProcessing">
          <img
            class="media-layer is-visible"
            :src="selectedImage?.previewUrl || template.previewPosterUrl"
            :alt="selectedImage ? `Input image: ${selectedImage.name}` : template.name"
          >
          <div class="scan-line" aria-hidden="true" />
          <span class="frame-badge is-active-job">
            <span class="badge-dot is-pulsing" aria-hidden="true" />
            {{ processingLabel }}
          </span>
        </template>

        <!-- MODE 2: EXAMPLE PREVIEW OR COMPLETED RESULT VIDEO -->
        <template v-else>
          <!-- Static poster in natural color -->
          <img
            v-if="activePosterUrl"
            class="media-layer"
            :class="{ 'is-visible': !videoRevealed || loadFailed }"
            :src="activePosterUrl"
            :srcset="activePosterUrl === template.previewPosterUrl ? template.previewPosterSrcset : undefined"
            sizes="(max-width: 859px) 74vw, 370px"
            :alt="isCompleted ? `Generated result for ${template.name}` : topBadgeLabel"
            fetchpriority="high"
            decoding="async"
          >

          <!-- Muted looping video in 100% natural brightness/contrast/saturation -->
          <video
            v-if="activeVideoUrl"
            ref="videoEl"
            class="media-layer video-layer"
            :class="{ 'is-visible': (videoRevealed || !activePosterUrl) && !viewingOriginalSample && !loadFailed }"
            :src="activeVideoUrl"
            :poster="activePosterUrl"
            muted
            :loop="!isCompleted"
            playsinline
            :controls="isCompleted"
            preload="metadata"
            :aria-label="isCompleted ? `Generated video for ${template.name}` : `${template.name} example video`"
            @loadedmetadata="mediaSpec"
            @playing="onVideoPlaying"
            @pause="onVideoPause"
            @error="onVideoError"
          />

          <!-- Optional Original Photo Inspection Layer (toggled from auxiliary bar below) -->
          <div v-if="viewingOriginalSample && comparisonPhotoUrl" class="original-photo-layer">
            <img :src="comparisonPhotoUrl" :alt="isCompleted ? 'Your uploaded input photo' : 'Sample input photo'">
          </div>

          <!-- Top-left Single Clean Identity Badge -->
          <span class="frame-badge" :class="{ 'is-output': isCompleted && !viewingOriginalSample }">
            <span class="badge-dot" aria-hidden="true" />
            {{ topBadgeLabel }}
          </span>

          <!-- Graceful Video Error Notice -->
          <div v-if="loadFailed && !viewingOriginalSample" class="video-error-pill" role="status">
            <span>{{ activePosterUrl ? 'Video unavailable · Showing still' : 'Video unavailable' }}</span>
            <button type="button" @click="togglePlayback">Retry</button>
          </div>

          <!-- Bottom-right Clean Play / Pause Control -->
          <button
            v-if="activeVideoUrl && !isCompleted && !viewingOriginalSample"
            type="button"
            class="play-pause-btn"
            :aria-label="isPlaying ? 'Pause video' : 'Play video'"
            :title="isPlaying ? 'Pause' : 'Play'"
            @click="togglePlayback"
          >
            <span v-if="isPlaying" class="pause-bars" aria-hidden="true" />
            <span v-else class="play-triangle" aria-hidden="true" />
            <span>{{ isPlaying ? 'Pause' : 'Play' }}</span>
          </button>
        </template>
      </div>
    </div>

    <!-- Compact Auxiliary Before -> After Strip OUTSIDE the video (zero video occlusion) -->
    <div v-if="!isProcessing && comparisonPhotoUrl" class="correspondence-bar">
      <button
        type="button"
        class="pair-toggle"
        :class="{ 'is-comparing': viewingOriginalSample }"
        :aria-pressed="viewingOriginalSample"
        @click="viewingOriginalSample = !viewingOriginalSample"
      >
        <img class="pair-thumb" :src="comparisonPhotoUrl" alt="" loading="lazy">
        <span class="pair-text">
          <template v-if="viewingOriginalSample">
            Back to {{ isCompleted ? 'generated video' : 'example video' }} →
          </template>
          <template v-else-if="isCompleted">
            Your Photo <span class="pair-arrow" aria-hidden="true">→</span> Generated Video
          </template>
          <template v-else>
            {{ template.sampleInputImage?.label || 'Sample Photo' }}
            <span class="pair-arrow" aria-hidden="true">→</span>
            Example Video
          </template>
        </span>
      </button>

      <button
        v-if="!isCompleted && allowSampleSelect && !selectedImage"
        type="button"
        class="sample-try-link"
        @click="emit('use-sample-image')"
      >
        Use sample
      </button>
    </div>
    <button v-if="state === 'completed' && result" type="button" class="sample-try-link" @click="showExample = !showExample">
      {{ showExample ? 'Back to your reel' : template.previewVideoUrl ? 'View template example' : 'View template cover' }}
    </button>
  </figure>
</template>

<style scoped>
.cinema-preview {
  margin: 0;
  display: grid;
  justify-items: center;
  gap: 10px;
  min-width: 0;
}

/*
 * Desktop height strictly bounded to 600–640px on full viewports,
 * shrinking smoothly on shorter laptop screens (`100svh - 196px`),
 * never growing infinitely with container width.
 */
.cinema-frame {
  position: relative;
  height: clamp(460px, calc(100svh - 196px), 640px);
  width: auto;
  max-width: 100%;
}

.corner {
  position: absolute;
  width: 11px;
  height: 11px;
  pointer-events: none;
  border-color: rgb(245 243 237 / 42%);
  border-style: solid;
  border-width: 0;
}
.corner-tl { top: -5px; left: -5px; border-top-width: 1px; border-left-width: 1px; }
.corner-tr { top: -5px; right: -5px; border-top-width: 1px; border-right-width: 1px; }
.corner-bl { bottom: -5px; left: -5px; border-bottom-width: 1px; border-left-width: 1px; }
.corner-br { bottom: -5px; right: -5px; border-bottom-width: 1px; border-right-width: 1px; }

.cinema-viewport {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 12px;
  overflow: hidden;
  background: #0a0b0a;
  border: 1px solid rgb(245 243 237 / 13%);
  box-shadow: 0 18px 42px -22px rgb(0 0 0 / 78%);
}

.cinema-viewport.is-result {
  border-color: rgb(248 106 36 / 48%);
}

/* Zero dimming filters — preserve 100% natural brightness, contrast, and saturation */
.media-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  opacity: 0;
  transition: opacity 220ms ease-out;
}

.media-layer.is-visible {
  opacity: 1;
}

.is-result .media-layer {
  object-fit: contain;
}

.video-layer {
  z-index: 1;
}

.original-photo-layer {
  position: absolute;
  inset: 0;
  z-index: 2;
  background: #0b0c0b;
}
.original-photo-layer img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.scan-line {
  position: absolute;
  inset-inline: 0;
  top: 0;
  z-index: 2;
  height: 2px;
  background: linear-gradient(90deg, transparent, var(--brand-accent, #f86a24), #ffc5ac, var(--brand-accent, #f86a24), transparent);
  box-shadow: 0 0 14px rgb(248 106 36 / 75%);
  animation: film-scan 2.8s ease-in-out infinite;
}

/* Top-left TEMPLATE EXAMPLE / GENERATED VIDEO badge */
.frame-badge {
  position: absolute;
  top: 11px;
  left: 11px;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4.5px 9.5px;
  border-radius: 999px;
  background: rgb(14 15 14 / 76%);
  border: 1px solid rgb(245 243 237 / 16%);
  color: var(--paper, #f5f3ed);
  font: 600 10px/1.1 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  backdrop-filter: blur(8px);
}

.frame-badge.is-output,
.frame-badge.is-active-job {
  border-color: rgb(248 106 36 / 52%);
}

.badge-dot {
  width: 5.5px;
  height: 5.5px;
  border-radius: 50%;
  background: var(--brand-accent, #f86a24);
}

.badge-dot.is-pulsing {
  animation: dot-pulse 1.3s ease-in-out infinite;
}

/* Bottom-right Play / Pause Control */
.play-pause-btn {
  position: absolute;
  right: 11px;
  bottom: 11px;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid rgb(245 243 237 / 20%);
  background: rgb(14 15 14 / 76%);
  color: var(--paper, #f5f3ed);
  font: 600 11.5px/1 var(--sans, 'Exhibit Sans', sans-serif);
  backdrop-filter: blur(8px);
  transition: background-color 150ms ease, border-color 150ms ease;
}
.play-pause-btn:hover {
  background: rgb(24 25 23 / 92%);
  border-color: rgb(245 243 237 / 38%);
}

.play-triangle {
  width: 0;
  height: 0;
  border-block: 4px solid transparent;
  border-left: 6.5px solid currentColor;
  margin-left: 1px;
}

.pause-bars {
  width: 6.5px;
  height: 8.5px;
  border-inline: 2px solid currentColor;
}

.video-error-pill {
  position: absolute;
  inset-inline: 11px;
  bottom: 52px;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 7px;
  background: rgb(16 17 16 / 88%);
  border: 1px solid rgb(245 243 237 / 16%);
  color: var(--subtle, #c5c3bb);
  font: 500 11px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
}
.video-error-pill button {
  color: #ffb693;
  font-weight: 600;
}

/* Compact Original Photo -> Generated Video Strip (Outside Video) */
.correspondence-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  max-width: 360px;
  padding: 5px 10px 5px 6px;
  border-radius: 9px;
  border: 1px solid rgb(245 243 237 / 10%);
  background: var(--surface, #191a18);
}

.pair-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 0;
  background: transparent;
  color: var(--subtle, #c5c3bb);
  font: 500 11.5px/1.25 var(--sans, 'Exhibit Sans', sans-serif);
  text-align: left;
}
.pair-toggle:hover {
  color: var(--paper, #f5f3ed);
}
.pair-toggle.is-comparing {
  color: #ffb894;
}

.pair-thumb {
  width: 26px;
  height: 32px;
  border-radius: 4px;
  object-fit: cover;
  flex: none;
  border: 1px solid rgb(245 243 237 / 20%);
}

.pair-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pair-arrow {
  color: var(--brand-accent, #f86a24);
  padding-inline: 2px;
}

.sample-try-link {
  flex: none;
  padding: 3px 7px;
  border-radius: 5px;
  border: 1px solid rgb(248 106 36 / 38%);
  background: rgb(248 106 36 / 10%);
  color: #ffc5ac;
  font: 600 11px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  white-space: nowrap;
}
.sample-try-link:hover {
  background: rgb(248 106 36 / 20%);
}

@keyframes film-scan {
  0% { top: 4%; opacity: 0.55; }
  50% { top: 94%; opacity: 1; }
  100% { top: 4%; opacity: 0.55; }
}

@keyframes dot-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}

/* Tablet */
@media (max-width: 1023px) and (min-width: 860px) {
  .cinema-frame {
    height: clamp(420px, 64svh, 540px);
  }
}

/* Mobile: Constrain video height so it never dominates the entire screen */
@media (max-width: 859px) {
  .cinema-frame {
    height: clamp(270px, 44svh, 360px);
  }
  .correspondence-bar {
    max-width: min(100%, 320px);
  }
  .play-pause-btn {
    min-height: 40px;
    padding-inline: 12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .media-layer,
  .play-pause-btn {
    transition: none;
  }
  .scan-line,
  .badge-dot.is-pulsing {
    animation: none;
  }
}
</style>
