<script setup lang="ts">
import { useAuth } from '@clerk/nuxt/composables'
import type { CreditPackKey } from '~~/shared/billing-catalog'
const route = useRoute()
const props = defineProps<{ productKey: CreditPackKey; describedBy?: string }>()
const { isLoaded, isSignedIn } = useAuth()
const config = useRuntimeConfig()
const { open } = useLoginModal()
const { pending, message, continuationUrl, openCheckout } = useBillingCheckout()
async function checkout() {
  if (!isSignedIn.value) { open(); return }
  const slug = route.query.template
  await openCheckout({ productKey: props.productKey, ...(typeof slug === 'string' ? { returnTemplateSlug: slug } : {}) })
}
</script>
<template>
  <UButton
    :loading="pending"
    :disabled="!isLoaded || !config.public.stripePaymentEnabled"
    :aria-busy="pending || !isLoaded"
    :aria-describedby="describedBy"
    :trailing-icon="config.public.stripePaymentEnabled ? undefined : 'i-lucide-lock-keyhole'"
    :title="config.public.stripePaymentEnabled ? undefined : 'Purchases unavailable'"
    @click="checkout"
  >
    Buy credits
    <template v-if="config.public.stripePaymentEnabled" #trailing>
      <img src="/pricing/stripe-wordmark.svg" width="43" height="18" alt="">
    </template>
  </UButton>
  <a v-if="continuationUrl" :href="continuationUrl" target="_blank" rel="noopener noreferrer" class="underline">Continue to Stripe Checkout ↗</a>
  <p v-if="message" role="alert" class="error">{{ message }}</p>
</template>
