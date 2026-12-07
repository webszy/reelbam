import { writeFileSync } from 'node:fs'
import { BILLING_PRODUCTS, catalogCodes, creditPackEntitlement } from '../shared/billing-catalog.ts'

const quote = value => `'${String(value).replaceAll("'", "''")}'`
const statements = ['-- Generated from shared/billing-catalog.ts. Stripe Price mappings and environment activation are managed separately.']

const mappings = []
for (const [key, product] of Object.entries(BILLING_PRODUCTS)) {
  if (!product.enabled) continue
  if (![product.regularAmount, product.saleAmount].every(amount => Number.isSafeInteger(amount) && amount > 0) || product.saleAmount > product.regularAmount || !/^[A-Z]{3}$/.test(product.currency)) {
    throw new Error(`Invalid price for ${key}`)
  }
  const { productCode } = catalogCodes(key)
  const hasAlias = productCode !== key
  const selectProduct = hasAlias ? `code IN (${quote(productCode)}, ${quote(key)})` : `code = ${quote(key)}`
  const existingAlias = hasAlias ? `\nWHERE NOT EXISTS (SELECT 1 FROM billing_products WHERE code = ${quote(key)})` : ''
  statements.push(`
INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT ${quote(`product_${productCode}`)}, ${quote(productCode)}, ${quote(product.name)}, ${quote(product.productType)}, ${Number(product.enabled)}, unixepoch(), unixepoch()${existingAlias}
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = ${quote(product.name)}, updated_at = unixepoch()
WHERE ${selectProduct} AND name != ${quote(product.name)};`)

  // Each immutable Stripe Price has its own row. Seeding either mode preserves all existing mappings.
  for (const amount of new Set([product.saleAmount, product.regularAmount])) {
    const { priceCode } = catalogCodes(key, amount)
    const storedPriceCode = quote(`stripe_${priceCode}`)
    mappings.push(`  (${quote(priceCode)}, NULL)`)
    statements.push(`
INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || (${storedPriceCode}), id, ${storedPriceCode}, 'one_time', ${amount}, ${quote(product.currency)}, 'stripe', 0, unixepoch(), unixepoch()
FROM billing_products WHERE ${selectProduct}
ON CONFLICT(code) DO NOTHING;`)
  }

  if (product.productType === 'credit_pack') {
    const item = creditPackEntitlement(product)
    if (![item.quantity, item.duration_days].every(value => Number.isSafeInteger(value) && value > 0)) {
      throw new Error(`Invalid credit entitlement for ${key}`)
    }
    statements.push(`
INSERT INTO product_entitlements (id, product_id, entitlement_key, entitlement_type, quantity, grant_cadence, expiration_policy, duration_days, created_at, updated_at)
SELECT 'entitlement_' || code, id, ${quote(item.entitlement_key)}, ${quote(item.entitlement_type)}, ${item.quantity}, ${quote(item.grant_cadence)}, ${quote(item.expiration_policy)}, ${item.duration_days}, unixepoch(), unixepoch()
FROM billing_products WHERE ${selectProduct}
ON CONFLICT(product_id, entitlement_key) DO UPDATE SET quantity = excluded.quantity, duration_days = excluded.duration_days, updated_at = excluded.updated_at
WHERE product_entitlements.quantity != excluded.quantity OR product_entitlements.duration_days != excluded.duration_days;`)
  }
}

writeFileSync(new URL('../database/catalog.sql', import.meta.url), statements.join('\n') + '\n')

writeFileSync(new URL('../database/configure-products.sql.example', import.meta.url), `-- Generated from shared/billing-catalog.ts. Copy locally and fill in verified Stripe Test Price IDs.
-- Codes end in the USD unit amount in cents. NULL leaves an existing mapping alone.
WITH mapping(price_code, stripe_price_id) AS (VALUES
${mappings.join(',\n')}
)
UPDATE billing_prices
SET provider_price_id = trim(mapping.stripe_price_id), active = 1, updated_at = unixepoch()
FROM mapping
WHERE billing_prices.code = 'stripe_' || mapping.price_code
  AND billing_prices.provider = 'stripe'
  AND trim(mapping.stripe_price_id) LIKE 'price_%';
`)
