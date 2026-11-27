<script setup lang="ts">
const route = useRoute()
const templateStage = computed(() => /^\/(?:templates\/[^/]+|demo_templates)\/?$/.test(route.path))
const libraryTheme = computed(() => /^\/(?:templates|pricing)\/?$/.test(route.path))
const logoBackground = computed(() => libraryTheme.value || templateStage.value ? 'dark' : 'light')
</script>
<template>
  <div class="site-shell" :class="{ 'site-shell--template': templateStage }">
    <header class="site-header" :class="{ 'site-header--dark': libraryTheme }">
      <div class="container header-inner">
        <NuxtLink class="brand" to="/" aria-label="ReelBam home">
          <BrandLogo :background="logoBackground" :height="23" compact-on-mobile />
        </NuxtLink>
        <nav class="nav" aria-label="Main"><NuxtLink to="/templates">Templates</NuxtLink><NuxtLink to="/pricing">Pricing</NuxtLink><AuthActions /></nav>
      </div>
    </header>
    <main :class="templateStage ? 'template-main' : 'container'"><slot /></main>
    <footer class="site-footer" :class="{ 'site-footer--dark': libraryTheme }">
      <div class="container footer-inner">
        <span class="footer-brand">© {{ new Date().getFullYear() }} <BrandLogo :background="logoBackground" :height="16" /></span>
        <nav class="nav" aria-label="Legal"><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/refund-policy">Refunds</NuxtLink></nav>
      </div>
    </footer>
  </div>
</template>
