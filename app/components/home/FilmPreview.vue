<script setup lang="ts">
import type { ExhibitionFilm } from '~/utils/exhibition-films'

const props = defineProps<{ film: ExhibitionFilm, play: boolean }>()
const emit = defineEmits<{ unavailable: [] }>()
const player = ref<HTMLVideoElement | null>(null)
const framed = ref('')

watch([player, () => props.film.preview, () => props.play], ([video, src, play], _, onCleanup) => {
  if (!video || !play) return
  const element = video
  let current = true
  let frameId: number | undefined
  let rafId: number | undefined
  function reveal() {
    if (current) framed.value = src
  }
  function onPlaying() {
    if (typeof element.requestVideoFrameCallback === 'function') frameId = element.requestVideoFrameCallback(reveal)
    else rafId = requestAnimationFrame(reveal)
  }
  function onError() {
    if (current) emit('unavailable')
  }
  onCleanup(() => {
    current = false
    framed.value = ''
    element.removeEventListener('playing', onPlaying)
    element.removeEventListener('error', onError)
    if (frameId !== undefined) element.cancelVideoFrameCallback(frameId)
    if (rafId !== undefined) cancelAnimationFrame(rafId)
    element.pause()
    element.removeAttribute('src')
    element.load()
  })
  element.addEventListener('playing', onPlaying, { once: true })
  element.addEventListener('error', onError, { once: true })
  element.muted = true
  element.src = src
  void element.play().catch(onError)
}, { flush: 'post' })
</script>

<template>
  <video ref="player" class="film-preview" :class="{ revealed: play && framed === film.preview }" muted playsinline loop preload="none" aria-hidden="true" />
  <img class="film-cover" :src="film.cover" :alt="`Preview frame from ${film.title}`" width="480" height="848" fetchpriority="high" draggable="false">
</template>

<style scoped>
.film-cover, .film-preview { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.film-preview { pointer-events: none; }
.film-preview.revealed + .film-cover { opacity: 0; transition: opacity 240ms ease-out; }
@media (prefers-reduced-motion: reduce) { .film-preview.revealed + .film-cover { transition: none; } }
</style>
