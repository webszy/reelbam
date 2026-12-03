<script setup lang="ts">
import type { PublicTemplate } from '~~/shared/templates'

const props = defineProps<{ item: PublicTemplate, ratio: number, active: boolean, priority: boolean, solo?: boolean }>()
const emit = defineEmits<{ preview: [automatic: boolean], stop: [] }>()
const failed = ref(false)
const { player, framed } = useVideoPreview(() => props.item.previewVideoUrl, () => props.active, () => {
  failed.value = true
  emit('stop')
})
const runtime = computed(() => {
  if (!props.item.previewDurationSeconds) return ''
  const seconds = Math.round(props.item.previewDurationSeconds)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
})
const previewLabel = computed(() => `${props.active ? 'Pause' : 'Play'} ${props.item.title} preview`)

function preview(automatic: boolean) {
  if (!props.item.previewVideoUrl) return
  failed.value = false
  emit('preview', automatic)
}
function leaveFocus(event: FocusEvent) {
  if (!(event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement).contains(event.relatedTarget))) emit('stop')
}
watch(player, (element, _, onCleanup) => {
  if (!element || !('IntersectionObserver' in window)) return
  const observer = new IntersectionObserver(([entry]) => {
    if (player.value === element && entry && !entry.isIntersecting) emit('stop')
  })
  observer.observe(element)
  onCleanup(() => observer.disconnect())
})
</script>

<template>
  <article
    class="template-card" :class="{ solo }"
    @pointerenter="$event.pointerType === 'mouse' && preview(true)"
    @pointerleave="$event.pointerType === 'mouse' && emit('stop')" @focusout="leaveFocus"
    @keydown.esc="emit('stop')"
  >
    <NuxtLink class="card-link" :to="`/templates/${item.slug}`" prefetch-on="interaction" :aria-label="`Use template: ${item.title}`">
      <div class="card-frame" :style="{ aspectRatio: ratio }">
        <img
          :src="item.posterUrl" :srcset="item.posterSrcset"
          :sizes="solo ? '(max-width: 740px) 42vw, 340px' : '(min-width: 1550px) 270px, (min-width: 1400px) 18vw, (min-width: 1024px) 23vw, (min-width: 740px) 30vw, 46vw'"
          :width="item.posterWidth" :height="item.posterHeight" alt=""
          :loading="priority ? 'eager' : 'lazy'" :fetchpriority="priority ? 'high' : 'auto'" decoding="async"
        >
        <video
          v-if="active" ref="player" :class="{ revealed: framed === item.previewVideoUrl }"
          muted loop playsinline preload="none" aria-hidden="true"
        />
      </div>
      <div class="card-caption">
        <p class="card-category">{{ item.category }}</p>
        <h2>{{ item.shortName ?? item.title }}</h2>
        <p v-if="solo" class="card-description">{{ item.description }}</p>
      </div>
      <span class="card-cta" aria-hidden="true">Use template <TemplateMark name="arrow" /></span>
    </NuxtLink>
    <button
      v-if="item.previewVideoUrl" type="button" class="preview-toggle" :aria-label="previewLabel" :title="previewLabel"
      @click="active ? emit('stop') : preview(false)"
    >
      <span class="preview-chip" aria-hidden="true">
        <span :class="active ? 'pause-icon' : 'play-icon'" />
        <span v-if="runtime">{{ runtime }}</span>
      </span>
    </button>
    <span v-if="failed" role="status" class="preview-error">Preview unavailable</span>
  </article>
</template>

<style scoped>
.template-card { position: relative; min-width: 0; }
.card-link { display: grid; grid-template-areas: 'media' 'caption'; color: var(--paper); text-decoration: none; border-radius: 4px; }
.card-frame {
  grid-area: media;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  border-radius: 5px;
  background: var(--surface);
}
.card-frame img, .card-frame video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.card-frame video { opacity: 0; pointer-events: none; }
.card-frame video.revealed { opacity: 1; transition: opacity 180ms ease-out; }
.card-caption { grid-area: caption; padding-block: 11px 4px; }
.card-category { color: var(--muted); font: 550 10px/1.45 var(--sans); letter-spacing: .13em; text-transform: uppercase; }
.card-caption h2 { margin: 3px 0 0; font: 400 clamp(19px, 1.7vw, 27px)/1.22 var(--serif); letter-spacing: -.035em; overflow-wrap: anywhere; }
.card-cta, .preview-chip, .preview-error { display: inline-flex; align-items: center; gap: 7px; border-radius: 3px; }
.card-cta {
  grid-area: media;
  place-self: end;
  z-index: 1;
  margin: 10px;
  padding: 8px 10px;
  background: var(--paper);
  color: var(--on-primary);
  font: 550 12px/1.2 var(--sans);
  opacity: 0;
  transition: opacity 140ms ease-out;
}
.card-cta svg { width: 13px; height: 13px; transform: rotate(-45deg); }
.card-link:focus-visible .card-cta { opacity: 1; }
.template-card.solo { width: min(100%, 52rem); margin: clamp(4px, 1vw, 16px) auto 0; }
.solo .card-link {
  grid-template-areas: 'media caption' 'media action';
  grid-template-columns: min(44%, 34svh, 340px) minmax(0, 1fr);
  gap: clamp(14px, 2vw, 26px) clamp(16px, 5vw, 72px);
}
.solo .card-frame { align-self: center; }
.solo .card-caption { align-self: end; padding: 0; }
.solo .card-caption h2 { margin-top: 7px; font-size: clamp(26px, 4.2vw, 62px); line-height: 1.06; }
.card-description { max-width: 32ch; margin-top: 12px; color: var(--subtle); font-size: clamp(13px, 1.2vw, 17px); line-height: 1.5; }
.solo .card-cta { grid-area: action; place-self: start; min-height: 40px; margin: 0; padding-inline: 13px; opacity: 1; }
.preview-toggle {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  align-items: flex-start;
  min-width: 44px;
  min-height: 44px;
  padding: 9px;
  border-radius: 5px;
}
.preview-toggle:focus-visible { outline-offset: -3px; }
.preview-chip, .preview-error { min-height: 23px; padding: 3px 7px; background: var(--overlay); color: var(--paper); font: 550 11px/1 var(--sans); font-variant-numeric: tabular-nums; }
.play-icon { width: 0; height: 0; border-block: 4px solid transparent; border-left: 6px solid currentColor; }
.pause-icon { width: 6px; height: 8px; border-inline: 2px solid currentColor; }
.preview-error { position: absolute; top: 43px; left: 9px; }
@media (hover: hover) { .template-card:hover .card-cta { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .card-cta, .card-frame video.revealed { transition: none; }
}
</style>
