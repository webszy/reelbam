<script setup lang="ts">
import { useAuth, useClerk, useSignIn, useSignUp } from '@clerk/nuxt/composables'
import { SignIn } from '@clerk/nuxt/components'
import { googleRecoveryUrls, googleVerificationExpiry, isReturningGoogleSignIn } from '~/utils/google-sign-up-recovery'
import { loginCompletionUrl } from '~/utils/safe-return-to'

const props = defineProps<{ destination: string }>()
const { isLoaded, isSignedIn } = useAuth()
const clerk = useClerk()
const { signIn } = useSignIn()
const { signUp } = useSignUp()
const router = useRouter()
const completionUrl = computed(() => loginCompletionUrl(window.location.origin, props.destination).href)
// Clerk's Vue adapter detects an explicit withSignUp by its raw camelCase vnode key.
const signInOptions = { withSignUp: true, transferable: true }
const step = ref(window.location.hash.split('?')[0])
const expired = ref(false)
const callback = ref<'idle' | 'working' | 'failed'>('idle')
const starting = ref(false)
const error = ref('')
const ready = computed(() => isLoaded.value && !!clerk.value && !!signIn.value && !!signUp.value)
const loadingDelayed = ref(false)
watch(ready, (loaded, _, onCleanup) => {
  loadingDelayed.value = false
  if (loaded) return
  const timer = window.setTimeout(() => { loadingDelayed.value = true }, 15000)
  onCleanup(() => window.clearTimeout(timer))
}, { immediate: true })
function retryLoading() { window.location.reload() }
const onCallback = computed(() => step.value === '#/create/sso-callback' || step.value === '#/sso-callback')
const showRestart = computed(() => (onCallback.value && callback.value === 'failed')
  || (expired.value && (step.value === '#/create/protect-check' || step.value === '#/create/continue/protect-check')))

function syncStep() {
  step.value = window.location.hash.split('?')[0]
}
watch(router.currentRoute, syncStep)
onMounted(() => window.addEventListener('hashchange', syncStep))
onBeforeUnmount(() => window.removeEventListener('hashchange', syncStep))

watch(() => googleVerificationExpiry(signUp.value), (expiry, _, onCleanup) => {
  expired.value = expiry !== undefined && expiry <= Date.now()
  if (expiry === undefined || expired.value) return
  const timer = window.setTimeout(() => { expired.value = true }, expiry - Date.now())
  onCleanup(() => window.clearTimeout(timer))
}, { immediate: true })

watch([ready, isSignedIn, step, expired, () => signIn.value?.firstFactorVerification.status], async () => {
  if (!onCallback.value) {
    callback.value = 'idle'
    return
  }
  if (!ready.value || isSignedIn.value || !expired.value || callback.value !== 'idle') return
  if (!isReturningGoogleSignIn(new URL(window.location.href), signIn.value?.firstFactorVerification)) return
  // Let Clerk transfer this Google verification and enforce the new attempt's Protect requirements.
  // The prebuilt callback without an explicit resource would resume the expired sign-up first.
  callback.value = 'working'
  try {
    await clerk.value!.handleRedirectCallback(googleRecoveryUrls(new URL(window.location.href), props.destination).callback)
  } catch {
    error.value = 'Google sign-in could not be completed. Please try again.'
    callback.value = 'failed'
  }
}, { immediate: true })

async function restartGoogle() {
  if (starting.value || !signIn.value) return
  starting.value = true
  error.value = ''
  try {
    const { redirectUrl, redirectUrlComplete } = googleRecoveryUrls(new URL(window.location.href), props.destination)
    await signIn.value.authenticateWithRedirect({ strategy: 'oauth_google', redirectUrl, redirectUrlComplete })
  } catch {
    error.value = 'Could not open Google sign-in. Please try again.'
  } finally {
    starting.value = false
  }
}
</script>
<template>
  <section v-if="loadingDelayed && !ready" class="notice w-96 max-w-full space-y-4 bg-white p-6 pr-12" role="status">
    <p>Sign in is taking longer than expected. Check your connection and try again.</p>
    <UButton @click="retryLoading">Reload sign in</UButton>
  </section>
  <p v-else-if="!ready || (onCallback && callback === 'working')" role="status">Loading sign in…</p>
  <section v-else-if="!isSignedIn && showRestart" class="notice w-96 max-w-full space-y-4 bg-white p-6 pr-12">
    <p>{{ error || 'Your Google verification expired. Sign in again to start a new verification.' }}</p>
    <UButton :loading="starting" @click="restartGoogle">Continue with Google</UButton>
  </section>
  <SignIn
    v-else-if="!isSignedIn"
    routing="hash"
    v-bind="signInOptions"
    :force-redirect-url="completionUrl"
    :sign-up-force-redirect-url="completionUrl"
  />
</template>
