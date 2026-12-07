import assert from 'node:assert/strict'
import { createHmac, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createDatabase } from '../packages/data/src/client.ts'
import { insertCatalog, insertGrant, insertGrantTransaction, insertOutputAsset, insertPaidOrder, insertQueuedGeneration } from '../packages/data/test/ledger-harness.ts'
import { Miniflare, migrate, runtimeOptions } from '../workers/video-worker/test/local-runtime.mjs'
import { saveImage } from '../packages/data/src/video/images.ts'
import { r2ObjectStore } from '../workers/video-worker/src/storage.ts'
import { MOCK_FIXTURE_BYTES, MOCK_FIXTURE_SHA256 } from '../workers/video-worker/src/fixture.ts'
import { CHECKOUT_CREDIT_PACK_CONTRACTS, catalogCodes } from '../shared/billing-catalog.ts'
import { pngFixture } from './fixtures/input-image.ts'

// Run against build:local:auth. Clerk's middleware verifies these fixture session
// tokens. Only its JWKS and Backend User responses are supplied by the test.
test('Clerk session middleware, profile upsert, ledger, orders and historical creations share one owner', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'reelbam-identity-'))
  const options = await runtimeOptions(dir, { withApp: true, localWebEntry: true })
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const issuer = 'https://identity-fixture.clerk.accounts.dev'
  const origin = 'http://localhost:3000'
  const kid = 'identity-test'
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' }
  const web = options.workers[0]
  Object.assign(web.bindings, {
    NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from(`${new URL(issuer).host}$`).toString('base64')}`,
    NUXT_CLERK_SECRET_KEY: 'sk_test_fixture_only',
    APP_URL: origin, STRIPE_MODE: 'test', STRIPE_SECRET_KEY: 'sk_test_fixture_only', STRIPE_WEBHOOK_SECRET: 'whsec_fixture_only',
    NUXT_STRIPE_PAYMENT_ENABLED: 'true', NUXT_PUBLIC_STRIPE_PAYMENT_ENABLED: 'true',
    LOCAL_VIDEO_GUEST: 'true', // A leftover Phase 8 guest cookie must not override Clerk.
  })
  let email = 'before@example.test'
  const blocked = []
  const starterAmount = CHECKOUT_CREDIT_PACK_CONTRACTS.credits_starter.amount
  const managedAmounts = { amount_subtotal: starterAmount, managed_payments: { enabled: true }, total_details: { amount_tax: 0, amount_shipping: 0, amount_discount: 0 } }
  let stripeOrder
  web.outboundService = async request => {
    const url = new URL(request.url)
    if (request.method === 'GET' && url.hostname === 'api.clerk.com') {
      if (url.pathname === '/v1/jwks') return Response.json({ keys: [jwk] })
      const user = /^\/v1\/users\/(user_[AB])$/.exec(url.pathname)?.[1]
      if (user) return Response.json({ object: 'user', id: user, primary_email_address_id: 'email_fixture',
        email_addresses: [{ id: 'email_fixture', email_address: email, linked_to: [], verification: { status: 'verified' } }] })
    }
    if (url.hostname === 'api.stripe.com') {
      if (url.pathname === '/v1/prices/price_fixture') return Response.json({ id: 'price_fixture', active: true, livemode: false, currency: 'usd', unit_amount: starterAmount, type: 'one_time', product: 'prod_fixture' })
      if (url.pathname === '/v1/checkout/sessions' && request.method === 'POST') {
        stripeOrder = new URLSearchParams(await request.text()).get('client_reference_id')
        return Response.json({ id: `cs_test_${stripeOrder}`, url: `https://checkout.stripe.com/c/pay/${stripeOrder}`, mode: 'payment', status: 'open',
          ...managedAmounts, amount_total: starterAmount, currency: 'usd', livemode: false, client_reference_id: stripeOrder, expires_at: Math.floor(Date.now() / 1000) + 86400 })
      }
      if (url.pathname === `/v1/checkout/sessions/cs_test_${stripeOrder}/line_items`) return Response.json({ has_more: false, data: [{ quantity: 1, price: { id: 'price_fixture', product: 'prod_fixture' } }] })
    }
    blocked.push(`${request.method} ${url.hostname}${url.pathname}`)
    return new Response(null, { status: 403 })
  }
  options.workers[1].outboundService = () => { assert.fail('Unexpected provider request') }
  const runtime = new Miniflare(options)
  t.after(async () => { await runtime.dispose(); await rm(dir, { recursive: true, force: true }) })
  const binding = await runtime.getD1Database('DB', 'web')
  await migrate(binding)
  const db = createDatabase(binding)
  const bucket = await runtime.getR2Bucket('VIDEO_BUCKET', 'web')
  function token(sub, expired = false) {
    const now = Math.floor(Date.now() / 1000)
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
    const body = encode({ alg: 'RS256', typ: 'JWT', kid }) + '.' + encode({
      iss: issuer, azp: origin, sub, sid: `sess_${randomUUID()}`, iat: now - 120, nbf: now - 120, exp: now + (expired ? -60 : 300),
    })
    return `${body}.${sign('sha256', Buffer.from(body), privateKey).toString('base64url')}`
  }
  const a = token('user_A'), b = token('user_B')
  function request(path, session, method = 'GET', extraHeaders = {}) {
    const headers = { origin, cookie: 'reelbam_local_video=11111111-1111-4111-8111-111111111111', ...extraHeaders }
    if (session) headers.authorization = `Bearer ${session}`
    return runtime.dispatchFetch(origin + path, { method, headers })
  }
  async function json(path, session) {
    const response = await request(path, session)
    assert.equal(response.status, 200, `${path} (${blocked.join(', ')})`)
    return response.json()
  }
  for (const [path, method] of [
    ['/api/billing/checkout', 'POST'], ['/api/me'], ['/api/billing/summary'], ['/api/billing/history'], [`/api/billing/orders/${randomUUID()}`],
    ['/api/video/assets', 'POST'], ['/api/video/assets/img_missing', 'HEAD'], ['/api/video/generations', 'POST'],
    ['/api/video/generations'], ['/api/video/generations/lookup'], ['/api/video/generations/gen_missing'],
  ]) assert.equal((await request(path, null, method)).status, 401, path)
  assert.equal((await request('/api/me', token('user_A', true))).status, 401)
  const [first, repeated] = await Promise.all([json('/api/me', a), json('/api/me', a)])
  assert.equal(first.data.id, repeated.data.id)
  assert.equal(first.data.credits, 0)
  assert.equal(await binding.prepare('SELECT COUNT(*) n FROM entitlement_grants').first('n'), 0)
  const userId = first.data.id, now = new Date(), order = randomUUID()
  const { productId, priceId } = await insertCatalog(db, now)
  await insertPaidOrder(db, { id: order, userId, productId, priceId, amount: 100, grantedQuantity: 7, providerOrderId: 'fixture-order', now })
  const grant = { userId, sourceId: order, sourceType: 'order', now }
  await insertGrant(db, { ...grant, id: 'fixture-grant', granted: 7, remaining: 7 })
  await insertGrantTransaction(db, { ...grant, id: 'fixture-tx', grantId: 'fixture-grant', quantity: 7, idempotencyKey: 'fixture-grant' })
  const { assetId } = await saveImage(db, r2ObjectStore(bucket), userId, pngFixture(), 'image/png', now)
  const task = 'gen_history', output = 'asset_history'
  await insertQueuedGeneration(db, { id: task, userId, credits: 0, now })
  await insertOutputAsset(db, { id: output, userId, now })
  await bucket.put(`out/${output}.mp4`, MOCK_FIXTURE_BYTES, { httpMetadata: { contentType: 'video/mp4' }, sha256: MOCK_FIXTURE_SHA256 })
  await binding.prepare('UPDATE video_assets SET byte_size=?, content_hash=? WHERE id=?').bind(MOCK_FIXTURE_BYTES.length, MOCK_FIXTURE_SHA256, output).run()
  await binding.prepare(`UPDATE video_generations SET status='succeeded', terminal_at=unixepoch(), mode='image-to-video',
    template_id='christmas-snow-effect', template_slug='christmas-snow-effect', template_title='Christmas Snow Effect',
    image_asset_id=?, output_asset_id=? WHERE id=?`).bind(assetId, output, task).run()
  email = 'after@example.test'
  const again = token('user_A')
  const profile = (await json('/api/me', again)).data
  assert.equal(profile.id, userId)
  assert.equal(profile.credits, 7)
  assert.equal(profile.email, email)
  const other = (await json('/api/me', b)).data
  assert.notEqual(other.id, userId) // Both fixture profiles now have the same email.
  assert.equal(other.credits, 0)
  for (const path of [`/api/billing/orders/${order}`, `/api/video/assets/${assetId}`, `/api/video/assets/${output}`, `/api/video/assets/${output}?download=1`, `/api/video/generations/${task}`]) {
    assert.equal((await request(path, again)).status, 200, path)
    assert.equal((await request(path, b)).status, 404, path)
    assert.equal((await request(path, null)).status, 401, path)
  }
  assert.equal((await request(`/api/video/assets/${output}`, again, 'HEAD')).headers.get('content-length'), String(MOCK_FIXTURE_BYTES.length))
  assert.equal((await request(`/api/video/assets/${output}`, again, 'GET', { range: 'bytes=0-9' })).status, 206)
  assert.equal((await json('/api/billing/history', again)).data.paymentHistory.length, 1)
  assert.equal((await json('/api/billing/history', b)).data.paymentHistory.length, 0)
  assert.deepEqual((await json('/api/video/generations', again)).items.map(item => item.id), [task])
  assert.deepEqual((await json('/api/video/generations', b)).items, [])
  const selection = `/api/video/generations?ids=${task}`
  assert.deepEqual((await json(selection, again)).items.map(item => item.id), [task])
  assert.deepEqual((await json(selection, b)).items, [])
  assert.equal((await request(selection, null)).status, 401)
  assert.equal((await request(selection + '&filter=failed', again)).status, 400)
  assert.equal((await request('/api/video/generations?ids=' + Array(21).fill(task).join(','), again)).status, 400)
  assert.equal(await binding.prepare('SELECT COUNT(*) n FROM users').first('n'), 2)
  assert.equal(await binding.prepare('SELECT COUNT(*) n FROM entitlement_transactions').first('n'), 1)
  const seed = await readFile(new URL('../database/catalog.sql', import.meta.url), 'utf8')
  for (const statement of seed.split(';').filter(s => s.trim())) await binding.prepare(statement).run()
  await binding.prepare("UPDATE billing_prices SET provider_price_id='price_fixture', active=1 WHERE code=?").bind(`stripe_${catalogCodes('credits_starter').priceCode}`).run()
  const available = await json('/api/billing/credit-packs', null)
  assert.ok(available.purchasable.includes('credits_starter'))
  const access = await json('/api/video/access?template=christmas-snow-effect', a)
  assert.equal(access.checkoutOnly, true)
  assert.equal(access.enabled, false)
  assert.equal(access.uploadAllowed, false)
  const checkout = await runtime.dispatchFetch(origin + '/api/billing/checkout', { method: 'POST', headers: { origin, authorization: `Bearer ${a}`,
    'content-type': 'application/json', 'idempotency-key': 'auth-checkout' }, body: JSON.stringify({ productKey: 'credits_starter' }) })
  const result = await checkout.json()
  assert.equal(checkout.status, 200, result.code)
  assert.equal(result.data.orderId, stripeOrder)
  assert.equal(await binding.prepare('SELECT amount FROM billing_orders WHERE id=?').bind(stripeOrder).first('amount'), starterAmount)
  const when = Math.floor(Date.now() / 1000)
  const raw = JSON.stringify({ id: 'evt_fixture_http', object: 'event', created: when, type: 'checkout.session.completed', livemode: false,
    data: { object: { id: `cs_test_${stripeOrder}`, mode: 'payment', status: 'complete', payment_status: 'paid', client_reference_id: stripeOrder, livemode: false,
      ...managedAmounts, amount_total: starterAmount, currency: 'usd', payment_intent: 'pi_fixture_http', metadata: { order_id: stripeOrder, user_id: userId, product_key: 'credits_starter', product_type: 'credit_pack' } } } })
  const signed = `t=${when},v1=${createHmac('sha256', 'whsec_fixture_only').update(`${when}.${raw}`).digest('hex')}`
  for (const signature of ['', 'invalid', signed, signed]) {
    const response = await runtime.dispatchFetch(origin + '/api/webhooks/stripe', { method: 'POST', headers: { 'stripe-signature': signature, 'content-type': 'application/json' }, body: raw })
    assert.equal(response.status, signature === signed ? 200 : 400)
  }
  const confirmed = (await json(`/api/billing/orders/${stripeOrder}`, a)).data
  assert.equal(confirmed.fulfillment, 'fulfilled')
  assert.deepEqual(confirmed.credits, { purchased: 50, available: 57 })
  assert.equal((await request(`/api/billing/orders/${stripeOrder}`, b)).status, 404)
  assert.equal((await json('/api/me', a)).data.credits, 57)
  assert.equal((await json('/api/me', b)).data.credits, 0)
  assert.ok((await json('/api/billing/history', a)).data.paymentHistory.some(row => row.details.processorName === 'Stripe'))
  assert.deepEqual(blocked, [])
})
