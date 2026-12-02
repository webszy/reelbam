import { runDatabaseOperation } from '../../database/client'
import { processNormalizedEvent } from '../../services/billing/webhook'
import { verifyAndNormalizeCreemWebhook } from '../../utils/zBilling/application/handle-webhook'
import { retrieveCreemPaidAmount } from '../../utils/zBilling/providers/creem'

type ServerEvent = Parameters<typeof getRequestURL>[0]

interface CloudflareWebhookEnv {
  cloudflare?: {
    env?: {
      CREEM_WEBHOOK_SECRET?: unknown
    }
  }
}

function getCreemWebhookSecret(event: ServerEvent): string | null {
  const context = event.context as typeof event.context & CloudflareWebhookEnv
  const secret = context.cloudflare?.env?.CREEM_WEBHOOK_SECRET
  if (typeof secret !== 'string' || secret.trim().length === 0) {
    return null
  }
  return secret.trim()
}

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')

  const secret = getCreemWebhookSecret(event)
  if (!secret) {
    console.error('[webhooks/creem] CREEM_WEBHOOK_SECRET is not configured')
    setResponseStatus(event, 503)
    return { ok: false }
  }

  const rawBody = await readRawBody(event, 'utf8')
  if (typeof rawBody !== 'string' || rawBody.length === 0) {
    setResponseStatus(event, 400)
    return { ok: false }
  }

  const signatureHeader = getHeader(event, 'creem-signature')
    ?? getHeader(event, 'Creem-Signature')

  const verified = await verifyAndNormalizeCreemWebhook({
    rawBody,
    signatureHeader: typeof signatureHeader === 'string' ? signatureHeader : undefined,
    webhookSecret: secret,
  })

  if (!verified.ok) {
    // Invalid signatures must not create events or alter orders.
    const status = verified.reason === 'invalid_signature' ? 401 : 400
    setResponseStatus(event, status)
    return { ok: false }
  }

  try {
    const result = await runDatabaseOperation(event, database =>
      processNormalizedEvent(database, verified.event, checkout => retrieveCreemPaidAmount(event, checkout)))

    setResponseStatus(event, result.httpStatus)
    return { ok: result.httpStatus >= 200 && result.httpStatus < 300 }
  }
  catch (error) {
    console.error('[webhooks/creem] processing failed', {
      name: error instanceof Error ? error.name : typeof error,
    })
    setResponseStatus(event, 500)
    return { ok: false }
  }
})
