<script setup lang="ts">
import type { SingleImageInputConfig } from '~~/shared/single-image-template'
import type {
  ImageUploadState,
  SampleInputAsset,
  SelectedInputImage,
} from './types'

const props = withDefaults(defineProps<{
  uploadTitle?: string
  requirements: readonly string[]
  supportedMimeTypes: readonly string[]
  maxFileSizeMb: number
  privacyNotice?: SingleImageInputConfig['uploadPrivacyNotice']
  selectedImage?: SelectedInputImage | null
  /** External override or server upload status ('uploading' | 'upload_failed', etc.) */
  externalUploadState?: ImageUploadState | null
  externalError?: string | null
  sampleInput?: SampleInputAsset
  allowSampleSelect?: boolean
  selectionScope?: string | null
  disabled?: boolean
}>(), {
  uploadTitle: 'UPLOAD YOUR IMAGE',
  privacyNotice: 'Only upload images you own or have permission to use. Your image is used solely to generate this video.',
  selectedImage: null,
  selectionScope: null,
  externalUploadState: null,
  externalError: null,
  sampleInput: undefined,
  allowSampleSelect: false,
  disabled: false,
})

const emit = defineEmits<{
  'image-selected': [payload: { image: SelectedInputImage, file?: File }]
  'image-removed': []
  'use-sample-image': []
  'retry-upload': []
}>()

const fileInputRef = ref<HTMLInputElement | null>(null)
const dropzoneRef = ref<HTMLElement | null>(null)
const dragDepth = ref(0)
const internalValidating = ref(false)
const validationError = ref<string | null>(null)
let selectionVersion = 0
watch(() => props.selectionScope, () => { selectionVersion++; internalValidating.value = false; validationError.value = null }, { flush: 'sync' })
const trackedObjectUrls = new Set<string>()

const acceptAttr = computed(() => props.supportedMimeTypes.join(','))

const formatsLabel = computed(() => {
  const shortNames = props.supportedMimeTypes.map((mime) => {
    if (mime === 'image/jpeg') return 'JPG'
    if (mime === 'image/png') return 'PNG'
    if (mime === 'image/webp') return 'WebP'
    return mime.replace('image/', '').toUpperCase()
  })
  return new Intl.ListFormat('en', { type: 'disjunction' }).format(shortNames)
})

const resolvedUploadState = computed<ImageUploadState>(() => {
  if (dragDepth.value > 0 && !props.disabled) return 'dragging'
  if (internalValidating.value) return 'validating'
  if (validationError.value) return 'invalid_file'
  if (props.externalUploadState) return props.externalUploadState
  if (props.externalError) return 'upload_failed'
  if (props.selectedImage) return 'ready'
  return 'empty'
})

const isBusy = computed(() =>
  resolvedUploadState.value === 'validating' || resolvedUploadState.value === 'uploading',
)

const errorMessage = computed(() => {
  if (resolvedUploadState.value === 'invalid_file') {
    return validationError.value || props.externalError || `Invalid file. Supported formats: ${formatsLabel.value} (max ${props.maxFileSizeMb} MB).`
  }
  if (resolvedUploadState.value === 'upload_failed') {
    return props.externalError || 'Image upload failed. Please retry or choose another file.'
  }
  return null
})

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function revokeUrl(url?: string) {
  if (url && trackedObjectUrls.has(url)) {
    URL.revokeObjectURL(url)
    trackedObjectUrls.delete(url)
  }
}

function revokeAllUrls() {
  for (const url of trackedObjectUrls) {
    URL.revokeObjectURL(url)
  }
  trackedObjectUrls.clear()
}

function openFileDialog() {
  if (props.disabled) return
  fileInputRef.value?.click()
}

function focusUploader() {
  dropzoneRef.value?.focus()
}

defineExpose({ openFileDialog, focusUploader })

function readImageDimensions(url: string): Promise<{ width: number, height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
    img.onerror = () => reject(new Error('Unreadable image'))
    img.src = url
  })
}

async function handleFileSelection(file: File) {
  if (props.disabled) return
  const version = ++selectionVersion
  internalValidating.value = false
  emit('image-removed')
  if (fileInputRef.value) fileInputRef.value.value = ''
  validationError.value = null

  if (!props.supportedMimeTypes.includes(file.type)) {
    validationError.value = `Unsupported file type. Please upload ${formatsLabel.value}.`
    return
  }

  const maxBytes = props.maxFileSizeMb * 1024 * 1024
  if (file.size > maxBytes) {
    validationError.value = `File is too large (${formatBytes(file.size)}). Maximum size is ${props.maxFileSizeMb} MB.`
    return
  }

  if (file.size === 0) {
    validationError.value = 'Selected file is empty. Please choose a valid image.'
    return
  }

  internalValidating.value = true
  const objectUrl = URL.createObjectURL(file)
  trackedObjectUrls.add(objectUrl)

  try {
    const dims = await readImageDimensions(objectUrl)
    if (version !== selectionVersion || props.disabled || !trackedObjectUrls.has(objectUrl)) {
      revokeUrl(objectUrl)
      return
    }
    const nextImage: SelectedInputImage = {
      id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      file,
      previewUrl: objectUrl,
      name: file.name,
      sizeBytes: file.size,
      mimeType: file.type,
      width: dims.width,
      height: dims.height,
      isSample: false,
    }
    emit('image-selected', { image: nextImage, file })
  }
  catch {
    revokeUrl(objectUrl)
    if (version !== selectionVersion) return
    validationError.value = `Could not decode image. Please select a valid ${formatsLabel.value} file.`
  }
  finally {
    if (version === selectionVersion) internalValidating.value = false
  }
}

function onInputChange(event: Event) {
  const input = event.target as HTMLInputElement | null
  const file = input?.files?.[0]
  if (file) {
    void handleFileSelection(file)
  }
}

function onDragEnter(event: DragEvent) {
  if (props.disabled) return
  event.preventDefault()
  dragDepth.value += 1
}

function onDragOver(event: DragEvent) {
  if (props.disabled) return
  event.preventDefault()
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'copy'
  }
}

function onDragLeave(event: DragEvent) {
  if (props.disabled) return
  event.preventDefault()
  dragDepth.value = Math.max(0, dragDepth.value - 1)
}

function onDrop(event: DragEvent) {
  event.preventDefault()
  dragDepth.value = 0
  if (props.disabled) return
  const file = event.dataTransfer?.files?.[0]
  if (file) {
    void handleFileSelection(file)
  }
}

function onRemove() {
  if (props.disabled) return
  selectionVersion++
  validationError.value = null
  const prevUrl = props.selectedImage?.previewUrl
  emit('image-removed')
  revokeUrl(prevUrl)
}

function onSelectSample() {
  if (props.disabled) return
  validationError.value = null
  emit('use-sample-image')
}

watch(() => props.selectedImage?.previewUrl, (next, prev) => {
  if (prev !== next) revokeUrl(prev)
})
onBeforeUnmount(() => { selectionVersion++; revokeAllUrls() })
</script>

<template>
  <section class="upload-section" :data-upload-state="resolvedUploadState" aria-labelledby="upload-step-heading">
    <div class="upload-header">
      <span id="upload-step-heading" class="step-title">
        <span class="step-badge">01</span>
        <span>{{ uploadTitle }}</span>
      </span>
      <span class="upload-limits">{{ formatsLabel }} · Max {{ maxFileSizeMb }} MB</span>
    </div>

    <input
      ref="fileInputRef"
      type="file"
      class="sr-input"
      :accept="acceptAttr"
      :disabled="disabled"
      tabindex="-1"
      aria-hidden="true"
      @change="onInputChange"
    >

    <!-- HAS IMAGE CARD (Uploading / Ready / Upload Failed with selected preview) -->
    <div
      v-if="selectedImage"
      ref="dropzoneRef"
      tabindex="-1"
      class="uploaded-card"
      :class="{
        'is-dragging': resolvedUploadState === 'dragging',
        'is-failed': resolvedUploadState === 'upload_failed',
      }"
      @dragenter="onDragEnter"
      @dragover="onDragOver"
      @dragleave="onDragLeave"
      @drop="onDrop"
    >
      <div class="thumb-frame">
        <img :src="selectedImage.previewUrl" :alt="`Selected input: ${selectedImage.name}`">
        <div v-if="resolvedUploadState === 'uploading'" class="thumb-scrim">
          <UIcon name="i-lucide-loader-circle" class="spin" aria-hidden="true" />
        </div>
      </div>

      <div class="file-info">
        <div class="status-line">
          <span
            class="state-pill"
            :class="{
              'is-uploading': resolvedUploadState === 'uploading',
              'is-error': resolvedUploadState === 'upload_failed',
            }"
          >
            <span class="state-dot" aria-hidden="true" />
            <template v-if="resolvedUploadState === 'uploading'">Uploading…</template>
            <template v-else-if="resolvedUploadState === 'upload_failed'">Upload failed</template>
            <template v-else-if="resolvedUploadState === 'invalid_file'">Invalid file</template>
            <template v-else-if="resolvedUploadState === 'selected'">Image selected</template>
            <template v-else>{{ externalUploadState === 'ready' ? 'Uploaded' : 'Image ready' }}</template>
          </span>
          <span v-if="selectedImage.isSample" class="sample-flag">Sample (Demo)</span>
        </div>

        <p class="file-name" :title="selectedImage.name">{{ selectedImage.name }}</p>
        <p class="file-meta">
          <span v-if="selectedImage.width && selectedImage.height">{{ selectedImage.width }} × {{ selectedImage.height }} px</span>
          <span v-if="selectedImage.width && selectedImage.height" aria-hidden="true">·</span>
          <span>{{ formatBytes(selectedImage.sizeBytes) }}</span>
        </p>

        <div class="card-actions">
          <button
            v-if="resolvedUploadState === 'upload_failed'"
            type="button"
            class="file-btn is-accent"
            :disabled="disabled"
            @click="emit('retry-upload')"
          >
            Retry
          </button>
          <UTooltip text="Replace" :disabled="disabled" disable-hoverable-content>
            <button type="button" class="file-btn file-icon-btn" aria-label="Replace" :disabled="disabled" @click="openFileDialog">
              <UIcon name="i-lucide-arrow-left-right" class="size-4" aria-hidden="true" />
            </button>
          </UTooltip>
          <UTooltip text="Remove" :disabled="disabled" disable-hoverable-content>
            <button type="button" class="file-btn file-icon-btn is-ghost" aria-label="Remove" :disabled="disabled" @click="onRemove">
              <UIcon name="i-lucide-trash-2" class="size-4" aria-hidden="true" />
            </button>
          </UTooltip>
        </div>
      </div>
    </div>

    <!-- EMPTY / DRAGGING / VALIDATING / INVALID FILE DROPZONE -->
    <div
      v-else
      ref="dropzoneRef"
      role="button"
      :tabindex="disabled ? -1 : 0"
      class="drop-card"
      :class="{
        'is-dragging': resolvedUploadState === 'dragging',
        'is-invalid': resolvedUploadState === 'invalid_file' || resolvedUploadState === 'upload_failed',
        'is-disabled': disabled,
      }"
      :aria-busy="isBusy"
      :aria-disabled="disabled"
      aria-label="Click to upload or drag and drop an image"
      @click="openFileDialog"
      @keydown.enter.prevent="openFileDialog"
      @keydown.space.prevent="openFileDialog"
      @dragenter="onDragEnter"
      @dragover="onDragOver"
      @dragleave="onDragLeave"
      @drop="onDrop"
    >
      <div class="drop-row">
        <span class="upload-icon-box" aria-hidden="true">
          <UIcon
            :name="isBusy ? 'i-lucide-loader-circle' : 'i-lucide-upload'"
            :class="{ spin: isBusy }"
          />
        </span>

        <div class="drop-copy">
          <p class="drop-primary">
            <template v-if="resolvedUploadState === 'validating'">Validating image…</template>
            <template v-else-if="resolvedUploadState === 'uploading'">Uploading image…</template>
            <template v-else-if="resolvedUploadState === 'dragging'">Drop image to upload</template>
            <template v-else>Click to upload or drag and drop</template>
          </p>
          <p class="drop-secondary">
            {{ formatsLabel }} · Up to {{ maxFileSizeMb }} MB
          </p>
        </div>

        <span class="select-trigger">Choose file</span>
      </div>

      <div v-if="requirements.length || (allowSampleSelect && sampleInput)" class="requirements-bar" @click.stop>
        <ul v-if="requirements.length" class="req-list" aria-label="Image recommendations">
          <li v-for="req in requirements" :key="req">{{ req }}</li>
        </ul>

        <button
          v-if="allowSampleSelect && sampleInput"
          type="button"
          class="use-sample-btn"
          :disabled="disabled"
          @click="onSelectSample"
        >
          Use sample image
        </button>
      </div>
    </div>

    <!-- Error Feedback for Invalid File or Upload Failed -->
    <p v-if="errorMessage" class="error-banner" role="alert">
      <UIcon name="i-lucide-circle-alert" class="err-icon" aria-hidden="true" />
      <span>{{ errorMessage }}</span>
    </p>

    <p v-if="privacyNotice" class="privacy-line">
      <template v-if="typeof privacyNotice === 'string'">{{ privacyNotice }}</template>
      <template v-else>
        <UIcon name="i-lucide-shield-check" class="privacy-icon" aria-hidden="true" />
        <span>{{ privacyNotice.text }}&nbsp;<NuxtLink :to="{ path: $route.path, query: $route.query, hash: '#' + privacyNotice.faqId }">Learn more</NuxtLink></span>
      </template>
    </p>
  </section>
</template>

<style scoped>
.upload-section {
  display: grid;
  gap: 8px;
  min-width: 0;
}

.sr-input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.upload-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.step-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--paper, #f5f3ed);
  font: 600 11px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.step-badge {
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 18px;
  padding-inline: 5px;
  border-radius: 999px;
  border: 1px solid rgb(248 106 36 / 48%);
  color: #ffb693;
  font: 600 10px/1 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.04em;
  font-variant-numeric: tabular-nums;
}

.upload-limits {
  color: var(--muted, #a4a59b);
  font: 450 11.5px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  font-variant-numeric: tabular-nums;
}

/* Empty / Drop Card */
.drop-card {
  display: grid;
  gap: 11px;
  padding: 14px 15px;
  border-radius: 12px;
  border: 1px solid var(--line, #393a35);
  background: var(--surface, #191a18);
  cursor: pointer;
  transition: border-color 160ms ease, background-color 160ms ease;
}

.drop-card:hover:not(.is-disabled) {
  border-color: rgb(248 106 36 / 65%);
  background: #1d1e1b;
}

.drop-card:focus-visible {
  outline: 2px solid var(--brand-accent, #f86a24);
  outline-offset: 2px;
}

.drop-card.is-dragging {
  border-color: var(--brand-accent, #f86a24);
  background: rgb(248 106 36 / 8%);
}

.drop-card.is-invalid {
  border-color: rgb(251 113 133 / 55%);
}

.drop-card.is-disabled {
  opacity: 0.58;
  cursor: not-allowed;
}

.drop-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
}

.upload-icon-box {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 9px;
  border: 1px solid rgb(248 106 36 / 35%);
  background: rgb(248 106 36 / 10%);
  color: var(--brand-accent, #f86a24);
}
.upload-icon-box > span {
  width: 18px;
  height: 18px;
}

.drop-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.drop-primary {
  margin: 0;
  color: var(--paper, #f5f3ed);
  font: 600 14px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
}

.drop-secondary {
  margin: 0;
  color: var(--muted, #a4a59b);
  font: 450 12px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
}

.select-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  padding: 0 12px;
  border-radius: 7px;
  border: 1px solid var(--line, #393a35);
  background: var(--surface-raised, #232421);
  color: var(--paper, #f5f3ed);
  font: 600 12px/1 var(--sans, 'Exhibit Sans', sans-serif);
  white-space: nowrap;
  transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
}

.drop-card:hover:not(.is-disabled) .select-trigger {
  border-color: var(--brand-accent, #f86a24);
  background: var(--brand-accent, #f86a24);
  color: #101110;
}

.requirements-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding-top: 10px;
  border-top: 1px solid rgb(245 243 237 / 8%);
  cursor: default;
}

.req-list {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 12px;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--subtle, #c5c3bb);
  font: 450 11.5px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
}

.req-list li {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.req-list li::before {
  content: '';
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: rgb(248 106 36 / 75%);
}

.use-sample-btn {
  padding: 2px 0;
  background: transparent;
  color: #ffb693;
  font: 600 11.5px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.use-sample-btn:hover:not(:disabled) {
  color: var(--paper, #f5f3ed);
}

/* Uploaded Image Card */
.uploaded-card {
  display: grid;
  grid-template-columns: 78px minmax(0, 1fr);
  gap: 14px;
  align-items: center;
  padding: 11px 13px;
  border-radius: 12px;
  border: 1px solid rgb(248 106 36 / 52%);
  background: var(--surface, #191a18);
}

.uploaded-card.is-dragging {
  border-color: var(--brand-accent, #f86a24);
}

.uploaded-card.is-failed {
  border-color: rgb(251 113 133 / 55%);
}

.thumb-frame {
  position: relative;
  width: 78px;
  height: 98px;
  border-radius: 8px;
  overflow: hidden;
  background: #0c0d0c;
  border: 1px solid rgb(245 243 237 / 14%);
}

.thumb-frame img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.thumb-scrim {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: rgb(16 17 16 / 68%);
  color: var(--paper, #f5f3ed);
}
.thumb-scrim > span {
  width: 20px;
  height: 20px;
}

.file-info {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.status-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.state-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #ffb894;
  font: 600 10.5px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.state-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--brand-accent, #f86a24);
}

.state-pill.is-uploading {
  color: var(--subtle, #c5c3bb);
}
.state-pill.is-error {
  color: #fda4af;
}
.state-pill.is-error .state-dot {
  background: #fb7185;
}

.sample-flag {
  padding: 2px 6px;
  border-radius: 4px;
  background: rgb(245 243 237 / 10%);
  color: var(--subtle, #c5c3bb);
  font: 550 10px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
}

.file-name {
  margin: 0;
  color: var(--paper, #f5f3ed);
  font: 600 13.5px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--muted, #a4a59b);
  font: 450 11.5px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
  font-variant-numeric: tabular-nums;
}

.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 5px;
}

.file-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 30px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid var(--line, #393a35);
  background: var(--surface-raised, #232421);
  color: var(--paper, #f5f3ed);
  font: 550 11.5px/1 var(--sans, 'Exhibit Sans', sans-serif);
  transition: border-color 140ms ease, background-color 140ms ease;
}
.file-btn:hover:not(:disabled) {
  border-color: rgb(245 243 237 / 36%);
}
.file-icon-btn {
  width: 32px;
  height: 32px;
  padding: 0;
}
.file-icon-btn:focus-visible {
  outline: 2px solid var(--brand-accent, #f86a24);
  outline-offset: 2px;
}
.file-btn.is-accent {
  border-color: var(--brand-accent, #f86a24);
  background: var(--brand-accent, #f86a24);
  color: #101110;
}
.file-btn.is-ghost {
  background: transparent;
  color: var(--subtle, #c5c3bb);
}

.error-banner {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin: 0;
  padding: 8px 11px;
  border-radius: 8px;
  border: 1px solid rgb(251 113 133 / 38%);
  background: rgb(251 113 133 / 10%);
  color: #fecdd3;
  font: 500 12px/1.4 var(--sans, 'Exhibit Sans', sans-serif);
}
.err-icon {
  width: 14px;
  height: 14px;
  margin-top: 1px;
  flex: none;
  color: #fb7185;
}

.privacy-line {
  margin: 0;
  display: flex;
  align-items: baseline;
  gap: 5px;
  color: var(--muted, #a4a59b);
  font: 450 12px/1.5 var(--sans, 'Exhibit Sans', sans-serif);
}
.privacy-icon { flex: none; width: 13px; height: 13px; align-self: flex-start; margin-top: 2px; }
.privacy-icon + span { letter-spacing: -.035em; }
.privacy-line a { color: inherit; text-decoration: underline; text-underline-offset: .16em; white-space: nowrap; }
.privacy-line a:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }

.spin {
  animation: spin 900ms linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

@media (max-width: 640px) {
  .drop-row {
    grid-template-columns: auto minmax(0, 1fr);
  }
  .select-trigger {
    grid-column: 1 / -1;
    min-height: 42px;
  }
  .file-btn {
    min-height: 38px;
    padding-inline: 12px;
  }
  .use-sample-btn {
    min-height: 36px;
    display: inline-flex;
    align-items: center;
  }
}

@media (prefers-reduced-motion: reduce) {
  .drop-card,
  .select-trigger,
  .file-btn {
    transition: none;
  }
  .spin {
    animation: none;
  }
}
</style>
