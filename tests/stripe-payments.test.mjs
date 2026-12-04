import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { insertUser, openLedgerDatabase } from '../packages/data/test/ledger-harness.ts'
import { getAvailableCredits } from '../packages/data/src/credits/spendable.ts'
import { initiateCheckout } from '../server/utils/zBilling/application/create-checkout.ts'
import { stripeProvider, checkoutEvent } from '../server/utils/zBilling/providers/stripe.ts'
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

async function fixture(t) {
  const { database, sqlite, close } = openLedgerDatabase(':memory:')
  t.after(close)
  await insertUser(database, 'buyer', new Date())
  sqlite.exec(sqlFile('database/catalog.sql'))
  sqlite.exec(sqlFile('database/configure-products.sql.example').replace("'credit_pack_50_usd', NULL", "'credit_pack_50_usd', 'price_pack'").replace("'generation_199', NULL", "'generation_199', 'price_single'"))
  const sessions = new Map(), requests = []
  const faults = { loseResponse: false, wrongLine: false, reject: false }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { hostname, pathname } = new URL(url)
    assert.equal(hostname, 'api.stripe.com')
    if (pathname.startsWith('/v1/prices/')) {
      const id = pathname.split('/').at(-1)
      return Response.json({ id, active: true, type: 'one_time', livemode: false, currency: 'usd', unit_amount: id === 'price_pack' ? 499 : 199, product: `prod_${id}` })
    }
    if (pathname.endsWith('/line_items')) {
      const id = [...sessions.values()].find(s => s.id === pathname.split('/').at(-2)).price
      return Response.json({ has_more: false, data: [{ quantity: 1, price: { id: faults.wrongLine ? 'price_wrong' : id, product: `prod_${id}` } }] })
    }
    assert.equal(pathname, '/v1/checkout/sessions')
    const params = new URLSearchParams(init.body), order = params.get('client_reference_id'), price = params.get('line_items[0][price]')
    const key = new Headers(init.headers).get('idempotency-key')
    assert.equal(key, `reelbam-checkout-${order}`)
    assert.equal(params.get('allowed_payment_method_types[0]'), 'card')
    assert.equal(params.get('mode'), 'payment')
    assert.equal(params.get('success_url'), `${origin}/pricing?order=${order}`)
    requests.push({ params, key })
    if (faults.reject) return Response.json({ error: { type: 'invalid_request_error', message: 'fixture rejected' } }, { status: 400 })
    if (!sessions.has(key)) sessions.set(key, { id: `cs_test_${order}`, client_reference_id: order, price, url: `https://checkout.stripe.com/c/pay/${order}`,
      mode: 'payment', status: 'open', livemode: false, amount_total: price === 'price_pack' ? 499 : 199, currency: 'usd', expires_at: Math.floor(Date.now() / 1000) + 86400 })
    if (faults.loseResponse) { faults.loseResponse = false; throw new Error('fixture lost response') }
    return Response.json(sessions.get(key))
  })
  const provider = stripeProvider(env)
  const buy = (intent = pack, key = 'same-key') => initiateCheckout({ database, userId: 'buyer', intent, idempotencyKey: key, origin, provider })
  const count = table => sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get().n
  const order = () => sqlite.prepare('SELECT * FROM billing_orders LIMIT 1').get()
  function event(overrides = {}) {
    const row = order(), snapshot = JSON.parse(row.product_snapshot)
    return { id: crypto.randomUUID(), type: 'checkout.session.completed', live: false, created: Math.floor(Date.now() / 1000),
      sessionId: `cs_test_${row.id}`, mode: 'payment', sessionLive: false, status: 'complete', paymentStatus: 'paid', amount: row.amount,
      currency: 'usd', orderId: row.id, metadata: { order_id: row.id, user_id: 'buyer', product_key: snapshot.productKey, product_type: snapshot.productType },
      paymentId: `pi_${row.id}`, ...overrides }
  }
  const deliver = e => processPaymentEvent(database, e, 'fixture-hash', provider)
  return { sqlite, database, provider, buy, sessions, requests, faults, count, order, event, deliver }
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
  assert.equal(f.requests[0].params.get('cancel_url'), `${origin}/pricing?checkout=cancel&order=${a.orderId}`)
  await assert.rejects(f.buy(once), /IDEMPOTENCY_KEY_REUSED/)
  assert.equal(f.count('video_generations') + f.count('entitlement_transactions') + f.count('generation_entitlements'), 0)
})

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
  assert.ok(f.requests[0].params.get('cancel_url').includes('/templates/christmas-snow-effect?'))
  assert.deepEqual(await Promise.all([f.deliver(f.event()), f.deliver(f.event())]), [true, true])
  assert.equal(f.order().provider_checkout_id, `cs_test_${f.order().id}`)
  assert.deepEqual({ ...f.sqlite.prepare('SELECT order_id, template_id, consumed_generation_id FROM generation_entitlements').get() }, {
    order_id: f.order().id, template_id: once.templateSlug, consumed_generation_id: null,
  })
  assert.equal(f.count('generation_entitlements'), 1)
  assert.equal(f.count('entitlement_transactions') + f.count('video_generations') + f.count('video_outbox'), 0)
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
    await f.deliver(f.event())
    await f.deliver(f.event())
    await assert.rejects(submit('buyer', asset, 'disabled-intent', { ...settings, ENABLE_REAL_VIDEO_GENERATION: 'false' }))
    await assert.rejects(submit('buyer', otherAsset, 'foreign-image'))
    await assert.rejects(submit('other', otherAsset, 'foreign-order'))
    if (source === 'generate_once') {
      assert.equal((await findTemplatePurchase(f.database, 'buyer', slug)).image.id, asset)
      assert.equal(await findTemplatePurchase(f.database, 'other', slug, order.orderId), null)
      await assert.rejects(submit('buyer', await image('buyer'), 'changed-photo'))
      const original = f.order().product_snapshot
      f.sqlite.prepare("update billing_orders set product_snapshot=json_set(product_snapshot,'$.generation.resolvedParameters.durationSeconds',10) where id=?").run(order.orderId)
      await assert.rejects(submit('buyer', asset, 'changed-scope'))
      f.sqlite.prepare('update billing_orders set product_snapshot=? where id=?').run(original, order.orderId)
      f.sqlite.prepare('update billing_orders set fulfilled_at = null where id = ?').run(order.orderId)
      await assert.rejects(submit('buyer', asset, 'pending-fulfillment'))
      f.sqlite.prepare('update billing_orders set fulfilled_at = paid_at where id = ?').run(order.orderId)
    }
    assert.equal(f.count('video_generations') + f.count('video_outbox'), 0)
    const task = await submit('buyer', asset, 'explicit-confirm')
    assert.equal((await submit('buyer', asset, 'explicit-confirm')).id, task.id)
    if (source === 'generate_once') {
      await assert.rejects(submit('buyer', asset, 'another-intent'))
      await assert.rejects(submit('buyer', asset, 'explicit-confirm', settings, { fundingSource: 'credits' }))
      assert.equal((await findTemplatePurchase(f.database, 'buyer', slug)).taskId, task.id)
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
