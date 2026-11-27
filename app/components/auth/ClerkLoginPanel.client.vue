<script setup lang="ts">
import { useAuth } from '@clerk/nuxt/composables'
import { SignIn } from '@clerk/nuxt/components'
const props = defineProps<{ destination: string }>()
const router = useRouter()
const loginUrl = computed(() => router.resolve({ path: '/login', query: { returnTo: props.destination } }).href)
const { isLoaded, isSignedIn } = useAuth()
const { close } = useLoginModal()
watch([isLoaded, isSignedIn], ([loaded, signedIn]) => {
  if (loaded && signedIn) { close(); void navigateTo(props.destination, { replace: true }) }
}, { immediate: true })
</script>
<template>
  <p v-if="!isLoaded" role="status">Loading sign in…</p>
  <SignIn
    v-else-if="!isSignedIn"
    routing="hash"
    :with-sign-up="true"
    :transferable="true"
    :sign-in-url="loginUrl"
    :sign-up-url="loginUrl"
    :force-redirect-url="destination"
    :sign-up-force-redirect-url="destination"
  />
</template>
