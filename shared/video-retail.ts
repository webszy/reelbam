import type { RetailPrice } from '../packages/video-contracts/src/internal.ts'

/** Public sales configuration in credits and minor currency units. */
export const STANDARD_TEST_RETAIL: RetailPrice = { creditCost: 13, singlePriceCents: 199, currency: 'USD' }
export const PRO_TEST_RETAIL: RetailPrice = { creditCost: 20, singlePriceCents: 299, currency: 'USD' }
