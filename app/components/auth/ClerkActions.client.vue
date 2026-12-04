<script setup lang="ts">
import { useAuth } from '@clerk/nuxt/composables'
import { UserButton } from '@clerk/nuxt/components'
const { isLoaded, isSignedIn } = useAuth()
const { open } = useLoginModal()
</script>
<template>
  <span v-if="!isLoaded" role="status" aria-busy="true">Checking session…</span>
  <UserButton v-else-if="isSignedIn" />
  <UButton v-else class="nav-sign-in" @click="open()">Sign in</UButton>
</template>
