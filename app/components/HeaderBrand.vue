<script setup lang="ts">
defineProps<{
  background: 'light' | 'dark'
  height?: number
}>()
</script>

<template>
  <NuxtLink to="/" class="header-brand" aria-label="ReelBam home (Beta)">
    <BrandLogo :background="background" :height="height" compact-on-mobile />
    <span class="beta-badge">Beta</span>
  </NuxtLink>
</template>

<style scoped>
.header-brand {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  width: fit-content;
}

.beta-badge {
  padding: 3px 7px;
  border-radius: 999px;
  background: #a5edbd;
  color: #124c2b;
  font: 650 11px/1 var(--sans);
}
</style>
