// Nuxt supplies the same build-time setting to the client, SSR and Checkout.
export const christmasSaleEnabled = process.env.REELBAM_CHRISTMAS_SALE !== 'false'

export function productPrice(regularAmount: number, saleAmount = regularAmount, saleEnabled = christmasSaleEnabled) {
  const amount = saleEnabled ? saleAmount : regularAmount
  return { regularAmount, saleAmount, amount, onSale: amount < regularAmount, discountPercent: Math.round((regularAmount - saleAmount) * 100 / regularAmount) }
}

interface OneTimeProduct extends ReturnType<typeof productPrice> {
  name: string
  currency: string
  enabled: boolean
  sortOrder: number
}

export interface CreditPack extends OneTimeProduct {
  productType: 'credit_pack'
  priceCode: string
  tagline: string
  credits: number
  validityDays: number
}

interface SingleGenerationProduct extends OneTimeProduct {
  productType: 'single_generation'
}

const pack = { productType: 'credit_pack', currency: 'USD', validityDays: 365, enabled: true } as const

export const CHECKOUT_CREDIT_PACK_CONTRACTS = {
  credits_starter: { ...pack, priceCode: 'credit_pack_50_usd', name: 'Starter', tagline: 'Start exploring.', credits: 50, ...productPrice(999, 909), sortOrder: 10 },
  credits_creator: { ...pack, priceCode: 'credit_pack_100_usd', name: 'Creator', tagline: 'Keep creating.', credits: 100, ...productPrice(1899, 1609), sortOrder: 20 },
  credits_studio: { ...pack, priceCode: 'credit_pack_300_usd', name: 'Studio', tagline: 'Bring more ideas to life.', credits: 300, ...productPrice(4999, 3909), sortOrder: 30 },
} as const satisfies Record<string, CreditPack>

const single = { productType: 'single_generation', name: 'Single generation', currency: 'USD', enabled: false } as const

export const DEFAULT_GENERATION_KEY = 'generate_once'
export const SINGLE_GENERATION_PRODUCTS = {
  [DEFAULT_GENERATION_KEY]: { ...single, enabled: true, ...productPrice(299, 209), sortOrder: 0 },
  // Historical keys remain recognizable. Only the current offer is sold.
  generation_199: { ...single, ...productPrice(199), sortOrder: 10 },
  generation_299: { ...single, ...productPrice(299), sortOrder: 20 },
  generation_399: { ...single, ...productPrice(399), sortOrder: 30 },
  generation_499: { ...single, ...productPrice(499), sortOrder: 40 },
  generation_699: { ...single, ...productPrice(699), sortOrder: 50 },
  generation_999: { ...single, ...productPrice(999), sortOrder: 60 },
} satisfies Record<string, SingleGenerationProduct>

export type CreditPackKey = keyof typeof CHECKOUT_CREDIT_PACK_CONTRACTS
export type CreditPackPriceCode = (typeof CHECKOUT_CREDIT_PACK_CONTRACTS)[CreditPackKey]['priceCode']
export type SingleGenerationKey = keyof typeof SINGLE_GENERATION_PRODUCTS
export const BILLING_PRODUCTS = { ...CHECKOUT_CREDIT_PACK_CONTRACTS, ...SINGLE_GENERATION_PRODUCTS }
const creditPackKeys = Object.keys(CHECKOUT_CREDIT_PACK_CONTRACTS) as CreditPackKey[]
export const CREDIT_PACK_PRICE_CODES = creditPackKeys.map(key => CHECKOUT_CREDIT_PACK_CONTRACTS[key].priceCode)
export const LEGACY_CREDIT_PACK_CODES = ['credit_pack_5_usd', 'credit_pack_10_usd', 'credit_pack_30_usd'] as const
export const KNOWN_CREDIT_PACK_CODES = [
  ...creditPackKeys,
  ...CREDIT_PACK_PRICE_CODES,
  ...LEGACY_CREDIT_PACK_CODES,
]

export function resolveCreditPackKey(code: unknown) {
  return creditPackKeys.find(key => code === key || code === CHECKOUT_CREDIT_PACK_CONTRACTS[key].priceCode)
}

export function matchesCreditPackCode(code: string, other: unknown) {
  if (code === other) return true
  const key = resolveCreditPackKey(code)
  return key !== undefined && key === resolveCreditPackKey(other)
}

export function catalogCodes(key: keyof typeof BILLING_PRODUCTS, amount = BILLING_PRODUCTS[key].amount) {
  const product = BILLING_PRODUCTS[key]
  const priceCode = product.productType === 'credit_pack' ? product.priceCode : key
  return { priceCode: `${priceCode}_${amount}`, productCode: priceCode.replace(/_usd$/, '') }
}

export function listCreditPacks() {
  return creditPackKeys.map(productKey => ({ productKey, ...CHECKOUT_CREDIT_PACK_CONTRACTS[productKey] }))
    .filter(product => product.enabled)
    .sort((left, right) => left.sortOrder - right.sortOrder)
}

export function creditPackEntitlement(product: CreditPack) {
  return {
    entitlement_key: 'credits',
    entitlement_type: 'consumable',
    quantity: product.credits,
    grant_cadence: 'purchase',
    expiration_policy: 'fixed_duration',
    duration_days: product.validityDays,
  } as const
}

export function formatProductPrice(product: Pick<OneTimeProduct, 'amount' | 'currency'>): string {
  const formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: product.currency })
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2
  return formatter.format(product.amount / 10 ** digits)
}
