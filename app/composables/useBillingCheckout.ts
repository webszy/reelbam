import type { CreditPackKey } from '~~/shared/billing-catalog'
import type { CheckoutResponse } from '~~/server/types/api'
import { rememberCheckoutPhoto } from '../utils/video-draft.ts'
import { checkoutUpdates, clearCheckoutIntent } from '../utils/checkout-intent'

export function useBillingCheckout() {
  const owner = useState<string | null>('video-session-user', () => null)
  const pending = ref(false)
  const message = ref('')
  const continuation = ref<{ orderId: string, checkoutUrl: string } | null>(null)
  const continuationUrl = computed(() => continuation.value?.checkoutUrl)
  let updates: BroadcastChannel | undefined
  let controller: AbortController | undefined
  function clear() { controller?.abort(); controller = undefined; pending.value = false; message.value = ''; continuation.value = null }
  watch(owner, clear, { flush: 'sync' })
  onMounted(() => {
    if (!('BroadcastChannel' in window)) return
    updates = new BroadcastChannel(checkoutUpdates)
    updates.onmessage = ({ data }) => {
      if (!owner.value || data?.owner !== owner.value || typeof data.order !== 'string') return
      clearCheckoutIntent(owner.value, data.order)
      if (continuation.value?.orderId === data.order) continuation.value = null
    }
  })
  onBeforeUnmount(() => { clear(); updates?.close() })
  async function openCheckout(intent: { productKey: CreditPackKey, returnTemplateSlug?: string } | { templateSlug: string, imageAssetId?: string }, prepare?: () => Promise<void>, resumeKey?: string) {
    const user = owner.value
    if (!user || pending.value) return
    const scope = 'productKey' in intent ? [intent.productKey, intent.returnTemplateSlug] : [intent.templateSlug, intent.imageAssetId]
    const storage = `reelbam:checkout:${user}:${scope.filter(Boolean).join(':')}`
    const request = new AbortController()
    controller = request
    pending.value = true
    continuation.value = null
    message.value = 'Preparing checkout…'
    try {
      const key = resumeKey || sessionStorage.getItem(storage) || crypto.randomUUID()
      sessionStorage.setItem(storage, key)
      await prepare?.()
      if (request.signal.aborted) return
      const response = await $fetch<CheckoutResponse>('/api/billing/checkout', { method: 'POST', headers: { 'Idempotency-Key': key }, body: intent, signal: request.signal, retry: 0 })
      if (!response.success || request.signal.aborted || user !== owner.value) return
      // A known single-generation order is resumed by its server-supplied key. A later purchase needs a fresh key.
      if ('templateSlug' in intent) {
        if (sessionStorage.getItem(storage) === key) sessionStorage.removeItem(storage)
      } else sessionStorage.setItem(`reelbam:order:${user}:${response.data.orderId}`, JSON.stringify({ storage, key }))
      const slug = 'productKey' in intent ? intent.returnTemplateSlug : intent.templateSlug
      if (slug) await rememberCheckoutPhoto(user, slug, response.data.orderId).catch(() => {})
      if (request.signal.aborted || user !== owner.value) return
      const url = response.data.checkoutUrl
      if (url.startsWith('/')) {
        message.value = ''
        await navigateTo(url)
        return
      }
      if (new URL(url).origin !== 'https://checkout.stripe.com') throw new Error('Unexpected Checkout URL')
      // Open only once the Session is ready. Detach the opener before loading Stripe.
      const tab = window.open('', '_blank')
      if (tab) {
        tab.opener = null
        tab.location.replace(url)
      } else {
        continuation.value = response.data
      }
      message.value = ''
    } catch (error) {
      if (request.signal.aborted) return
      const terminal = (error as { data?: { code?: string } }).data?.code === 'CHECKOUT_FAILED'
      if (terminal) sessionStorage.removeItem(storage)
      message.value = terminal ? 'This checkout has ended. Check your order before starting a new purchase.' : 'Checkout could not be opened. Please try again.'
    } finally { if (controller === request) pending.value = false }
  }
  return { pending, message, continuationUrl, continuation, openCheckout }
}
