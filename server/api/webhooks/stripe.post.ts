import { createHash } from 'node:crypto'
import { getDatabase } from '../../database/client'
import { processPaymentEvent } from '../../services/billing/webhook'
import { checkoutEvent, refundEvent, stripeProvider } from '../../utils/zBilling/providers/stripe'
import { AppError } from '../../utils/errors'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  const signature = getHeader(event, 'stripe-signature')
  const raw = await readRawBody(event, 'utf8')
  if (!signature || !raw) throw createError({ statusCode: 400, statusMessage: 'Missing signed event' })
  const env = event.context.cloudflare?.env ?? {}
  if (!env.STRIPE_WEBHOOK_SECRET) throw createError({ statusCode: 503, statusMessage: 'Webhook unavailable' })
  let verified, provider
  try {
    provider = stripeProvider(env)
    verified = await provider.verify(raw, signature)
  } catch (error) {
    throw createError({ statusCode: error instanceof AppError ? 503 : 400, statusMessage: 'Webhook verification failed' })
  }
  if (verified.livemode !== provider.live) throw createError({ statusCode: 400, statusMessage: 'Environment mismatch' })
  const facts = checkoutEvent(verified) ?? refundEvent(verified)
  if (facts && !await processPaymentEvent(getDatabase(event), facts, createHash('sha256').update(raw).digest('hex'), provider)) {
    throw createError({ statusCode: 409, statusMessage: 'Order requires reconciliation' })
  }
  return { received: true }
})
