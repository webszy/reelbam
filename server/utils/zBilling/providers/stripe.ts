import Stripe from 'stripe'
import { AppError, CheckoutError } from '../../errors'

interface BillingEnv {
  APP_ENVIRONMENT?: string
  APP_URL?: string
  STRIPE_MODE?: string
  STRIPE_SECRET_KEY?: string
  STRIPE_WEBHOOK_SECRET?: string
}

export function stripeConfig(env: BillingEnv) {
  const live = env.STRIPE_MODE === 'live'
  const secret = env.STRIPE_SECRET_KEY
  if ((!live && env.STRIPE_MODE !== 'test') || (live && env.APP_ENVIRONMENT !== 'production')
    || !secret || !(live ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/).test(secret)) throw new AppError('SERVICE_UNAVAILABLE')
  if (!env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_')) throw new AppError('SERVICE_UNAVAILABLE')
  return { secret, live, signingSecret: env.STRIPE_WEBHOOK_SECRET }
}

export function stripeProvider(env: BillingEnv) {
  const { secret, live, signingSecret } = stripeConfig(env)
  const stripe = new Stripe(secret, { httpClient: Stripe.createFetchHttpClient(), telemetry: false, timeout: 15000, maxNetworkRetries: 0 })
  return {
    live,
    async productForPrice(priceId: string, amount: number, currency: string) {
      const price = await stripe.prices.retrieve(priceId).catch(() => { throw new AppError('SERVICE_UNAVAILABLE') })
      if (price.id !== priceId || !price.active || price.type !== 'one_time' || price.livemode !== live || price.unit_amount !== amount
        || price.currency !== currency.toLowerCase() || typeof price.product !== 'string' || price.custom_unit_amount) throw new AppError('SERVICE_UNAVAILABLE')
      return price.product
    },
    async create(input: { orderId: string, userId: string, productKey: string, productType: string, priceId: string, amount: number, currency: string, origin: string, cancelPath: string, successPath?: string, managedPayments?: boolean }) {
      const session = await stripe.checkout.sessions.create({
        mode: 'payment', line_items: [{ price: input.priceId, quantity: 1 }], client_reference_id: input.orderId,
        ...(input.managedPayments === undefined ? {} : { managed_payments: { enabled: input.managedPayments } }),
        ...(input.managedPayments ? {} : { allowed_payment_method_types: ['card'], adaptive_pricing: { enabled: false } }),
        metadata: { order_id: input.orderId, user_id: input.userId, product_key: input.productKey, product_type: input.productType },
        success_url: `${input.origin}${input.successPath ?? '/pricing'}?order=${input.orderId}`,
        cancel_url: `${input.origin}${input.cancelPath}?checkout=cancel&order=${input.orderId}`,
      }, { idempotencyKey: `reelbam-checkout-${input.orderId}` }).catch((error: unknown) => {
        if (error instanceof Stripe.errors.StripeInvalidRequestError && error.statusCode === 400 && error.code !== 'idempotency_key_in_use') {
          throw new CheckoutError('CHECKOUT_FAILED')
        }
        throw new CheckoutError('CHECKOUT_CREATION_UNKNOWN')
      })
      if ((input.managedPayments && !session.managed_payments?.enabled) || session.livemode !== live || session.client_reference_id !== input.orderId || !matchesCheckoutAmount(checkoutAmounts(session), input.amount, input.managedPayments)
        || session.currency !== input.currency.toLowerCase() || session.mode !== 'payment' || !session.id.startsWith(live ? 'cs_live_' : 'cs_test_')) throw new CheckoutError('CHECKOUT_CREATION_UNKNOWN')
      if (session.status !== 'open' || !session.url || !isStripeCheckoutUrl(session.url)) throw new CheckoutError('CHECKOUT_CREATION_UNKNOWN')
      return { id: session.id, url: session.url, expiresAt: new Date(session.expires_at * 1000) }
    },
    async verify(raw: string, signature: string) {
      return stripe.webhooks.constructEventAsync(raw, signature, signingSecret, undefined, Stripe.createSubtleCryptoProvider())
    },
    async sessionStatus(sessionId: string, orderId: string, expectedUrl?: string | null) {
      const session = await stripe.checkout.sessions.retrieve(sessionId, {}, { timeout: 4000 })
      if (session.id !== sessionId || session.livemode !== live || session.client_reference_id !== orderId
        || session.mode !== 'payment' || (session.status === 'open' && (session.payment_status !== 'unpaid' || !session.url
          || !isStripeCheckoutUrl(session.url) || (expectedUrl && expectedUrl !== session.url) || !(session.expires_at * 1000 > Date.now())))) throw new CheckoutError('CHECKOUT_CREATION_UNKNOWN')
      switch (session.status) {
        case 'open': return 'open' as const
        case 'complete': return 'complete' as const
        case 'expired': return 'expired' as const
        default: return null
      }
    },
    async sessionForPayment(paymentId: string) {
      const sessions = await stripe.checkout.sessions.list({ payment_intent: paymentId, limit: 1 })
      return sessions.data[0]
    },
    async successfulRefunds(chargeId: string) {
      const charge = await stripe.charges.retrieve(chargeId)
      if (charge.livemode !== live) throw new Error('Unexpected refunded charge')
      if (!charge.payment_intent) return null
      const paymentId = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent.id
      let amount = 0
      for await (const refund of stripe.refunds.list({ charge: chargeId, limit: 100 })) {
        if (refund.status === 'succeeded') amount += refund.amount
      }
      return { amount, gross: charge.amount, currency: charge.currency.toUpperCase(), paymentId }
    },
    async matchesLine(sessionId: string, priceId: string, productId: string) {
      const lines = await stripe.checkout.sessions.listLineItems(sessionId, { limit: 2 })
      const line = lines.data[0]
      return !lines.has_more && lines.data.length === 1 && line?.quantity === 1 && line.price?.id === priceId && line.price.product === productId
    },
  }
}

export function isStripeCheckoutUrl(value: string) {
  try {
    const url = new URL(value)
    return url.origin === 'https://checkout.stripe.com' && !url.username && !url.password
      && (url.pathname.startsWith('/c/pay/') || url.pathname.startsWith('/g/pay/'))
  } catch { return false }
}

export function checkoutOrigin(env: BillingEnv) {
  let url: URL
  try { url = new URL(env.APP_URL ?? '') } catch { throw new AppError('SERVICE_UNAVAILABLE') }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/' || (url.protocol !== 'https:'
    && !(url.protocol === 'http:' && loopback && env.APP_ENVIRONMENT === 'development' && env.STRIPE_MODE === 'test'))) throw new AppError('SERVICE_UNAVAILABLE')
  return url.origin
}

export type StripeProvider = ReturnType<typeof stripeProvider>

export function checkoutAmounts(session: Stripe.Checkout.Session) {
  return { amount: session.amount_total, subtotal: session.amount_subtotal, details: session.total_details,
    managed: session.managed_payments?.enabled }
}

export function matchesCheckoutAmount(payment: ReturnType<typeof checkoutAmounts>, expected: number, managed?: boolean) {
  if (!managed) return payment.amount === expected
  const details = payment.details
  if (payment.managed === false || payment.subtotal !== expected || !details || details.amount_discount !== 0
    || (details.amount_shipping ?? 0) !== 0 || !Number.isSafeInteger(details.amount_tax) || details.amount_tax < 0) return false
  // Inclusive tax is already in the catalog price. Exclusive tax is added at Checkout.
  return payment.amount === expected || payment.amount === expected + details.amount_tax
}

export function checkoutEvent(event: Stripe.Event) {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
    case 'checkout.session.async_payment_failed':
    case 'checkout.session.expired': {
      const session = event.data.object
      return { id: event.id, type: event.type, live: event.livemode, created: event.created,
        sessionId: session.id, mode: session.mode, sessionLive: session.livemode, status: session.status,
        paymentStatus: session.payment_status, ...checkoutAmounts(session), currency: session.currency,
        orderId: session.client_reference_id, metadata: session.metadata,
        paymentId: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id }
    }
    default: return null
  }
}
export type VerifiedCheckoutEvent = NonNullable<ReturnType<typeof checkoutEvent>>

export function refundEvent(event: Stripe.Event) {
  if (event.type !== 'charge.refunded' && event.type !== 'refund.created' && event.type !== 'refund.updated') return null
  const charge = event.type === 'charge.refunded' ? event.data.object.id : event.data.object.charge
  const chargeId = typeof charge === 'string' ? charge : charge?.id
  if (!chargeId) return null
  return { id: event.id, type: event.type, live: event.livemode, created: event.created, chargeId }
}
export type VerifiedRefundEvent = NonNullable<ReturnType<typeof refundEvent>>
