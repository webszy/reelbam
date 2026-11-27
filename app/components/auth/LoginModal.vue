<script setup lang="ts">
const { isOpen, returnTo, close, resume } = useLoginModal()
onMounted(resume)
</script>
<template>
  <UModal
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
        <AuthLoginPanel :destination="returnTo" />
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

.sign-in-surface > :deep(p[role="status"]) {
  padding: 1rem 3.5rem 1rem 1rem;
  border-radius: 0.75rem;
  background: white;
  color: #334155;
}
</style>
