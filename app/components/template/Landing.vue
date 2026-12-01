<script setup lang="ts">
import SingleImageGenerator from '~/components/generator/single-image/SingleImageGenerator.vue'
import TemplateInformation from '~/components/generator/single-image/TemplateInformation.vue'
import type { GeneratorLifecycleState, SingleImageGeneratorConfig, SingleImageTemplatePageData } from '~/components/generator/single-image/types'

import { mapPublicStatusToLifecycle } from '~/components/generator/single-image/types'
import { returnMessage } from '~~/shared/creation'
import { trackCreation } from '~/utils/creation-analytics'

const props = defineProps<{ title: string, generator: SingleImageGeneratorConfig, page?: SingleImageTemplatePageData }>()
const { selected, selectImage, assetId, upload, uploadState, uploadError, notice, login, task, taskError, creationId,
  pending, inputLocked, access, user, credits, busy, error, start, check, quote, recover, canDiscardPending, discardPending, reset } = useTemplateVideo(props.generator.slug)
const state = computed<GeneratorLifecycleState | undefined>(() => {
  if (task.value) return mapPublicStatusToLifecycle(task.value.status)
  if (creationId.value) return 'recovering'
  return busy.value ? 'preparing' : undefined
})
const result = computed(() => task.value?.videoUrl ? {
  videoUrl: task.value.videoUrl, generationId: task.value.id, durationSeconds: task.value.durationSeconds,
  resolution: task.value.width && task.value.height ? `${task.value.width} × ${task.value.height}` : undefined,
} : null)
const sourceImage = computed(() => !creationId.value || (assetId.value && task.value?.inputAssetId === assetId.value) ? selected.value : null)
const restored = computed(() => task.value && returnMessage(task.value))
const accessMessage = computed(() => {
  if (access.value?.reason === 'insufficient_credits') return `Insufficient test Credits. Available for testing: ${access.value.testCredits}.`
  if (access.value?.reason === 'test_limit') return 'The test generation limit has been reached. Check again later.'
  if (access.value?.reason === 'model_unavailable') return 'The video model is currently unavailable.'
  return null
})
onMounted(() => trackCreation('template_viewed', props.generator.slug))
const stage = useTemplateRef('stage')
</script>

<template>
  <article class="generator-page">
    <nav class="generator-crumbs" aria-label="Breadcrumb">
      <ol>
        <li><NuxtLink to="/">Home</NuxtLink></li>
        <li><NuxtLink to="/templates">Templates</NuxtLink></li>
        <li aria-current="page">{{ title }}</li>
      </ol>
    </nav>
    <div id="create" ref="stage" class="generator-stage">
      <SingleImageGenerator
        :template="generator" :selected-image="sourceImage" :state="state" :result="result"
        :creations-href="task ? `/my-creations?creation=${encodeURIComponent(task.id)}` : '/my-creations'"
        :user="{ isAuthenticated: !!user, availableCredits: credits }" purchases-closed
        :input-locked="inputLocked" :selection-scope="user" :upload-state="uploadState" :upload-error="uploadError"
        :failure-detail="task?.status === 'failed' ? { message: [task.message, restored].filter(Boolean).join(' '), canRetry: false } : null"
        :progress-detail="{ description: task?.message || (creationId && !user ? 'Sign in to view your creation.' : state === 'preparing' ? 'Checking your request.' : 'You can leave this page and return to this task in My Creations.') }"
        @image-selected="selectImage($event.image)" @image-removed="selectImage(null)" @retry-upload="upload" @create-again="reset"
        @download-result="trackCreation('video_download_clicked', generator.slug, task?.id)"
      >
        <template #artwork><slot name="artwork" /></template>
        <template #upload-action>
          <button v-if="selected && !user" type="button" class="test-action" @click="login">Sign in to continue</button>
          <button v-else-if="access?.uploadAllowed && uploadState === 'selected'" type="button" class="test-action" :disabled="inputLocked" @click="upload">Upload image</button>
          <p v-if="notice" role="status">{{ notice }}</p>
        </template>
        <template #test-action>
          <template v-if="access?.tester">
            <button type="button" class="test-action" :disabled="busy || !access.enabled || (!assetId && !pending)" @click="start">
              {{ pending ? 'Confirm same test request' : 'Test generation' }} · {{ access.creditCost }} Credits
            </button>
            <p v-if="accessMessage" role="status">{{ accessMessage }} <button type="button" class="inline-action" @click="quote">Check availability</button></p>
          </template>
          <button v-if="pending" type="button" class="test-action" :disabled="busy" @click="recover">Recover existing request</button>
          <button v-if="canDiscardPending" type="button" class="inline-action" :disabled="busy" @click="discardPending">Choose another photo</button>
        </template>
      </SingleImageGenerator>
      <p v-if="error || taskError" role="alert">{{ error || taskError }}</p>
      <nav v-if="creationId || (user && !access && error)" class="task-links" aria-label="Creation actions">
        <button v-if="!user" type="button" @click="login">Sign in to view this creation</button>
        <button v-else-if="creationId && (taskError || state === 'recovering' || state === 'needs_review' || state === 'saving')" type="button" @click="check">Check existing task</button>
        <button v-if="user && !access && error" type="button" @click="quote">Check availability</button>
        <NuxtLink v-if="creationId && state !== 'completed'" to="/my-creations">View in My Creations</NuxtLink>
        <button v-if="creationId && taskError" type="button" @click="reset">Back to upload</button>
      </nav>
    </div>
    <TemplateInformation
      v-if="page" :page-data="page" :template-name="title"
      @scroll-to-generator="stage?.scrollIntoView({ block: 'start' })"
    />
  </article>
</template>

<style scoped>
.task-links { display: flex; gap: 18px; justify-content: flex-end; margin-top: 12px; }
.task-links button, .task-links a, .inline-action { color: var(--brand-accent); text-decoration: underline; }
.test-action { justify-self: start; color: var(--paper); border: 1px solid var(--line); border-radius: 8px; padding: 9px 14px; }
.test-action:disabled { opacity: .55; }
.generator-crumbs ol {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-block-start: clamp(12px, 1.6vh, 18px);
  color: var(--subtle);
  font: 500 12px/1.3 var(--sans);
}
.generator-crumbs li + li::before { content: '/'; margin-right: 6px; color: var(--muted); }
.generator-crumbs a:hover, .generator-crumbs [aria-current] { color: var(--paper); }
.generator-stage {
  padding-block: clamp(14px, 2vh, 22px) clamp(36px, 4.8vw, 60px);
  scroll-margin-top: 72px;
}
</style>
