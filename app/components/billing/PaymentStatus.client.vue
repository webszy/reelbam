<script setup lang="ts">
const props = defineProps<{ order: string }>()
const { user, refresh } = useVideoCredits(false)
const { result, details, recheck } = usePaymentConfirmation(user, toRef(props, 'order'))
// Sessions created before template returns were enabled can still land on Pricing.
watch(details, (order) => {
  if (order?.templateSlug) void navigateTo({ path: `/templates/${encodeURIComponent(order.templateSlug)}`, query: { order: order.orderId } }, { replace: true })
  else if (result.value === 'credits') void refresh(true)
})
const message = computed(() => {
  if (result.value === 'confirming') return 'Confirming your payment…'
  if (result.value === 'delayed') return 'Confirmation is taking longer than expected. Please check again shortly.'
  if (result.value === 'unavailable') return 'This order is unavailable for this account.'
  if (result.value === 'credits') return 'Payment confirmed. Your credits are ready.'
  if (result.value === 'legacy') return 'Payment confirmed.'
  return `Order status: ${details.value?.status}.`
})
</script>
<template>
  <section class="card">
    <h2>Payment status.</h2>
    <p role="status">{{ message }}</p>
    <UButton v-if="result === 'delayed'" @click="recheck">Check payment again</UButton>
    <UButton to="/pricing">Back to pricing</UButton>
  </section>
</template>
