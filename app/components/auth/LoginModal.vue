<script setup lang="ts">
import { reconcileLoginPhotos } from '~/utils/video-draft'
import { useAuth } from '@clerk/nuxt/composables'

const { isOpen, isLoginPage, destination, currentDestination, close, restore, syncSession } = useLoginModal()
const router = useRouter()
const auth = import.meta.client && useRuntimeConfig().public.clerkConfigured ? useAuth() : null

const sessionUser = useState<string | null>('video-session-user', () => null)
const sessionReady = useState('video-session-ready', () => false)
onMounted(() => {
  restore()
  if (auth) watch([auth.isLoaded, auth.isSignedIn, auth.userId], ([loaded, signedIn, id]) => {
    const owner = loaded && signedIn ? id ?? null : null
    if (loaded) reconcileLoginPhotos(owner, destination.value ? router.resolve(destination.value).path : null)
    sessionReady.value = loaded
    sessionUser.value = owner
  }, { immediate: true, flush: 'sync' })
  watch(
    [router.currentRoute, () => auth?.isLoaded.value ?? true, () => !!sessionUser.value],
    ([, loaded, signedIn]) => syncSession(loaded, signedIn),
    { immediate: true },
  )
})
</script>
<template>
  <UModal
    v-if="!isLoginPage"
    :open="isOpen"
    title="Sign in to ReelBam"
    scrollable
    :ui="{
      overlay: 'z-50 bg-transparent backdrop-blur-md',
      content: 'w-fit min-w-0 max-w-full divide-y-0 rounded-none bg-transparent shadow-none ring-0',
    }"
    @update:open="value => { if (!value) close() }"
  >
    <template #content>
      <div class="sign-in-surface relative min-h-13 min-w-13">
        <AuthLoginPanel :destination="currentDestination" />
        <div class="sign-in-loading grid min-h-40 w-96 max-w-full place-items-center rounded-xl bg-white" role="status">
          <span class="size-7 rounded-full border-2 border-slate-200 border-t-slate-700 motion-safe:animate-spin" aria-hidden="true" />
          <span class="sr-only">Loading sign in…</span>
        </div>
        <button
          type="button"
          aria-label="Close sign in"
          class="absolute end-1 top-1 z-10 grid size-11 place-items-center rounded-full bg-white text-slate-600 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-blue-600"
          @click="close"
        >
          <UIcon name="i-lucide-x" class="size-5" aria-hidden="true" />
        </button>
      </div>
    </template>
  </UModal>
</template>

<style scoped>
.sign-in-surface :deep(.cl-rootBox),
.sign-in-surface :deep(.cl-cardBox) {
  max-width: 100%;
}

/* Clerk mounts the form after its auth state is ready. */
.sign-in-surface:has(form, .cl-cardBox:not(:empty), .notice, [role="alert"]:not(:empty)) > .sign-in-loading,
.sign-in-surface > :deep(p[role="status"]:not(.notice)) {
  display: none;
}

.sign-in-surface > :deep(p.notice) {
  padding: 1rem 3.5rem 1rem 1rem;
  border-radius: 0.75rem;
  background: white;
  color: #334155;
}
</style>
