<script setup lang="ts">
const route = useRoute()
const templateStage = computed(() => /^\/(?:templates\/[^/]+|demo_templates)\/?$/.test(route.path))
const creations = computed(() => route.path === '/my-creations')
const libraryTheme = computed(() => /^\/(?:templates|pricing)\/?$/.test(route.path))
const dark = computed(() => libraryTheme.value || templateStage.value || creations.value)
const logoBackground = computed(() => dark.value ? 'dark' : 'light')
</script>
<template>
  <div :class="templateStage || creations ? 'generator-shell' : 'site-shell'">
    <header class="site-header" :class="{ 'site-header--dark': dark }">
      <div class="container header-inner">
        <NuxtLink class="brand" to="/" aria-label="ReelBam home">
          <BrandLogo :background="logoBackground" :height="23" compact-on-mobile />
        </NuxtLink>
        <nav class="nav" aria-label="Main"><NuxtLink to="/templates">Templates</NuxtLink><NuxtLink to="/pricing">Pricing</NuxtLink><AuthActions /></nav>
      </div>
    </header>
    <main :class="templateStage || creations ? 'generator-main' : 'container'"><slot /></main>
    <footer class="site-footer" :class="{ 'site-footer--dark': dark }">
      <div class="container footer-inner">
        <span class="footer-brand">© {{ new Date().getFullYear() }} <BrandLogo :background="logoBackground" :height="16" /></span>
        <nav class="nav" aria-label="Legal"><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/refund-policy">Refunds</NuxtLink></nav>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.generator-shell {
  display: flex;
  flex-direction: column;
  min-height: 100svh;
  background: var(--screen);
  color: var(--paper);
  color-scheme: dark;
  font-family: var(--sans);
  -webkit-font-smoothing: antialiased;
}
.generator-shell .container, .generator-main { width: min(1160px, calc(100% - clamp(32px, 6vw, 88px))); margin-inline: auto; }
.generator-shell .site-header { position: sticky; top: 0; z-index: 30; background: color-mix(in srgb, var(--screen) 90%, transparent); backdrop-filter: blur(12px); }
.generator-shell .header-inner { padding-block: 14px; }
.generator-main { flex: 1; }
.generator-main :deep(:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: 3px; }
@media (max-width: 600px) {
  .generator-shell .header-inner { gap: 8px; padding-block: 8px; }
  .generator-shell .header-inner .nav { gap: 8px; font-size: 13px; }
  .generator-shell .header-inner .nav a { display: inline-flex; align-items: center; min-height: 36px; }
}
</style>
