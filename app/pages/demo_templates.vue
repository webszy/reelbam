<script setup lang="ts">
import { getDemoFilm } from '~/utils/exhibition-films'
import type { TemplateInputField } from '~~/shared/templates'

definePageMeta({ key: route => route.fullPath.replace(/#.*$/, '') })

const film = getDemoFilm(useRoute().query.template)
if (!film) throw createError({ statusCode: 404, statusMessage: 'Demo not found', fatal: true })

const fields: TemplateInputField[] = [
  { key: 'subject', label: 'Subject', type: 'text', placeholder: 'Who or what is in the frame?', required: true, maxLength: 80 },
  { key: 'action', label: 'Action', type: 'text', placeholder: 'Describe one movement', required: true, maxLength: 140 },
  { key: 'details', label: 'Additional details', type: 'textarea', placeholder: 'Lighting, texture, or camera direction', required: false, maxLength: 280 },
]

useSeoMeta({
  title: `${film.title} generator demo`,
  description: `Explore the ${film.title} concept and try its video generator form.`,
  robots: 'noindex',
})
</script>

<template>
  <article class="tpl tpl-hero" aria-labelledby="demo-title">
    <div class="tpl-wrap tpl-hero-grid">
      <div id="create" class="tpl-hero-copy">
        <nav class="tpl-crumbs" aria-label="Breadcrumb">
          <ol>
            <li><NuxtLink to="/">Home</NuxtLink></li>
            <li aria-current="page">{{ film.title }}</li>
          </ol>
        </nav>
        <h1 id="demo-title">{{ film.title }} AI Video</h1>
        <p class="tpl-lede">Try the demo form. Video generation for this concept is coming soon.</p>
        <TemplatePromptForm :fields="fields">
          <button class="tpl-btn" type="submit" aria-describedby="demo-availability">Check demo fields</button>
          <p id="demo-availability" class="tpl-availability">Your demo inputs stay in this browser.</p>
        </TemplatePromptForm>
      </div>
      <div class="tpl-hero-side">
        <div class="tpl-samples is-single">
          <figure class="tpl-video">
            <div class="tpl-video-frame"><HomeFilmPlaceholder :film="film" /></div>
            <figcaption>{{ film.category }} · Concept artwork</figcaption>
          </figure>
        </div>
      </div>
    </div>
  </article>
</template>
