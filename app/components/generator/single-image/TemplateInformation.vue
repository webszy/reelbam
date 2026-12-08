<script setup lang="ts">
import {
  formatClockDuration,
  type SingleImageTemplatePageData,
  type TemplateExamplePair,
} from './types'

const props = defineProps<{
  pageData: SingleImageTemplatePageData
  templateName: string
}>()

const emit = defineEmits<{
  'scroll-to-generator': []
}>()

const activeExampleId = ref<string | null>(null)
const videoRefs = new Map<string, HTMLVideoElement>()

function openFaq(hash: string) {
  const id = hash.slice(1)
  if (!props.pageData.faqs?.some(item => item.id === id)) return
  const item = document.getElementById(id)
  if (item instanceof HTMLDetailsElement) {
    item.open = true
    item.querySelector('summary')?.focus({ preventScroll: true })
  }
}

const router = useRouter()
onMounted(() => openFaq(router.currentRoute.value.hash))
if (import.meta.client) {
  // Nuxt scrolls to the fragment after navigation, including repeat visits to the same URL.
  const remove = router.afterEach((to, from) => {
    if (to.path === from.path && to.hash && (to.hash !== from.hash || to.fullPath === from.fullPath)
      && to.fullPath === router.currentRoute.value.fullPath) openFaq(to.hash)
  })
  onBeforeUnmount(remove)
}

function registerVideo(id: string, el: Element | ComponentPublicInstance | null) {
  if (el instanceof HTMLVideoElement) {
    videoRefs.set(id, el)
  }
  else {
    videoRefs.delete(id)
  }
}

function toggleExample(item: TemplateExamplePair) {
  for (const [id, video] of videoRefs.entries()) {
    if (id !== item.id && !video.paused) {
      video.pause()
    }
  }
  const el = videoRefs.get(item.id)
  if (!el) return
  if (activeExampleId.value === item.id && !el.paused) {
    el.pause()
    activeExampleId.value = null
  }
  else {
    activeExampleId.value = item.id
    el.muted = true
    void el.play().catch(() => {
      activeExampleId.value = null
    })
  }
}

function pauseExample(id: string) {
  const el = videoRefs.get(id)
  if (el && !el.paused) {
    el.pause()
  }
  if (activeExampleId.value === id) {
    activeExampleId.value = null
  }
}

onBeforeUnmount(() => {
  for (const video of videoRefs.values()) {
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
  videoRefs.clear()
})
</script>

<template>
  <div class="template-landing-sections">
    <!-- 1. EXAMPLE OUTPUTS (Explicit Original Photo -> Generated Video Correspondence) -->
    <section
      v-if="pageData.examples?.length"
      class="landing-section"
      aria-labelledby="section-examples-title"
    >
      <div class="section-header">
        <div>
          <p class="section-kicker"><span aria-hidden="true" />EXAMPLE OUTPUTS</p>
          <h2 id="section-examples-title">Original photo <em>to generated video.</em></h2>
        </div>
        <p class="section-caption">Sample pairs demonstrating template motion · Tap or hover to preview</p>
      </div>

      <div class="examples-grid">
        <article
          v-for="item in pageData.examples"
          :key="item.id"
          class="pair-card"
          @pointerenter="$event.pointerType === 'mouse' && toggleExample(item)"
          @pointerleave="$event.pointerType === 'mouse' && pauseExample(item.id)"
        >
          <div class="pair-media-stage" @click="toggleExample(item)">
            <video
              :ref="el => registerVideo(item.id, el)"
              :src="item.generatedVideoUrl"
              :poster="item.generatedPosterUrl"
              muted
              loop
              playsinline
              preload="none"
              :aria-label="`${item.title} generated video example`"
            />

            <span class="media-badge">Template Example</span>

            <button
              type="button"
              class="media-play-btn"
              :aria-label="activeExampleId === item.id ? `Pause ${item.title}` : `Play ${item.title}`"
              @click.stop="toggleExample(item)"
            >
              <UIcon :name="activeExampleId === item.id ? 'i-lucide-pause' : 'i-lucide-play'" class="play-ico" aria-hidden="true" />
              <span>{{ formatClockDuration(item.durationSeconds) }}</span>
            </button>
          </div>

          <!-- Clear Original Photo -> Generated Video Footer Strip -->
          <div class="pair-correspondence">
            <img :src="item.originalImageUrl" :alt="`${item.title} original input photo`" loading="lazy">
            <div class="pair-meta">
              <span class="pair-flow">
                {{ item.originalLabel || 'Original Photo' }}
                <span class="flow-arrow" aria-hidden="true">→</span>
                Generated Video
              </span>
              <h3>{{ item.title }}</h3>
            </div>
          </div>
        </article>
      </div>
    </section>

    <!-- 2. HOW IT WORKS -->
    <section
      v-if="pageData.howItWorks?.length"
      class="landing-section"
      aria-labelledby="section-howto-title"
    >
      <div class="section-header">
        <div>
          <p class="section-kicker"><span aria-hidden="true" />HOW IT WORKS</p>
          <h2 id="section-howto-title">Three steps. <em>Zero prompt writing.</em></h2>
        </div>
      </div>

      <ol class="steps-grid">
        <li v-for="(step, idx) in pageData.howItWorks" :key="step.title" class="step-card">
          <span class="step-numeral" aria-hidden="true">{{ String(idx + 1).padStart(2, '0') }}</span>
          <h3>{{ step.title }}</h3>
          <p>{{ step.body }}</p>
        </li>
      </ol>
    </section>

    <!-- 3. IMAGE REQUIREMENTS -->
    <section
      v-if="pageData.imageRequirements"
      class="landing-section"
      aria-labelledby="section-requirements-title"
    >
      <div class="requirements-split">
        <div class="req-content">
          <p class="section-kicker"><span aria-hidden="true" />IMAGE REQUIREMENTS</p>
          <h2 id="section-requirements-title">{{ pageData.imageRequirements.title }}</h2>
          <p v-if="pageData.imageRequirements.subtitle" class="req-lede">
            {{ pageData.imageRequirements.subtitle }}
          </p>

          <div class="req-columns">
            <div class="req-box">
              <h3 class="req-heading is-good">Recommended</h3>
              <ul>
                <li v-for="item in pageData.imageRequirements.recommended" :key="item">{{ item }}</li>
              </ul>
            </div>

            <div class="req-box">
              <h3 class="req-heading is-avoid">Avoid</h3>
              <ul>
                <li v-for="item in pageData.imageRequirements.avoid" :key="item">{{ item }}</li>
              </ul>
            </div>
          </div>
        </div>

        <figure v-if="pageData.imageRequirements.sampleImageUrl" class="req-sample-figure">
          <div class="req-sample-frame">
            <img :src="pageData.imageRequirements.sampleImageUrl" alt="Sample input photo example" loading="lazy">
            <span class="sample-label-pill">Sample Input</span>
          </div>
          <figcaption v-if="pageData.imageRequirements.sampleCaption">
            {{ pageData.imageRequirements.sampleCaption }}
          </figcaption>
        </figure>
      </div>
    </section>

    <!-- 4. RELATED TEMPLATES (Navigates to Dedicated Pages — Never Switches In-Page) -->
    <section
      v-if="pageData.relatedTemplates?.length"
      class="landing-section"
      aria-labelledby="section-related-title"
    >
      <div class="section-header">
        <div>
          <p class="section-kicker"><span aria-hidden="true" />RELATED TEMPLATES</p>
          <h2 id="section-related-title">Explore more <em>templates.</em></h2>
        </div>
        <NuxtLink to="/templates" class="all-templates-link">
          <span>View all templates</span>
          <UIcon name="i-lucide-arrow-up-right" class="link-ico" aria-hidden="true" />
        </NuxtLink>
      </div>

      <ul class="related-list">
        <li v-for="rel in pageData.relatedTemplates" :key="rel.id">
          <NuxtLink :to="rel.href" class="related-item">
            <div class="related-frame">
              <img :src="rel.posterUrl" :alt="rel.name" loading="lazy">
              <span v-if="rel.creditsCost" class="related-credits">{{ rel.creditsCost }} Credits</span>
            </div>
            <span class="related-category">{{ rel.category }}</span>
            <h3>{{ rel.name }}</h3>
          </NuxtLink>
        </li>
      </ul>
    </section>

    <!-- 5. FAQ -->
    <section
      v-if="pageData.faqs?.length"
      class="landing-section"
      aria-labelledby="section-faq-title"
    >
      <div class="faq-layout">
        <div class="faq-head">
          <p class="section-kicker"><span aria-hidden="true" />FAQ</p>
          <h2 id="section-faq-title">Questions &amp; <em>answers.</em></h2>
          <button type="button" class="back-top-btn" @click="emit('scroll-to-generator')">
            <span>Create with {{ templateName }}</span>
            <UIcon name="i-lucide-arrow-up" class="up-ico" aria-hidden="true" />
          </button>
        </div>

        <div class="faq-list">
          <details v-for="item in pageData.faqs" :id="item.id" :key="item.id" class="faq-item" name="template-faq">
            <summary>
              <span>{{ item.question }}</span>
              <span class="faq-icon" aria-hidden="true" />
            </summary>
            <div class="faq-answer">
              <p>{{ item.answer }} <NuxtLink v-if="item.link" :to="item.link.href" target="_blank" rel="noopener">{{ item.link.text }}</NuxtLink></p>
            </div>
          </details>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.template-landing-sections {
  display: grid;
}

.landing-section {
  padding-block: clamp(48px, 6vw, 80px);
  border-top: 1px solid rgb(245 243 237 / 10%);
}

.section-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px 24px;
  margin-bottom: clamp(24px, 3vw, 38px);
}

.section-kicker {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 8px;
  color: var(--subtle, #c5c3bb);
  font: 600 10.5px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.18em;
  text-transform: uppercase;
}

.section-kicker span {
  width: 20px;
  height: 2px;
  background: var(--brand-accent, #f86a24);
}

.landing-section h2 {
  margin: 0;
  color: var(--paper, #f5f3ed);
  font: 400 clamp(28px, 3.2vw, 44px)/1.06 var(--serif, 'Exhibit Serif', Georgia, serif);
  letter-spacing: -0.04em;
}

.landing-section h2 em {
  color: #ffc5ac;
  font-family: Georgia, var(--serif, 'Exhibit Serif', serif);
  font-style: italic;
  font-weight: 400;
}

.section-caption {
  margin: 0;
  color: var(--muted, #a4a59b);
  font: 450 12.5px/1.4 var(--sans, 'Exhibit Sans', sans-serif);
}

/* 1. Example Outputs */
.examples-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: clamp(16px, 2vw, 24px);
}

.pair-card {
  display: grid;
  gap: 10px;
}

.pair-media-stage {
  position: relative;
  aspect-ratio: 9 / 16;
  border-radius: 12px;
  overflow: hidden;
  background: #0b0c0b;
  border: 1px solid rgb(245 243 237 / 12%);
  cursor: pointer;
}

.pair-media-stage video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.media-badge {
  position: absolute;
  top: 10px;
  left: 10px;
  padding: 4px 9px;
  border-radius: 999px;
  background: rgb(14 15 14 / 76%);
  border: 1px solid rgb(245 243 237 / 16%);
  color: var(--paper, #f5f3ed);
  font: 600 10px/1.1 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  backdrop-filter: blur(8px);
}

.media-play-btn {
  position: absolute;
  right: 10px;
  bottom: 10px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 10px;
  border-radius: 999px;
  background: rgb(14 15 14 / 78%);
  border: 1px solid rgb(245 243 237 / 20%);
  color: var(--paper, #f5f3ed);
  font: 600 11px/1 var(--sans, 'Exhibit Sans', sans-serif);
  font-variant-numeric: tabular-nums;
  backdrop-filter: blur(8px);
}

.play-ico {
  width: 12px;
  height: 12px;
}

.pair-correspondence {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  padding: 8px 10px 8px 8px;
  border-radius: 10px;
  border: 1px solid rgb(245 243 237 / 10%);
  background: var(--surface, #191a18);
}

.pair-correspondence img {
  width: 38px;
  height: 48px;
  border-radius: 5px;
  object-fit: cover;
  display: block;
}

.pair-meta {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.pair-flow {
  color: var(--muted, #a4a59b);
  font: 550 10.5px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.04em;
}

.flow-arrow {
  color: var(--brand-accent, #f86a24);
  padding-inline: 2px;
}

.pair-meta h3 {
  margin: 0;
  color: var(--paper, #f5f3ed);
  font: 600 13.5px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 2. How It Works */
.steps-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: clamp(20px, 3vw, 36px);
  margin: 0;
  padding: 0;
  list-style: none;
}

.step-card {
  display: grid;
  align-content: start;
  gap: 9px;
  padding-top: 16px;
  border-top: 1px solid rgb(245 243 237 / 14%);
}

.step-numeral {
  color: var(--brand-accent, #f86a24);
  font: italic 400 26px/1 var(--serif, 'Exhibit Serif', Georgia, serif);
}

.step-card h3 {
  margin: 0;
  color: var(--paper, #f5f3ed);
  font: 600 16px/1.3 var(--sans, 'Exhibit Sans', sans-serif);
}

.step-card p {
  margin: 0;
  color: var(--subtle, #c5c3bb);
  font: 450 14px/1.58 var(--sans, 'Exhibit Sans', sans-serif);
}

/* 3. Image Requirements */
.requirements-split {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(210px, 280px);
  gap: clamp(24px, 4vw, 56px);
  align-items: center;
}

.req-lede {
  margin: 10px 0 0;
  color: var(--subtle, #c5c3bb);
  font: 450 14.5px/1.55 var(--sans, 'Exhibit Sans', sans-serif);
}

.req-columns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-top: 22px;
}

.req-box {
  padding: 16px;
  border-radius: 12px;
  border: 1px solid rgb(245 243 237 / 10%);
  background: var(--surface, #191a18);
}

.req-heading {
  margin: 0 0 10px;
  font: 650 13px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.req-heading.is-good { color: #86efac; }
.req-heading.is-avoid { color: #fda4af; }

.req-box ul {
  display: grid;
  gap: 8px;
  margin: 0;
  padding-left: 16px;
  color: var(--subtle, #c5c3bb);
  font: 450 13.5px/1.48 var(--sans, 'Exhibit Sans', sans-serif);
}

.req-sample-figure {
  margin: 0;
  display: grid;
  gap: 8px;
}

.req-sample-frame {
  position: relative;
  aspect-ratio: 3 / 4;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid rgb(245 243 237 / 16%);
  background: #0c0d0c;
}

.req-sample-frame img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.sample-label-pill {
  position: absolute;
  top: 10px;
  left: 10px;
  padding: 4px 9px;
  border-radius: 999px;
  background: rgb(14 15 14 / 80%);
  border: 1px solid rgb(245 243 237 / 18%);
  color: var(--paper, #f5f3ed);
  font: 600 10px/1.1 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.req-sample-figure figcaption {
  color: var(--muted, #a4a59b);
  font: 450 11.5px/1.4 var(--sans, 'Exhibit Sans', sans-serif);
  text-align: center;
}

/* 4. Related Templates */
.all-templates-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--paper, #f5f3ed);
  font: 600 13px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  text-decoration: none;
}
.all-templates-link:hover {
  color: #ffb894;
}
.link-ico {
  width: 15px;
  height: 15px;
  color: var(--brand-accent, #f86a24);
}

.related-list {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: clamp(16px, 2vw, 24px);
  margin: 0;
  padding: 0;
  list-style: none;
}

.related-item {
  display: grid;
  gap: 6px;
  color: var(--paper, #f5f3ed);
  text-decoration: none;
}

.related-frame {
  position: relative;
  aspect-ratio: 9 / 16;
  border-radius: 10px;
  overflow: hidden;
  background: #141513;
  border: 1px solid rgb(245 243 237 / 12%);
}

.related-frame img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 240ms ease;
}

.related-item:hover .related-frame img {
  transform: scale(1.025);
}

.related-credits {
  position: absolute;
  left: 10px;
  bottom: 10px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgb(14 15 14 / 78%);
  color: var(--paper, #f5f3ed);
  font: 600 10.5px/1.1 var(--sans, 'Exhibit Sans', sans-serif);
  backdrop-filter: blur(8px);
}

.related-category {
  color: var(--muted, #a4a59b);
  font: 600 10px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.related-item h3 {
  margin: 0;
  font: 400 21px/1.2 var(--serif, 'Exhibit Serif', Georgia, serif);
  letter-spacing: -0.025em;
}

/* 5. FAQ */
.faq-layout {
  display: grid;
  grid-template-columns: minmax(0, 4fr) minmax(0, 7fr);
  gap: clamp(24px, 4.5vw, 64px);
  align-items: start;
}

.back-top-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  margin-top: 20px;
  padding: 0 16px;
  border-radius: 9px;
  border: 1px solid var(--brand-accent, #f86a24);
  background: var(--brand-accent, #f86a24);
  color: #101110;
  font: 650 13px/1 var(--sans, 'Exhibit Sans', sans-serif);
}
.back-top-btn:hover {
  background: #ff7a36;
}
.up-ico {
  width: 15px;
  height: 15px;
}

.faq-list {
  border-top: 1px solid rgb(245 243 237 / 12%);
}

.faq-item {
  scroll-margin-top: 5rem;
  border-bottom: 1px solid rgb(245 243 237 / 12%);
}

@media (prefers-reduced-motion: no-preference) {
  :global(html:has(.faq-item[open] > summary:focus)) { scroll-behavior: smooth; }
}

.faq-item summary:focus-visible,
.faq-answer a:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.faq-answer a { text-decoration: underline; text-underline-offset: .16em; }

.faq-item summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 56px;
  padding: 13px 2px;
  color: var(--paper, #f5f3ed);
  font: 550 15px/1.4 var(--sans, 'Exhibit Sans', sans-serif);
  cursor: pointer;
  list-style: none;
}

.faq-item summary::-webkit-details-marker {
  display: none;
}

.faq-icon {
  position: relative;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid rgb(245 243 237 / 18%);
  flex: none;
}

.faq-icon::before,
.faq-icon::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 9px;
  height: 1.5px;
  background: currentColor;
  translate: -50% -50%;
}

.faq-icon::after {
  rotate: 90deg;
}

.faq-item[open] .faq-icon {
  border-color: rgb(248 106 36 / 55%);
  color: var(--brand-accent, #f86a24);
}
.faq-item[open] .faq-icon::after {
  rotate: 0deg;
}

.faq-answer {
  padding: 0 32px 18px 2px;
}

.faq-answer p {
  margin: 0;
  color: var(--subtle, #c5c3bb);
  font: 450 14px/1.62 var(--sans, 'Exhibit Sans', sans-serif);
}

@media (max-width: 900px) {
  .examples-grid,
  .related-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .steps-grid,
  .requirements-split,
  .faq-layout {
    grid-template-columns: 1fr;
  }
  .req-sample-figure {
    max-width: 260px;
  }
}

@media (max-width: 580px) {
  .examples-grid,
  .related-list,
  .req-columns {
    grid-template-columns: 1fr;
  }
}

@media (prefers-reduced-motion: reduce) {
  .related-frame img {
    transition: none;
  }
  .related-item:hover .related-frame img {
    transform: none;
  }
}
</style>
