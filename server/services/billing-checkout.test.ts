import assert from 'node:assert/strict'
import test from 'node:test'
import { parsePurchaseIntent, parseIdempotencyKey } from './billing-checkout.ts'
import { checkoutOrigin, isStripeCheckoutUrl, stripeProvider } from '../utils/zBilling/providers/stripe.ts'

test('checkout resolves internal product identifiers and rejects client-controlled commercial terms', () => {
  assert.deepEqual(parsePurchaseIntent({ priceCode: 'credit_pack_50_usd' }), { productKey: 'credits_starter' })
  for (const extra of ['amount', 'discountPercent', 'saleAmount', 'regularAmount', 'credits', 'priceId', 'currency', 'imageAssetId', 'userId', 'success_url']) {
    assert.throws(() => parsePurchaseIntent({ productKey: 'credits_starter', [extra]: 'invalid' }))
  }
  for (const body of [{}, { productKey: 'unknown' }, null, { templateSlug: '../pricing' }]) assert.throws(() => parsePurchaseIntent(body))
  for (const key of [undefined, '', 'a b', 'a'.repeat(129)]) assert.throws(() => parseIdempotencyKey(key))
  assert.equal(parseIdempotencyKey('abc-123'), 'abc-123')
})
test('local mode, callback origin and Hosted Checkout URL validation', () => {
  const env = { STRIPE_MODE: 'test', APP_ENVIRONMENT: 'development', APP_URL: 'http://localhost:3001', STRIPE_WEBHOOK_SECRET: 'whsec_fixture' }
  assert.equal(checkoutOrigin(env), env.APP_URL)
  for (const url of ['http://example.com', env.APP_URL + '/bad', 'https://user@example.org', 'https://example.org?next=1']) {
    assert.throws(() => checkoutOrigin({ ...env, APP_URL: url }))
  }
  assert.throws(() => stripeProvider({ ...env, STRIPE_SECRET_KEY: 'sk_live_fixture' }))
  assert.throws(() => stripeProvider({ ...env, STRIPE_MODE: 'live', STRIPE_SECRET_KEY: 'sk_live_fixture' }))
  for (const path of ['/c/pay/cs_test_a', '/g/pay/cs_test_a#details']) {
    assert.equal(isStripeCheckoutUrl(`https://checkout.stripe.com${path}`), true)
  }
  for (const url of ['https://checkout.stripe.com.example.test/c/pay/a', 'https://user@checkout.stripe.com/g/pay/a', 'https://checkout.stripe.com/g/other/a', '//example.com']) assert.equal(isStripeCheckoutUrl(url), false)
})
