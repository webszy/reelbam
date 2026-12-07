<script setup lang="ts">
import { legalPolicies } from '~/utils/legal-policies'

const route = useRoute()
const templateStage = computed(() => /^\/(?:templates\/[^/]+|demo_templates)\/?$/.test(route.path))
const legal = computed(() => Object.values(legalPolicies).some(item => item.path === route.path.replace(/\/$/, '')))
const creations = computed(() => route.path === '/my-creations')
const libraryTheme = computed(() => /^\/(?:templates|pricing)\/?$/.test(route.path))
const darkShell = computed(() => templateStage.value || creations.value || legal.value)
const dark = computed(() => libraryTheme.value || darkShell.value)
const logoBackground = computed(() => dark.value ? 'dark' : 'light')
</script>
<template>
  <div :class="darkShell ? 'generator-shell' : 'site-shell'">
    <header class="site-header" :class="{ 'site-header--dark': dark }">
      <div class="container header-inner">
        <HeaderBrand :background="logoBackground" :height="23" />
        <nav class="nav" aria-label="Main"><NuxtLink to="/templates">Templates</NuxtLink><NuxtLink to="/pricing">Pricing</NuxtLink><AuthActions /></nav>
      </div>
    </header>
    <main :class="darkShell ? 'generator-main' : 'container'"><slot /></main>
    <footer class="site-footer" :class="{ 'site-footer--dark': dark }">
      <div class="container footer-inner">
        <span class="footer-brand">© {{ new Date().getFullYear() }} <BrandLogo :background="logoBackground" :height="16" /></span>
        <LegalFooterLinks />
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
