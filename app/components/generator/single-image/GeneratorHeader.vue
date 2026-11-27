<script setup lang="ts">
import { formatCompactSeconds, type SingleImageGeneratorConfig } from './types'

const props = defineProps<{
  template: SingleImageGeneratorConfig
}>()

const unifiedSpecs = computed(() => {
  const template = props.template
  return 'aspectRatio' in template
    ? `${template.aspectRatio} · ${formatCompactSeconds(template.durationSeconds)} · ${template.resolution}`
    : ''
})
</script>

<template>
  <header class="gen-header">
    <!-- 1. Template Category -->
    <p class="gen-category">
      <span class="gen-category-bar" aria-hidden="true" />
      <span>{{ template.category }}</span>
    </p>

    <!-- 2. Template Name / H1 (supports short, multi-word, and long localized titles) -->
    <h1 class="gen-title">
      <span>{{ template.name }}</span>
      <em v-if="template.nameAccent">{{ ' ' }}{{ template.nameAccent }}</em>
    </h1>

    <!-- 3. Unified Video Specifications (shown once here, not duplicated on video) -->
    <p v-if="unifiedSpecs" class="gen-specs" aria-label="Output video specifications">
      {{ unifiedSpecs }}
    </p>

    <!-- 4. Short Description -->
    <p class="gen-description">
      {{ template.description }}
    </p>
  </header>
</template>

<style scoped>
.gen-header {
  display: grid;
  gap: 8px;
  min-width: 0;
}

.gen-category {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  color: var(--subtle, #c5c3bb);
  font: 600 10.5px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.18em;
  text-transform: uppercase;
}

.gen-category-bar {
  width: 20px;
  height: 2px;
  background: var(--brand-accent, #f86a24);
  flex: none;
}

.gen-title {
  margin: 2px 0 0;
  color: var(--paper, #f5f3ed);
  font: 400 clamp(32px, 3.3vw, 48px)/1.06 var(--serif, 'Exhibit Serif', Georgia, serif);
  letter-spacing: -0.042em;
  overflow-wrap: break-word;
  word-break: normal;
  text-wrap: balance;
}

.gen-title em {
  color: #ffc5ac;
  font-family: Georgia, var(--serif, 'Exhibit Serif', serif);
  font-style: italic;
  font-weight: 400;
}

.gen-specs {
  margin: 0;
  color: var(--muted, #a4a59b);
  font: 550 12px/1.35 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.04em;
  font-variant-numeric: tabular-nums;
}

.gen-description {
  margin: 2px 0 0;
  max-width: 54ch;
  color: var(--subtle, #c5c3bb);
  font: 400 14.5px/1.55 var(--sans, 'Exhibit Sans', sans-serif);
  text-wrap: pretty;
}

@media (max-width: 640px) {
  .gen-header {
    gap: 6px;
  }
  .gen-title {
    font-size: clamp(30px, 8.2vw, 40px);
  }
  .gen-description {
    font-size: 14px;
  }
}
</style>
