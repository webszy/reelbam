<script setup lang="ts">
import { exhibitionFilms as films } from '~/utils/exhibition-films'

definePageMeta({ layout: 'landing' })

const config = useRuntimeConfig()
const site = new URL('/', config.public.siteUrl)
const canonical = ['localhost', '127.0.0.1', '[::1]'].includes(site.hostname) ? 'https://reelbam.app/' : site.href
const title = 'ReelBam — AI Video Generator'
const description = 'Explore AI-generated videos on ReelBam and choose a template to start creating your own.'
const firstFilm = films.find(film => film.type === 'published')
const image = firstFilm ? new URL(firstFilm.cover, canonical).href : undefined
const imageAlt = firstFilm ? `Video preview from ${firstFilm.title}` : undefined

useSeoMeta({
  title, description,
  ogType: 'website', ogSiteName: 'ReelBam', ogTitle: title, ogDescription: description,
  ogUrl: canonical, ogImage: image, ogImageAlt: imageAlt,
  twitterCard: 'summary_large_image', twitterTitle: title, twitterDescription: description,
  twitterImage: image, twitterImageAlt: imageAlt,
})
useHead({
  titleTemplate: '%s',
  meta: [{ name: 'theme-color', content: '#101110' }],
  link: [
    { rel: 'canonical', href: canonical },
    ...(firstFilm ? [{ rel: 'preload', as: 'image', href: firstFilm.cover, fetchpriority: 'high' } as const] : []),
  ],
})
</script>

<template>
  <HomeFilmGallery :films="films" />
</template>
