import type { billingOrders } from '../../server/database/schema'
import type {
  BillingOrderStatus,
} from '../../server/types/billing'
import type { CreemCheckoutCompletedFacts } from './handle-webhook.ts'

export type BillingOrderRow = typeof billingOrders.$inferSelect

/** Paid-order facts needed for local order matching (provider-agnostic shape). */
export type CheckoutCompletedMatchFacts = CreemCheckoutCompletedFacts

/**
 * Pure match rules for applying a verified checkout.completed event to a
 * local order row. Database I/O stays in the webhook API route.
 */
export function evaluateCheckoutCompletedAgainstOrder(input: {
  order: {
    id: string
    status: BillingOrderStatus
    amount: number
    currency: string
    providerOrderId: string | null
    productSnapshot?: BillingOrderRow['productSnapshot']
  }
  checkout: CheckoutCompletedMatchFacts
}): { ok: true } | { ok: false, errorCode: string } {
  const { order, checkout } = input

  if (order.productSnapshot) {
    if (order.productSnapshot.productType !== 'credit_pack') return { ok: false, errorCode: 'ENTITLEMENT_SNAPSHOT_UNSUPPORTED' }
    if (checkout.providerProductId !== order.productSnapshot.providerProductId) return { ok: false, errorCode: 'ORDER_PRODUCT_MISMATCH' }
    if (checkout.paidAmount !== order.amount || checkout.amount !== order.amount) return { ok: false, errorCode: 'ORDER_AMOUNT_MISMATCH' }
    if (checkout.currency !== order.currency) return { ok: false, errorCode: 'ORDER_CURRENCY_MISMATCH' }
  }

  if (checkout.requestId && checkout.requestId !== order.id) {
    return { ok: false, errorCode: 'ORDER_REQUEST_ID_MISMATCH' }
  }

  if (checkout.amount !== null && checkout.amount !== order.amount) {
    return { ok: false, errorCode: 'ORDER_AMOUNT_MISMATCH' }
  }

  if (
    checkout.currency !== null
    && checkout.currency !== order.currency.toUpperCase()
  ) {
    return { ok: false, errorCode: 'ORDER_CURRENCY_MISMATCH' }
  }

  if (
    order.status === 'paid'
    && order.providerOrderId === checkout.providerOrderId
  ) {
    return { ok: true }
  }

  // Matching refunded / partially_refunded order: late completion is a no-op
  // match at the pure layer; the route must not regrant or reset status.
  if (
    (order.status === 'refunded' || order.status === 'partially_refunded')
    && order.providerOrderId === checkout.providerOrderId
  ) {
    return { ok: true }
  }

  if (
    (order.status === 'paid'
      || order.status === 'refunded'
      || order.status === 'partially_refunded')
    && order.providerOrderId
    && order.providerOrderId !== checkout.providerOrderId
  ) {
    return { ok: false, errorCode: 'ORDER_ALREADY_TERMINAL' }
  }

  if (order.status !== 'pending' && order.status !== 'paid') {
    return { ok: false, errorCode: 'ORDER_STATUS_NOT_APPLICABLE' }
  }

  return { ok: true }
}
