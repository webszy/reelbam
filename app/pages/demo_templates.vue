<script setup lang="ts">
import SingleImageGenerator from '~/components/generator/single-image/SingleImageGenerator.vue'
import type { SelectedInputImage } from '~/components/generator/single-image/types'
import { getDemoFilm } from '~/utils/exhibition-films'
import { imageGeneratorInput } from '~~/shared/template-view'

definePageMeta({ key: route => route.fullPath.replace(/#.*$/, '') })

const film = getDemoFilm(useRoute().query.template)
if (!film) throw createError({ statusCode: 404, statusMessage: 'Demo not found', fatal: true })

const selected = shallowRef<SelectedInputImage | null>(null)
const generator = imageGeneratorInput({
  ...film,
  slug: film.id,
  description: `Try a photo in the ${film.title} demo. Video generation for this concept is coming soon.`,
})

useSeoMeta({
  title: `${film.title} generator demo`,
  description: generator.description,
  robots: 'noindex',
})
</script>

<template>
  <TemplateLanding :title="film.title">
    <SingleImageGenerator
      :template="generator" :selected-image="selected" :upload-state="selected ? 'selected' : null" purchases-closed
      @image-selected="selected = $event.image" @image-removed="selected = null">
      <template #artwork>
        <figure class="concept-art">
          <div class="concept-print"><HomeFilmPlaceholder :film="film" /></div>
          <figcaption>Concept artwork · {{ film.status }}</figcaption>
        </figure>
      </template>
    </SingleImageGenerator>
  </TemplateLanding>
</template>

<style scoped>
.concept-art { display: grid; gap: 8px; justify-items: center; color: var(--muted); font: 500 12px/1.4 var(--sans); }
.concept-print {
  position: relative;
  height: clamp(460px, calc(100svh - 196px), 640px);
  max-width: 100%;
  aspect-ratio: 9 / 16;
  overflow: hidden;
  border-radius: 12px;
}
@media (max-width: 1023px) { .concept-print { height: clamp(420px, 64svh, 540px); } }
@media (max-width: 859px) { .concept-print { height: clamp(270px, 44svh, 360px); } }
</style>
