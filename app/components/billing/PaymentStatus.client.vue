<script setup lang="ts">
import type { BillingOrderStatusResponse } from '~~/server/types/api'
const props = defineProps<{ order: string }>()
const { user, refresh } = useVideoCredits(false)
const templateSlug = ref<string | null>(null)
const status = ref('Confirming your payment…')
const order = props.order
const request = new AbortController()
let timer: ReturnType<typeof setTimeout> | undefined
let stopped = false
let started = Date.now()
const delayed = ref(false)
function recheck() {
  delayed.value = false
  started = Date.now()
  void poll()
}
async function poll() {
  if (!order) { status.value = 'This link does not contain an order.'; return }
  try {
    const result = await $fetch<BillingOrderStatusResponse>(`/api/billing/orders/${encodeURIComponent(order)}`, { signal: request.signal })
    if (stopped) return
    if (!result.success) throw new Error(result.code)
    const data = result.data
    templateSlug.value = data.productType === 'single_generation' || (data.status === 'paid' && data.fulfillment === 'fulfilled') ? data.templateSlug : null
    if (data.status === 'paid' && data.fulfillment === 'pending') {
      status.value = 'Payment received. Your purchase is being applied.'
    } else if (data.status !== 'pending') {
      if (data.status === 'paid') {
        status.value = data.generationState === 'consumed' ? 'Your paid generation is complete.'
          : data.generationState === 'reserved' ? 'Your one-time entitlement is assigned to an existing task.'
          : data.productType === 'single_generation' ? 'Payment confirmed. Your one-time template entitlement is ready.'
          : data.fulfillment === 'legacy' ? 'Payment confirmed.' : 'Payment confirmed. Your credits are ready.'
        void refresh(true)
      } else status.value = `Order status: ${data.status}.`
      try {
        const link = `reelbam:order:${user.value}:${order}`
        const intent = JSON.parse(sessionStorage.getItem(link) ?? 'null')
        if (intent?.storage?.startsWith(`reelbam:checkout:${user.value}:`) && sessionStorage.getItem(intent.storage) === intent.key) sessionStorage.removeItem(intent.storage)
        sessionStorage.removeItem(link)
      } catch { /* The verified order remains readable with browser storage disabled. */ }
      return
    } else status.value = 'Your payment is still being confirmed. This can take a moment.'
  } catch (error) {
    if (stopped) return
    const code = (error as { status?: number }).status
    if (code === 401 || code === 404) {
      status.value = code === 401 ? 'Sign in to view this order.' : 'This order is unavailable for this account.'
      return
    }
    status.value = 'We couldn’t confirm the payment yet. Checking again…'
  }
  if (stopped) return
  if (Date.now() - started >= 120000) { delayed.value = true; status.value = 'Confirmation is taking longer than expected. Please check again shortly.'; return }
  timer = setTimeout(poll, 2000)
}
onMounted(poll)
onBeforeUnmount(() => { stopped = true; request.abort(); clearTimeout(timer) })
</script>
<template><section class="card"><h2>Payment status.</h2><p role="status">{{ status }}</p><UButton v-if="delayed" @click="recheck">Check payment again</UButton><UButton v-if="templateSlug" :to="{ path: `/templates/${templateSlug}`, query: { order } }">Return to template</UButton><UButton v-else to="/pricing">Back to pricing</UButton></section></template>
