<script setup lang="ts">
import { matchesCreationFilter, type Creation, type CreationFilter } from '~~/shared/creation'
import { trackCreation } from '~/utils/creation-analytics'

useSeoMeta({ title: 'My Creations', robots: 'noindex, nofollow' })
const route = useRoute()
const configured = useRuntimeConfig().public.clerkConfigured
const sessionReady = useState('video-session-ready', () => false)
const detailId = computed(() => typeof route.query.creation === 'string' ? route.query.creation : null)
const { user, credits, refresh: refreshBalance } = useVideoCredits()
const { open: signIn } = useLoginModal()
const filter = ref<CreationFilter>('all')
const filters: Record<CreationFilter, string> = { all: 'All', 'in-progress': 'In progress', completed: 'Completed', failed: 'Failed' }
const items = shallowRef<Creation[]>([])
const next = ref<string | null>(null)
const loading = ref(false)
const failed = ref(false)
const failedMore = ref(false)
const playing = ref<string | null>(null)
let request: AbortController | undefined

async function load(more = false) {
  if (!user.value || detailId.value || (more && (!next.value || loading.value))) return
  request?.abort()
  const controller = new AbortController()
  request = controller
  loading.value = true
  failed.value = false
  try {
    const page = await $fetch('/api/video/generations', { query: { filter: filter.value, before: more ? next.value ?? undefined : undefined },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]), retry: 0 })
    if (controller.signal.aborted) return
    const existing = new Map((more ? items.value : []).map(item => [item.id, item]))
    for (const item of page.items) existing.set(item.id, item)
    items.value = [...existing.values()]
    next.value = page.next
  }
  catch { if (!controller.signal.aborted) { failed.value = true; failedMore.value = more } }
  finally { if (!controller.signal.aborted) loading.value = false }
}
function update(task: Creation) {
  items.value = items.value.map(item => item.id === task.id ? task : item).filter(item => matchesCreationFilter(item.status, filter.value))
}
onMounted(() => {
  trackCreation('my_creations_viewed')
  watch([user, filter, detailId], ([owner, , id], previous) => {
    request?.abort()
    items.value = []
    next.value = playing.value = null
    loading.value = failed.value = false
    if (owner && !id) void load()
    if (owner && previous?.[2] !== id) void refreshBalance()
  }, { immediate: true, flush: 'sync' })
})
onBeforeUnmount(() => request?.abort())
</script>

<template>
  <section class="library">
    <header class="library-head">
      <div><h1>My Creations</h1><p>Every reel you've made, all in one place.</p></div>
      <div class="library-actions"><span v-if="user">{{ credits ?? '—' }} Credits</span><NuxtLink to="/templates">Explore templates</NuxtLink></div>
    </header>
    <p v-if="configured && !sessionReady" role="status">Checking your session…</p>
    <div v-else-if="!user" class="empty"><h2>Your private video library</h2><button type="button" @click="signIn">Sign in to see your videos</button></div>
    <template v-else-if="detailId">
      <NuxtLink class="back" to="/my-creations">← All creations</NuxtLink>
      <CreationEntry :id="detailId" :key="`${user}/${detailId}`" detail />
    </template>
    <template v-else>
      <nav class="filters" aria-label="Filter creations"><button v-for="(label, key) in filters" :key="key" type="button" :aria-pressed="key === filter" @click="filter = key">{{ label }}</button></nav>
      <p v-if="loading" role="status">Loading creations…</p>
      <p v-if="failed" role="alert">Your creations could not be loaded. <button class="retry" type="button" @click="load(failedMore)">Try again</button></p>
      <div v-if="items.length" class="grid"><CreationEntry v-for="item in items" :id="item.id" :key="`${user}/${item.id}`" :initial="item" :playing="playing" @play="playing = $event" @update="update" /></div>
      <div v-else-if="!loading && !failed && !next" class="empty">
        <template v-if="filter === 'all'"><h2>Your first reel starts here.</h2><p>Choose a template, upload a photo, and make it yours.</p><NuxtLink to="/templates">Explore templates</NuxtLink></template>
        <template v-else><h2>{{ filter === 'in-progress' ? 'No creations in progress.' : `No ${filters[filter].toLowerCase()} creations.` }}</h2><button type="button" @click="filter = 'all'">Show all creations</button></template>
      </div>
      <p v-if="!items.length && next && !failed && !loading" role="status">No matches on this page. More creations are available to check.</p>
      <button v-if="next && !failed" class="more" type="button" :disabled="loading" @click="load(true)">Load more</button>
    </template>
  </section>
</template>

<style scoped>
.library { padding-block: clamp(30px, 6vw, 78px); min-height: 66svh; }
.library-head, .library-actions, .filters { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.library-head { justify-content: space-between; margin-bottom: 28px; }
h1, h2 { font: 400 clamp(38px, 5vw, 64px)/1.08 var(--serif); }
h2 { font-size: clamp(24px, 3vw, 34px); }
.library-head p, .empty p { margin-top: 8px; color: var(--subtle); }
.library-actions { font-size: 14px; }
.library-actions a, .empty a, .empty button, .retry, .back { color: #ffac80; text-decoration: underline; text-underline-offset: 4px; }
.filters { gap: 6px; margin-bottom: 20px; }
.filters button, .more { min-height: 40px; padding: 7px 13px; border: 1px solid var(--line); border-radius: 20px; }
.filters [aria-pressed=true] { border-color: var(--brand-accent); color: #ffac80; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 16px; }
.empty { padding: clamp(26px, 5vw, 54px); background: var(--surface); border: 1px solid var(--line); border-radius: 12px; }
.empty a, .empty button, .back { display: inline-flex; align-items: center; min-height: 44px; }
.more { margin-top: 20px; }
.back { margin-bottom: 12px; }
</style>
