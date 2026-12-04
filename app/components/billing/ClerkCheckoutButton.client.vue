<script setup lang="ts">
import { useAuth } from '@clerk/nuxt/composables'
import type { CreditPackKey } from '~~/shared/billing-catalog'
const route = useRoute()
const props = defineProps<{ productKey: CreditPackKey; describedBy?: string }>()
const { isLoaded, isSignedIn } = useAuth()
const config = useRuntimeConfig()
const { open } = useLoginModal()
const { pending, message, openCheckout } = useBillingCheckout()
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
    :trailing-icon="config.public.stripePaymentEnabled ? 'i-lucide-arrow-up-right' : 'i-lucide-lock-keyhole'"
    :title="config.public.stripePaymentEnabled ? undefined : 'Purchases unavailable'"
    @click="checkout"
  >
    Buy credits
  </UButton>
  <p v-if="message" role="alert" class="error">{{ message }}</p>
</template>
