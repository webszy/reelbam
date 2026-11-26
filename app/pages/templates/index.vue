<script setup lang="ts">
import { listPublishedTemplates } from '~~/shared/templates'
import { absoluteSiteUrl } from '~~/shared/template-seo'

const config = useRuntimeConfig()
const templates = listPublishedTemplates()
const categories = [...new Set(templates.map(item => item.category))].sort()
const query = useState('template-library-query', () => '')
const category = useState<string | null>('template-library-category', () => null)
const filters = useTemplateRef('filters')
const results = computed(() => {
  const name = query.value.trim().toLowerCase()
  return templates.filter(item =>
    (!category.value || item.category === category.value) && item.title.toLowerCase().includes(name),
  )
})

function clearFilters() {
  query.value = ''
  category.value = null
  filters.value?.focusSearch()
}

const title = 'AI Video Templates'
const description = 'Explore the ReelBam creative library. Browse AI video templates by category, preview a reel, and make it your own.'
const canonical = absoluteSiteUrl(config.public.siteUrl, '/templates')
useSeoMeta({
  title, description, ogTitle: title, ogDescription: description, ogUrl: canonical, ogType: 'website',
  ogImage: templates[0] ? absoluteSiteUrl(config.public.siteUrl, templates[0].posterUrl) : undefined,
})
useHead({ link: [{ rel: 'canonical', href: canonical }] })
</script>

<template>
  <section class="template-library" aria-labelledby="library-title">
    <header class="library-intro">
      <p class="library-eyebrow">THE CREATIVE LIBRARY</p>
      <h1 id="library-title">Find your next <em>reel.</em></h1>
      <p class="library-subtitle">Discover a template. Make it your own.</p>
    </header>
    <TemplateFilters
      ref="filters" v-model:query="query" v-model:category="category"
      :categories="categories" :count="results.length"
    />
    <TemplateGallery v-if="results.length" :templates="results" :solo="templates.length === 1" />
    <div v-else class="library-empty">
      <h2>{{ templates.length ? 'No matching templates' : 'No templates available' }}</h2>
      <template v-if="templates.length">
        <p>Try another name or browse all templates.</p>
        <button type="button" @click="clearFilters">Clear filters</button>
      </template>
    </div>
  </section>
</template>

<style>
.site-shell:has(.template-library) .container {
  width: min(1440px, calc(100% - clamp(32px, 7vw, 112px)));
}
main.container:has(> .template-library) {
  padding-block: clamp(32px, 3.8vw, 64px) clamp(56px, 6vw, 96px);
}
</style>

<style scoped>
.template-library {
  --gallery-gap: clamp(12px, 1.5vw, 24px);
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(210px, 290px);
  align-items: end;
  column-gap: var(--gallery-gap);
}
.library-eyebrow {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--subtle);
  font: 600 10px/1.4 var(--sans);
  letter-spacing: .2em;
}
.library-eyebrow::before { content: ''; width: 24px; height: 2px; background: var(--ember); }
.library-intro h1 {
  margin: 9px 0 12px;
  color: var(--paper);
  font: 400 clamp(48px, 5.8vw, 90px)/1.06 var(--serif);
  letter-spacing: -.06em;
}
.library-intro em { color: var(--ember); font-family: Georgia, var(--serif); }
.library-subtitle { color: var(--subtle); font-size: clamp(14px, 1.2vw, 17px); line-height: 1.55; }
.library-empty { grid-column: 1 / -1; padding: clamp(48px, 8vw, 110px) 12px; text-align: center; }
.library-empty h2 { margin-bottom: 9px; font: 400 clamp(26px, 3vw, 38px)/1.15 var(--serif); }
.library-empty button { margin-top: 18px; min-height: 44px; color: var(--paper); text-decoration: underline; text-underline-offset: 5px; }
@media (max-width: 720px) {
  .template-library { grid-template-columns: minmax(0, 1fr); }
  .library-intro h1 { font-size: clamp(42px, 9vw, 62px); }
}
</style>
