import { BILLING_PRODUCTS, DEFAULT_GENERATION_KEY, catalogCodes, christmasSaleEnabled } from '../shared/billing-catalog.ts'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { insertUser, openLedgerDatabase } from '../packages/data/test/ledger-harness.ts'
import { getAvailableCredits } from '../packages/data/src/credits/spendable.ts'
import { initiateCheckout } from '../server/utils/zBilling/application/create-checkout.ts'
import { stripeProvider, checkoutEvent, refundEvent } from '../server/utils/zBilling/providers/stripe.ts'
import { processPaymentEvent } from '../server/services/billing/webhook.ts'
import { submitTemplate } from '../server/services/video/submit-template.ts'
import { findTemplatePurchase } from '../server/services/billing/template-purchase.ts'
import { generationQuoteTag } from '../server/templates/engine.ts'
import { getTemplateBySlug } from '../shared/templates.ts'
import { saveImage } from '../packages/data/src/video/images.ts'
import { pngFixture } from './fixtures/input-image.ts'
import { migrationFiles } from '../scripts/migrations.ts'

const origin = 'http://localhost:3001'
const env = { STRIPE_MODE: 'test', APP_ENVIRONMENT: 'development', STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_WEBHOOK_SECRET: 'whsec_fixture' }
const pack = { productKey: 'credits_starter' }, once = { templateSlug: 'christmas-snow-effect' }
const sqlFile = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const mappedPrices = {
  price_single: [DEFAULT_GENERATION_KEY, 209, 299], price_pack: ['credits_starter', 909, 999],
  price_creator: ['credits_creator', 1609, 1899], price_studio: ['credits_studio', 3909, 4999],
}
const priceAmount = id => mappedPrices[id][christmasSaleEnabled ? 1 : 2]
const starterAmount = priceAmount('price_pack')
const onceAmount = priceAmount('price_single')

async function fixture(t) {
  const { database, sqlite, close } = openLedgerDatabase(':memory:')
  t.after(close)
  await insertUser(database, 'buyer', new Date())
  sqlite.exec(sqlFile('database/catalog.sql'))
  let mapping = sqlFile('database/configure-products.sql.example')
  for (const [id, [key]] of Object.entries(mappedPrices)) {
    const { priceCode } = catalogCodes(key)
    mapping = mapping.replace(`'${priceCode}', NULL`, `'${priceCode}', '${id}'`)
  }
  sqlite.exec(mapping)
  const sessions = new Map(), requests = []
  const generationEnv = { APP_ENVIRONMENT: 'development', ENABLE_REAL_VIDEO_GENERATION: 'true', GENERATION_TEST_ONLY: 'true', GENERATION_TEST_USER_IDS: 'buyer',
    GENERATION_MAX_CONCURRENT_TASKS: '4', GENERATION_MAX_TASK_COST_MICROS: '210000', GENERATION_DAILY_BUDGET_MICROS: '840000',
    VIDEO_BUCKET: {}, VIDEO_QUEUE: {}, VIDEO_ENGINE: { fetch: async () => new Response(null, { status: 204 }) } }
  const refunds = []
  const faults = { loseResponse: false, wrongLine: false, wrongPrice: false, reject: false }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { hostname, pathname } = new URL(url)
    assert.equal(hostname, 'api.stripe.com')
    if (pathname === '/v1/refunds') return Response.json({ object: 'list', has_more: false, data: refunds })
    if (pathname === '/v1/charges/ch_once') {
      const [session] = sessions.values()
      return Response.json({ id: 'ch_once', livemode: false, amount: session.amount_total, currency: 'usd', payment_intent: session.payment_intent })
    }
    if (pathname === '/v1/checkout/sessions' && init.method === 'GET') return Response.json({ data: [...sessions.values()] })
    if (pathname.startsWith('/v1/prices/')) {
      const id = pathname.split('/').at(-1)
      return Response.json({ id, active: true, type: 'one_time', livemode: false, currency: 'usd', unit_amount: priceAmount(id) + (faults.wrongPrice ? 1 : 0), product: `prod_${id}` })
    }
    if (pathname.endsWith('/line_items')) {
      const id = [...sessions.values()].find(s => s.id === pathname.split('/').at(-2)).price
      return Response.json({ has_more: false, data: [{ quantity: 1, price: { id: faults.wrongLine ? 'price_wrong' : id, product: `prod_${id}` } }] })
    }
    if (pathname.startsWith('/v1/checkout/sessions/cs_test_')) {
      return Response.json([...sessions.values()].find(s => pathname.endsWith(s.id)))
    }
    assert.equal(pathname, '/v1/checkout/sessions')
    const params = new URLSearchParams(init.body), order = params.get('client_reference_id'), price = params.get('line_items[0][price]')
    const key = new Headers(init.headers).get('idempotency-key')
    assert.equal(key, `reelbam-checkout-${order}`)
    const managed = params.get('managed_payments[enabled]') === 'true'
    assert.equal(params.get('allowed_payment_method_types[0]'), managed ? null : 'card')
    assert.equal(params.get('adaptive_pricing[enabled]'), managed ? null : 'false')
    assert.equal(params.get('mode'), 'payment')
    requests.push({ params, key })
    if (faults.reject) return Response.json({ error: { type: 'invalid_request_error', message: 'fixture rejected' } }, { status: 400 })
    if (!sessions.has(key)) sessions.set(key, { id: `cs_test_${order}`, client_reference_id: order, price, url: `https://checkout.stripe.com/g/pay/cs_test_${order}`,
      mode: 'payment', status: 'open', payment_status: 'unpaid', livemode: false, payment_intent: `pi_${order}`,
      metadata: { order_id: order, user_id: 'buyer', product_type: params.get('metadata[product_type]'), product_key: params.get('metadata[product_key]') },
      managed_payments: { enabled: managed }, amount_subtotal: priceAmount(price),
      total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 }, amount_total: priceAmount(price), currency: 'usd', expires_at: Math.floor(Date.now() / 1000) + 86400 })
    if (faults.loseResponse) { faults.loseResponse = false; throw new Error('fixture lost response') }
    return Response.json(sessions.get(key))
  })
  const provider = stripeProvider(env)
  const buy = (intent = pack, key = 'same-key') => initiateCheckout({ database, userId: 'buyer', intent, idempotencyKey: key, origin, provider, generationEnv })
  const count = table => sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get().n
  const order = () => sqlite.prepare('SELECT * FROM billing_orders LIMIT 1').get()
  function event(overrides = {}, orderId) {
    const row = orderId ? sqlite.prepare('SELECT * FROM billing_orders WHERE id=?').get(orderId) : order()
    const snapshot = JSON.parse(row.product_snapshot)
    return { id: crypto.randomUUID(), type: 'checkout.session.completed', live: false, created: Math.floor(Date.now() / 1000),
      sessionId: `cs_test_${row.id}`, mode: 'payment', sessionLive: false, status: 'complete', paymentStatus: 'paid', amount: row.amount, subtotal: row.amount, managed: true,
      details: { amount_tax: 0, amount_discount: 0, amount_shipping: 0 },
      currency: 'usd', orderId: row.id, metadata: { order_id: row.id, user_id: 'buyer', product_key: snapshot.productKey, product_type: snapshot.productType },
      paymentId: `pi_${row.id}`, ...overrides }
  }
  const deliver = e => processPaymentEvent(database, e, 'fixture-hash', provider)
  return { sqlite, database, provider, generationEnv, buy, sessions, refunds, requests, faults, count, order, event, deliver }
}

test('official Workers signature verification checks original bytes, timestamp and signature', async () => {
  const provider = stripeProvider(env)
  const raw = JSON.stringify({ object: 'event', type: 'checkout.session.completed', id: 'evt_fixture', livemode: false, data: { object: { id: 'cs_test_fixture' } } })
  const signature = time => `t=${time},v1=${createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${time}.${raw}`).digest('hex')}`
  const now = Math.floor(Date.now() / 1000)
  assert.equal(checkoutEvent(await provider.verify(raw, signature(now))).sessionId, 'cs_test_fixture')
  for (const [body, header] of [[raw + ' ', signature(now)], [raw, ''], [raw, signature(now - 600)]]) await assert.rejects(provider.verify(body, header))
})

test('concurrent checkout, cancel and reload reuse one order and session without fulfillment', async t => {
  const f = await fixture(t)
  const [a, b] = await Promise.all([f.buy(), f.buy()])
  assert.deepEqual(a, b)
  assert.deepEqual(await f.buy(), a)
  assert.equal(f.count('billing_orders'), 1)
  assert.equal(f.sessions.size, 1)
  assert.equal(f.order().provider_checkout_id, `cs_test_${a.orderId}`)
  assert.equal(f.requests[0].params.get('managed_payments[enabled]'), 'true')
  assert.equal(f.requests[0].params.get('success_url'), `${origin}/pricing?order=${a.orderId}`)
  assert.equal(f.requests[0].params.get('cancel_url'), `${origin}/pricing?checkout=cancel&order=${a.orderId}`)
  await assert.rejects(f.buy(once), /IDEMPOTENCY_KEY_REUSED/)
  assert.equal(f.count('video_generations') + f.count('entitlement_transactions') + f.count('generation_entitlements'), 0)
})

for (const legacyMode of [undefined, false]) {
  test(`pending orders replay their historical Managed Payments setting (${legacyMode})`, async t => {
    const f = await fixture(t)
    f.faults.loseResponse = true
    await assert.rejects(f.buy(), /CHECKOUT_CREATION_UNKNOWN/)
    f.sqlite.exec(legacyMode === undefined
      ? "UPDATE billing_orders SET product_snapshot=json_remove(product_snapshot, '$.managedPayments')"
      : "UPDATE billing_orders SET product_snapshot=json_set(product_snapshot, '$.managedPayments', json('false'))")
    await f.buy()
    assert.equal(f.requests[1].params.get('managed_payments[enabled]'), legacyMode === undefined ? null : 'false')
    assert.equal(f.requests[1].key, f.requests[0].key)
    assert.equal(await f.deliver(f.event({ amount: starterAmount + 40 })), false)
    assert.equal(await f.deliver(f.event({ subtotal: null, details: null, managed: undefined })), true)
  })
}

for (const total of [starterAmount, starterAmount + 40]) {
  test(`managed checkout fulfills once with inclusive or exclusive tax (total ${total})`, async t => {
    const f = await fixture(t)
    await f.buy()
    const details = { amount_tax: 40, amount_discount: 0, amount_shipping: 0 }
    const paid = f.event({ amount: total, details, type: 'checkout.session.async_payment_succeeded' })
    for (const mismatch of [{ subtotal: starterAmount - 40 }, { amount: starterAmount + 41 }, { managed: false }, { details: { ...details, amount_discount: 1 } },
      { details: { ...details, amount_shipping: 1 } }]) {
      assert.equal(await f.deliver({ ...paid, ...mismatch, id: crypto.randomUUID() }), false)
    }
    assert.equal(await f.deliver(f.event({ paymentStatus: 'unpaid' })), true)
    const failed = f.event({ type: 'checkout.session.async_payment_failed', paymentStatus: 'unpaid' })
    assert.equal(await f.deliver(failed), true)
    assert.equal(f.order().status, 'failed')
    assert.equal(f.count('entitlement_transactions'), 0)
    assert.equal(await f.deliver(paid), true)
    assert.equal(await f.deliver(paid), true)
    assert.equal(await f.deliver({ ...failed, id: crypto.randomUUID() }), true)
    assert.equal(f.order().status, 'paid')
    assert.equal(f.order().provider_paid_amount, total)
    assert.equal(f.order().amount, starterAmount)
    assert.equal(await getAvailableCredits(f.database, 'buyer', new Date()), 50)
  })
}

test('lost Stripe response uses the same provider key and frozen Price after mapping changes', async t => {
  const f = await fixture(t)
  f.faults.loseResponse = true
  await assert.rejects(f.buy(), /CHECKOUT_CREATION_UNKNOWN/)
  f.sqlite.exec("UPDATE billing_prices SET active=0")
  const result = await f.buy()
  assert.equal(f.requests.length, 2)
  assert.equal(f.requests[0].params.toString(), f.requests[1].params.toString())
  assert.equal(f.order().id, result.orderId)
  assert.equal(f.sessions.size, 1)
  await assert.rejects(f.buy(pack, 'another'), /SERVICE_UNAVAILABLE/)
  await assert.rejects(f.buy({ templateSlug: 'cinematic-portrait' }, 'preview'), /INVALID_PURCHASE/)
})

test('a Stripe Price for a different amount cannot create an order or Session', async t => {
  const f = await fixture(t)
  f.faults.wrongPrice = true
  await assert.rejects(f.buy(), /SERVICE_UNAVAILABLE/)
  assert.equal(f.count('billing_orders'), 0)
  assert.equal(f.sessions.size, 0)
})

test('unpaid confirmations and mismatched order, environment, session, amount, currency and product cannot fulfill', async t => {
  const f = await fixture(t)
  await f.buy()
  for (const mismatch of [{ orderId: 'absent' }, { amount: 498 }, { currency: 'eur' }, { live: true }, { sessionId: 'cs_test_other' }, { metadata: {} }]) {
    assert.equal(await f.deliver(f.event(mismatch)), false)
  }
  assert.equal(await f.deliver(f.event({ paymentStatus: 'unpaid' })), true)
  f.faults.wrongLine = true
  assert.equal(await f.deliver(f.event()), false)
  assert.equal(f.order().status, 'pending')
  assert.equal(f.count('entitlement_transactions'), 0)
})

test('expired checkouts grant nothing, late deliveries and concurrent paid confirmations keep one ledger entry', async t => {
  const f = await fixture(t)
  await f.buy()
  const expired = f.event({ type: 'checkout.session.expired', status: 'expired', paymentStatus: 'unpaid' })
  assert.equal(await f.deliver(expired), true)
  assert.equal(f.order().status, 'expired')
  await assert.rejects(f.buy(), /CHECKOUT_FAILED/)
  assert.equal(f.count('entitlement_transactions'), 0)
  const paid = f.event()
  assert.deepEqual(await Promise.all([f.deliver(paid), f.deliver(paid), f.deliver(f.event())]), [true, true, true])
  assert.equal(await f.deliver({ ...expired, id: 'late' }), true)
  assert.equal(f.order().status, 'paid')
  assert.ok(f.order().fulfilled_at)
  assert.equal(f.order().provider_order_id, paid.paymentId)
  assert.equal(await getAvailableCredits(f.database, 'buyer', new Date()), 50)
  assert.deepEqual([f.count('entitlement_grants'), f.count('entitlement_transactions'), f.count('generation_entitlements')], [1, 1, 0])
  assert.equal(f.sqlite.prepare('SELECT quantity FROM entitlement_transactions').get().quantity, 50)
})

test('definitive create rejection records a failed order and grants nothing', async t => {
  const f = await fixture(t)
  f.faults.reject = true
  await assert.rejects(f.buy(), /CHECKOUT_FAILED/)
  assert.equal(f.order().status, 'failed')
  assert.equal(f.count('entitlement_grants') + f.count('generation_entitlements'), 0)
})

test('failure after confirmed payment is retryable and the same signed event finishes fulfillment', async t => {
  const f = await fixture(t)
  await f.buy()
  f.sqlite.exec("CREATE TRIGGER fixture_outage BEFORE INSERT ON entitlement_transactions BEGIN SELECT RAISE(ABORT,'fixture outage'); END")
  const paid = f.event()
  assert.equal(await f.deliver(paid), false)
  assert.equal(f.order().status, 'paid')
  assert.equal(f.order().fulfilled_at, null)
  assert.equal(f.count('entitlement_grants'), 0)
  f.sqlite.exec('DROP TRIGGER fixture_outage')
  assert.equal(await f.deliver(paid), true)
  assert.equal(f.count('entitlement_transactions'), 1)
  assert.deepEqual({ ...f.sqlite.prepare('SELECT status, attempt_count FROM billing_webhook_events').get() }, { status: 'processed', attempt_count: 2 })
})

test('Generate Once recovers a lost creation response from the webhook and grants only one template entitlement', async t => {
  const f = await fixture(t)
  f.faults.loseResponse = true
  await assert.rejects(f.buy(once))
  assert.equal(f.order().provider_checkout_id, null)
  assert.equal(f.requests[0].params.get('success_url'), `${origin}/templates/${once.templateSlug}?order=${f.order().id}`)
  assert.ok(f.requests[0].params.get('cancel_url').includes('/templates/christmas-snow-effect?'))
  assert.deepEqual(await Promise.all([f.deliver(f.event()), f.deliver(f.event())]), [true, true])
  assert.equal(f.order().provider_checkout_id, `cs_test_${f.order().id}`)
  assert.deepEqual({ ...f.sqlite.prepare('SELECT order_id, template_id, consumed_generation_id FROM generation_entitlements').get() }, {
    order_id: f.order().id, template_id: once.templateSlug, consumed_generation_id: null,
  })
  assert.equal(f.count('generation_entitlements'), 1)
  assert.equal(f.count('entitlement_transactions') + f.count('video_generations') + f.count('video_outbox'), 0)
})

test('an interrupted legacy Generate Once order retries with its original pricing return and provider key', async t => {
  const f = await fixture(t)
  f.faults.loseResponse = true
  await assert.rejects(f.buy(once), /CHECKOUT_CREATION_UNKNOWN/)
  // Restore the local and provider records for a pre-sale $1.99 Checkout with a lost response.
  const [session] = f.sessions.values()
  Object.assign(session, { price: 'price_legacy199', amount_subtotal: 199, amount_total: 199 })
  session.metadata.product_key = 'generation_199'
  f.sqlite.exec(`
    INSERT INTO billing_products(id,code,name,product_kind,active,created_at,updated_at)
    VALUES('old-single','generation_199','Single generation','single_generation',1,1,1);
    INSERT INTO billing_prices(id,product_id,code,billing_type,amount,currency,provider,provider_price_id,active,created_at,updated_at)
    VALUES('old-price','old-single','stripe_generation_199','one_time',199,'USD','stripe','price_legacy199',1,1,1);
    UPDATE billing_orders SET amount=199, product_id='old-single', price_id='old-price', price_code_snapshot='stripe_generation_199',
      product_snapshot=json_set(json_remove(product_snapshot,'$.returnToTemplate'),'$.productKey','generation_199',
        '$.providerPriceId','price_legacy199','$.providerProductId','prod_price_legacy199')
  `)
  const original = f.order().product_snapshot
  f.sqlite.exec(sqlFile('database/catalog.sql'))
  const { orderId } = await f.buy(once)
  assert.equal(f.requests[1].key, f.requests[0].key)
  assert.equal(f.requests[1].params.get('success_url'), `${origin}/pricing?order=${orderId}`)
  assert.equal(f.requests[1].params.get('cancel_url'), f.requests[0].params.get('cancel_url'))
  assert.equal(f.requests[1].params.get('line_items[0][price]'), 'price_legacy199')
  const paid = f.event()
  assert.equal(await f.deliver(paid), true)
  assert.equal(await f.deliver(paid), true)
  assert.equal(f.order().provider_paid_amount, 199)
  assert.equal(f.count('generation_entitlements'), 1)
  f.refunds.push({ id: 're_old', amount: 199, status: 'succeeded' })
  const refund = refundEvent({ id: 'evt_old_refund', type: 'charge.refunded', livemode: false, created: 100, data: { object: { id: 'ch_once' } } })
  assert.equal(await f.deliver(refund), true)
  assert.equal(await f.deliver(f.event()), true)
  assert.equal(f.order().status, 'refunded')
  assert.equal(f.order().amount, 199)
  assert.equal(f.order().product_snapshot, original)
})

test('0008 preserves historical order, refund, price mapping and webhook records with foreign keys enabled', () => {
  const { sqlite, close } = openLedgerDatabase(':memory:', false)
  try {
    const files = migrationFiles().filter(file => file <= '0008_stripe_checkout.sql')
    for (const file of files.slice(0, -1)) sqlite.exec(`BEGIN; ${sqlFile('drizzle/' + file)} COMMIT;`)
    sqlite.exec(`INSERT INTO users(id,clerk_user_id,created_at,updated_at,last_seen_at) VALUES('u','c',1,1,1);
      INSERT INTO billing_products(id,code,name,product_kind,active,created_at,updated_at) VALUES('p','credits_starter','Starter','credit_pack',1,1,1);
      INSERT INTO billing_prices(id,product_id,code,billing_type,amount,currency,provider,provider_product_id,created_at,updated_at) VALUES('r','p','credits_starter','one_time',499,'USD','creem','old',1,1);
      INSERT INTO billing_orders(id,user_id,product_id,price_id,status,amount,currency,provider,product_name_snapshot,price_code_snapshot,entitlement_snapshot,created_at,updated_at) VALUES('o','u','p','r','refunded',499,'USD','creem','Starter','credits_starter','[]',1,1);
      INSERT INTO billing_refunds(id,order_id,provider,status,amount,currency,created_at,updated_at) VALUES('refund','o','creem','succeeded',499,'USD',1,1);
      INSERT INTO billing_webhook_events(id,provider,provider_event_id,event_type,status,payload_hash,created_at,updated_at) VALUES('e','creem','evt','refund.created','processed','h',1,1);`)
    const tables = ['billing_orders', 'billing_prices', 'billing_refunds', 'billing_webhook_events']
    const before = tables.map(t => sqlite.prepare(`SELECT * FROM ${t}`).get())
    sqlite.exec(`BEGIN; ${sqlFile('drizzle/' + files.at(-1))} COMMIT;`)
    sqlite.exec(sqlFile('database/catalog.sql'))
    for (const [i, table] of tables.entries()) {
      const original = before[i]
      const after = sqlite.prepare(`SELECT ${Object.keys(original).join(',')} FROM ${table} WHERE id=?`).get(original.id)
      assert.deepEqual(after, original)
    }
    assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), [])
  } finally { close() }
})

for (const source of ['generate_once', 'credits']) {
  test(`verified Stripe ${source} purchase funds one explicit template booking`, async t => {
    const f = await fixture(t)
    const slug = once.templateSlug
    const storage = { async put() {}, async delete() {} }
    const image = async owner => (await saveImage(f.database, storage, owner, pngFixture(), 'image/png', new Date())).assetId
    await insertUser(f.database, 'other', new Date())
    const asset = await image('buyer'), otherAsset = await image('other')
    const settings = { APP_ENVIRONMENT: 'development', ENABLE_REAL_VIDEO_GENERATION: 'true', GENERATION_TEST_ONLY: 'true',
      GENERATION_TEST_USER_IDS: 'buyer,other', GENERATION_MAX_CONCURRENT_TASKS: '4', GENERATION_MAX_TASK_COST_MICROS: '210000',
      GENERATION_DAILY_BUDGET_MICROS: '840000', VIDEO_BUCKET: storage, VIDEO_ENGINE: { fetch: async () => new Response(null, { status: 204 }) },
      VIDEO_QUEUE: { send: async () => {} } }
    const tag = generationQuoteTag(getTemplateBySlug(slug), 13)
    await assert.rejects(f.buy({ ...once, imageAssetId: otherAsset }), /INVALID_PURCHASE/)
    const intent = source === 'credits' ? { ...pack, returnTemplateSlug: slug } : { ...once, imageAssetId: asset }
    const [order, duplicate] = await Promise.all([f.buy(intent), f.buy(intent, 'second-tab')])
    assert.equal(order.orderId, duplicate.orderId)
    assert.equal(f.sessions.size, 1)
    const funding = source === 'credits' ? { fundingSource: source } : { fundingSource: source, entitlementId: order.orderId }
    const submit = (owner, assetId, key, env = settings, choice = funding) => submitTemplate(f.database, env, owner, key,
      { templateSlug: slug, imageAssetId: assetId, ...choice }, tag)
    await assert.rejects(submit('buyer', asset, 'intent-before-payment'))
    assert.equal(f.requests[0].params.get('success_url'), `${origin}/templates/${slug}?order=${order.orderId}`)
    const paid = f.event({ amount: f.order().amount + 10, details: { amount_tax: 10, amount_discount: 0, amount_shipping: 0 } })
    await f.deliver(paid)
    await f.deliver(paid)
    if (source === 'credits') {
      const unused = await f.buy(once, 'unused-entitlement')
      await f.deliver(f.event({}, unused.orderId))
    }
    await assert.rejects(submit('buyer', asset, 'disabled-intent', { ...settings, ENABLE_REAL_VIDEO_GENERATION: 'false' }))
    await assert.rejects(submit('buyer', otherAsset, 'foreign-image'))
    await assert.rejects(submit('other', otherAsset, 'foreign-order'))
    if (source === 'generate_once') {
      assert.equal((await findTemplatePurchase(f.database, 'buyer', slug)).image.id, asset)
      assert.equal(await findTemplatePurchase(f.database, 'other', slug, order.orderId), null)
      await assert.rejects(submit('buyer', await image('buyer'), 'changed-photo'))
      const original = f.order().product_snapshot
      f.sqlite.prepare("update billing_orders set product_snapshot=json_set(product_snapshot,'$.generation.resolvedParameters.durationSeconds',10) where id=?").run(order.orderId)
      const incompatible = await findTemplatePurchase(f.database, 'buyer', slug)
      assert.equal(incompatible.state, 'unavailable')
      assert.equal(incompatible.availableCount, 0)
      await assert.rejects(submit('buyer', asset, 'changed-scope'))
      f.sqlite.prepare('update billing_orders set product_snapshot=? where id=?').run(original, order.orderId)
      f.sqlite.prepare('update billing_orders set fulfilled_at = null where id = ?').run(order.orderId)
      const fulfilling = await findTemplatePurchase(f.database, 'buyer', slug)
      assert.equal(fulfilling.state, 'confirming')
      assert.equal(fulfilling.paymentStatus, 'paid')
      assert.equal(fulfilling.availableCount, 0)
      await assert.rejects(submit('buyer', asset, 'pending-fulfillment'))
      f.sqlite.prepare('update billing_orders set fulfilled_at = paid_at where id = ?').run(order.orderId)
    }
    assert.equal(f.count('video_generations') + f.count('video_outbox'), 0)
    const task = await submit('buyer', asset, 'explicit-confirm')
    assert.equal((await submit('buyer', asset, 'explicit-confirm')).id, task.id)
    if (source === 'generate_once') {
      await assert.rejects(submit('buyer', asset, 'another-intent'))
      await assert.rejects(submit('buyer', asset, 'explicit-confirm', settings, { fundingSource: 'credits' }))
      const reserved = await findTemplatePurchase(f.database, 'buyer', slug)
      assert.equal(reserved.taskId, task.id)
      assert.equal(reserved.taskStatus, 'queued')
      assert.equal(reserved.availableCount, 0)
    } else {
      assert.equal((await findTemplatePurchase(f.database, 'buyer', slug)).availableCount, 1)
    }
    assert.equal(f.count('video_generations'), 1)
    assert.equal(f.count('video_outbox'), 1)
    assert.equal(f.count('video_attempts'), 0)
    assert.equal(await getAvailableCredits(f.database, 'buyer', new Date()), source === 'credits' ? 37 : 0)
    assert.equal(f.sqlite.prepare('select entitlement_order_id from video_generations').get().entitlement_order_id,
      source === 'generate_once' ? order.orderId : null)
  })
}


test('replaying payment confirmation after an order refund preserves its terminal status and existing entitlement', async t => {
  const f = await fixture(t)
  const { orderId } = await f.buy(once)
  await f.deliver(f.event())
  f.sqlite.prepare("update billing_orders set status='refunded',refunded_at=unixepoch() where id=?").run(orderId)
  assert.equal(await f.deliver(f.event()), true)
  assert.equal(f.order().status, 'refunded')
  assert.equal(f.count('generation_entitlements'), 1)
  assert.equal(await findTemplatePurchase(f.database, 'buyer', once.templateSlug, orderId), null)
})

test('expired Stripe Session releases the template; completed delayed Sessions resume at the template', async t => {
  const f = await fixture(t)
  const first = await f.buy(once)
  const session = [...f.sessions.values()][0]
  f.sqlite.exec('UPDATE billing_orders SET checkout_expires_at=unixepoch()-10')
  session.status = 'expired'
  await assert.rejects(f.buy(once), /CHECKOUT_FAILED/)
  assert.equal(await findTemplatePurchase(f.database, 'buyer', once.templateSlug), null)
  assert.notEqual((await f.buy(once, 'second')).orderId, first.orderId)
})

test('unpaid completion shows confirming and never reopens the completed Checkout', async t => {
  const f = await fixture(t)
  const o = await f.buy(once)
  await f.deliver(f.event({ paymentStatus: 'unpaid' }))
  const purchase = await findTemplatePurchase(f.database, 'buyer', once.templateSlug)
  assert.equal(purchase.state, 'confirming')
  assert.equal(purchase.resumeKey, null)
  assert.equal((await f.buy(once)).checkoutUrl, `/templates/${once.templateSlug}?order=${o.orderId}`)
  assert.equal(f.count('generation_entitlements'), 0)
})

test('new template orders require generation capacity even when their price is active', async t => {
  const f = await fixture(t)
  f.generationEnv.ENABLE_REAL_VIDEO_GENERATION = 'false'
  await assert.rejects(f.buy(once), /SERVICE_UNAVAILABLE/)
  assert.equal(f.count('billing_orders'), 0)
  assert.equal(f.sessions.size, 0)
})

test('local Stripe test checkout grants one unused template generation with the video engine off', async t => {
  const f = await fixture(t)
  Object.assign(f.generationEnv, { APP_URL: origin, STRIPE_MODE: 'test', APP_ENVIRONMENT: 'development',
    ENABLE_REAL_VIDEO_GENERATION: 'false', VIDEO_ENGINE: undefined })
  const { orderId } = await f.buy(once)
  assert.equal(f.requests[0].params.get('success_url'), `${origin}/templates/${once.templateSlug}?order=${orderId}`)
  const paid = f.event()
  assert.equal(await f.deliver(paid), true)
  assert.equal(await f.deliver(paid), true)
  assert.equal((await findTemplatePurchase(f.database, 'buyer', once.templateSlug)).state, 'available')
  const tag = generationQuoteTag(getTemplateBySlug(once.templateSlug), 13)
  await assert.rejects(submitTemplate(f.database, f.generationEnv, 'buyer', 'attempt',
    { ...once, imageAssetId: 'unused', fundingSource: 'generate_once', entitlementId: orderId }, tag), { statusCode: 403 })
  assert.equal(f.count('generation_entitlements'), 1)
  assert.equal(f.count('video_generations') + f.count('video_outbox') + f.count('video_attempts'), 0)
})

for (const timing of ['before paid webhook', 'before use', 'after use']) {
  test(`confirmed Stripe refund revokes one template purchase ${timing} and records used refunds once`, async t => {
    const f = await fixture(t)
    const { orderId } = await f.buy(once)
    if (timing !== 'before paid webhook') await f.deliver(f.event())
    if (timing === 'after use') f.sqlite.prepare('UPDATE generation_entitlements SET consumed_generation_id=? WHERE order_id=?').run('gen_used', orderId)
    const event = refundEvent({ id: 'evt_refund', type: 'charge.refunded', livemode: false, created: 100, data: { object: { id: 'ch_once' } } })
    f.refunds.push({ id: 're_1', amount: 100, status: 'pending' })
    assert.equal(await f.deliver(event), true)
    assert.equal(f.count('generation_purchase_refunds'), 0)
    f.refunds[0].status = 'succeeded'
    assert.equal(await f.deliver({ ...event, id: 'evt_partial' }), true)
    assert.equal(f.order().status, 'partially_refunded')
    assert.equal(await findTemplatePurchase(f.database, 'buyer', once.templateSlug), null)
    f.refunds.push({ id: 're_2', amount: onceAmount - 100, status: 'succeeded' })
    const complete = refundEvent({ id: 'evt_full', type: 'refund.updated', livemode: false, created: 101, data: { object: { charge: 'ch_once' } } })
    assert.equal(await f.deliver(complete), true)
    assert.equal(await f.deliver(complete), true)
    assert.equal(await f.deliver(f.event()), true)
    assert.equal(f.order().status, 'refunded')
    assert.equal(f.count('generation_purchase_refunds'), 1)
    const audit = f.sqlite.prepare('SELECT refunded_amount,used_generation_id FROM generation_purchase_refunds WHERE order_id=?').get(orderId)
    assert.equal(audit.refunded_amount, onceAmount)
    assert.equal(audit.used_generation_id, timing === 'after use' ? 'gen_used' : null)
    assert.equal(await findTemplatePurchase(f.database, 'buyer', once.templateSlug, orderId), null)
  })
}

test('returning to a template discovers the completed Stripe Session before a delayed webhook', async t => {
  const f = await fixture(t)
  const { orderId } = await f.buy(once)
  const session = [...f.sessions.values()][0]
  session.status = 'complete'
  assert.equal((await f.buy(once)).checkoutUrl, `/templates/${once.templateSlug}?order=${orderId}`)
  assert.equal((await findTemplatePurchase(f.database, 'buyer', once.templateSlug)).state, 'confirming')
  assert.equal(f.count('generation_entitlements'), 0)
})

test('a fresh browser intent can replace an expired template Session without its webhook', async t => {
  const f = await fixture(t)
  const { orderId } = await f.buy(once)
  f.sqlite.exec('UPDATE billing_orders SET checkout_expires_at=unixepoch()-1')
  const [session] = f.sessions.values()
  session.status = 'expired'
  const replacement = await f.buy(once, 'another-browser')
  assert.notEqual(replacement.orderId, orderId)
  assert.equal(f.sqlite.prepare('SELECT status FROM billing_orders WHERE id=?').get(orderId).status, 'expired')
})

test('template summary prioritizes reservations then all compatible unused purchases over a stale return order', async t => {
  const f = await fixture(t)
  const slug = once.templateSlug
  const lookup = selection => findTemplatePurchase(f.database, 'buyer', slug, selection)
  // Reconstruct independent historical purchases that the current Checkout guard would coalesce.
  const older = await f.buy(once, 'old-pending')
  const status = f.sqlite.prepare('UPDATE billing_orders SET status=? WHERE id=?')
  status.run('expired', older.orderId)
  const a = await f.buy(once, 'paid-a')
  await f.deliver(f.event({}, a.orderId))
  status.run('refunded', a.orderId)
  const b = await f.buy(once, 'paid-b')
  await f.deliver(f.event({}, b.orderId))
  status.run('paid', a.orderId)
  f.sqlite.prepare("UPDATE billing_orders SET product_snapshot=json_remove(product_snapshot,'$.templateSlug') WHERE id=?").run(a.orderId)
  status.run('pending', older.orderId)
  const selection = { preferredOrder: older.orderId }
  const available = await lookup(selection)
  assert.equal(available.state, 'available')
  assert.equal(available.availableCount, 2)
  assert.equal((await lookup(older.orderId)).state, 'pending')
  assert.equal((await lookup({ preferredOrder: b.orderId })).orderId, b.orderId)
  assert.notEqual((await f.buy(once, 'old-pending')).orderId, older.orderId)
  await assert.rejects(f.buy({ ...once, imageAssetId: 'img_changed' }, 'old-pending'), /IDEMPOTENCY_KEY_REUSED/)
  assert.equal(f.sessions.size, 3)
  const storage = { async put() {}, async delete() {} }
  const { assetId } = await saveImage(f.database, storage, 'buyer', pngFixture(), 'image/png', new Date())
  const task = await submitTemplate(f.database, { ...f.generationEnv, VIDEO_BUCKET: storage }, 'buyer', 'rank-reservation',
    { ...once, imageAssetId: assetId, fundingSource: 'generate_once', entitlementId: a.orderId }, generationQuoteTag(getTemplateBySlug(slug), 13))
  const reserved = await lookup({ preferredOrder: b.orderId })
  assert.equal(reserved.state, 'reserved')
  assert.equal(reserved.taskId, task.id)
  assert.equal(reserved.availableCount, 1)
  f.sqlite.prepare("UPDATE video_generations SET status='failed', terminal_at=unixepoch(), error_at=unixepoch(), error_code='fixture_failed' WHERE id=?").run(task.id)
  assert.equal((await lookup(selection)).availableCount, 2)
  status.run('partially_refunded', a.orderId)
  assert.equal((await lookup(selection)).availableCount, 1)
  f.sqlite.prepare("UPDATE generation_entitlements SET consumed_generation_id='gen_used' WHERE order_id=?").run(b.orderId)
  assert.equal((await lookup(selection)).orderId, older.orderId)
  assert.equal((await lookup(b.orderId)).state, 'consumed')
})

test('resuming needs live unpaid open Session evidence for this order', async t => {
  const f = await fixture(t)
  await f.buy(once)
  const session = [...f.sessions.values()][0]
  const read = () => findTemplatePurchase(f.database, 'buyer', once.templateSlug, {}, f.provider.sessionStatus)
  assert.equal((await findTemplatePurchase(f.database, 'buyer', once.templateSlug)).resumeKey, null)
  assert.equal((await read()).resumeKey, 'same-key')
  session.payment_status = 'paid'
  assert.equal((await read()).resumeKey, null)
  session.payment_status = 'unpaid'
  session.expires_at = 1
  assert.equal((await read()).resumeKey, null)
  session.status = 'complete'
  const completed = await read()
  assert.equal(completed.state, 'confirming')
  assert.equal(completed.resumeKey, null)
})

for (const [id, [key]] of Object.entries(mappedPrices)) {
  test(`Checkout freezes the catalog subtotal for ${key} and fulfills the purchased quantity once`, async t => {
    const f = await fixture(t)
    const product = BILLING_PRODUCTS[key]
    const { orderId } = await f.buy(key === DEFAULT_GENERATION_KEY ? once : { productKey: key })
    assert.equal(f.requests[0].params.get('line_items[0][price]'), id)
    assert.equal(f.order().amount, priceAmount(id))
    assert.equal(f.order().amount, product.amount)
    assert.equal(f.order().currency, 'USD')
    const event = f.event({}, orderId)
    assert.equal(await f.deliver(event), true)
    assert.equal(await f.deliver(event), true)
    if (product.productType === 'credit_pack') {
      assert.equal(await getAvailableCredits(f.database, 'buyer', new Date()), product.credits)
      assert.equal(product.validityDays, 365)
    } else assert.equal(f.count('generation_entitlements'), 1)
  })
}
