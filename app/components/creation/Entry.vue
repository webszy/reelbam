<script setup lang="ts">
import { creationLabels, matchesCreationFilter, returnMessage, type Creation } from '~~/shared/creation'
import { getTemplateBySlug } from '~~/shared/templates'
import { trackCreation } from '~/utils/creation-analytics'

const props = defineProps<{ id: string, initial?: Creation, detail?: boolean, playing?: string | null }>()
const emit = defineEmits<{ play: [id: string], update: [task: Creation] }>()
const { task, taskError, check } = useCreationTask(() => props.detail || !props.initial || matchesCreationFilter(props.initial.status, 'in-progress') ? props.id : null,
  () => props.detail ? null : props.initial ?? null)
const item = computed(() => task.value ?? (taskError.value ? null : props.initial))
const templateAvailable = computed(() => {
  const status = item.value && getTemplateBySlug(item.value.templateSlug)?.status
  return status === 'published' || status === 'preview'
})
const video = useTemplateRef<HTMLVideoElement>('video')
const measured = ref('')
const mediaError = ref(false)
const showPlayer = computed(() => !!item.value?.videoUrl && (props.detail || props.playing === props.id))
const active = computed(() => item.value && matchesCreationFilter(item.value.status, 'in-progress'))
const specs = computed(() => {
  const current = item.value
  if (!current) return ''
  return measured.value || [current.durationSeconds && `${current.durationSeconds}s`,
    current.width && current.height && `${current.width} × ${current.height}`].filter(Boolean).join(' · ')
})
watch(task, (current) => { if (current && !props.detail) emit('update', current) })
watch(() => item.value?.videoUrl, () => { measured.value = ''; mediaError.value = false })
watch(showPlayer, (show) => {
  if (show && item.value) trackCreation('generation_result_viewed', item.value.templateSlug, item.value.id)
}, { immediate: true })
function metadata() {
  const el = video.value
  if (el?.videoWidth && el.videoHeight && Number.isFinite(el.duration)) measured.value = `${Number(el.duration.toFixed(2))}s · ${el.videoWidth} × ${el.videoHeight}`
}
async function play() {
  emit('play', props.id)
  await nextTick()
  try { await video.value?.play() } catch { /* Native controls remain available if the browser requires a second gesture. */ }
}
</script>

<template>
  <article class="creation" :class="{ detail }" :data-task="id">
    <template v-if="item">
      <div class="frame">
        <video
          v-if="showPlayer" ref="video" :key="item.videoUrl!" :src="item.videoUrl!" :aria-label="`Your reel from ${item.title}`"
          controls playsinline preload="metadata" @loadedmetadata="metadata" @error="mediaError = true" @loadeddata="mediaError = false" />
        <button v-else-if="item.videoUrl" class="play" type="button" :aria-label="`Play ${item.title}`" @click="play"><UIcon name="i-lucide-play" /> Play</button>
        <span v-else class="placeholder" :class="{ active }"><UIcon :name="active ? 'i-lucide-loader-circle' : 'i-lucide-film'" />{{ creationLabels[item.status] }}</span>
      </div>
      <div class="info">
        <p class="dateline"><time :datetime="item.createdAt">{{ new Date(item.createdAt).toLocaleString() }}</time> · {{ creationLabels[item.status] }}</p>
        <h2>{{ item.title }}</h2>
        <p v-if="specs">{{ specs }}</p>
        <p v-if="item.message">{{ item.message }}</p>
        <p v-if="(detail || item.status === 'failed') && item.chargedCredits !== null">{{ item.chargedCredits }} Credits used</p>
        <p v-if="returnMessage(item)">{{ returnMessage(item) }}</p>
        <p v-if="mediaError" role="alert">The video could not be loaded. <button type="button" @click="video?.load()">Reload video</button></p>
        <nav :aria-label="`${item.title} actions`">
          <NuxtLink v-if="!detail" :to="{ path: '/my-creations', query: { creation: id } }">View details</NuxtLink>
          <a v-if="item.videoUrl" :href="`${item.videoUrl}?download=1`" download @click="trackCreation('video_download_clicked', item.templateSlug, id)">Download video</a>
          <NuxtLink v-if="detail && templateAvailable" :to="{ path: `/templates/${item.templateSlug}`, query: { creation: id } }">Return to template</NuxtLink>
          <NuxtLink v-if="!active && templateAvailable" :to="`/templates/${item.templateSlug}`" @click="trackCreation('create_again_clicked', item.templateSlug, id)">Create again</NuxtLink>
          <button v-if="detail && active" type="button" @click="check">Check existing task</button>
        </nav>
      </div>
    </template>
    <p v-else-if="!taskError" class="info" role="status">Loading creation…</p>
    <p v-if="taskError" class="info" role="alert">{{ taskError }} <button type="button" @click="check">Check again</button></p>
  </article>
</template>

<style scoped>
.creation { min-width: 0; overflow: hidden; background: var(--surface, #191a18); border: 1px solid var(--line); border-radius: 12px; }
.frame { aspect-ratio: 16 / 10; display: grid; place-items: center; background: #101110; border-bottom: 1px solid var(--line); }
.frame video { width: 100%; height: 100%; min-height: 0; object-fit: contain; }
.detail { max-width: 860px; }
.detail .frame { aspect-ratio: 16 / 9; max-height: 65svh; }
.info { padding: 18px; display: grid; gap: 7px; }
h2 { font: 400 clamp(22px, 3vw, 32px)/1.12 var(--serif); }
p, nav { font: 450 14px/1.5 var(--sans); color: var(--subtle); }
.dateline { font-size: 12px; color: var(--muted); }
nav { display: flex; flex-wrap: wrap; gap: 5px 16px; margin-top: 5px; }
nav a, nav button, p button { display: inline-flex; align-items: center; min-height: 36px; color: #ffac80; text-decoration: underline; text-underline-offset: 3px; }
.play, .placeholder { display: inline-flex; gap: 8px; align-items: center; color: var(--subtle); }
.play { padding: 10px 18px; border: 1px solid var(--line); border-radius: 99px; color: var(--paper); }
@media (prefers-reduced-motion: no-preference) { .active :first-child { animation: rotate 2s linear infinite; } }
@keyframes rotate { to { transform: rotate(1turn); } }
</style>
