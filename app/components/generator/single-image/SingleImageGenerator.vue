<script setup lang="ts">
import GeneratorHeader from './GeneratorHeader.vue'
import TemplatePreview from './TemplatePreview.vue'
import ImageUploader from './ImageUploader.vue'
import GenerationActions from './GenerationActions.vue'
import GenerationStatus from './GenerationStatus.vue'
import GenerationResult from './GenerationResult.vue'
import type {
  GeneratedVideoResult,
  OnceActionState,
  GenerationFailureDetail,
  GenerationProgressDetail,
  GeneratorActionIntent,
  GeneratorLifecycleState,
  GeneratorUserContext,
  ImageUploadState,
  SelectedInputImage,
  SingleImageGeneratorConfig,
} from './types'

const props = withDefaults(defineProps<{
  /** Single fixed template configuration for this page */
  template: SingleImageGeneratorConfig
  user?: GeneratorUserContext
  state?: GeneratorLifecycleState
  selectedImage?: SelectedInputImage | null
  onceState?: OnceActionState
  availableCount?: number
  onceDisabled?: boolean
  creditsDisabled?: boolean
  quotedCredits?: number | null
  checkoutEnabled?: boolean
  checkoutBusy?: boolean
  openingOnce?: boolean
  purchasesClosed?: boolean
  hidePurchaseActions?: boolean
  selectionScope?: string | null
  inputLocked?: boolean
  uploadState?: ImageUploadState | null
  uploadError?: string | null
  progressDetail?: GenerationProgressDetail | null
  failureDetail?: GenerationFailureDetail | null
  result?: GeneratedVideoResult | null
  creationsHref?: string
  allowSampleSelect?: boolean
}>(), {
  user: undefined,
  onceState: undefined,
  quotedCredits: null,
  availableCount: 0,
  state: undefined,
  selectedImage: null,
  selectionScope: null,
  uploadState: null,
  uploadError: null,
  progressDetail: null,
  failureDetail: null,
  result: null,
  creationsHref: '/templates',
  allowSampleSelect: false,
})

const emit = defineEmits<{
  'image-selected': [payload: { image: SelectedInputImage, file?: File }]
  'image-removed': []
  'manage-once': []
  'use-sample-image': []
  'retry-upload': []
  'generate-with-credits': [payload: {
    templateId: string
    templateSlug: string
    creditsCost: number
    image: SelectedInputImage
  }]
  'generate-once': [payload: {
    templateId: string
    templateSlug: string
    productKey: string
    image: SelectedInputImage
  }]
  'buy-credits': [payload: {
    templateSlug: string
    requiredCredits: number
    availableCredits: number
  }]
  'sign-in-required': [payload: {
    intent: GeneratorActionIntent
    returnTo: string
    templateSlug: string
  }]
  'retry-generation': [payload: {
    templateSlug: string
    image: SelectedInputImage | null
  }]
  'download-result': [payload: { result: GeneratedVideoResult }]
  'create-again': []
  'view-creations': [payload: { href: string }]
}>()

const measured = ref<{ durationSeconds: number, resolution: string } | null>(null)
watch(() => props.result?.generationId, () => { measured.value = null }, { flush: 'sync' })
const uploaderRef = ref<InstanceType<typeof ImageUploader> | null>(null)
const videoTemplate = computed(() => 'previewVideoUrl' in props.template ? props.template : null)

const resolvedState = computed<GeneratorLifecycleState>(() => {
  if (props.state) return props.state
  if (props.uploadState === 'selected') return 'image_selected'
  if (props.uploadState === 'uploading') return 'uploading'
  if (props.selectedImage && props.uploadState !== 'upload_failed' && props.uploadState !== 'invalid_file') {
    return 'ready'
  }
  return 'initial'
})

const activeTaskState = computed<Extract<GeneratorLifecycleState, 'preparing' | 'payment_pending' | 'queued' | 'generating' | 'saving' | 'recovering' | 'needs_review' | 'failed'> | null>(() => {
  switch (resolvedState.value) {
    case 'preparing':
    case 'saving':
    case 'recovering':
    case 'needs_review':
    case 'payment_pending':
    case 'queued':
    case 'generating':
    case 'failed':
      return resolvedState.value
    default:
      return null
  }
})

const isCompleted = computed(() =>
  resolvedState.value === 'completed' && Boolean(props.result),
)

const isUploadingOrValidating = computed(() =>
  props.uploadState === 'uploading'
  || props.uploadState === 'validating'
  || resolvedState.value === 'image_uploaded',
)

/**
 * Sample images are NEVER automatically treated as user-uploaded files by default;
 * an image is ready only when `selectedImage` is present and not in error/uploading state,
 * AND sample images cannot trigger paid generation unless explicitly selected in demo mode.
 */
const hasReadyImage = computed(() =>
  Boolean(props.selectedImage)
  && (props.uploadState !== 'selected' || props.checkoutEnabled)
  && !isUploadingOrValidating.value
  && props.uploadState !== 'upload_failed'
  && props.uploadState !== 'invalid_file',
)

const safeReturnTo = computed(() => {
  const candidate = props.user?.returnToPath || `/templates/${props.template.slug}`
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('://')) {
    return `/templates/${props.template.slug}`
  }
  return candidate
})

function onGenerateWithCredits() {
  if (!props.user || !videoTemplate.value || !props.selectedImage || !hasReadyImage.value) return
  emit('generate-with-credits', {
    templateId: props.template.id,
    templateSlug: props.template.slug,
    creditsCost: videoTemplate.value.creditsCost,
    image: props.selectedImage,
  })
}

function onGenerateOnce() {
  if (!props.user || !videoTemplate.value?.singleGenerationPrice || !props.selectedImage || !hasReadyImage.value) return
  emit('generate-once', {
    templateId: props.template.id,
    templateSlug: props.template.slug,
    productKey: videoTemplate.value.singleGenerationPrice.productKey,
    image: props.selectedImage,
  })
}

function onBuyCredits() {
  if (!props.user || !videoTemplate.value) return
  emit('buy-credits', {
    templateSlug: props.template.slug,
    requiredCredits: videoTemplate.value.creditsCost,
    availableCredits: Math.max(0, props.user.availableCredits ?? 0),
  })
}

function onSignIn(intent: GeneratorActionIntent) {
  emit('sign-in-required', {
    intent,
    returnTo: safeReturnTo.value,
    templateSlug: props.template.slug,
  })
}

function focusUpload() {
  uploaderRef.value?.focusUploader()
}

defineExpose({ focusUpload, openFileDialog: () => uploaderRef.value?.openFileDialog() })
</script>

<template>
  <section
    class="single-image-generator"
    :data-generator-state="resolvedState"
    aria-label="Single image video generator"
  >
    <div class="generator-grid">
      <!-- Left on Desktop / #2 on Mobile: Video Effect Preview -->
      <div class="slot-media">
        <TemplatePreview
          v-if="videoTemplate"
          :template="videoTemplate"
          :state="resolvedState"
          :selected-image="selectedImage"
          :result="result"
          :allow-sample-select="allowSampleSelect"
          @use-sample-image="emit('use-sample-image')"
          @media-spec="measured = $event"
        />
        <slot v-else name="artwork" />
      </div>

      <!-- Right #1 on Desktop / #1 on Mobile: Category, H1, Specs, Description -->
      <div class="slot-header">
        <GeneratorHeader :template="template" />
      </div>

      <!-- Right #2-#3 on Desktop / #3-#4 on Mobile: Upload & Actions OR Active Status / Result -->
      <div class="slot-controls">
        <!-- Completed Result Controls -->
        <GenerationResult
          v-if="isCompleted && result && videoTemplate"
          :result="{ ...result, ...measured }"
          :template="videoTemplate"
          :selected-image="selectedImage"
          :creations-href="creationsHref"
          @download="emit('download-result', { result: $event })"
          @create-again="emit('create-again')"
          @view-creations="emit('view-creations', { href: $event })"
        />

        <!-- Active Task or Failure Diagnostic -->
        <GenerationStatus
          v-else-if="activeTaskState"
          :state="activeTaskState"
          :selected-image="selectedImage"
          :progress="progressDetail"
          :failure="failureDetail"
          @retry="emit('retry-generation', { templateSlug: template.slug, image: selectedImage })"
          @reset-input="emit('create-again')"
        />

        <!-- Standard Creation Controls: Image Upload + Dual Actions -->
        <div v-show="!isCompleted && !activeTaskState" class="generator-inputs">
          <ImageUploader
            ref="uploaderRef"
            :upload-title="template.uploadTitle"
            :requirements="template.uploadRequirements"
            :supported-mime-types="template.supportedMimeTypes"
            :max-file-size-mb="template.maxFileSizeMb"
            :privacy-notice="template.uploadPrivacyNotice"
            :selected-image="selectedImage"
            :disabled="inputLocked"
            :selection-scope="selectionScope"
            :external-upload-state="resolvedState === 'image_uploaded' && !uploadState ? 'uploading' : uploadState"
            :external-error="uploadError"
            :sample-input="template.sampleInputImage"
            :allow-sample-select="allowSampleSelect"
            @image-selected="emit('image-selected', $event)"
            @image-removed="emit('image-removed')"
            @use-sample-image="emit('use-sample-image')"
            @retry-upload="emit('retry-upload')"
          />

          <slot name="upload-action" />
        </div>
        <GenerationActions
          v-if="videoTemplate && !hidePurchaseActions && (onceState || (!isCompleted && !activeTaskState))"
          :closed="purchasesClosed"
          :once-state="onceState" :available-count="availableCount" :once-disabled="onceDisabled" :credits-disabled="creditsDisabled"
          :credits-cost="quotedCredits ?? videoTemplate.creditsCost"
          :credits-available="videoTemplate.creditsAvailable"
          :single-price="videoTemplate.singleGenerationPrice"
          :user="user"
          :has-ready-image="hasReadyImage"
          :guest-image-selected="!!selectedImage?.file && uploadState === 'selected'"
          :state="resolvedState"
          :busy="isUploadingOrValidating || checkoutBusy || openingOnce"
          :opening-once="openingOnce"
          @generate-with-credits="onGenerateWithCredits"
          @generate-once="onGenerateOnce"
          @manage-once="emit('manage-once')"
          @buy-credits="onBuyCredits"
          @sign-in="onSignIn"
        >
          <template #payment-actions><slot name="payment-actions" /></template>
        </GenerationActions>
        <slot v-if="!isCompleted && !activeTaskState" name="test-action" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.single-image-generator {
  width: 100%;
  color: var(--paper, #f5f3ed);
  font-family: var(--sans, 'Exhibit Sans', Arial, sans-serif);
  -webkit-font-smoothing: antialiased;
}

/*
 * Desktop Dual-Column Layout:
 * - Left: Video Preview (sized strictly by viewport-capped height + native aspect-ratio)
 * - Right: Top-aligned stack (Header + Controls) visually balanced with the preview height,
 *   eliminating excessive top whitespace from vertical centering.
 */
.generator-grid {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-rows: auto 1fr;
  grid-template-areas:
    'media header'
    'media controls';
  column-gap: clamp(32px, 4.6vw, 68px);
  row-gap: 18px;
  align-items: start;
}

.slot-media {
  grid-area: media;
  align-self: start;
}

.slot-header {
  grid-area: header;
  max-width: 580px;
  padding-top: 2px;
}

.slot-controls {
  grid-area: controls;
  display: grid;
  gap: 18px;
  align-content: start;
  max-width: 580px;
}

.generator-inputs {
  display: grid;
  gap: 18px;
}

/* Tablet */
@media (max-width: 1023px) and (min-width: 860px) {
  .generator-grid {
    column-gap: 28px;
  }
}

/*
 * Mobile Single-Column Order (Section 12):
 * 1. Template Name & Intro (`header`)
 * 2. Video Effect Preview (`media`)
 * 3. Image Upload + 4. Generation Buttons (`controls`)
 */
@media (max-width: 859px) {
  .generator-grid {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto;
    grid-template-areas:
      'header'
      'media'
      'controls';
    row-gap: 18px;
  }

  .slot-header,
  .slot-controls {
    max-width: none;
  }
}
</style>
