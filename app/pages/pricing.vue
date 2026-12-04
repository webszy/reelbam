<script setup lang="ts">
const route = useRoute()
const order = computed(() => typeof route.query.order === 'string' ? route.query.order : '')
const owner = useState<string | null>('video-session-user', () => null)
const sessionReady = useState('video-session-ready', () => false)
const configured = useRuntimeConfig().public.clerkConfigured
const { open: signIn } = useLoginModal()
const canonical = new URL('/pricing', useRuntimeConfig().public.siteUrl).href
useHead({ link: [{ rel: 'canonical', href: canonical }] })
const motionPaused = ref(false)

useSeoMeta({
  title: 'Pricing',
  description: 'One-time credit packs. Endless creative possibilities.',
  robots: () => order.value ? 'noindex, nofollow' : undefined,
})
</script>

<template>
  <div class="pricing-page" :class="{ 'motion-paused': motionPaused }">
    <div class="pricing-content container">
      <p v-if="route.query.checkout === 'cancel'" role="status">You left checkout. Choose the same pack to resume.</p>
      <div v-else-if="order" class="pricing-return">
        <BillingPaymentStatus v-if="owner" :key="`${owner}/${order}`" :order="order" />
        <p v-else-if="configured && !sessionReady" role="status">Checking your session…</p>
        <UButton v-else @click="signIn">Sign in to view your order</UButton>
      </div>

      <header class="pricing-hero">
        <div class="hero-copy">
          <p class="hero-kicker">FUEL YOUR IMAGINATION</p>
          <h1>Make more <em>reels.</em></h1>
          <p class="hero-subtitle">One-time credit packs. Endless creative possibilities.</p>
        </div>

        <div class="hero-art" aria-hidden="true">
          <div class="film-ribbon">
            <img
              src="/pricing/spectral-film.webp"
              srcset="/pricing/spectral-film-small.webp 720w, /pricing/spectral-film.webp 1440w"
              sizes="(max-width: 660px) 100vw, (max-width: 1150px) 64vw, 740px"
              alt=""
              width="1440"
              height="604"
              fetchpriority="high"
            >
          </div>
        </div>

        <button type="button" class="motion-control" @click="motionPaused = !motionPaused">
          <UIcon v-if="motionPaused" name="i-lucide-play" aria-hidden="true" />
          <UIcon v-else name="i-lucide-pause" aria-hidden="true" />
          {{ motionPaused ? 'Play motion' : 'Pause motion' }}
        </button>
      </header>

      <BillingPlans v-if="!order || route.query.checkout === 'cancel'" />
      <p class="pricing-note">No subscription required. Create at your own pace.</p>
      <BillingBenefits />
      <BillingFaq />
    </div>
  </div>
</template>

<style scoped>
@font-face {
  font-family: 'Exhibit Serif';
  src: url('/exhibition/playfair-display-latin.woff2') format('woff2');
  font-weight: 400 700;
  font-display: swap;
}
@font-face {
  font-family: 'Exhibit Sans';
  src: url('/assets/fonts/caa3a2e1cccd8315-s.p.09u27dqhyhd6.woff2') format('woff2');
  font-weight: 100 900;
  font-display: swap;
}
:global(main.container:has(> .pricing-page)) {
  display: grid;
  width: 100%;
  max-width: none;
  padding: 0;
}

.pricing-page {
  --pricing-serif: var(--serif, 'Exhibit Serif', Georgia, serif);
  --pricing-sans: var(--sans, 'Exhibit Sans', Arial, sans-serif);
  --pricing-paper: var(--paper, #f5f3ed);
  --pricing-motion: running;
  position: relative;
  isolation: isolate;
  display: grid;
  align-items: center;
  overflow: clip;
  background: #0c0c0e;
  color: var(--pricing-paper);
  font-family: var(--pricing-sans);
}
.pricing-page.motion-paused { --pricing-motion: paused; }
.pricing-page::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: -60px -4% auto;
  height: clamp(760px, 92vh, 1100px);
  pointer-events: none;
  background:
    radial-gradient(ellipse 38% 38% at 60% 32%, #a0472f4a, transparent),
    radial-gradient(ellipse 45% 52% at 89% 29%, #6a4d8a45, transparent),
    radial-gradient(ellipse 35% 34% at 14% 74%, #7a3b2c2e, transparent);
}
.pricing-content { padding-block: clamp(14px, 2.5vh, 36px) clamp(24px, 4vh, 48px); }
.pricing-hero {
  position: relative;
  display: grid;
  align-items: center;
  min-height: clamp(280px, 25vw, 360px);
  margin-bottom: clamp(18px, 2.8vw, 42px);
}
.hero-copy { position: relative; z-index: 1; width: fit-content; max-width: 48%; }
.hero-kicker {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--pricing-paper);
  font: 550 10px/1.4 var(--pricing-sans);
  letter-spacing: .18em;
}
.hero-kicker::before { content: ''; width: 27px; height: 2px; background: var(--ember, #ff7653); }
.pricing-hero h1 {
  margin: 13px 0 17px;
  color: var(--pricing-paper);
  font: 400 clamp(67px, 6.5vw, 96px)/.96 var(--pricing-serif);
  letter-spacing: -.058em;
}
.pricing-hero h1 em {
  display: block;
  color: #ffc5ac;
  font-family: Georgia, 'Times New Roman', serif;
  font-weight: 400;
}
.hero-subtitle { color: #c7c3c0; font-size: clamp(14px, 1.2vw, 17px); line-height: 1.5; text-wrap: pretty; }
.hero-art {
  position: absolute;
  z-index: 0;
  top: 50%;
  right: clamp(-85px, -4vw, -24px);
  width: min(69%, 740px);
  translate: 0 -50%;
  pointer-events: none;
  mix-blend-mode: screen;
  mask-image: linear-gradient(90deg, transparent, #000 11%, #000 96%, transparent);
}
.film-ribbon { position: relative; isolation: isolate; overflow: hidden; transform: rotate(-4deg); }
.film-ribbon img { display: block; width: 100%; height: auto; }
.film-ribbon::after {
  content: '';
  position: absolute;
  inset: 0 auto 0 -52%;
  width: 50%;
  background: linear-gradient(112deg, transparent 18%, #ffe4ceb8 48%, #e2daf25c 57%, transparent 79%);
  mix-blend-mode: overlay;
  pointer-events: none;
}
.hero-art::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: -18% -6%;
  pointer-events: none;
  background:
    radial-gradient(ellipse 42% 46% at 38% 50%, #ff8a5c66, transparent 70%),
    radial-gradient(ellipse 40% 44% at 72% 46%, #9b7bff55, transparent 70%);
  filter: blur(18px);
  opacity: .55;
}
.motion-control {
  position: absolute;
  z-index: 1;
  right: 0;
  bottom: 0;
  display: none;
  align-items: center;
  gap: 7px;
  min-height: 44px;
  padding-inline: 8px;
  color: #aaa7ad;
  font: 500 11px/1.3 var(--pricing-sans);
}
.motion-control > span { width: 13px; height: 13px; }
.motion-control:hover, .motion-control:focus-visible { color: var(--pricing-paper); }
.pricing-note { margin: 23px auto 0; color: #b1aeb2; text-align: center; font-size: 13px; line-height: 1.5; text-wrap: balance; }
.pricing-return { min-height: 102px; padding-block: 10px; }
.pricing-return :deep(.card) {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 4px 16px;
  padding: 16px 20px;
  background: #201a20;
}
.pricing-return :deep(h2) { margin: 0; font-size: 17px; }
.pricing-return :deep(p) { grid-column: 1; color: #c7c3c0; font-size: 14px; }
.pricing-return :deep(a) { grid-column: 2; grid-row: 1 / 3; }

@media (prefers-reduced-motion: no-preference) {
  .motion-control { display: inline-flex; }
  .pricing-page::before { animation: ambient-drift 14s ease-in-out infinite alternate; }
  .film-ribbon { animation: film-drift 9s ease-in-out infinite alternate; }
  .film-ribbon::after { animation: film-exposure 13s ease-in-out infinite; }
  .hero-art::before { animation: hero-glow 6s ease-in-out infinite alternate; }
  .pricing-page::before, .film-ribbon, .film-ribbon::after, .hero-art::before { animation-play-state: var(--pricing-motion); }
}
@keyframes ambient-drift {
  0% { transform: translate3d(0, 0, 0) scale(1); opacity: .8; }
  50% { transform: translate3d(-4%, 3%, 0) scale(1.08); opacity: 1; }
  100% { transform: translate3d(3%, -2%, 0) scale(1.12); opacity: 1; }
}
@keyframes film-drift {
  0% { transform: translate3d(-2.5%, 2%, 0) rotate(-6.5deg) scale(.98); }
  50% { transform: translate3d(1%, -1.5%, 0) rotate(-3deg) scale(1.03); }
  100% { transform: translate3d(2.5%, -3%, 0) rotate(-.5deg) scale(1.01); }
}
@keyframes film-exposure {
  0%, 12% { transform: translateX(0); }
  78%, 100% { transform: translateX(310%); }
}
@keyframes hero-glow {
  0% { opacity: .35; transform: scale(.94) translateX(-3%); }
  100% { opacity: .95; transform: scale(1.08) translateX(3%); }
}

@media (min-width: 661px) and (max-width: 920px) {
  .hero-subtitle { max-width: 28ch; }
  .hero-art { width: 64%; }
}
@media (max-width: 660px) {
  .pricing-content { padding-block: 26px; }
  .pricing-hero { min-height: 0; margin-bottom: 16px; }
  .hero-copy { max-width: 100%; }
  .pricing-hero h1 { margin: 12px 0 10px; font-size: clamp(43px, 9.7vw, 64px); line-height: 1.05; }
  .pricing-hero h1 em { display: inline; }
  .hero-subtitle { max-width: 38ch; }
  .hero-art {
    position: relative;
    top: auto;
    right: auto;
    justify-self: end;
    width: min(100%, 460px);
    margin: 4px -12px 0 0;
    translate: none;
  }
  .motion-control { bottom: -4px; }
  .pricing-note { margin-top: 20px; }
}
@media (max-width: 420px) {
  .pricing-return :deep(.card) { grid-template-columns: 1fr; gap: 6px; }
  .pricing-return :deep(a) { grid-area: auto; justify-self: start; }
}
</style>
