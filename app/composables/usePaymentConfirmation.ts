import type { BillingOrderStatusData, BillingOrderStatusResponse } from '~~/server/types/api'
import { checkoutUpdates, clearCheckoutIntent } from '~/utils/checkout-intent'

export type PaymentResult = 'confirming' | 'delayed' | 'once' | 'credits' | 'reserved' | 'consumed'
  | 'saved' | 'failed' | 'expired' | 'refunded' | 'partially_refunded' | 'unavailable' | 'legacy'

function paymentResult(order: BillingOrderStatusData): PaymentResult {
  if (order.status !== 'paid') return order.status === 'pending' ? 'confirming' : order.status
  if (order.fulfillment === 'legacy') return 'legacy'
  if (order.fulfillment !== 'fulfilled') return 'confirming'
  if (order.productType === 'credit_pack' && order.credits) return 'credits'
  if (order.productType === 'single_generation' && order.generation) {
    if (order.generationState === 'unavailable') return 'saved'
    if (order.generationState === 'available') return order.generation.compatible ? 'once' : 'saved'
    if (order.generationState === 'reserved' || order.generationState === 'consumed') return order.generationState
  }
  return 'confirming'
}

/** One bounded, read-only polling cycle per mounted return view. */
export function usePaymentConfirmation(owner: Ref<string | null>, order: Ref<string>, template?: string) {
  const result = ref<PaymentResult>('confirming')
  const details = shallowRef<BillingOrderStatusData | null>(null)
  const attempt = ref(0)
  function recheck() { attempt.value++ }

  onMounted(() => watch([owner, order, attempt], ([user, id], _, cleanup) => {
    details.value = null
    result.value = 'confirming'
    if (!user || !id) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let interval = 2000
    const deadline = setTimeout(() => {
      stop()
      result.value = 'delayed'
    }, 60000)
    function stop() {
      controller.abort()
      clearTimeout(timer)
      clearTimeout(deadline)
    }
    cleanup(stop)
    async function poll() {
      try {
        const response = await $fetch<BillingOrderStatusResponse>(`/api/billing/orders/${encodeURIComponent(id)}`, {
          retry: 0, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        })
        if (controller.signal.aborted) return
        if (!response.success) throw new Error('Order read failed')
        const data = response.data
        if (data.orderId !== id || (template && data.templateSlug !== template)) {
          result.value = 'unavailable'
          stop()
          return
        }
        details.value = data
        result.value = paymentResult(data)
        if (result.value !== 'confirming') {
          stop()
          clearCheckoutIntent(user!, id)
          if ('BroadcastChannel' in window) {
            const updates = new BroadcastChannel(checkoutUpdates)
            updates.postMessage({ owner: user, order: id })
            updates.close()
          }
          return
        }
        interval = 2000
      } catch (cause) {
        if (controller.signal.aborted) return
        const status = (cause as { status?: number }).status
        if (status === 401 || status === 404) {
          result.value = 'unavailable'
          stop()
          return
        }
        interval = Math.min(interval * 2, 10000)
      }
      timer = setTimeout(poll, interval)
    }
    void poll()
  }, { immediate: true, flush: 'sync' }))
  return { result, details, recheck }
}
