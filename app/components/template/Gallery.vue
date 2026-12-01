<script setup lang="ts">
import type { ShowcaseTemplate } from '~~/shared/templates'

const props = defineProps<{ templates: readonly ShowcaseTemplate[], solo?: boolean }>()
const cards = computed(() => props.templates.map(item => ({ item, ratio: mediaRatio(item) })))
const uniform = computed(() => cards.value.every(card => card.ratio === cards.value[0]?.ratio))
const activeId = ref<string | null>(null)
let hover: MediaQueryList | undefined

function mediaRatio({ posterWidth, posterHeight, generationOptions }: ShowcaseTemplate) {
  if (posterWidth && posterHeight) return posterWidth / posterHeight
  const [width, height] = generationOptions.aspectRatio.split(':').map(Number)
  return width && height ? width / height : 1
}

function stopAll() { activeId.value = null }
function stop(id: string) {
  if (activeId.value === id) stopAll()
}
function start(id: string, automatic: boolean) {
  if (!document.hidden && (!automatic || hover?.matches)) activeId.value = id
}
function visibilityChanged() {
  if (document.hidden) stopAll()
}
watch(() => props.templates, stopAll)
onMounted(() => {
  hover = window.matchMedia('(any-hover: hover) and (prefers-reduced-motion: no-preference)')
  hover.addEventListener('change', stopAll)
  document.addEventListener('visibilitychange', visibilityChanged)
})
onBeforeUnmount(() => {
  hover?.removeEventListener('change', stopAll)
  document.removeEventListener('visibilitychange', visibilityChanged)
})
</script>

<template>
  <ul class="template-gallery" :class="{ 'uniform-frames': uniform, solo }" aria-label="Templates">
    <li v-for="({ item, ratio }, index) in cards" :key="item.id">
      <TemplateCard
        :item="item" :ratio="ratio" :priority="index === 0" :active="activeId === item.id" :solo="solo"
        @preview="start(item.id, $event)" @stop="stop(item.id)"
      />
    </li>
  </ul>
</template>

<style scoped>
.template-gallery {
  --columns: 2;
  --stagger: clamp(12px, 1.4vw, 22px);
  grid-column: 1 / -1;
  column-count: var(--columns);
  column-gap: var(--gallery-gap);
  list-style: none;
}
.template-gallery > li { break-inside: avoid; padding-bottom: var(--gallery-gap); }
.template-gallery.uniform-frames {
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
  align-items: start;
  gap: var(--gallery-gap);
  padding-bottom: var(--stagger);
}
.uniform-frames > li { padding-bottom: 0; }
.template-gallery.solo { grid-template-columns: minmax(0, 1fr); padding-bottom: 0; }
@media (max-width: 739px), (min-width: 1024px) and (max-width: 1399px) {
  .uniform-frames > li:nth-child(even) { translate: 0 var(--stagger); }
}
@media (min-width: 740px) and (max-width: 1023px) {
  .uniform-frames > li:nth-child(3n + 2) { translate: 0 var(--stagger); }
}
@media (min-width: 1400px) {
  .uniform-frames > :is(li:nth-child(5n + 2), li:nth-child(5n + 4)) { translate: 0 var(--stagger); }
}
@media (min-width: 740px) { .template-gallery { --columns: 3; } }
@media (min-width: 1024px) { .template-gallery { --columns: 4; } }
@media (min-width: 1400px) { .template-gallery { --columns: 5; } }
@supports (display: grid-lanes) {
  .template-gallery:not(.uniform-frames) {
    display: grid-lanes;
    grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
    gap: var(--gallery-gap);
  }
  .template-gallery > li { padding-bottom: 0; }
}
</style>
