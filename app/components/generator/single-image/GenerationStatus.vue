<script setup lang="ts">
import type {
  GenerationFailureDetail,
  GenerationProgressDetail,
  GeneratorLifecycleState,
  SelectedInputImage,
} from './types'

const props = defineProps<{
  state: Extract<GeneratorLifecycleState, 'payment_pending' | 'queued' | 'generating' | 'failed'>
  selectedImage?: SelectedInputImage | null
  progress?: GenerationProgressDetail | null
  failure?: GenerationFailureDetail | null
}>()

const emit = defineEmits<{
  'retry': []
  'reset-input': []
}>()

const elapsedSeconds = ref(0)
let timer: ReturnType<typeof setInterval> | undefined

const elapsedClock = computed(() => {
  const mins = String(Math.floor(elapsedSeconds.value / 60)).padStart(2, '0')
  const secs = String(elapsedSeconds.value % 60).padStart(2, '0')
  return `${mins}:${secs}`
})

const headlineText = computed(() => {
  if (props.state === 'failed') {
    return props.failure?.title || 'Video generation did not complete'
  }
  if (props.progress?.headline) return props.progress.headline
  switch (props.state) {
    case 'payment_pending': return 'Confirming payment status'
    case 'queued': return 'Your task is in the render queue'
    default: return 'Generating your video'
  }
})

const bodyText = computed(() => {
  if (props.state === 'failed') {
    return props.failure?.message || 'An unexpected processing error stopped this task before completion.'
  }
  if (props.progress?.description) return props.progress.description
  switch (props.state) {
    case 'payment_pending':
      return 'Waiting for server payment confirmation before starting video generation.'
    case 'queued':
      return 'Input image locked. Waiting for the next available video worker.'
    default:
      return 'Applying template motion and lighting to your uploaded image. Please keep this page open.'
  }
})

const stages = computed(() => [
  {
    id: 'confirm',
    label: props.state === 'payment_pending' ? 'Confirming single-generation order' : 'Input & entitlement verified',
    done: props.state !== 'payment_pending',
    active: props.state === 'payment_pending',
  },
  {
    id: 'queue',
    label: 'Queued for video worker',
    done: props.state === 'generating',
    active: props.state === 'queued',
  },
  {
    id: 'render',
    label: 'Rendering video frames',
    done: false,
    active: props.state === 'generating',
  },
])

function syncTimer() {
  if (timer) clearInterval(timer)
  elapsedSeconds.value = 0
  if (props.state !== 'failed') {
    timer = setInterval(() => {
      elapsedSeconds.value += 1
    }, 1000)
  }
}

watch(() => props.state, syncTimer)
onMounted(syncTimer)
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <section class="task-status-panel" :class="{ 'is-failed': state === 'failed' }" role="status" aria-live="polite">
    <!-- Locked Input Summary -->
    <div v-if="selectedImage" class="locked-input-row">
      <img :src="selectedImage.previewUrl" alt="">
      <div class="locked-meta">
        <span class="locked-label">Input image</span>
        <span class="locked-name">{{ selectedImage.name }}</span>
      </div>
      <span v-if="state !== 'failed'" class="elapsed-tag" aria-label="Elapsed time">{{ elapsedClock }}</span>
    </div>

    <!-- Active Task Progress (Qualitative Stages — No Fake Percentage) -->
    <div v-if="state !== 'failed'" class="status-card">
      <div class="status-head">
        <UIcon name="i-lucide-loader-circle" class="spin status-spinner" aria-hidden="true" />
        <div>
          <h2 class="status-title">{{ headlineText }}</h2>
          <p class="status-desc">{{ bodyText }}</p>
        </div>
      </div>

      <ol class="stage-list" aria-label="Task progress stages">
        <li
          v-for="(item, index) in stages"
          :key="item.id"
          class="stage-row"
          :class="{ 'is-done': item.done, 'is-active': item.active }"
        >
          <span class="stage-index" aria-hidden="true">
            <UIcon v-if="item.done" name="i-lucide-check" />
            <span v-else>{{ index + 1 }}</span>
          </span>
          <span>{{ item.label }}</span>
        </li>
      </ol>

      <p class="submission-lock-note">
        Submission is locked while this task is in progress.
      </p>
    </div>

    <!-- Failed Task Diagnostic (Entitlement-driven Retry, zero unverified refund promises) -->
    <div v-else class="status-card is-error">
      <div class="status-head">
        <UIcon name="i-lucide-circle-alert" class="error-icon" aria-hidden="true" />
        <div>
          <h2 class="status-title">{{ headlineText }}</h2>
          <p class="status-desc">{{ bodyText }}</p>
          <p v-if="failure?.errorCode" class="error-code">Reference: {{ failure.errorCode }}</p>
        </div>
      </div>

      <div class="failure-actions">
        <button
          v-if="failure?.canRetry"
          type="button"
          class="status-btn status-btn--primary"
          @click="emit('retry')"
        >
          Retry generation
        </button>

        <button
          type="button"
          class="status-btn status-btn--secondary"
          @click="emit('reset-input')"
        >
          {{ failure?.canRetry ? 'Change image' : 'Back to upload' }}
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.task-status-panel {
  display: grid;
  gap: 12px;
  min-width: 0;
}

.locked-input-row {
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr) auto;
  align-items: center;
  gap: 11px;
  padding: 8px 12px 8px 8px;
  border-radius: 10px;
  border: 1px solid var(--line, #393a35);
  background: var(--surface, #191a18);
}

.locked-input-row img {
  width: 42px;
  height: 52px;
  border-radius: 6px;
  object-fit: cover;
  display: block;
}

.locked-meta {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.locked-label {
  color: var(--muted, #a4a59b);
  font: 500 10.5px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.locked-name {
  color: var(--paper, #f5f3ed);
  font: 600 13px/1.25 var(--sans, 'Exhibit Sans', sans-serif);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.elapsed-tag {
  padding: 4px 9px;
  border-radius: 999px;
  border: 1px solid rgb(245 243 237 / 14%);
  color: var(--subtle, #c5c3bb);
  font: 600 11.5px/1 var(--sans, 'Exhibit Sans', sans-serif);
  font-variant-numeric: tabular-nums;
}

.status-card {
  display: grid;
  gap: 14px;
  padding: 16px;
  border-radius: 12px;
  border: 1px solid rgb(248 106 36 / 38%);
  background: var(--surface, #191a18);
}

.status-card.is-error {
  border-color: rgb(251 113 133 / 45%);
}

.status-head {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 11px;
}

.status-spinner {
  width: 19px;
  height: 19px;
  margin-top: 2px;
  color: var(--brand-accent, #f86a24);
}

.error-icon {
  width: 19px;
  height: 19px;
  margin-top: 2px;
  color: #fb7185;
}

.status-title {
  margin: 0;
  color: var(--paper, #f5f3ed);
  font: 650 15.5px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
}

.status-desc {
  margin: 4px 0 0;
  color: var(--subtle, #c5c3bb);
  font: 450 13px/1.5 var(--sans, 'Exhibit Sans', sans-serif);
}

.error-code {
  margin: 6px 0 0;
  color: var(--muted, #a4a59b);
  font: 500 11.5px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace;
}

.stage-list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 12px 0 0;
  list-style: none;
  border-top: 1px solid rgb(245 243 237 / 8%);
}

.stage-row {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--muted, #a4a59b);
  font: 500 12.5px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
}

.stage-row.is-active {
  color: var(--paper, #f5f3ed);
  font-weight: 600;
}

.stage-row.is-done {
  color: #ffb894;
}

.stage-index {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1px solid rgb(245 243 237 / 18%);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.stage-row.is-active .stage-index {
  border-color: var(--brand-accent, #f86a24);
  color: #ffc5ac;
}

.stage-row.is-done .stage-index {
  border-color: var(--brand-accent, #f86a24);
  background: var(--brand-accent, #f86a24);
  color: #101110;
}
.stage-index > span {
  width: 12px;
  height: 12px;
}

.submission-lock-note {
  margin: 0;
  color: var(--muted, #a4a59b);
  font: 450 11.5px/1.35 var(--sans, 'Exhibit Sans', sans-serif);
}

.failure-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.status-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 18px;
  border-radius: 9px;
  font: 650 13.5px/1 var(--sans, 'Exhibit Sans', sans-serif);
}

.status-btn--primary {
  border: 1px solid var(--brand-accent, #f86a24);
  background: var(--brand-accent, #f86a24);
  color: #101110;
}
.status-btn--primary:hover {
  background: #ff7a36;
}

.status-btn--secondary {
  border: 1px solid var(--line, #393a35);
  background: var(--surface-raised, #232421);
  color: var(--paper, #f5f3ed);
}
.status-btn--secondary:hover {
  border-color: #54564e;
}

.spin {
  animation: spin 900ms linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
}
</style>
