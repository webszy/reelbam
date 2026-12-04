<script setup lang="ts">
import { listFeaturedTemplates } from '~~/shared/templates'

const [featured] = listFeaturedTemplates()
const createHref = featured ? `/templates/${featured.slug}#create` : '/templates'
</script>

<template>
  <div class="exhibit-shell">
    <a class="exhibit-skip" href="#selected-film">Skip to video previews</a>
    <header class="exhibit-header">
      <NuxtLink class="exhibit-brand" to="/" aria-label="ReelBam home">
        <BrandLogo background="dark" compact-on-mobile />
      </NuxtLink>
      <nav class="exhibit-nav" aria-label="Main">
        <NuxtLink to="/" aria-current="page">Explore</NuxtLink>
        <NuxtLink to="/templates">Templates</NuxtLink>
        <NuxtLink to="/pricing">Pricing</NuxtLink>
      </nav>
      <div class="exhibit-account"><AuthActions /></div>
      <NuxtLink class="exhibit-create" :to="createHref">
        Start creating <span class="exhibit-arrow" aria-hidden="true" />
      </NuxtLink>
    </header>
    <slot />
  </div>
</template>

<style scoped>
.exhibit-shell {
  --margin: clamp(22px, 3.5vw, 64px);
  position: relative;
  isolation: isolate;
  min-height: 100svh;
  color: var(--paper);
  background: var(--screen);
  font-family: var(--sans);
  -webkit-font-smoothing: antialiased;
}
.exhibit-shell :deep(:focus-visible) { outline: 2px solid var(--ember); outline-offset: 4px; }
.exhibit-shell :deep(.exhibit-arrow) { position: relative; display: inline-block; width: 12px; height: 12px; flex: none; }
.exhibit-shell :deep(.exhibit-arrow)::before { content: ''; position: absolute; top: 1px; right: 1px; width: 8px; height: 8px; border: solid currentColor; border-width: 1.4px 1.4px 0 0; }
.exhibit-shell :deep(.exhibit-arrow)::after { content: ''; position: absolute; top: 1.5px; right: 1.5px; width: 13px; height: 1.4px; background: currentColor; transform: rotate(-45deg); transform-origin: right center; }
.exhibit-skip { position: absolute; left: var(--margin); top: -80px; z-index: 8; padding: 10px 16px; background: var(--paper); color: var(--screen); }
.exhibit-skip:focus { top: 12px; }
.exhibit-header {
  position: absolute;
  z-index: 5;
  inset: 0 0 auto;
  display: grid;
  grid-template-columns: 1fr auto 1fr auto;
  align-items: center;
  gap: clamp(14px, 2vw, 30px);
  padding: 22px var(--margin) 32px;
  background: linear-gradient(180deg, #101110e0, #10111090 48%, transparent 82%);
}
.exhibit-brand { display: inline-flex; align-items: center; width: fit-content; }
.exhibit-nav { display: flex; align-items: center; gap: clamp(18px, 2.4vw, 38px); }
.exhibit-nav a,
.exhibit-account :deep(a:where(:not(.nav-sign-in))),
.exhibit-account :deep(button:not(.cl-userButtonTrigger, .nav-sign-in)) {
  font: 500 12px/1.3 var(--sans);
  color: var(--subtle);
}
.exhibit-nav a { display: inline-flex; align-items: center; gap: 7px; min-height: 32px; }
.exhibit-nav [aria-current='page'],
.exhibit-nav a:hover,
.exhibit-account :deep(button:where(:not(.nav-sign-in)):hover) { color: var(--paper); }
.exhibit-nav [aria-current='page']::before { content: ''; width: 5px; height: 5px; background: var(--ember); border-radius: 50%; }
.exhibit-account { display: flex; align-items: center; justify-self: end; flex-wrap: wrap; gap: 8px; }
.exhibit-account :deep(button:not(.cl-userButtonTrigger, .nav-sign-in)) { padding: 8px 0; background: transparent; box-shadow: none; }
.exhibit-create { display: inline-flex; align-items: center; justify-content: center; justify-self: end; gap: 12px; min-height: 37px; padding: 0 16px; border-radius: 3px; background: var(--paper); color: var(--on-primary); font-size: 12px; font-weight: 600; }
.exhibit-create:hover { background: var(--primary-hover); }
.exhibit-account:has(.nav-sign-in) + .exhibit-create {
  background: var(--overlay);
  color: var(--paper);
  box-shadow: inset 0 0 0 1px var(--line);
  &:hover { background: var(--surface); }
}
@media (max-width: 650px) {
  .exhibit-header { grid-template-columns: 1fr auto; gap: 6px 15px; padding-block: 18px 24px; }
  .exhibit-create { grid-column: 2; grid-row: 1; min-height: 34px; padding-inline: 13px; }
  .exhibit-nav { grid-row: 2; grid-column: 1; gap: 19px; }
  .exhibit-account { grid-row: 2; grid-column: 2; }
  .exhibit-nav a,
  .exhibit-account :deep(button:not(.cl-userButtonTrigger, .nav-sign-in)) { font-size: 11px; }
}
</style>
