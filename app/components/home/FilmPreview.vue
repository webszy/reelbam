<script setup lang="ts">
import type { PublishedFilm } from '~/utils/exhibition-films'

const props = defineProps<{ film: PublishedFilm, play: boolean }>()
const emit = defineEmits<{ unavailable: [] }>()
const { player, framed } = useVideoPreview(() => props.film.preview, () => props.play, () => emit('unavailable'))
</script>

<template>
  <video v-if="film.preview" ref="player" class="film-preview" :class="{ revealed: play && framed === film.preview }" muted playsinline loop preload="none" aria-hidden="true" />
  <img class="film-cover" :src="film.cover" :alt="`${film.title} cover`" width="480" height="848" fetchpriority="high" draggable="false">
</template>

<style scoped>
.film-cover, .film-preview { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.film-preview { pointer-events: none; }
.film-preview.revealed + .film-cover { opacity: 0; transition: opacity 240ms ease-out; }
@media (prefers-reduced-motion: reduce) { .film-preview.revealed + .film-cover { transition: none; } }
</style>
