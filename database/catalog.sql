-- Generated from shared/billing-catalog.ts. Creem mappings and environment activation are managed separately.

INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT 'product_credit_pack_50', 'credit_pack_50', 'Starter', 'credit_pack', 1, unixepoch(), unixepoch()
WHERE NOT EXISTS (SELECT 1 FROM billing_products WHERE code = 'credits_starter')
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = 'Starter', updated_at = unixepoch()
WHERE code IN ('credit_pack_50', 'credits_starter') AND name != 'Starter';

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || (CASE code WHEN 'credits_starter' THEN 'credits_starter' ELSE 'credit_pack_50_usd' END), id, CASE code WHEN 'credits_starter' THEN 'credits_starter' ELSE 'credit_pack_50_usd' END, 'one_time', 499, 'USD', 'creem', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_50', 'credits_starter')
ON CONFLICT(code) DO UPDATE SET amount = excluded.amount, currency = excluded.currency, updated_at = excluded.updated_at
WHERE billing_prices.amount != excluded.amount OR billing_prices.currency != excluded.currency;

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
SELECT 'price_' || (CASE code WHEN 'credits_creator' THEN 'credits_creator' ELSE 'credit_pack_100_usd' END), id, CASE code WHEN 'credits_creator' THEN 'credits_creator' ELSE 'credit_pack_100_usd' END, 'one_time', 899, 'USD', 'creem', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_100', 'credits_creator')
ON CONFLICT(code) DO UPDATE SET amount = excluded.amount, currency = excluded.currency, updated_at = excluded.updated_at
WHERE billing_prices.amount != excluded.amount OR billing_prices.currency != excluded.currency;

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
SELECT 'price_' || (CASE code WHEN 'credits_studio' THEN 'credits_studio' ELSE 'credit_pack_300_usd' END), id, CASE code WHEN 'credits_studio' THEN 'credits_studio' ELSE 'credit_pack_300_usd' END, 'one_time', 1999, 'USD', 'creem', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_300', 'credits_studio')
ON CONFLICT(code) DO UPDATE SET amount = excluded.amount, currency = excluded.currency, updated_at = excluded.updated_at
WHERE billing_prices.amount != excluded.amount OR billing_prices.currency != excluded.currency;

INSERT INTO product_entitlements (id, product_id, entitlement_key, entitlement_type, quantity, grant_cadence, expiration_policy, duration_days, created_at, updated_at)
SELECT 'entitlement_' || code, id, 'credits', 'consumable', 300, 'purchase', 'fixed_duration', 365, unixepoch(), unixepoch()
FROM billing_products WHERE code IN ('credit_pack_300', 'credits_studio')
ON CONFLICT(product_id, entitlement_key) DO UPDATE SET quantity = excluded.quantity, duration_days = excluded.duration_days, updated_at = excluded.updated_at
WHERE product_entitlements.quantity != excluded.quantity OR product_entitlements.duration_days != excluded.duration_days;

INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT 'product_generation_199', 'generation_199', 'Single generation', 'single_generation', 1, unixepoch(), unixepoch()
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = 'Single generation', updated_at = unixepoch()
WHERE code = 'generation_199' AND name != 'Single generation';

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('generation_199'), id, 'generation_199', 'one_time', 199, 'USD', 'creem', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code = 'generation_199'
ON CONFLICT(code) DO UPDATE SET amount = excluded.amount, currency = excluded.currency, updated_at = excluded.updated_at
WHERE billing_prices.amount != excluded.amount OR billing_prices.currency != excluded.currency;

INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT 'product_generation_299', 'generation_299', 'Single generation', 'single_generation', 1, unixepoch(), unixepoch()
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = 'Single generation', updated_at = unixepoch()
WHERE code = 'generation_299' AND name != 'Single generation';

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('generation_299'), id, 'generation_299', 'one_time', 299, 'USD', 'creem', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code = 'generation_299'
ON CONFLICT(code) DO UPDATE SET amount = excluded.amount, currency = excluded.currency, updated_at = excluded.updated_at
WHERE billing_prices.amount != excluded.amount OR billing_prices.currency != excluded.currency;

INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT 'product_generation_399', 'generation_399', 'Single generation', 'single_generation', 1, unixepoch(), unixepoch()
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = 'Single generation', updated_at = unixepoch()
WHERE code = 'generation_399' AND name != 'Single generation';

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('generation_399'), id, 'generation_399', 'one_time', 399, 'USD', 'creem', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code = 'generation_399'
ON CONFLICT(code) DO UPDATE SET amount = excluded.amount, currency = excluded.currency, updated_at = excluded.updated_at
WHERE billing_prices.amount != excluded.amount OR billing_prices.currency != excluded.currency;

INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT 'product_generation_499', 'generation_499', 'Single generation', 'single_generation', 1, unixepoch(), unixepoch()
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = 'Single generation', updated_at = unixepoch()
WHERE code = 'generation_499' AND name != 'Single generation';

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('generation_499'), id, 'generation_499', 'one_time', 499, 'USD', 'creem', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code = 'generation_499'
ON CONFLICT(code) DO UPDATE SET amount = excluded.amount, currency = excluded.currency, updated_at = excluded.updated_at
WHERE billing_prices.amount != excluded.amount OR billing_prices.currency != excluded.currency;

INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT 'product_generation_699', 'generation_699', 'Single generation', 'single_generation', 1, unixepoch(), unixepoch()
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = 'Single generation', updated_at = unixepoch()
WHERE code = 'generation_699' AND name != 'Single generation';

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('generation_699'), id, 'generation_699', 'one_time', 699, 'USD', 'creem', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code = 'generation_699'
ON CONFLICT(code) DO UPDATE SET amount = excluded.amount, currency = excluded.currency, updated_at = excluded.updated_at
WHERE billing_prices.amount != excluded.amount OR billing_prices.currency != excluded.currency;

INSERT INTO billing_products (id, code, name, product_kind, active, created_at, updated_at)
SELECT 'product_generation_999', 'generation_999', 'Single generation', 'single_generation', 1, unixepoch(), unixepoch()
ON CONFLICT(code) DO NOTHING;

UPDATE billing_products SET name = 'Single generation', updated_at = unixepoch()
WHERE code = 'generation_999' AND name != 'Single generation';

INSERT INTO billing_prices (id, product_id, code, billing_type, amount, currency, provider, active, created_at, updated_at)
SELECT 'price_' || ('generation_999'), id, 'generation_999', 'one_time', 999, 'USD', 'creem', 0, unixepoch(), unixepoch()
FROM billing_products WHERE code = 'generation_999'
ON CONFLICT(code) DO UPDATE SET amount = excluded.amount, currency = excluded.currency, updated_at = excluded.updated_at
WHERE billing_prices.amount != excluded.amount OR billing_prices.currency != excluded.currency;
