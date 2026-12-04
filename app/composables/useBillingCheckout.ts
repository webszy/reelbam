import type { CreditPackKey } from '~~/shared/billing-catalog'
import type { CheckoutResponse } from '~~/server/types/api'

export function useBillingCheckout() {
  const owner = useState<string | null>('video-session-user', () => null)
  const pending = ref(false)
  const message = ref('')
  let controller: AbortController | undefined
  function clear() { controller?.abort(); controller = undefined; pending.value = false; message.value = '' }
  watch(owner, clear, { flush: 'sync' })
  onBeforeUnmount(clear)
  async function openCheckout(intent: { productKey: CreditPackKey, returnTemplateSlug?: string } | { templateSlug: string, imageAssetId?: string }, prepare?: () => Promise<void>, resumeKey?: string) {
    const user = owner.value
    if (!user || pending.value) return
    const scope = 'productKey' in intent ? [intent.productKey, intent.returnTemplateSlug] : [intent.templateSlug, intent.imageAssetId]
    const storage = `reelbam:checkout:${user}:${scope.filter(Boolean).join(':')}`
    const request = new AbortController()
    controller = request
    pending.value = true
    message.value = 'Preparing checkout…'
    try {
      const key = resumeKey || sessionStorage.getItem(storage) || crypto.randomUUID()
      sessionStorage.setItem(storage, key)
      await prepare?.()
      if (request.signal.aborted) return
      const response = await $fetch<CheckoutResponse>('/api/billing/checkout', { method: 'POST', headers: { 'Idempotency-Key': key }, body: intent, signal: request.signal, retry: 0 })
      if (!response.success || request.signal.aborted || user !== owner.value) return
      sessionStorage.setItem(`reelbam:order:${user}:${response.data.orderId}`, JSON.stringify({ storage, key }))
      message.value = 'Opening Stripe Checkout…'
      await navigateTo(response.data.checkoutUrl, { external: !response.data.checkoutUrl.startsWith('/') })
    } catch (error) {
      if (request.signal.aborted) return
      const terminal = (error as { data?: { code?: string } }).data?.code === 'CHECKOUT_FAILED'
      if (terminal) sessionStorage.removeItem(storage)
      message.value = terminal ? 'This checkout has ended. Check your order before starting a new purchase.' : 'Checkout could not be opened. Please try again.'
    } finally { if (controller === request) pending.value = false }
  }
  return { pending, message, openCheckout }
}
