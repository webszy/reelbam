<script setup lang="ts">
import SingleImageGenerator from '~/components/generator/single-image/SingleImageGenerator.vue'
import TemplateInformation from '~/components/generator/single-image/TemplateInformation.vue'
import {
  MOCK_COMPLETED_RESULT,
  MOCK_FAILURE_NON_RETRYABLE,
  MOCK_FAILURE_RETRYABLE,
  MOCK_NEON_RAIN_WALK_PAGE_DATA,
  MOCK_NEON_RAIN_WALK_TEMPLATE,
  MOCK_PROGRESS_BY_STATE,
  MOCK_SAMPLE_SELECTED_IMAGE,
  MOCK_USER_SCENARIOS,
} from '~/components/generator/single-image/mock'
import type {
  GeneratorActionIntent,
  GeneratorLifecycleState,
  ImageUploadState,
  SelectedInputImage,
} from '~/components/generator/single-image/types'

definePageMeta({
  layout: false,
})

/**
 * Preview route environment check:
 * - Blocks live production custom domains with HTTP 404.
 * - Never exposes developer Preview Controls in live production.
 * - Always emits `noindex, nofollow, noarchive`.
 */
const requestUrl = useRequestURL()
const event = useRequestEvent()
const robotsHeader = useResponseHeader('X-Robots-Tag')
robotsHeader.value = 'noindex, nofollow, noarchive'

const isPreviewAllowedHost = computed(() => {
  const host = requestUrl.hostname.toLowerCase()
  return import.meta.dev
    || host === 'localhost'
    || host === '127.0.0.1'
    || host === '[::1]'
    || host.endsWith('.workers.dev')
})

if (import.meta.server && event) {
  const cfEnv = (event.context as { cloudflare?: { env?: { APP_ENVIRONMENT?: string } } })?.cloudflare?.env
  if (cfEnv?.APP_ENVIRONMENT === 'production' && !isPreviewAllowedHost.value) {
    throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
  }
}

const template = MOCK_NEON_RAIN_WALK_TEMPLATE
const pageData = MOCK_NEON_RAIN_WALK_PAGE_DATA

useSeoMeta({
  title: 'Neon Rain Walk · Single Image Generator Preview',
  description: pageData.seo.description,
  robots: 'noindex, nofollow, noarchive',
})

useHead({
  meta: [{ name: 'theme-color', content: '#101110' }],
})

type PreviewLifecycleOption = {
  readonly id: string
  readonly label: string
  readonly state: GeneratorLifecycleState
  readonly retryableFailure?: boolean
}

const PREVIEW_STATES: readonly PreviewLifecycleOption[] = [
  { id: 'initial', label: 'Initial', state: 'initial' },
  { id: 'image_uploaded', label: 'Image Uploaded', state: 'image_uploaded' },
  { id: 'ready', label: 'Ready to Generate', state: 'ready' },
  { id: 'sign_in_required', label: 'Sign In Required', state: 'sign_in_required' },
  { id: 'insufficient_credits', label: 'Insufficient Credits', state: 'insufficient_credits' },
  { id: 'payment_pending', label: 'Payment Pending', state: 'payment_pending' },
  { id: 'queued', label: 'Queued', state: 'queued' },
  { id: 'generating', label: 'Generating', state: 'generating' },
  { id: 'completed', label: 'Completed', state: 'completed' },
  { id: 'failed_retry', label: 'Failed (Retry)', state: 'failed', retryableFailure: true },
  { id: 'failed_no_retry', label: 'Failed (No Retry)', state: 'failed', retryableFailure: false },
]

const UPLOAD_STATE_OVERRIDES: readonly { id: 'auto' | ImageUploadState, label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'empty', label: 'Empty' },
  { id: 'dragging', label: 'Dragging' },
  { id: 'validating', label: 'Validating' },
  { id: 'uploading', label: 'Uploading' },
  { id: 'ready', label: 'Image Ready' },
  { id: 'invalid_file', label: 'Invalid File' },
  { id: 'upload_failed', label: 'Upload Failed' },
]

const generatorSectionRef = ref<HTMLElement | null>(null)
const selectedScenarioId = ref<'sufficient_credits' | 'insufficient_credits' | 'signed_out'>('sufficient_credits')
const activeStateOptionId = ref('initial')
const currentState = ref<GeneratorLifecycleState>('initial')
const retryableFailure = ref(true)
const uploadOverride = ref<'auto' | ImageUploadState>('auto')
const selectedImage = ref<SelectedInputImage | null>(null)
const devControlsOpen = ref(true)
const eventLog = ref('Initial · Sample photo is NOT pre-loaded for generation')

const timers = new Set<ReturnType<typeof setTimeout>>()
function clearTimers() {
  for (const id of timers) clearTimeout(id)
  timers.clear()
}
function after(fn: () => void, ms: number) {
  const id = setTimeout(() => {
    timers.delete(id)
    fn()
  }, ms)
  timers.add(id)
}

const activeUserScenario = computed(() =>
  MOCK_USER_SCENARIOS.find(s => s.id === selectedScenarioId.value) ?? MOCK_USER_SCENARIOS[0]!,
)

const resolvedUploadOverride = computed<ImageUploadState | null>(() =>
  uploadOverride.value === 'auto' ? null : uploadOverride.value,
)

const resolvedUploadError = computed<string | null>(() => {
  if (uploadOverride.value === 'upload_failed') {
    return 'Preview simulation: network upload interrupted. Click Retry or Replace.'
  }
  return null
})

const activeProgressDetail = computed(() => MOCK_PROGRESS_BY_STATE[currentState.value] ?? null)

const activeFailureDetail = computed(() => {
  if (currentState.value !== 'failed') return null
  return retryableFailure.value ? MOCK_FAILURE_RETRYABLE : MOCK_FAILURE_NON_RETRYABLE
})

const activeResult = computed(() =>
  currentState.value === 'completed' ? MOCK_COMPLETED_RESULT : null,
)

function applyStatePreset(opt: PreviewLifecycleOption) {
  clearTimers()
  activeStateOptionId.value = opt.id
  uploadOverride.value = 'auto'

  if (opt.state === 'initial') {
    selectedImage.value = null
    currentState.value = 'initial'
    eventLog.value = 'State → Initial (empty upload)'
    return
  }

  if (!selectedImage.value) {
    selectedImage.value = MOCK_SAMPLE_SELECTED_IMAGE
  }

  if (opt.state === 'sign_in_required') {
    selectedScenarioId.value = 'signed_out'
  }
  else if (opt.state === 'insufficient_credits') {
    selectedScenarioId.value = 'insufficient_credits'
  }

  if (opt.retryableFailure !== undefined) {
    retryableFailure.value = opt.retryableFailure
  }

  currentState.value = opt.state
  eventLog.value = `State → ${opt.label}`
}

function applyUploadOverride(next: 'auto' | ImageUploadState) {
  clearTimers()
  uploadOverride.value = next
  if (next === 'empty' || next === 'dragging' || next === 'validating' || next === 'invalid_file') {
    selectedImage.value = null
    currentState.value = 'initial'
  }
  else if (next === 'uploading') {
    if (!selectedImage.value) selectedImage.value = MOCK_SAMPLE_SELECTED_IMAGE
    currentState.value = 'image_uploaded'
  }
  else if (next === 'ready' || next === 'upload_failed') {
    if (!selectedImage.value) selectedImage.value = MOCK_SAMPLE_SELECTED_IMAGE
    currentState.value = 'ready'
  }
  eventLog.value = `Upload state → ${next}`
}

function onImageSelected(payload: { image: SelectedInputImage }) {
  clearTimers()
  uploadOverride.value = 'auto'
  selectedImage.value = payload.image
  currentState.value = 'image_uploaded'
  activeStateOptionId.value = 'image_uploaded'
  eventLog.value = `image-selected · ${payload.image.name}`

  after(() => {
    currentState.value = 'ready'
    activeStateOptionId.value = 'ready'
  }, 400)
}

function onImageRemoved() {
  clearTimers()
  uploadOverride.value = 'auto'
  selectedImage.value = null
  currentState.value = 'initial'
  activeStateOptionId.value = 'initial'
  eventLog.value = 'image-removed'
}

function onUseSampleImage() {
  onImageSelected({ image: MOCK_SAMPLE_SELECTED_IMAGE })
  eventLog.value = 'use-sample-image (explicitly chosen by user)'
}

function onRetryUpload() {
  uploadOverride.value = 'uploading'
  eventLog.value = 'retry-upload'
  after(() => {
    uploadOverride.value = 'auto'
    currentState.value = 'ready'
    activeStateOptionId.value = 'ready'
  }, 500)
}

function simulateTaskPipeline(withPaymentStep: boolean) {
  clearTimers()
  uploadOverride.value = 'auto'
  if (withPaymentStep) {
    currentState.value = 'payment_pending'
    activeStateOptionId.value = 'payment_pending'
    after(() => {
      currentState.value = 'queued'
      activeStateOptionId.value = 'queued'
    }, 1100)
    after(() => {
      currentState.value = 'generating'
      activeStateOptionId.value = 'generating'
    }, 2200)
    after(() => {
      currentState.value = 'completed'
      activeStateOptionId.value = 'completed'
      eventLog.value = 'Preview simulation completed (no real order or API call)'
    }, 3900)
  }
  else {
    currentState.value = 'queued'
    activeStateOptionId.value = 'queued'
    after(() => {
      currentState.value = 'generating'
      activeStateOptionId.value = 'generating'
    }, 1000)
    after(() => {
      currentState.value = 'completed'
      activeStateOptionId.value = 'completed'
      eventLog.value = 'Preview simulation completed (no credits deducted)'
    }, 2700)
  }
}

function onGenerateWithCredits(payload: { creditsCost: number }) {
  eventLog.value = `generate-with-credits · ${payload.creditsCost} Credits`
  simulateTaskPipeline(false)
}

function onGenerateOnce(payload: { productKey: string }) {
  eventLog.value = `generate-once · ${payload.productKey}`
  simulateTaskPipeline(true)
}

function onBuyCredits(payload: { requiredCredits: number, availableCredits: number }) {
  currentState.value = 'insufficient_credits'
  activeStateOptionId.value = 'insufficient_credits'
  eventLog.value = `buy-credits · have ${payload.availableCredits}, need ${payload.requiredCredits}`
}

function onSignInRequired(payload: { intent: GeneratorActionIntent, returnTo: string }) {
  if (currentState.value !== 'sign_in_required') {
    currentState.value = 'sign_in_required'
    activeStateOptionId.value = 'sign_in_required'
    eventLog.value = `sign-in-required · intent=${payload.intent}, returnTo=${payload.returnTo}`
  }
  else {
    // Simulate returning from sign-in with selected image preserved and NO auto-charge
    selectedScenarioId.value = 'sufficient_credits'
    currentState.value = selectedImage.value ? 'ready' : 'initial'
    activeStateOptionId.value = selectedImage.value ? 'ready' : 'initial'
    eventLog.value = 'Simulated sign-in return · Image preserved, awaiting user confirmation'
  }
}

function onRetryGeneration() {
  eventLog.value = 'retry-generation'
  simulateTaskPipeline(false)
}

function onCreateAgain() {
  clearTimers()
  uploadOverride.value = 'auto'
  currentState.value = selectedImage.value ? 'ready' : 'initial'
  activeStateOptionId.value = selectedImage.value ? 'ready' : 'initial'
  eventLog.value = 'create-again'
}

function scrollToGenerator() {
  generatorSectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

onBeforeUnmount(() => {
  clearTimers()
})
</script>

<template>
  <div class="template-page-shell">
    <!-- 1. Global Header (Outer Page Responsibility) -->
    <header class="site-header site-header--dark page-header">
      <div class="page-container header-bar">
        <NuxtLink class="brand" to="/" aria-label="ReelBam home">
          <BrandLogo background="dark" :height="22" compact-on-mobile />
        </NuxtLink>

        <nav class="nav" aria-label="Main">
          <NuxtLink to="/templates">Templates</NuxtLink>
          <NuxtLink to="/pricing">Pricing</NuxtLink>
          <button
            v-if="!activeUserScenario.user.isAuthenticated"
            type="button"
            class="nav-sign-in"
            @click="selectedScenarioId = 'sufficient_credits'; eventLog = 'Signed in via header (mock)'"
          >
            Sign in
          </button>
          <span v-else class="user-balance-pill">
            <span class="user-initial">{{ activeUserScenario.user.displayName?.charAt(0) || 'M' }}</span>
            <span>{{ activeUserScenario.user.availableCredits }} Credits</span>
          </span>
        </nav>
      </div>
    </header>

    <main class="page-main">
      <div class="page-container">
        <!-- 2. Breadcrumb (Outer Page Responsibility) -->
        <nav class="page-breadcrumb" aria-label="Breadcrumb">
          <ol>
            <li><NuxtLink to="/">Home</NuxtLink></li>
            <li><NuxtLink to="/templates">Templates</NuxtLink></li>
            <li aria-current="page">{{ template.name }} {{ template.nameAccent }}</li>
          </ol>
        </nav>

        <!-- 3. Core Reusable Single Image Generator -->
        <div ref="generatorSectionRef" class="generator-stage-wrap">
          <SingleImageGenerator
            :template="template"
            :user="activeUserScenario.user"
            :state="currentState"
            :selected-image="selectedImage"
            :upload-state="resolvedUploadOverride"
            :upload-error="resolvedUploadError"
            :progress-detail="activeProgressDetail"
            :failure-detail="activeFailureDetail"
            :result="activeResult"
            allow-sample-select
            creations-href="/templates"
            @image-selected="onImageSelected"
            @image-removed="onImageRemoved"
            @use-sample-image="onUseSampleImage"
            @retry-upload="onRetryUpload"
            @generate-with-credits="onGenerateWithCredits"
            @generate-once="onGenerateOnce"
            @buy-credits="onBuyCredits"
            @sign-in-required="onSignInRequired"
            @retry-generation="onRetryGeneration"
            @download-result="eventLog = `download-result · ${$event.result.downloadFilename}`"
            @create-again="onCreateAgain"
            @view-creations="eventLog = `view-creations · ${$event.href}`"
          />
        </div>

        <!-- 4–8. Below-the-Fold SEO & Conversion Sections (Outer Page Responsibility) -->
        <TemplateInformation
          :page-data="pageData"
          :template-name="`${template.name} ${template.nameAccent || ''}`.trim()"
          @scroll-to-generator="scrollToGenerator"
        />
      </div>
    </main>

    <!-- 9. Global Footer (Outer Page Responsibility) -->
    <footer class="site-footer site-footer--dark">
      <div class="page-container footer-bar">
        <span class="footer-brand">
          © {{ new Date().getFullYear() }}
          <BrandLogo background="dark" :height="16" />
        </span>
        <nav class="nav" aria-label="Legal">
          <NuxtLink to="/terms">Terms</NuxtLink>
          <NuxtLink to="/privacy">Privacy</NuxtLink>
          <NuxtLink to="/refund-policy">Refunds</NuxtLink>
        </nav>
      </div>
    </footer>

    <!-- Decoupled Preview Controls (Development/Preview Only — ZERO Template Switcher) -->
    <aside
      v-if="isPreviewAllowedHost"
      class="preview-controls"
      :class="{ 'is-collapsed': !devControlsOpen }"
      aria-label="Preview state controls"
    >
      <button type="button" class="controls-toggle" @click="devControlsOpen = !devControlsOpen">
        <span class="toggle-dot" aria-hidden="true" />
        <span>{{ devControlsOpen ? 'Hide Preview Controls' : 'Preview Controls' }}</span>
      </button>

      <div v-if="devControlsOpen" class="controls-body">
        <div class="control-group">
          <span class="group-label">User State</span>
          <div class="chip-list">
            <button
              v-for="sc in MOCK_USER_SCENARIOS"
              :key="sc.id"
              type="button"
              class="ctrl-chip"
              :class="{ 'is-active': selectedScenarioId === sc.id }"
              @click="selectedScenarioId = sc.id"
            >
              {{ sc.label }}
            </button>
          </div>
        </div>

        <div class="control-group">
          <span class="group-label">Generator State</span>
          <div class="chip-list">
            <button
              v-for="opt in PREVIEW_STATES"
              :key="opt.id"
              type="button"
              class="ctrl-chip"
              :class="{ 'is-active': activeStateOptionId === opt.id }"
              @click="applyStatePreset(opt)"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <div class="control-group">
          <span class="group-label">Upload State</span>
          <div class="chip-list">
            <button
              v-for="up in UPLOAD_STATE_OVERRIDES"
              :key="up.id"
              type="button"
              class="ctrl-chip"
              :class="{ 'is-active': uploadOverride === up.id }"
              @click="applyUploadOverride(up.id)"
            >
              {{ up.label }}
            </button>
          </div>
        </div>

        <p class="event-readout" role="status">
          <span>Event:</span> {{ eventLog }}
        </p>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.template-page-shell {
  min-height: 100svh;
  display: flex;
  flex-direction: column;
  background: var(--screen, #101110);
  color: var(--paper, #f5f3ed);
  color-scheme: dark;
}

.page-main {
  flex: 1;
}

.page-container {
  width: min(1160px, calc(100% - clamp(32px, 6vw, 88px)));
  margin-inline: auto;
}

.page-header {
  position: sticky;
  top: 0;
  z-index: 30;
  background: rgb(16 17 16 / 90%);
  backdrop-filter: blur(12px);
}

.header-bar,
.footer-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding-block: 14px;
  flex-wrap: wrap;
}

.footer-bar {
  padding-block: 20px;
}

.user-balance-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 40px;
  padding: 4px 12px 4px 7px;
  border-radius: 999px;
  border: 1px solid rgb(245 243 237 / 15%);
  background: var(--surface, #191a18);
  color: var(--paper, #f5f3ed);
  font: 600 12px/1 var(--sans, 'Exhibit Sans', sans-serif);
  font-variant-numeric: tabular-nums;
}

.user-initial {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--brand-accent, #f86a24);
  color: #101110;
  font-size: 11px;
  font-weight: 700;
}

.page-breadcrumb {
  padding-top: clamp(12px, 1.6vh, 18px);
}

.page-breadcrumb ol {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--muted, #a4a59b);
  font: 500 12px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
}

.page-breadcrumb li + li::before {
  content: '/';
  margin-right: 6px;
  color: rgb(164 165 155 / 50%);
}

.page-breadcrumb a {
  color: var(--subtle, #c5c3bb);
  text-decoration: none;
}
.page-breadcrumb a:hover {
  color: var(--paper, #f5f3ed);
}

.page-breadcrumb [aria-current='page'] {
  color: var(--paper, #f5f3ed);
}

.generator-stage-wrap {
  padding-block: clamp(14px, 2vh, 22px) clamp(36px, 4.8vw, 60px);
  scroll-margin-top: 72px;
}

/* Decoupled Preview Controls */
.preview-controls {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 50;
  width: min(470px, calc(100vw - 32px));
  display: grid;
  justify-items: end;
  gap: 8px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.preview-controls.is-collapsed {
  width: auto;
}

.controls-toggle {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 34px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgb(248 106 36 / 45%);
  background: rgb(16 17 16 / 92%);
  color: var(--paper, #f5f3ed);
  font-size: 11.5px;
  font-weight: 600;
  box-shadow: 0 8px 24px rgb(0 0 0 / 55%);
  backdrop-filter: blur(10px);
}

.toggle-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--brand-accent, #f86a24);
}

.controls-body {
  width: 100%;
  display: grid;
  gap: 9px;
  padding: 12px;
  border-radius: 12px;
  border: 1px solid rgb(245 243 237 / 15%);
  background: rgb(14 15 14 / 95%);
  box-shadow: 0 18px 46px rgb(0 0 0 / 75%);
  backdrop-filter: blur(14px);
}

.control-group {
  display: grid;
  gap: 4px;
}

.group-label {
  color: var(--muted, #a4a59b);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.12em;
}

.chip-list {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.ctrl-chip {
  padding: 4px 7.5px;
  border-radius: 5px;
  border: 1px solid rgb(245 243 237 / 14%);
  background: #191a18;
  color: var(--subtle, #c5c3bb);
  font-size: 10.5px;
  line-height: 1.2;
}
.ctrl-chip:hover {
  border-color: rgb(245 243 237 / 32%);
  color: var(--paper, #f5f3ed);
}
.ctrl-chip.is-active {
  border-color: var(--brand-accent, #f86a24);
  background: rgb(248 106 36 / 18%);
  color: #ffd0b8;
}

.event-readout {
  margin: 0;
  padding-top: 7px;
  border-top: 1px solid rgb(245 243 237 / 10%);
  color: var(--subtle, #c5c3bb);
  font-size: 10.5px;
  line-height: 1.4;
  word-break: break-word;
}
.event-readout span {
  color: #ff9c73;
}
</style>
