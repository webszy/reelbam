<script setup lang="ts">
import {
  formatCompactSeconds,
  type GeneratedVideoResult,
  type SelectedInputImage,
  type SingleImageTemplateConfig,
} from './types'

const props = withDefaults(defineProps<{
  result: GeneratedVideoResult
  template: SingleImageTemplateConfig
  selectedImage?: SelectedInputImage | null
  creationsHref?: string
}>(), {
  selectedImage: null,
  creationsHref: '/templates',
})

const emit = defineEmits<{
  'download': [result: GeneratedVideoResult]
  'create-again': []
  'view-creations': [href: string]
}>()

const outputSpecText = computed(() =>
  [props.result.durationSeconds ? formatCompactSeconds(props.result.durationSeconds) : null, props.result.resolution || props.result.aspectRatio].filter(Boolean).join(' · '),
)
</script>

<template>
  <section class="result-panel" aria-label="Completed video actions">
    <div class="complete-card">
      <div class="complete-head">
        <span class="complete-badge">
          <UIcon name="i-lucide-check" class="check-icon" aria-hidden="true" />
          <span>Your reel is ready.</span>
        </span>
        <span v-if="outputSpecText" class="complete-spec">{{ outputSpecText }}</span>
      </div>

      <p class="complete-note">
        Play your video, download the MP4, or start a new creation.
      </p>

      <div v-if="selectedImage" class="source-summary">
        <img :src="selectedImage.previewUrl" alt="">
        <div>
          <span class="source-kicker">Source image</span>
          <span class="source-name">{{ selectedImage.name }}</span>
        </div>
      </div>

      <!-- Primary Download Action -->
      <a
        class="download-btn"
        :href="result.videoUrl.startsWith('/api/video/assets/') ? `${result.videoUrl}?download=1` : result.videoUrl"
        :download="result.downloadFilename || `reelbam-${template.slug}.mp4`"
        @click="emit('download', result)"
      >
        <UIcon name="i-lucide-download" class="dl-icon" aria-hidden="true" />
        <span>Download video</span>
      </a>

      <!-- Secondary Actions: Create again + View in My Creations -->
      <div class="next-actions">
        <button type="button" class="create-again-btn" @click="emit('create-again')">
          Create again
        </button>

        <NuxtLink
          :to="creationsHref"
          class="creations-btn"
          @click="emit('view-creations', creationsHref)"
        >
          <span>View in My Creations</span>
          <UIcon name="i-lucide-arrow-up-right" class="ext-icon" aria-hidden="true" />
        </NuxtLink>
      </div>
    </div>
  </section>
</template>

<style scoped>
.result-panel {
  display: grid;
  min-width: 0;
}

.complete-card {
  display: grid;
  gap: 13px;
  padding: 16px;
  border-radius: 12px;
  border: 1px solid rgb(248 106 36 / 45%);
  background: var(--surface, #191a18);
}

.complete-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.complete-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #ffb894;
  font: 600 11.5px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.check-icon {
  width: 14px;
  height: 14px;
  color: var(--brand-accent, #f86a24);
}

.complete-spec {
  color: var(--muted, #a4a59b);
  font: 500 11.5px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  font-variant-numeric: tabular-nums;
}

.complete-note {
  margin: 0;
  color: var(--subtle, #c5c3bb);
  font: 450 13px/1.5 var(--sans, 'Exhibit Sans', sans-serif);
}

.source-summary {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  padding: 7px 10px 7px 7px;
  border-radius: 8px;
  border: 1px solid rgb(245 243 237 / 10%);
  background: #141513;
}

.source-summary img {
  width: 38px;
  height: 46px;
  border-radius: 5px;
  object-fit: cover;
  display: block;
}

.source-summary div {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.source-kicker {
  color: var(--muted, #a4a59b);
  font: 500 10.5px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
}

.source-name {
  color: var(--paper, #f5f3ed);
  font: 600 12.5px/1.25 var(--sans, 'Exhibit Sans', sans-serif);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.download-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 50px;
  padding: 0 18px;
  border-radius: 10px;
  border: 1px solid var(--brand-accent, #f86a24);
  background: var(--brand-accent, #f86a24);
  color: #101110;
  font: 650 14.5px/1 var(--sans, 'Exhibit Sans', sans-serif);
  text-decoration: none;
  transition: background-color 150ms ease, border-color 150ms ease;
}

.download-btn:hover {
  background: #ff7a36;
  border-color: #ff7a36;
}

.dl-icon {
  width: 16px;
  height: 16px;
}

.next-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.create-again-btn,
.creations-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 42px;
  padding: 0 12px;
  border-radius: 9px;
  border: 1px solid var(--line, #393a35);
  background: var(--surface-raised, #232421);
  color: var(--paper, #f5f3ed);
  font: 600 12.5px/1 var(--sans, 'Exhibit Sans', sans-serif);
  text-decoration: none;
  white-space: nowrap;
  transition: border-color 150ms ease, background-color 150ms ease;
}

.create-again-btn:hover,
.creations-btn:hover {
  border-color: #54564e;
  background: #282926;
}

.ext-icon {
  width: 14px;
  height: 14px;
  color: var(--subtle, #c5c3bb);
}

@media (max-width: 520px) {
  .next-actions {
    grid-template-columns: 1fr;
  }
}

@media (prefers-reduced-motion: reduce) {
  .download-btn,
  .create-again-btn,
  .creations-btn {
    transition: none;
  }
}
</style>
