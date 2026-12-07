-- Generated from shared/billing-catalog.ts. Stripe Price mappings and environment activation are managed separately.

INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT 'product_credit_pack_50', 'credit_pack_50', 'Starter', 'credit_pack', 1, unixepoch(), unixepoch()
WHERE NOT EXISTS (SELECT 1 FROM billing_products WHERE code = 'credits_starter')
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = 'Starter', updated_at = unixepoch()
WHERE code IN ('credit_pack_50', 'credits_starter') AND name != 'Starter';

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('stripe_credit_pack_50_usd_909'), id, 'stripe_credit_pack_50_usd_909', 'one_time', 909, 'USD', 'stripe', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_50', 'credits_starter')
ON CONFLICT(code) DO NOTHING;

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('stripe_credit_pack_50_usd_999'), id, 'stripe_credit_pack_50_usd_999', 'one_time', 999, 'USD', 'stripe', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_50', 'credits_starter')
ON CONFLICT(code) DO NOTHING;

INSERT INTO product_entitlements (id, product_id, entitlement_key, entitlement_type, quantity, grant_cadence, expiration_policy, duration_days, created_at, updated_at)
SELECT 'entitlement_' || code, id, 'credits', 'consumable', 50, 'purchase', 'fixed_duration', 365, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_50', 'credits_starter')
ON CONFLICT(product_id, entitlement_key) DO UPDATE SET quantity = excluded.quantity, duration_days = excluded.duration_days, updated_at = excluded.updated_at
WHERE product_entitlements.quantity != excluded.quantity OR product_entitlements.duration_days != excluded.duration_days;

INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT 'product_credit_pack_100', 'credit_pack_100', 'Creator', 'credit_pack', 1, unixepoch(), unixepoch()
WHERE NOT EXISTS (SELECT 1 FROM billing_products WHERE code = 'credits_creator')
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = 'Creator', updated_at = unixepoch()
WHERE code IN ('credit_pack_100', 'credits_creator') AND name != 'Creator';

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('stripe_credit_pack_100_usd_1609'), id, 'stripe_credit_pack_100_usd_1609', 'one_time', 1609, 'USD', 'stripe', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_100', 'credits_creator')
ON CONFLICT(code) DO NOTHING;

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('stripe_credit_pack_100_usd_1899'), id, 'stripe_credit_pack_100_usd_1899', 'one_time', 1899, 'USD', 'stripe', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_100', 'credits_creator')
ON CONFLICT(code) DO NOTHING;

INSERT INTO product_entitlements (id, product_id, entitlement_key, entitlement_type, quantity, grant_cadence, expiration_policy, duration_days, created_at, updated_at)
SELECT 'entitlement_' || code, id, 'credits', 'consumable', 100, 'purchase', 'fixed_duration', 365, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_100', 'credits_creator')
ON CONFLICT(product_id, entitlement_key) DO UPDATE SET quantity = excluded.quantity, duration_days = excluded.duration_days, updated_at = excluded.updated_at
WHERE product_entitlements.quantity != excluded.quantity OR product_entitlements.duration_days != excluded.duration_days;

INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT 'product_credit_pack_300', 'credit_pack_300', 'Studio', 'credit_pack', 1, unixepoch(), unixepoch()
WHERE NOT EXISTS (SELECT 1 FROM billing_products WHERE code = 'credits_studio')
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = 'Studio', updated_at = unixepoch()
WHERE code IN ('credit_pack_300', 'credits_studio') AND name != 'Studio';

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('stripe_credit_pack_300_usd_3909'), id, 'stripe_credit_pack_300_usd_3909', 'one_time', 3909, 'USD', 'stripe', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_300', 'credits_studio')
ON CONFLICT(code) DO NOTHING;

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('stripe_credit_pack_300_usd_4999'), id, 'stripe_credit_pack_300_usd_4999', 'one_time', 4999, 'USD', 'stripe', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_300', 'credits_studio')
ON CONFLICT(code) DO NOTHING;

INSERT INTO product_entitlements (id, product_id, entitlement_key, entitlement_type, quantity, grant_cadence, expiration_policy, duration_days, created_at, updated_at)
SELECT 'entitlement_' || code, id, 'credits', 'consumable', 300, 'purchase', 'fixed_duration', 365, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_300', 'credits_studio')
ON CONFLICT(product_id, entitlement_key) DO UPDATE SET quantity = excluded.quantity, duration_days = excluded.duration_days, updated_at = excluded.updated_at
WHERE product_entitlements.quantity != excluded.quantity OR product_entitlements.duration_days != excluded.duration_days;

INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT 'product_generate_once', 'generate_once', 'Single generation', 'single_generation', 1, unixepoch(), unixepoch()
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = 'Single generation', updated_at = unixepoch()
WHERE code = 'generate_once' AND name != 'Single generation';

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('stripe_generate_once_209'), id, 'stripe_generate_once_209', 'one_time', 209, 'USD', 'stripe', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code = 'generate_once'
ON CONFLICT(code) DO NOTHING;

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('stripe_generate_once_299'), id, 'stripe_generate_once_299', 'one_time', 299, 'USD', 'stripe', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code = 'generate_once'
ON CONFLICT(code) DO NOTHING;
