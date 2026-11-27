<script setup lang="ts">
const configured = useRuntimeConfig().public.clerkConfigured
const { open } = useLoginModal()
</script>
<template>
  <ClientOnly v-if="configured">
    <AuthClerkActions />
    <template #fallback>
      <NuxtLink to="/login" class="nav-sign-in">Sign in</NuxtLink>
    </template>
  </ClientOnly>
  <UButton v-else class="nav-sign-in" @click="open()">Sign in</UButton>
</template>
