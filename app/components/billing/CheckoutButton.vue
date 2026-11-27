<script setup lang="ts">
import type { CreditPackKey } from '~~/shared/billing-catalog'
defineProps<{ productKey: CreditPackKey; describedBy?: string; available: boolean }>()
const config = useRuntimeConfig()
</script>
<template>
  <ClientOnly v-if="available && config.public.clerkConfigured">
    <BillingClerkCheckoutButton :product-key="productKey" :described-by="describedBy" />
    <template #fallback>
      <UButton disabled :aria-describedby="describedBy" aria-busy="true">Loading…</UButton>
    </template>
  </ClientOnly>
  <UButton v-else disabled :aria-describedby="describedBy" title="Purchases unavailable" trailing-icon="i-lucide-lock-keyhole">
    Buy credits
  </UButton>
</template>
