<script setup lang="ts">
const config = useRuntimeConfig()
if (import.meta.server && !config.public.clerkConfigured) {
  const env = useRequestEvent()?.context.cloudflare?.env
  useState<string | null>('local-video-owner', () => env ? Reflect.get(env, Symbol.for('reelbam.localVideoOwner')) ?? null : null)
}
useHead({ titleTemplate: title => title ? `${title} · ${config.public.siteName}` : config.public.siteName })
useSeoMeta({ description: () => config.public.siteDescription, ogSiteName: () => config.public.siteName })
</script>
<template>
  <UApp><NuxtRouteAnnouncer /><AuthLoginModal /><NuxtLayout><NuxtPage /></NuxtLayout></UApp>
</template>
