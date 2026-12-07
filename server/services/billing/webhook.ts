import { and, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import type { Database } from '@reelbam/data/client'
import { billingOrders, billingWebhookEvents, generationEntitlements, generationPurchaseRefunds } from '@reelbam/data/schema'
import { checkoutAmounts, matchesCheckoutAmount, type StripeProvider, type VerifiedCheckoutEvent, type VerifiedRefundEvent } from '../../utils/zBilling/providers/stripe'
import { buildExpectedOrderCreditFulfillment, ensureOrderCreditFulfillment } from './fulfillment'

async function applyPayment(db: Database, event: VerifiedCheckoutEvent, provider: StripeProvider) {
  const [order] = await db.select().from(billingOrders).where(and(eq(billingOrders.id, event.orderId ?? ''), eq(billingOrders.provider, 'stripe'))).limit(1)
  const snapshot = order?.productSnapshot
  if (!order || !snapshot?.providerPriceId) return 'ORDER_NOT_FOUND'
  if (event.mode !== 'payment' || event.live !== provider.live || event.sessionLive !== provider.live || snapshot.live !== provider.live
    || event.metadata?.order_id !== order.id || event.metadata.user_id !== order.userId || event.metadata.product_key !== snapshot.productKey
    || event.metadata.product_type !== snapshot.productType || (order.providerCheckoutId && order.providerCheckoutId !== event.sessionId)) return 'SESSION_MISMATCH'
  if (!matchesCheckoutAmount(event, order.amount, snapshot.managedPayments) || event.currency?.toUpperCase() !== order.currency) return 'AMOUNT_OR_CURRENCY_MISMATCH'
  // A signed event can arrive before Checkout's response has been persisted. Bind the verified Session once.
  const match = and(eq(billingOrders.id, order.id), or(isNull(billingOrders.providerCheckoutId), eq(billingOrders.providerCheckoutId, event.sessionId)))
  const now = new Date()
  if (event.type === 'checkout.session.expired') {
    if (event.paymentStatus !== 'unpaid' || event.status !== 'expired') return 'STATUS_MISMATCH'
    await db.update(billingOrders).set({ providerCheckoutId: event.sessionId, status: 'expired',
      expiredAt: now, updatedAt: now }).where(and(match, eq(billingOrders.status, 'pending')))
    return null
  }
  if (event.status !== 'complete') return 'STATUS_MISMATCH'
  if (event.type === 'checkout.session.async_payment_failed') {
    if (event.paymentStatus !== 'unpaid') return 'STATUS_MISMATCH'
    await db.update(billingOrders).set({ providerCheckoutId: event.sessionId, status: 'failed',
      failureCode: 'ASYNC_PAYMENT_FAILED', failedAt: now, updatedAt: now }).where(and(match, eq(billingOrders.status, 'pending')))
    return null
  }
  if (event.type === 'checkout.session.completed' && event.paymentStatus === 'unpaid') {
    await db.update(billingOrders).set({ providerCheckoutId: event.sessionId, checkoutCompletedAt: now, updatedAt: now })
      .where(and(match, eq(billingOrders.status, 'pending')))
    return null
  }
  if (event.paymentStatus !== 'paid' || !event.paymentId) return 'PAYMENT_NOT_CONFIRMED'
  if (order.providerOrderId && order.providerOrderId !== event.paymentId) return 'PAYMENT_INTENT_MISMATCH'
  if (order.status === 'refunded' || order.status === 'partially_refunded' || order.fulfilledAt) return null
  if (!await provider.matchesLine(event.sessionId, snapshot.providerPriceId, snapshot.providerProductId)) return 'PRICE_MISMATCH'
  // Stripe's event creation time is stable across delivery retries. Only the first confirmation chooses paid_at.
  const [paid] = await db.update(billingOrders).set({ status: 'paid', providerCheckoutId: event.sessionId,
    providerOrderId: event.paymentId, providerPaidAmount: event.amount, failureCode: null, failedAt: null, paidAt: sql`coalesce(${billingOrders.paidAt}, ${event.created})`, updatedAt: now })
    .where(and(match, inArray(billingOrders.status, ['pending', 'expired', 'failed', 'paid']),
      or(isNull(billingOrders.providerOrderId), eq(billingOrders.providerOrderId, event.paymentId)))).returning()
  if (!paid?.paidAt) return 'PAYMENT_CONFLICT'
  if (snapshot.productType === 'single_generation') {
    await db.insert(generationEntitlements).values({ orderId: order.id, templateId: snapshot.generation.templateId, createdAt: paid.paidAt })
      .onConflictDoNothing({ target: generationEntitlements.orderId })
  } else {
    const plan = buildExpectedOrderCreditFulfillment({ orderId: order.id, userId: order.userId, entitlementSnapshot: order.entitlementSnapshot, paidAt: paid.paidAt })
    if (!plan.ok) return plan.errorCode
    const result = await ensureOrderCreditFulfillment(db, plan.fulfillment)
    if (!result.ok) return result.errorCode
  }
  await db.update(billingOrders).set({ fulfilledAt: now, updatedAt: now }).where(and(match, eq(billingOrders.status, 'paid'), isNull(billingOrders.fulfilledAt)))
  return null
}

async function applyGenerationRefund(db: Database, event: VerifiedRefundEvent, provider: StripeProvider) {
  if (event.live !== provider.live) return 'SESSION_MISMATCH'
  const refund = await provider.successfulRefunds(event.chargeId)
  if (!refund?.amount) return null
  const session = await provider.sessionForPayment(refund.paymentId)
  // This endpoint may also receive unrelated Stripe charges.
  if (!session?.metadata?.order_id || session.metadata.product_type !== 'single_generation') return null
  const [order] = await db.select().from(billingOrders).where(and(eq(billingOrders.id, session.metadata.order_id), eq(billingOrders.provider, 'stripe'))).limit(1)
  const snapshot = order?.productSnapshot
  if (!order || snapshot?.productType !== 'single_generation' || !snapshot.providerPriceId) return 'ORDER_NOT_FOUND'
  if (session.mode !== 'payment' || session.livemode !== provider.live || snapshot.live !== provider.live
    || session.client_reference_id !== order.id || session.payment_intent !== refund.paymentId
    || session.metadata.user_id !== order.userId || session.metadata.product_key !== snapshot.productKey
    || (order.providerCheckoutId && order.providerCheckoutId !== session.id)
    || (order.providerOrderId && order.providerOrderId !== refund.paymentId)
    || session.currency?.toUpperCase() !== order.currency || !matchesCheckoutAmount(checkoutAmounts(session), order.amount, snapshot.managedPayments)
    || !await provider.matchesLine(session.id, snapshot.providerPriceId, snapshot.providerProductId)) return 'SESSION_MISMATCH'
  const now = new Date()
  // Both refund delivery and successful output settlement write the usage exception
  // in their D1 batch. Whichever commits last observes the other side.
  const consumed = sql`(select consumed_generation_id from generation_entitlements where order_id = ${order.id})`
  await db.batch([
    db.insert(generationPurchaseRefunds).values({ orderId: order.id, chargeId: event.chargeId,
      refundedAmount: refund.amount, chargeAmount: refund.gross, currency: refund.currency, usedGenerationId: consumed, updatedAt: now })
      .onConflictDoUpdate({ target: generationPurchaseRefunds.orderId, set: {
        refundedAmount: sql`max(${generationPurchaseRefunds.refundedAmount}, excluded.refunded_amount)`, usedGenerationId: consumed, updatedAt: now,
      } }),
    db.update(billingOrders).set({ status: sql`(select case when refunded_amount = charge_amount then 'refunded' else 'partially_refunded' end
      from generation_purchase_refunds where order_id = ${order.id})`, providerCheckoutId: session.id, providerOrderId: refund.paymentId,
      providerPaidAmount: session.amount_total, refundedAt: sql`coalesce(${billingOrders.refundedAt}, ${event.created})`, updatedAt: now })
      .where(eq(billingOrders.id, order.id)),
  ])
  return null
}

export async function processPaymentEvent(db: Database, event: VerifiedCheckoutEvent | VerifiedRefundEvent, hash: string, provider: StripeProvider) {
  const now = new Date()
  const id = `stripe:${event.id}`
  const [attempt] = await db.insert(billingWebhookEvents).values({ id, provider: 'stripe', providerEventId: event.id,
    eventType: event.type, status: 'processing', payloadHash: hash, attemptCount: 1, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: [billingWebhookEvents.provider, billingWebhookEvents.providerEventId],
      set: { attemptCount: sql`${billingWebhookEvents.attemptCount} + 1`, updatedAt: now }, setWhere: ne(billingWebhookEvents.status, 'processed') }).returning({ id: billingWebhookEvents.id })
  if (!attempt) return true
  const error = await ('chargeId' in event ? applyGenerationRefund(db, event, provider) : applyPayment(db, event, provider)).catch(() => 'FULFILLMENT_RETRY')
  await db.update(billingWebhookEvents).set({ status: error ? 'failed' : 'processed', errorCode: error,
    processedAt: error ? null : now, updatedAt: now }).where(and(eq(billingWebhookEvents.id, id), ne(billingWebhookEvents.status, 'processed')))
  if (error) console.warn('[billing/stripe]', { event: event.id, code: error })
  return !error
}
