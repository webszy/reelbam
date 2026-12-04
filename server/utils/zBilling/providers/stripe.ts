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
    async create(input: { orderId: string, userId: string, productKey: string, productType: string, priceId: string, amount: number, currency: string, origin: string, cancelPath: string }) {
      const session = await stripe.checkout.sessions.create({
        mode: 'payment', allowed_payment_method_types: ['card'], line_items: [{ price: input.priceId, quantity: 1 }],
        adaptive_pricing: { enabled: false }, client_reference_id: input.orderId,
        metadata: { order_id: input.orderId, user_id: input.userId, product_key: input.productKey, product_type: input.productType },
        success_url: `${input.origin}/pricing?order=${input.orderId}`,
        cancel_url: `${input.origin}${input.cancelPath}?checkout=cancel&order=${input.orderId}`,
      }, { idempotencyKey: `reelbam-checkout-${input.orderId}` }).catch((error: unknown) => {
        if (error instanceof Stripe.errors.StripeInvalidRequestError && error.statusCode === 400 && error.code !== 'idempotency_key_in_use') {
          throw new CheckoutError('CHECKOUT_FAILED')
        }
        throw new CheckoutError('CHECKOUT_CREATION_UNKNOWN')
      })
      if (session.livemode !== live || session.client_reference_id !== input.orderId || session.amount_total !== input.amount
        || session.currency !== input.currency.toLowerCase() || session.mode !== 'payment' || !session.id.startsWith(live ? 'cs_live_' : 'cs_test_')) throw new CheckoutError('CHECKOUT_CREATION_UNKNOWN')
      if (session.status !== 'open' || !session.url || !isStripeCheckoutUrl(session.url)) throw new CheckoutError('CHECKOUT_CREATION_UNKNOWN')
      return { id: session.id, url: session.url, expiresAt: new Date(session.expires_at * 1000) }
    },
    async verify(raw: string, signature: string) {
      return stripe.webhooks.constructEventAsync(raw, signature, signingSecret, undefined, Stripe.createSubtleCryptoProvider())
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
    return url.origin === 'https://checkout.stripe.com' && !url.username && !url.password && url.pathname.startsWith('/c/pay/')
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

export function checkoutEvent(event: Stripe.Event) {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.expired': {
      const session = event.data.object
      return { id: event.id, type: event.type, live: event.livemode, created: event.created,
        sessionId: session.id, mode: session.mode, sessionLive: session.livemode, status: session.status,
        paymentStatus: session.payment_status, amount: session.amount_total, currency: session.currency,
        orderId: session.client_reference_id, metadata: session.metadata,
        paymentId: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id }
    }
    default: return null
  }
}
export type VerifiedCheckoutEvent = NonNullable<ReturnType<typeof checkoutEvent>>
