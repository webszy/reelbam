import type { RetailPrice } from '@reelbam/video-contracts'

/** Public sales configuration in credits and minor currency units. */
export const STANDARD_TEST_RETAIL: RetailPrice = { creditCost: 13, singlePriceCents: 199, currency: 'USD' }
export const PRO_TEST_RETAIL: RetailPrice = { creditCost: 20, singlePriceCents: 299, currency: 'USD' }

export function resolveRetail(defaults: RetailPrice, override: Partial<RetailPrice> = {}): RetailPrice {
  const price = { ...defaults, ...override }
  if (!Number.isSafeInteger(price.creditCost) || price.creditCost <= 0
    || !Number.isSafeInteger(price.singlePriceCents) || price.singlePriceCents <= 0 || !/^[A-Z]{3}$/.test(price.currency)) {
    throw new Error('invalid_retail_price')
  }
  return price
}
