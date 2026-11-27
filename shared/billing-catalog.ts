/**
 * Single source of truth for the V1 one-time credit packs.
 *
 * - `CHECKOUT_CREDIT_PACK_CONTRACTS` is the payment/entitlement contract. The
 *   server compares it field by field with the D1 catalog before every
 *   checkout, and the frozen order snapshot drives the credit grant.
 * - `CREDIT_PACK_DISPLAY` only carries presentation copy. Every pack shares
 *   the same creative access; packs differ in credit quantity and price only.
 */
export const CHECKOUT_CREDIT_PACK_CONTRACTS = {
  credit_pack_50_usd: {
    amount: 499,
    currency: 'USD',
    units: 1,
    entitlement: {
      entitlement_key: 'credits',
      entitlement_type: 'consumable',
      quantity: 50,
      grant_cadence: 'purchase',
      expiration_policy: 'fixed_duration',
      duration_days: 365,
    },
  },
  credit_pack_100_usd: {
    amount: 899,
    currency: 'USD',
    units: 1,
    entitlement: {
      entitlement_key: 'credits',
      entitlement_type: 'consumable',
      quantity: 100,
      grant_cadence: 'purchase',
      expiration_policy: 'fixed_duration',
      duration_days: 365,
    },
  },
  credit_pack_300_usd: {
    amount: 1999,
    currency: 'USD',
    units: 1,
    entitlement: {
      entitlement_key: 'credits',
      entitlement_type: 'consumable',
      quantity: 300,
      grant_cadence: 'purchase',
      expiration_policy: 'fixed_duration',
      duration_days: 365,
    },
  },
} as const

export type CreditPackPriceCode = keyof typeof CHECKOUT_CREDIT_PACK_CONTRACTS
export const CREDIT_PACK_PRICE_CODES = Object.keys(CHECKOUT_CREDIT_PACK_CONTRACTS) as CreditPackPriceCode[]

export const CREDIT_PACK_DISPLAY = {
  credit_pack_50_usd: { name: 'Starter', tagline: 'Start exploring.' },
  credit_pack_100_usd: { name: 'Creator', tagline: 'Keep creating.' },
  credit_pack_300_usd: { name: 'Studio', tagline: 'Bring more ideas to life.' },
} as const satisfies Record<CreditPackPriceCode, { name: string, tagline: string }>
