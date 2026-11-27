<script setup lang="ts">
import SingleImageGenerator from '~/components/generator/single-image/SingleImageGenerator.vue'
import TemplateInformation from '~/components/generator/single-image/TemplateInformation.vue'
import type { SelectedInputImage, SingleImageGeneratorConfig, SingleImageTemplatePageData } from '~/components/generator/single-image/types'

defineProps<{ title: string, generator: SingleImageGeneratorConfig, page?: SingleImageTemplatePageData }>()
const selectedImage = shallowRef<SelectedInputImage | null>(null)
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
        :template="generator" :selected-image="selectedImage"
        @image-selected="selectedImage = $event.image" @image-removed="selectedImage = null"
      >
        <template #artwork><slot name="artwork" /></template>
      </SingleImageGenerator>
    </div>
    <TemplateInformation
      v-if="page" :page-data="page" :template-name="title"
      @scroll-to-generator="stage?.scrollIntoView({ block: 'start' })"
    />
  </article>
</template>

<style scoped>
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
