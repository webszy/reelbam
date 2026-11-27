<script setup lang="ts">
import { getPublishedTemplateBySlug } from '~~/shared/templates'

const sample = getPublishedTemplateBySlug('night-walk')
useSeoMeta({ title: 'Template demo', description: 'Explore a video template from the ReelBam gallery.', robots: 'noindex' })
</script>

<template>
  <article class="demo-page" aria-labelledby="demo-title">
    <header class="demo-header">
      <div>
        <h1 id="demo-title">Template demo</h1>
        <p>
          This piece is a concept from the home gallery.
          <template v-if="sample">Preview {{ sample.title }} to explore a published template.</template>
        </p>
      </div>
      <NuxtLink class="browse-link" to="/templates">Browse templates <TemplateMark name="arrow" /></NuxtLink>
    </header>
    <TemplateGallery v-if="sample" :templates="[sample]" solo />
  </article>
</template>

<style scoped>
.demo-page { --gallery-gap: clamp(16px, 2vw, 24px); }
.demo-header {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  justify-content: space-between;
  gap: 8px 24px;
  margin-bottom: clamp(24px, 4vw, 54px);
  padding-bottom: 20px;
  border-bottom: 1px solid var(--line);
}
.demo-header p { max-width: 52ch; }
.browse-link {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  color: var(--paper);
  font-weight: 500;
}
.browse-link:hover { text-decoration: underline; text-underline-offset: 4px; }
.browse-link svg { width: 16px; height: 16px; }
</style>
