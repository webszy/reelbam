<script setup lang="ts">
const { user, credits, guest } = useVideoCredits()
const configured = useRuntimeConfig().public.clerkConfigured
const { open } = useLoginModal()
</script>
<template>
  <ClientOnly>
    <template v-if="user">
      <NuxtLink to="/my-creations">My Creations</NuxtLink>
      <span v-if="!guest" class="nav-credits">{{ credits ?? '—' }} Credits</span>
    </template>
  </ClientOnly>
  <ClientOnly v-if="configured">
    <AuthClerkActions />
    <template #fallback>
      <span role="status" aria-busy="true">Checking session…</span>
    </template>
  </ClientOnly>
  <UButton v-else-if="!user" class="nav-sign-in" @click="open()">Sign in</UButton>
</template>

<style scoped>
.nav-credits { white-space: nowrap; font-size: 12px; color: var(--brand-accent); }
</style>
