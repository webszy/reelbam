<script setup lang="ts">
import { legalPolicies, type LegalDocument, type LegalPolicyKey } from '~/utils/legal-policies'
import { absoluteSiteUrl, PUBLIC_SITE_ORIGIN } from '~~/shared/template-seo'

const props = defineProps<{ policy: LegalPolicyKey }>()
const meta = legalPolicies[props.policy]
const title = `${meta.title} | ReelBam`
const canonical = absoluteSiteUrl(PUBLIC_SITE_ORIGIN, meta.path)
useHead({ titleTemplate: '%s', link: [{ rel: 'canonical', href: canonical }] })
useSeoMeta({ title, description: meta.description, ogTitle: title, ogDescription: meta.description,
  ogUrl: canonical, ogType: 'article', robots: 'noindex, nofollow' })

// A build-time boundary keeps the unpublished text out of both release bundles.
const draft: LegalDocument | undefined = import.meta.dev ? (await import('~~/content/legal/drafts')).drafts[props.policy] : undefined
const updated = draft && new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(draft.updated))
const related = Object.values(legalPolicies).filter(item => item.path !== meta.path)
</script>

<template>
  <article class="legal-document">
    <header>
      <h1>{{ meta.title }}</h1>
      <p v-if="draft" class="edition">Draft · Version {{ draft.version }} · Last updated <time :datetime="draft.updated">{{ updated }}</time></p>
      <p v-else>This policy has not been published yet.</p>
    </header>
    <div v-if="draft" class="document-grid">
      <nav class="contents" aria-label="Table of contents">
        <details><summary>On this page</summary><ol><li v-for="section in draft.sections" :key="section.id"><a :href="`#${section.id}`">{{ section.heading }}</a></li></ol></details>
        <div class="desktop-contents"><p>On this page</p><ol><li v-for="section in draft.sections" :key="section.id"><a :href="`#${section.id}`">{{ section.heading }}</a></li></ol></div>
      </nav>
      <div class="sections">
        <section v-for="section in draft.sections" :key="section.id" :aria-labelledby="section.id">
          <h2 :id="section.id"><a :href="`#${section.id}`">{{ section.heading }}</a></h2>
          <p v-for="paragraph in section.paragraphs" :key="paragraph">{{ paragraph }}</p>
          <ul v-if="section.points"><li v-for="point in section.points" :key="point">{{ point }}</li></ul>
          <dl v-if="section.providers" class="providers">
            <template v-for="provider in section.providers" :key="provider.name">
              <dt>{{ provider.name }}</dt><dd>{{ provider.purpose }} {{ provider.information }} <a :href="provider.policy">{{ provider.name }} privacy policy</a>.</dd>
            </template>
          </dl>
          <p v-if="section.links" class="links"><a v-for="link in section.links" :key="link.href" :href="link.href">{{ link.text }}</a></p>
        </section>
      </div>
    </div>
    <nav class="related links" aria-label="Related policies"><NuxtLink v-for="item in related" :key="item.path" :to="item.path">{{ item.title }}</NuxtLink></nav>
  </article>
</template>

<style scoped>
.legal-document { padding-block: clamp(32px, 6vw, 76px); font-family: var(--sans); color: var(--paper); }
h1 { font: 400 clamp(38px, 6vw, 68px)/1.08 var(--serif); letter-spacing: -.035em; }
header p { margin-top: 16px; color: var(--subtle); }
.edition { font-size: .9rem; }
.document-grid { display: grid; grid-template-columns: minmax(11rem, 15rem) minmax(0, 68ch); gap: clamp(24px, 6vw, 76px); margin-top: 36px; border-top: 1px solid var(--line); padding-top: 28px; }
.contents { align-self: start; position: sticky; top: 5rem; max-height: calc(100svh - 6rem); overflow-y: auto; font-size: .92rem; }
.contents details { display: none; }
.contents p, summary { color: var(--paper); font-weight: 600; }
.contents ol { margin-top: .7rem; }
.contents a { display: block; padding: .35rem 0; color: var(--subtle); }
.sections section + section { margin-top: 2.2rem; }
h2 { scroll-margin-top: 5rem; font: 550 clamp(22px, 3vw, 30px)/1.24 var(--sans); }
.sections p, .sections ul, dd { margin-top: .65rem; line-height: 1.75; color: var(--subtle); }
.sections ul { padding-left: 1.3em; list-style: disc; }
.sections li + li { margin-top: .45rem; }
.providers dt { margin-top: 1rem; font-weight: 600; }
dd { margin-top: .15rem; }
.links { display: flex; flex-wrap: wrap; gap: .5rem 1.2rem; }
.related { margin-top: 3rem; padding-top: 1.25rem; border-top: 1px solid var(--line); }
.links a, dd a, .contents a:hover, h2 a:hover { color: var(--ember); text-decoration: underline; text-underline-offset: .2em; }
@media (max-width: 760px) {
  .document-grid { grid-template-columns: minmax(0, 1fr); }
  .contents { position: static; max-height: none; }
  .contents details { display: block; }
  .desktop-contents { display: none; }
  summary { cursor: pointer; padding: .6rem 0; }
}
</style>
