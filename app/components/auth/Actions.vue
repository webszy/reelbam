<script setup lang="ts">
const { user, credits } = useVideoCredits()
const configured = useRuntimeConfig().public.clerkConfigured
const { currentDestination, open } = useLoginModal()
</script>
<template>
  <ClientOnly>
    <template v-if="user">
      <NuxtLink to="/my-creations">My Creations</NuxtLink>
      <span class="nav-credits">{{ credits ?? '—' }} Credits</span>
    </template>
  </ClientOnly>
  <ClientOnly v-if="configured">
    <AuthClerkActions />
    <template #fallback>
      <NuxtLink :to="{ path: '/login', query: { returnTo: currentDestination } }" class="nav-sign-in">Sign in</NuxtLink>
    </template>
  </ClientOnly>
  <UButton v-else-if="!user" class="nav-sign-in" @click="open()">Sign in</UButton>
</template>

<style scoped>
.nav-credits { white-space: nowrap; font-size: 12px; }
</style>
