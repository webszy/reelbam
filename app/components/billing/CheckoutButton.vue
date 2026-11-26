<script setup lang="ts">
defineProps<{ priceCode: string; describedBy?: string }>()
const config = useRuntimeConfig()
</script>
<template>
  <ClientOnly v-if="config.public.clerkConfigured">
    <BillingClerkCheckoutButton :price-code="priceCode" :described-by="describedBy" />
    <template #fallback>
      <UButton disabled :aria-describedby="describedBy" aria-busy="true">Loading…</UButton>
    </template>
  </ClientOnly>
  <UButton v-else disabled :aria-describedby="describedBy" title="Purchases unavailable" trailing-icon="i-lucide-lock-keyhole">
    Buy credits
  </UButton>
</template>
