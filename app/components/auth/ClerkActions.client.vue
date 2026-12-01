<script setup lang="ts">
import { useAuth } from '@clerk/nuxt/composables'
import { UserButton } from '@clerk/nuxt/components'
const { isLoaded, isSignedIn } = useAuth()
const { open } = useLoginModal()
</script>
<template>
  <UserButton v-if="isLoaded && isSignedIn" />
  <UButton v-else class="nav-sign-in" :disabled="!isLoaded" @click="open()">Sign in</UButton>
</template>
