<script setup lang="ts">
import type { CreationFilter } from '~~/shared/creation'
import { useCreationHistory } from '~/composables/useCreationHistory'
import { trackCreation } from '~/utils/creation-analytics'

useSeoMeta({ title: 'My Creations', description: 'View and manage your AI-generated videos.', robots: 'noindex, nofollow' })
const route = useRoute()
const configured = useRuntimeConfig().public.clerkConfigured
const sessionReady = useState('video-session-ready', () => false)
const detailId = computed(() => typeof route.query.creation === 'string' ? route.query.creation : null)
const { user, credits, guest, refresh: refreshBalance } = useVideoCredits()
const { open: signIn } = useLoginModal()
const filter = ref<CreationFilter>('all')
const filters: Record<CreationFilter, string> = { all: 'All', completed: 'Completed', 'in-progress': 'Processing', failed: 'Failed' }
const { items, next, loaded, hasHistory, loading, expired, failed, read, expireSession } = useCreationHistory(
  user, filter, detailId, () => { void refreshBalance() })
const playing = ref<string | null>(null)
watch([user, detailId, filter, expired], () => { playing.value = null }, { flush: 'sync' })
function restoreSession() { window.location.reload() }
function pageShow(event: PageTransitionEvent) { if (event.persisted) restoreSession() }
onMounted(() => { trackCreation('my_creations_viewed'); window.addEventListener('pageshow', pageShow) })
onBeforeUnmount(() => window.removeEventListener('pageshow', pageShow))
</script>

<template>
  <section class="library">
    <header class="library-head">
      <div><h1>My Creations</h1><p>View and manage your AI-generated videos.</p></div>
      <div class="library-actions"><span v-if="user && !guest && !expired">{{ credits ?? '—' }} Credits</span><NuxtLink to="/templates">Explore Templates</NuxtLink></div>
    </header>
    <p v-if="configured && !guest && !sessionReady" role="status">Checking your session…</p>
    <div v-else-if="!user" class="empty"><h2>Your private video library</h2><button type="button" @click="signIn">Sign in to see your videos</button></div>
    <div v-else-if="expired" class="empty" role="alert"><p>Your session needs to be verified.</p><button type="button" @click="restoreSession">Reload sign in</button></div>
    <template v-else-if="detailId">
      <NuxtLink class="back" to="/my-creations">← All creations</NuxtLink>
      <CreationEntry :id="detailId" :key="`${user}/${detailId}`" detail @expired="expireSession" />
    </template>
    <template v-else>
      <nav class="filters" aria-label="Filter creations"><button v-for="(label, key) in filters" :key="key" type="button" :aria-pressed="key === filter" @click="filter = key">{{ label }}</button></nav>
      <p v-if="loading || (!loaded && !failed)" role="status">Loading creations…</p>
      <p v-if="failed" role="alert">{{ failed === 'poll' ? 'Could not refresh the latest statuses.' : 'Your creations could not be loaded.' }} <button class="retry" type="button" @click="read(failed)">Try again</button></p>
      <div v-if="items.length" class="grid"><CreationEntry v-for="item in items" :id="item.id" :key="`${user}/${item.id}`" :initial="item" :playing="playing" @play="playing = $event" @expired="expireSession" /></div>
      <div v-else-if="loaded && !loading && !failed && !next" class="empty">
        <template v-if="!hasHistory"><h2>No creations yet</h2><p>Your AI-generated videos will appear here.</p><NuxtLink to="/templates">Explore Templates</NuxtLink></template>
        <template v-else><h2>{{ filter === 'in-progress' ? 'No creations in progress.' : `No ${filters[filter].toLowerCase()} creations.` }}</h2><button type="button" @click="filter = 'all'">Show all creations</button></template>
      </div>
      <button v-if="next && !failed" class="more" type="button" :disabled="loading" @click="read('more')">Load more</button>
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
