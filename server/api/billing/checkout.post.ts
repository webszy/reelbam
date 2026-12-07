import type { CheckoutResponse } from '../../types/api'
import { runDatabaseOperation } from '../../database/client'
import {
  parsePurchaseIntent,
  parseIdempotencyKey,
} from '../../services/billing-checkout'
import { ensureLocalUser } from '../../services/users'
import { checkoutOrigin, stripeProvider } from '../../utils/zBilling/providers/stripe'
import { requireSameOrigin, webVideoEnv } from '../../utils/video-access'
import { AppError, handleCheckoutError } from '../../utils/errors'
import { initiateCheckout } from '../../utils/zBilling/application/create-checkout'

export default defineEventHandler(async (event): Promise<CheckoutResponse> => {
  setResponseHeader(event, 'cache-control', 'no-store')

  requireSameOrigin(event)
  try {
    const localUser = await ensureLocalUser(event)
    if (useRuntimeConfig(event).stripePaymentEnabled !== true) throw new AppError('SERVICE_UNAVAILABLE')
    const env = event.context.cloudflare?.env ?? {}
    const rawKey = getHeader(event, 'idempotency-key')
      ?? getHeader(event, 'Idempotency-Key')
    const idempotencyKey = parseIdempotencyKey(
      typeof rawKey === 'string' ? rawKey : undefined,
    )

    const body = await readBody(event)
    const intent = parsePurchaseIntent(body)

    const result = await runDatabaseOperation(event, database =>
      initiateCheckout({
        origin: checkoutOrigin(env),
        provider: stripeProvider(env),
        generationEnv: webVideoEnv(event),
        database,
        userId: localUser.id,
        intent,
        idempotencyKey,
      }),
    )

    return {
      success: true,
      data: result,
    }
  }
  catch (error) {
    return handleCheckoutError(event, error)
  }
})
