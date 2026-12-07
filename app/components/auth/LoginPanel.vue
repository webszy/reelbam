<script setup lang="ts">
withDefaults(defineProps<{ destination?: string }>(), { destination: '/' })
const configured = useRuntimeConfig().public.clerkConfigured
</script>
<template>
  <ClientOnly v-if="configured">
    <AuthClerkLoginPanel :destination="destination" />
    <template #fallback><p role="status">Loading sign in…</p></template>
  </ClientOnly>
  <p v-else class="notice" role="status">Sign in is not available yet. Please try again later.</p>
  <nav class="auth-policies" aria-label="Account policies">
    <NuxtLink to="/terms" target="_blank" rel="noopener">Terms of Service</NuxtLink>
    <NuxtLink to="/privacy" target="_blank" rel="noopener">Privacy Policy</NuxtLink>
  </nav>
</template>

<style scoped>
.auth-policies { display: flex; justify-content: center; gap: 1rem; padding: .65rem; background: white; color: #475569; font-size: .85rem; }
.auth-policies a { text-decoration: underline; }
</style>
