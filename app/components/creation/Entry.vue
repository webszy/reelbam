<script setup lang="ts">
import { creationLabels, shouldPollCreation, returnMessage, type Creation } from '~~/shared/creation'
import { getTemplateById } from '~~/shared/templates'
import { trackCreation } from '~/utils/creation-analytics'

const props = defineProps<{ id: string, initial?: Creation, detail?: boolean, playing?: string | null }>()
const emit = defineEmits<{ play: [id: string], expired: [] }>()
// Cards receive batched list updates. Only the dedicated detail view owns a task monitor.
const monitor = props.detail ? useCreationTask(() => props.id) : null
const item = computed(() => monitor ? monitor.task.value : props.initial)
const template = computed(() => {
  const current = item.value?.templateId && getTemplateById(item.value.templateId)
  return current && (current.status === 'published' || current.status === 'preview') ? current : null
})
watch(() => monitor?.expired.value, (expired) => { if (expired) emit('expired') })
const video = useTemplateRef<HTMLVideoElement>('video')
const measured = ref('')
const mediaError = ref(false)
const downloadError = ref(false)
let downloadCheck: AbortController | undefined
onBeforeUnmount(() => downloadCheck?.abort())
const showPlayer = computed(() => !!item.value?.videoUrl && (props.detail || props.playing === props.id))
const active = computed(() => item.value && shouldPollCreation(item.value.status))
const specs = computed(() => {
  const current = item.value
  if (!current) return ''
  return measured.value || [current.durationSeconds && `${current.durationSeconds}s`,
    current.width && current.height && `${current.width} × ${current.height}`].filter(Boolean).join(' · ')
})
watch(() => item.value?.videoUrl, () => { downloadCheck?.abort(); measured.value = ''; mediaError.value = downloadError.value = false })
watch(showPlayer, (show) => {
  if (show && item.value) trackCreation('generation_result_viewed', item.value.templateSlug ?? undefined, item.value.id)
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
function retryMedia() {
  if (showPlayer.value) video.value?.load()
  else void play()
}
async function download() {
  const current = item.value
  if (!current?.videoUrl || downloadCheck) return
  const controller = new AbortController()
  downloadCheck = controller
  const href = `${current.videoUrl}?download=1`
  try {
    // A saved object can disappear after the list page was read. Check the same private attachment before handing it to the browser.
    const response = await fetch(href, { method: 'HEAD', cache: 'no-store',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) })
    if (controller.signal.aborted) return
    if (response.status === 401) { emit('expired'); return }
    if (!response.ok) { downloadError.value = true; return }
    downloadError.value = false
    const link = document.createElement('a')
    link.href = href
    link.download = ''
    trackCreation('video_download_clicked', current.templateSlug ?? undefined, current.id)
    link.click()
  } catch { if (!controller.signal.aborted) downloadError.value = true }
  finally { if (downloadCheck === controller) downloadCheck = undefined }
}
</script>

<template>
  <article class="creation" :class="{ detail }" :data-task="id">
    <template v-if="item">
      <div class="frame">
        <template v-if="item.videoUrl && !showPlayer && !mediaError && template">
          <img class="cover" :src="template.posterUrl" alt="" loading="lazy" decoding="async">
          <span class="cover-label">Template cover</span>
        </template>
        <video
          v-if="showPlayer" v-show="!mediaError" ref="video" :key="item.videoUrl!" :src="item.videoUrl!" :aria-label="`Your reel from ${item.title}`"
          controls playsinline preload="metadata" @loadedmetadata="metadata" @error="mediaError = true" @loadeddata="mediaError = false" />
        <span v-if="mediaError" class="placeholder">Video unavailable</span>
        <button v-else-if="item.videoUrl && !showPlayer" class="play" type="button" :aria-label="`Play ${item.title}`" @click="play"><UIcon name="i-lucide-play" /> Play</button>
        <span v-else-if="!showPlayer" class="placeholder" :class="{ active }"><UIcon :name="active ? 'i-lucide-loader-circle' : 'i-lucide-film'" />{{ creationLabels[item.status] }}</span>
      </div>
      <div class="info">
        <p class="dateline"><time :datetime="item.createdAt">{{ new Date(item.createdAt).toLocaleString() }}</time> · {{ mediaError ? 'Video unavailable' : creationLabels[item.status] }}</p>
        <h2>{{ item.title }}</h2>
        <p v-if="specs">{{ specs }}</p>
        <p v-if="item.message">{{ item.message }}</p>
        <p v-if="(detail || item.status === 'failed') && item.fundingSource !== 'generate_once' && item.chargedCredits !== null">{{ item.chargedCredits }} Credits used</p>
        <p v-if="returnMessage(item)">{{ returnMessage(item) }}</p>
        <p v-if="mediaError" role="alert">The video could not be loaded. <button type="button" @click="retryMedia">Reload video</button></p>
        <p v-if="downloadError" role="alert">The download is temporarily unavailable. <button type="button" @click="download">Check download again</button></p>
        <nav :aria-label="`${item.title} actions`">
          <NuxtLink v-if="!detail" :to="{ path: '/my-creations', query: { creation: id } }">View details</NuxtLink>
          <a v-if="item.videoUrl && !mediaError && !downloadError" :href="`${item.videoUrl}?download=1`" download @click.prevent="download">Download video</a>
          <NuxtLink v-if="detail && template" :to="{ path: `/templates/${template.slug}`, query: template.slug === item.templateSlug ? { creation: id } : undefined }">Return to template</NuxtLink>
          <button v-if="monitor && (active || item.status === 'needs_review')" type="button" @click="monitor.check()">Check existing task</button>
        </nav>
      </div>
    </template>
    <p v-else-if="!monitor?.taskError.value" class="info" role="status">Loading creation…</p>
    <p v-if="monitor?.taskError.value" class="info" role="alert">{{ monitor.taskError.value }} <button type="button" @click="monitor.check()">Check again</button></p>
  </article>
</template>

<style scoped>
.creation { min-width: 0; overflow: hidden; background: var(--surface, #191a18); border: 1px solid var(--line); border-radius: 12px; }
.frame { position: relative; isolation: isolate; aspect-ratio: 16 / 10; display: grid; place-items: center; background: #101110; border-bottom: 1px solid var(--line); }
.cover { position: absolute; inset: 0; z-index: -1; width: 100%; height: 100%; object-fit: cover; }
.cover-label { position: absolute; left: 8px; bottom: 8px; padding: 2px 6px; background: #101110; border-radius: 4px; color: var(--paper); font-size: 12px; }
.frame video { width: 100%; height: 100%; min-height: 0; object-fit: contain; }
.detail { max-width: 860px; }
.detail .frame { aspect-ratio: 16 / 9; max-height: 65svh; }
.info { overflow-wrap: anywhere; padding: 18px; display: grid; gap: 7px; }
h2 { font: 400 clamp(22px, 3vw, 32px)/1.12 var(--serif); }
p, nav { font: 450 14px/1.5 var(--sans); color: var(--subtle); }
.dateline { font-size: 12px; color: var(--muted); }
nav { display: flex; flex-wrap: wrap; gap: 5px 16px; margin-top: 5px; }
nav a, nav button, p button { display: inline-flex; align-items: center; min-height: 36px; color: #ffac80; text-decoration: underline; text-underline-offset: 3px; }
.play, .placeholder { display: inline-flex; gap: 8px; align-items: center; color: var(--subtle); }
.play { background: #101110; padding: 10px 18px; border: 1px solid var(--line); border-radius: 99px; color: var(--paper); }
@media (prefers-reduced-motion: no-preference) { .active :first-child { animation: rotate 2s linear infinite; } }
@keyframes rotate { to { transform: rotate(1turn); } }
</style>
