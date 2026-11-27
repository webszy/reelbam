/**
 * Checkout HTTP input validation.
 *
 * Payment orchestration lives in server/utils/zBilling/application.
 */

import {
  billingPriceCodes,
  type BillingPriceCode,
} from '../types/billing'
import { CheckoutError, AppError } from '../utils/errors'
import { matchesCreditPackCode } from '../../shared/billing-catalog'

const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7E]{1,128}$/

/** Missing/blank/non-true deployment configuration must fail closed. */
export function assertCreemPaymentEnabled(value: unknown): asserts value is true {
  if (value !== true) {
    throw new AppError('SERVICE_UNAVAILABLE')
  }
}

/**
 * Required Idempotency-Key: 1–128 visible safe ASCII, no whitespace/control.
 */
export function parseIdempotencyKey(raw: string | undefined): string {
  if (typeof raw !== 'string' || !IDEMPOTENCY_KEY_PATTERN.test(raw)) {
    throw new CheckoutError('INVALID_IDEMPOTENCY_KEY')
  }
  return raw
}

export function parseCheckoutPriceCode(body: unknown): BillingPriceCode {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError('INTERNAL_ERROR')
  }

  const { productKey, priceCode } = body as { productKey?: unknown, priceCode?: unknown }
  const code = billingPriceCodes.find(key => key === (productKey === undefined ? priceCode : productKey))
  if (!code || (priceCode !== undefined && !matchesCreditPackCode(code, priceCode))) {
    throw new AppError('SERVICE_UNAVAILABLE')
  }
  return code
}
