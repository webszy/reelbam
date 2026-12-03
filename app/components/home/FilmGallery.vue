<script setup lang="ts">
import type { ExhibitionFilm } from '~/utils/exhibition-films'
import { useFilmWall } from '~/composables/useFilmWall'

const props = defineProps<{ films: readonly ExhibitionFilm[] }>()
const selected = ref(0)
const film = computed(() => props.films[selected.value])
const intent = ref<'pointer' | 'manual' | null>(null)
const notice = ref('')
const previewFailed = ref(false)
const { isOpen: loginOpen } = useLoginModal()
const { stage, plane, focus, tiles, reducedMotion, paused, visible, recenter, pointerMove, pointerLeave } = useFilmWall(
  props.films,
  selected,
  (index) => { select(index, 'pointer') },
  () => { if (intent.value === 'pointer') intent.value = null },
)
const play = computed(() => film.value?.type === 'published' && !!film.value.preview && !!intent.value && visible.value && !loginOpen.value)
const previewLabel = computed(() => play.value ? 'Pause preview' : 'Play preview')
const motionLabel = computed(() => paused.value ? 'Resume wall motion' : 'Pause wall motion')
watch([visible, reducedMotion, paused, loginOpen], () => { intent.value = null })

function digits(number: number) { return String(number).padStart(2, '0') }
function runtime(seconds: number) {
  const whole = Math.round(seconds)
  return `${digits(Math.floor(whole / 60))}:${digits(whole % 60)}`
}
function select(index: number, source: 'pointer' | 'manual') {
  selected.value = index
  notice.value = ''
  previewFailed.value = false
  intent.value = film.value?.type === 'published' && !!film.value.preview && !reducedMotion.value && !paused.value ? source : null
}
function step(by: number) {
  if (!props.films.length) return
  const next = (selected.value + by + props.films.length) % props.films.length
  recenter(next)
  select(next, 'manual')
  const work = film.value!
  notice.value = `${work.title}${work.type === 'placeholder' ? `, ${work.status}` : ''}, ${selected.value + 1} of ${props.films.length}`
}
function togglePreview() {
  if (film.value?.type !== 'published') return
  notice.value = ''
  previewFailed.value = false
  intent.value = play.value ? null : 'manual'
}
function unavailable() {
  intent.value = null
  previewFailed.value = true
  notice.value = 'Preview unavailable.'
}

let touch: { id: number, x: number, y: number } | undefined
let swiped = false
function startSwipe(event: PointerEvent) {
  swiped = false
  touch = event.pointerType !== 'mouse' && event.isPrimary
    ? { id: event.pointerId, x: event.clientX, y: event.clientY }
    : undefined
}
function endSwipe(event: PointerEvent) {
  if (touch?.id !== event.pointerId) return
  const dx = event.clientX - touch.x
  const dy = event.clientY - touch.y
  touch = undefined
  if (Math.abs(dx) < 40 || Math.abs(dx) < 1.4 * Math.abs(dy)) return
  swiped = true
  step(dx < 0 ? 1 : -1)
}
function finishTouch(event: TouchEvent) {
  // WebKit may synthesize a link click at the starting point after pointerup.
  if (swiped && event.cancelable) event.preventDefault()
}
function guardSwipeClick(event: MouseEvent) {
  if (swiped && event.detail > 0) {
    swiped = false
    event.preventDefault()
    event.stopPropagation()
  }
}
</script>

<template>
  <main class="exhibition" aria-labelledby="gallery-title" @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)">
    <div
      v-if="film" ref="stage" class="wall-stage"
      @pointermove="pointerMove" @pointerleave="pointerLeave" @pointerdown="startSwipe" @pointerup="endSwipe"
      @pointercancel="touch = undefined" @touchend="finishTouch" @click.capture="guardSwipeClick"
    >
      <div ref="plane" class="film-wall" aria-hidden="true">
        <div v-for="tile in tiles" :key="tile.name" class="wall-tile" :class="`wall-${tile.name}`">
          <NuxtLink v-if="tile.show" class="wall-work" :to="tile.work.href" no-prefetch draggable="false" tabindex="-1">
            <img v-if="tile.work.type === 'published'" :src="tile.work.cover" alt="" decoding="async" draggable="false" width="320" height="566">
            <template v-else>
              <HomeFilmPlaceholder :film="tile.work" />
              <span class="wall-status">{{ tile.work.status }}</span>
            </template>
            <span class="wall-label">{{ tile.work.title }}</span>
          </NuxtLink>
        </div>
      </div>
      <div ref="focus" class="film-focus">
        <NuxtLink
          id="selected-film" class="featured-film" :to="film.href" no-prefetch draggable="false"
          :aria-label="film.type === 'published' ? `Create using the template for ${film.title}` : `Preview the ${film.title} concept`"
        >
          <template v-if="film.type === 'published'">
            <HomeFilmPreview :film="film" :play="play" @unavailable="unavailable" />
            <span v-if="previewFailed || film.duration" class="film-time" aria-hidden="true"><template v-if="previewFailed">Preview unavailable</template><template v-else-if="film.duration"><i />{{ runtime(film.duration) }}</template></span>
          </template>
          <template v-else>
            <HomeFilmPlaceholder :film="film" />
            <span class="film-time">{{ film.status }}</span>
          </template>
          <span class="film-caption">
            <span class="film-category">{{ film.category }}</span>
            <span class="film-title">{{ film.title }}</span>
            <span class="film-open exhibit-arrow" aria-hidden="true" />
          </span>
        </NuxtLink>
      </div>
    </div>
    <div class="exhibit-intro">
      <p class="exhibit-kicker"><span aria-hidden="true" />AI VIDEO GENERATOR</p>
      <h1 id="gallery-title">Make it <em>reel.</em></h1>
      <p class="exhibit-description">Turn your imagination into motion.</p>
      <NuxtLink v-if="!film" id="selected-film" to="/templates">Browse templates <span class="exhibit-arrow" aria-hidden="true" /></NuxtLink>
    </div>
    <div v-if="film" class="exhibit-dock" role="group" aria-label="Video exploration controls">
      <p class="explore-hint">
        <span class="hint-cross" aria-hidden="true">✣</span>
        <span v-if="films.length > 1 && !paused" class="mouse-hint">Move to explore</span>
        <span class="click-hint">{{ film.type === 'published' ? 'Click to create' : 'Preview concept' }}</span>
        <span v-if="films.length > 1" class="touch-hint">Swipe to explore</span>
      </p>
      <div class="transport">
        <button v-if="film.type === 'published' && film.preview" class="preview-control" type="button" :aria-label="previewLabel" :title="previewLabel" @click="togglePreview">
          <span :class="play ? 'pause-icon' : 'play-icon'" aria-hidden="true" /> <span class="preview-label">{{ previewLabel }}</span>
        </button>
        <button v-if="films.length > 1" class="arrow-control" type="button" aria-label="Previous template" title="Previous template" @click="step(-1)">←</button>
        <span class="film-count" aria-hidden="true">{{ digits(selected + 1) }} <b>/</b> <span>{{ digits(films.length) }}</span></span>
        <button v-if="films.length > 1" class="arrow-control" type="button" aria-label="Next template" title="Next template" @click="step(1)">→</button>
        <button class="wall-control" type="button" @click="paused = !paused">
          <span :class="paused ? 'play-icon' : 'pause-icon'" aria-hidden="true" /> {{ motionLabel }}
        </button>
      </div>
    </div>
    <span class="sr-only" role="status">{{ notice }}</span>
  </main>
</template>

<style scoped>
.exhibition {
  --origin-x: 51%;
  --origin-y: 45.5%;
  --film-height: clamp(280px, min(49svh, 51vw), 550px);
  position: relative;
  isolation: isolate;
  height: 100svh;
  min-height: 540px;
  overflow: hidden;
  background: var(--screen);
}
.wall-stage, .film-wall { position: absolute; inset: 0; overflow: hidden; }
.wall-stage { touch-action: pan-y pinch-zoom; user-select: none; background: radial-gradient(ellipse at 50% 40%, #1a1b19, var(--screen) 74%); }
.wall-tile {
  position: absolute; transform: translate(-50%, -50%) rotate(var(--tilt));
  pointer-events: none; backface-visibility: hidden;
}
.wall-middle { --tilt: 0deg; left: var(--origin-x); top: var(--origin-y); width: clamp(140px, 16vw, 265px); aspect-ratio: 1; }
.wall-west { --tilt: -1.1deg; left: 17%; top: 29.5%; width: clamp(190px, min(25.5vw, 46svh), 490px); aspect-ratio: 1.66; }
.wall-east { --tilt: 0.9deg; left: 82%; top: 26%; width: clamp(144px, min(14.6vw, 24svh), 275px); aspect-ratio: .87; }
.wall-southeast { --tilt: -0.7deg; left: 84%; top: 69%; width: clamp(186px, min(24vw, 44svh), 460px); aspect-ratio: 1.65; }
.wall-west-edge { --tilt: 0.7deg; left: 6%; top: 57%; width: min(15vw, 23svh); aspect-ratio: 1.45; }
.wall-northwest { --tilt: 1.3deg; left: 36%; top: 17%; width: min(10vw, 16svh); aspect-ratio: 1.5; }
.wall-north { --tilt: -.6deg; left: 65%; top: 16%; width: min(12vw, 18svh); aspect-ratio: 2; }
.wall-northeast { --tilt: 1.7deg; left: 96%; top: 22%; width: min(8vw, 13svh); aspect-ratio: .9; }
.wall-east-edge { --tilt: -1.1deg; left: 94%; top: 46.5%; width: min(11vw, 17svh); aspect-ratio: 1.6; }
.wall-inner-west { --tilt: -.8deg; left: 29%; top: 55%; width: min(13vw, 17svh); aspect-ratio: 1.2; }
.wall-south { --tilt: .8deg; left: 42%; top: 81%; width: min(13vw, 18svh); aspect-ratio: 1.7; }
.wall-inner-south { --tilt: -1.4deg; left: 61%; top: 78%; width: min(10vw, 14svh); aspect-ratio: 1.3; }
.wall-upper-west { --tilt: -.7deg; left: 36%; top: 36%; width: min(7.5vw, 11svh); aspect-ratio: .88; }
.wall-outer-west { --tilt: 1deg; left: 18%; top: 55%; width: min(7vw, 12svh); aspect-ratio: 1.65; }
.wall-inner-east { --tilt: 1.1deg; left: 68%; top: 43%; width: min(10vw, 15svh); aspect-ratio: 1.22; }
.wall-lower-east { --tilt: -.8deg; left: 71%; top: 83%; width: min(7vw, 10svh); aspect-ratio: 1.85; }
.wall-work { position: relative; display: block; width: 100%; height: 100%; padding: 0; text-align: left; pointer-events: auto; }
.wall-status { position: absolute; bottom: 6px; left: 7px; color: #eeece5; font: 500 9px/1.2 var(--sans); letter-spacing: .025em; text-shadow: 0 1px 3px #111; }
.wall-work img { display: block; width: 100%; height: 100%; border-radius: 2px; object-fit: cover; }
.wall-label { position: absolute; inset: calc(100% + 9px) 0 auto; font: 450 11px/1.3 var(--sans); letter-spacing: .025em; color: var(--subtle); }
.wall-west-edge .wall-label { display: none; }
.film-focus { position: absolute; z-index: 1; left: var(--origin-x); top: var(--origin-y); height: var(--film-height); aspect-ratio: 480 / 848; transform: translate(-50%, -50%); }
.film-focus::before, .film-focus::after { content: ''; pointer-events: none; position: absolute; width: 13px; height: 13px; border: 0 solid #f2ece1ac; }
.film-focus::before { left: -6px; top: -6px; border-width: 1px 0 0 1px; }
.film-focus::after { right: -6px; bottom: -6px; border-width: 0 1px 1px 0; }
.featured-film { position: absolute; inset: 0; display: block; width: 100%; height: 100%; padding: 0; text-align: left; overflow: hidden; border-radius: 3px; background: #242725; color: var(--paper); box-shadow: 0 14px 42px #0006; }
.film-time { position: absolute; display: flex; align-items: center; gap: 6px; right: 10px; top: 10px; padding: 3px 6px; border: 1px solid #fff3; background: #101110aa; border-radius: 2px; color: white; font: 500 10px/1.2 var(--sans); letter-spacing: .04em; font-variant-numeric: tabular-nums; }
.film-time i, .play-icon { width: 0; height: 0; border: solid transparent; border-width: 4px 0 4px 6px; border-left-color: currentColor; }
.film-caption { position: absolute; inset: auto 0 0; display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: end; padding: 24px 14px 12px; background: linear-gradient(transparent, #080908a8 34%, #080908c7); text-shadow: 0 1px 3px #0007; }
.film-category, .exhibit-kicker { font: 550 10px/1.4 var(--sans); text-transform: uppercase; letter-spacing: .18em; }
.film-category { grid-column: 1 / -1; color: #f4f1e9; font-size: 8px; margin-bottom: 3px; }
.film-title { font: 400 clamp(19px, 2.4vh, 27px)/1.12 var(--serif); letter-spacing: -.035em; }
.film-open { margin: 0 1px 2px 6px; }
.exhibit-intro { position: absolute; z-index: 2; left: var(--margin); bottom: 90px; pointer-events: none; }
.exhibit-intro a { pointer-events: auto; }
.exhibit-kicker { display: flex; align-items: center; gap: 11px; color: #dedbd2; }
.exhibit-kicker span { width: 26px; height: 2px; background: var(--ember); }
.exhibit-intro h1 { font: 400 clamp(48px, 5.45vw, 94px)/1.08 var(--serif); letter-spacing: -.058em; margin: 6px 0 10px; }
.exhibit-intro h1 em { font-family: Georgia, 'Times New Roman', serif; font-weight: 400; }
.exhibit-description { max-width: 36ch; text-wrap: pretty; color: #d0cec6; font-size: clamp(12px, 1vw, 15px); line-height: 1.5; }
.exhibit-dock { position: absolute; z-index: 3; bottom: 0; inset-inline: var(--margin); display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 56px; border-top: 1px solid #e8e5d638; }
.explore-hint, .transport, .transport button { display: flex; align-items: center; }
.explore-hint, .transport { gap: 10px; font-size: 11px; font-weight: 480; }
.explore-hint { color: #e6e4db; }
.hint-cross { color: var(--ember); font: 20px/1 Georgia, serif; }
.click-hint { color: var(--subtle); }
.mouse-hint { align-items: center; gap: 10px; }
.mouse-hint:has(+ .click-hint)::after { content: ''; width: 3px; height: 3px; background: #93958b; border-radius: 50%; }
.transport { gap: 6px; }
.transport button { cursor: pointer; justify-content: center; gap: 8px; min-height: 36px; padding: 0 8px; border-radius: 2px; color: var(--paper); }
.transport button:hover { background: #ffffff1b; }
.transport .arrow-control { width: 36px; font: 20px/1 var(--sans); }
.transport .preview-control { margin-right: 12px; }
.film-count { font-variant-numeric: tabular-nums; letter-spacing: .08em; white-space: nowrap; }
.film-count b { padding: 0 3px; font-weight: 400; color: #b0afa9; }
.film-count span { color: var(--subtle); }
.pause-icon { width: 7px; height: 9px; border-inline: 2px solid currentColor; }
.transport .wall-control { margin-left: 8px; border-left: 1px solid #ffffff38; padding-left: 16px; }
.mouse-hint, .touch-hint, .transport .wall-control { display: none; }
@media (min-width: 761px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
  .mouse-hint, .transport .wall-control { display: inline-flex; }
}
@media (pointer: coarse) {
  .click-hint { display: none; }
  .touch-hint { display: inline; }
}
@media (pointer: none) { .explore-hint { visibility: hidden; } }
@media (max-width: 760px) {
  .exhibition { --origin-x: 50%; --origin-y: 45%; --film-height: clamp(240px, min(44svh, 94vw), 405px); min-height: 580px; }
  .wall-west { left: -5%; top: 31%; width: min(43vw, 230px); aspect-ratio: 1.28; }
  .wall-east { left: 106%; top: 54%; width: min(43vw, 225px); aspect-ratio: .81; }
  .wall-tile:not(.wall-middle, .wall-west, .wall-east), .wall-label, .wall-status { display: none; }
  .exhibit-intro { bottom: 82px; }
  .exhibit-intro h1 { font-size: clamp(46px, 8.4vw, 66px); }
  .exhibit-description { max-width: 31ch; font-size: 13px; }
  .preview-label { display: none; }
  .transport .preview-control { position: relative; margin-right: 3px; width: 44px; min-height: 44px; }
  .preview-control::before { content: ''; position: absolute; width: 29px; height: 29px; border: 1px solid #ffffff5c; border-radius: 50%; }
  .transport .arrow-control { width: 44px; min-height: 44px; }
  .transport { gap: 2px; }
  .exhibit-dock { min-height: calc(58px + env(safe-area-inset-bottom)); padding-bottom: env(safe-area-inset-bottom); }
}
@media (max-width: 760px) and (max-height: 650px) and (orientation: portrait) {
  .exhibition { --origin-y: 41%; min-height: 568px; }
  .exhibit-intro { bottom: 72px; }
}
@media (max-width: 360px) {
  .hint-cross { display: none; }
  .exhibit-dock { gap: 6px; }
}
@media (orientation: landscape) and (max-height: 540px) {
  .exhibition { min-height: 315px; --origin-y: 49%; --film-height: clamp(150px, 51svh, 245px); }
  .wall-west { top: 36%; width: min(24vw, 220px); }
  .wall-east { top: 45%; width: min(18vw, 148px); }
  .wall-label { display: none; }
  .exhibit-intro { bottom: 54px; }
  .exhibit-intro h1 { margin: 3px 0; font-size: clamp(33px, 5vw, 48px); }
  .exhibit-description { max-width: 26ch; font-size: 11px; }
  .exhibit-dock { min-height: 44px; }
}
</style>
