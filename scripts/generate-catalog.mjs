import { writeFileSync } from 'node:fs'
import { BILLING_PRODUCTS, catalogCodes, creditPackEntitlement } from '../shared/billing-catalog.ts'

const quote = value => `'${String(value).replaceAll("'", "''")}'`
const statements = ['-- Generated from shared/billing-catalog.ts. Creem mappings and environment activation are managed separately.']

for (const [key, product] of Object.entries(BILLING_PRODUCTS)) {
  if (!Number.isSafeInteger(product.amount) || product.amount <= 0 || !/^[A-Z]{3}$/.test(product.currency)) {
    throw new Error(`Invalid price for ${key}`)
  }
  const { productCode, priceCode } = catalogCodes(key)
  const hasAlias = productCode !== key
  const selectProduct = hasAlias ? `code IN (${quote(productCode)}, ${quote(key)})` : `code = ${quote(key)}`
  const storedPriceCode = hasAlias ? `CASE code WHEN ${quote(key)} THEN ${quote(key)} ELSE ${quote(priceCode)} END` : quote(priceCode)
  const existingAlias = hasAlias ? `\nWHERE NOT EXISTS (SELECT 1 FROM billing_products WHERE code = ${quote(key)})` : ''
  statements.push(`
INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT ${quote(`product_${productCode}`)}, ${quote(productCode)}, ${quote(product.name)}, ${quote(product.productType)}, ${Number(product.enabled)}, unixepoch(), unixepoch()${existingAlias}
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = ${quote(product.name)}, updated_at = unixepoch()
WHERE ${selectProduct} AND name != ${quote(product.name)};

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || (${storedPriceCode}), id, ${storedPriceCode}, 'one_time', ${product.amount}, ${quote(product.currency)}, 'creem', 0, unixepoch(), unixepoch()
FROM billing_products WHERE ${selectProduct}
ON CONFLICT(code) DO UPDATE SET amount = excluded.amount, currency = excluded.currency, updated_at = excluded.updated_at
WHERE billing_prices.amount != excluded.amount OR billing_prices.currency != excluded.currency;`)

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
