import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { BILLING_PRODUCTS, listCreditPacks } from '../../../shared/billing-catalog.ts'
import { getAvailableCredits } from '../src/credits/spendable.ts'
import { entitlementTransactions, insertGrant, insertGrantTransaction, insertUser, openLedgerDatabase } from './ledger-harness.ts'

function readSql(path: string) {
  return readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')
}

function openBeforePricingMigration() {
  const handle = openLedgerDatabase(':memory:', false)
  for (const migration of ['0000_fast_magdalene', '0001_video_business', '0002_provider_cost_check', '0003_ledger_integrity']) {
    handle.sqlite.exec(`BEGIN; ${readSql(`drizzle/${migration}.sql`)} COMMIT;`)
  }
  return handle
}

test('V1 migration and repeated catalog seeds preserve a spent legacy grant, its order, ledger and environment mappings', async (context) => {
  const { sqlite, database, close } = openBeforePricingMigration()
  context.after(close)
  const now = new Date('2026-11-26T00:00:00Z')
  const legacyEntitlement = [{ entitlement_key: 'credits', entitlement_type: 'consumable', quantity: 5, grant_cadence: 'purchase', expiration_policy: 'fixed_duration', duration_days: 365 }]
  await insertUser(database, 'buyer', now)
  sqlite.exec(`
    INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
    VALUES ('old-product', 'credit_pack_5', '5 Credits', 'credit_pack', 1, 1, 1);
    INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, provider_product_id, active, created_at, updated_at)
    VALUES ('old-price', 'old-product', 'credit_pack_5_usd', 'one_time', 499, 'USD', 'creem', 'legacy-test-mapping', 1, 1, 1);
    INSERT INTO product_entitlements (id, product_id, entitlement_key, entitlement_type, quantity, grant_cadence, expiration_policy, duration_days, created_at, updated_at)
    VALUES ('old-entitlement', 'old-product', 'credits', 'consumable', 5, 'purchase', 'fixed_duration', 365, 1, 1);`)
  sqlite.prepare(`INSERT INTO billing_orders (id, user_id, product_id, price_id, status, amount, currency, provider,
    product_name_snapshot, price_code_snapshot, entitlement_snapshot, provider_order_id, paid_at, created_at, updated_at)
    VALUES ('old-order', 'buyer', 'old-product', 'old-price', 'paid', 499, 'USD', 'creem',
    '5 Credits', 'credit_pack_5_usd', ?, 'old-provider-order', 1, 1, 1)`).run(JSON.stringify(legacyEntitlement))
  await insertGrant(database, { id: 'old-grant', userId: 'buyer', sourceType: 'order', sourceId: 'old-order', granted: 5, remaining: 3, now })
  await insertGrantTransaction(database, { id: 'initial', userId: 'buyer', grantId: 'old-grant', quantity: 5, sourceType: 'order', sourceId: 'old-order', idempotencyKey: 'initial', now })
  await database.insert(entitlementTransactions).values({
    id: 'spent', userId: 'buyer', grantId: 'old-grant', transactionType: 'consume', quantity: -2,
    sourceType: 'video_generation', sourceId: 'old-video', balanceBefore: 5, balanceAfter: 3, idempotencyKey: 'spent', createdAt: now,
  })
  const order = sqlite.prepare('SELECT * FROM billing_orders').get()
  const history = () => [
    sqlite.prepare('SELECT * FROM entitlement_grants').all(),
    sqlite.prepare('SELECT * FROM entitlement_transactions ORDER BY ledger_sequence').all(),
    sqlite.prepare("SELECT * FROM billing_products WHERE id = 'old-product'").get(),
    sqlite.prepare("SELECT * FROM billing_prices WHERE id = 'old-price'").get(),
    sqlite.prepare("SELECT * FROM product_entitlements WHERE id = 'old-entitlement'").get(),
  ]
  const originalHistory = history()
  sqlite.exec(`BEGIN; ${readSql('drizzle/0004_v1_pricing.sql')} COMMIT;`)
  const seed = readSql('tests/legacy-billing/catalog.sql')
  sqlite.exec(seed)
  const rows = sqlite.prepare(`SELECT p.code, p.name, p.product_kind, r.amount, r.currency, r.active, r.provider_product_id, e.quantity, e.duration_days
    FROM billing_products p JOIN billing_prices r ON r.product_id = p.id
    LEFT JOIN product_entitlements e ON e.product_id = p.id WHERE p.id <> 'old-product'`).all()
  assert.deepEqual(listCreditPacks().map(pack => [pack.name, pack.credits, pack.amount, pack.validityDays]), [
    ['Starter', 50, 499, 365], ['Creator', 100, 899, 365], ['Studio', 300, 1999, 365],
  ])
  assert.deepEqual(Object.values(BILLING_PRODUCTS).filter(product => product.productType === 'single_generation').map(product => product.amount), [199, 299, 399, 499, 699, 999])
  assert.equal(rows.length, 9)
  for (const [key, product] of Object.entries(BILLING_PRODUCTS)) {
    const code = product.productType === 'credit_pack' ? `credit_pack_${product.credits}` : key
    const row = rows.find(item => item.code === code)
    assert.ok(row, key)
    assert.deepEqual({ ...row }, {
      code, name: product.name, product_kind: product.productType, amount: product.amount, currency: product.currency,
      active: 0, provider_product_id: null,
      quantity: product.productType === 'credit_pack' ? product.credits : null,
      duration_days: product.productType === 'credit_pack' ? product.validityDays : null,
    })
  }
  const mappings = readSql('tests/legacy-billing/configure-products.sql.example')
  sqlite.prepare(mappings.replace("'credit_pack_100_usd', NULL", "'credit_pack_100_usd', ?")).run('test-creator-mapping')
  sqlite.exec(mappings)
  sqlite.exec(seed)
  const mapped = sqlite.prepare("SELECT active, provider_product_id FROM billing_prices WHERE code = 'credit_pack_100_usd'").get()
  assert.deepEqual({ ...mapped }, { active: 1, provider_product_id: 'test-creator-mapping' })
  assert.deepEqual({ ...sqlite.prepare('SELECT * FROM billing_orders').get() }, { ...order, product_snapshot: null })
  assert.deepEqual(history(), originalHistory)
  assert.equal(await getAvailableCredits(database, 'buyer', now), 3)
  assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), [])
})

for (const layout of ['deployed price codes', 'product keys'] as const) {
  test(`upgrade preserves configured packs, paused sales and pending order identities with ${layout}`, async (context) => {
    const { sqlite, database, close } = openBeforePricingMigration()
    context.after(close)
    await insertUser(database, 'buyer', new Date())
    for (const pack of listCreditPacks()) {
      const deployed = layout === 'deployed price codes'
      const productCode = deployed ? `credit_pack_${pack.credits}` : pack.productKey
      const priceCode = deployed ? `credit_pack_${pack.credits}_usd` : pack.productKey
      sqlite.prepare(`INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
        VALUES (?, ?, ?, 'credit_pack', ?, 1, 1)`).run(`p${pack.credits}`, productCode, pack.name, Number(pack.credits !== 300))
      sqlite.prepare(`INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, provider_product_id, active, created_at, updated_at)
        VALUES (?, ?, ?, 'one_time', ?, 'USD', 'creem', ?, ?, 1, 1)`).run(`r${pack.credits}`, `p${pack.credits}`, priceCode, pack.amount, `mapped-${pack.credits}`, Number(pack.credits !== 100))
      sqlite.prepare(`INSERT INTO product_entitlements (id, product_id, entitlement_key, entitlement_type, quantity, grant_cadence, expiration_policy, duration_days, created_at, updated_at)
        VALUES (?, ?, 'credits', 'consumable', ?, 'purchase', 'fixed_duration', 365, 1, 1)`).run(`e${pack.credits}`, `p${pack.credits}`, pack.credits)
      sqlite.prepare(`INSERT INTO billing_orders (id, user_id, product_id, price_id, status, amount, currency, provider,
        product_name_snapshot, price_code_snapshot, entitlement_snapshot, checkout_idempotency_key, provider_checkout_url, created_at, updated_at)
        VALUES (?, 'buyer', ?, ?, 'pending', ?, 'USD', 'creem', ?, ?, '[]', ?, ?, 1, 1)`).run(
        `order-${pack.credits}`, `p${pack.credits}`, `r${pack.credits}`, pack.amount, pack.name, priceCode, `retry-${pack.credits}`, `https://example.test/pay/${pack.credits}`,
      )
    }
    const identities = () => sqlite.prepare(`SELECT p.id, p.code, p.active, r.id AS price_id, r.code AS price_code, r.active AS price_active,
      r.provider_product_id, e.id AS entitlement_id, e.quantity, e.duration_days FROM billing_products p
      JOIN billing_prices r ON r.product_id = p.id JOIN product_entitlements e ON e.product_id = p.id ORDER BY e.quantity`).all()
    const before = identities()
    const orders = sqlite.prepare('SELECT * FROM billing_orders ORDER BY id').all()
    sqlite.exec(`BEGIN; ${readSql('drizzle/0004_v1_pricing.sql')} COMMIT;`)
    sqlite.exec(readSql('tests/legacy-billing/catalog.sql'))
    sqlite.exec(readSql('tests/legacy-billing/configure-products.sql.example'))
    sqlite.exec(readSql('tests/legacy-billing/catalog.sql'))
    assert.deepEqual(identities(), before)
    assert.deepEqual(sqlite.prepare('SELECT * FROM billing_orders ORDER BY id').all().map(row => ({ ...row })), orders.map(row => ({ ...row, product_snapshot: null })))
    assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), [])
  })
}
