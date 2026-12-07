import { stripeProvider } from '../../utils/zBilling/providers/stripe'
import { findPendingTopUp, findTemplatePurchase } from '../../services/billing/template-purchase'
import { localCheckoutOnly, localVideoOwner, templateCapacity } from '../../services/video/access'
import type { GenerationAccess } from '../../../shared/creation'
import { authorizedTester } from '@reelbam/video-core/test-access'
import { getAvailableCredits } from '@reelbam/data/credits/spendable'
import { getTemplateBySlug } from '../../../shared/templates'
import { getDatabase } from '../../database/client'
import { generationQuoteTag, templateRetail } from '../../templates/engine'
import { getPrivateTemplateConfig } from '../../templates/private'
import { videoUser, webVideoEnv } from '../../utils/video-access'

export default defineEventHandler(async (event): Promise<GenerationAccess> => {
  setResponseHeader(event, 'cache-control', 'private, no-store')
  const slug = getQuery(event).template
  const env = webVideoEnv(event)
  const access: GenerationAccess = { tester: false, uploadAllowed: false, enabled: false, creditCost: null, quoteTag: null, testCredits: null, reason: null }
  const guest = localVideoOwner(env)
  if (typeof slug !== 'string' || (!guest && !event.context.auth?.({ acceptsToken: 'session_token' })?.isAuthenticated)) return access
  const user = await videoUser(event)
  const template = getTemplateBySlug(slug)
  const config = getPrivateTemplateConfig(slug)
  if (!template || !config || !['published', 'preview'].includes(template.status)) return access
  const db = getDatabase(event)
  const requestedOrder = getQuery(event).order
  if (!guest) {
    const sessionStatus = async (sessionId: string, orderId: string, expectedUrl?: string | null) => useRuntimeConfig(event).stripePaymentEnabled
      ? stripeProvider(event.context.cloudflare?.env ?? {}).sessionStatus(sessionId, orderId, expectedUrl) : null
    const image = getQuery(event).image
    const [purchase, topUp] = await Promise.all([
      findTemplatePurchase(db, user.id, slug, {
        ...(typeof requestedOrder === 'string' ? { preferredOrder: requestedOrder } : {}),
        ...(typeof image === 'string' ? { imageId: image } : {}),
      }, sessionStatus),
      findPendingTopUp(db, user.id, slug, sessionStatus),
    ])
    access.purchase = purchase
    access.topUp = topUp
    if (localCheckoutOnly(env)) access.checkoutOnly = true
  }
  if (!authorizedTester(env, user.id)) return access
  const { execution, reason } = await templateCapacity(db, env, user.id, slug)
  const now = new Date()
  access.tester = true
  access.creditCost = guest ? 0 : execution ? templateRetail(template, execution.defaultRetail).creditCost : template.pricing.creditCost
  access.quoteTag = generationQuoteTag(template, access.creditCost)
  access.testCredits = await getAvailableCredits(db, user.id, now, true)
  access.availableCredits = guest ? access.testCredits : await getAvailableCredits(db, user.id, now)
  access.uploadAllowed = reason !== 'model_unavailable'
  access.reason = reason ?? (access.availableCredits < access.creditCost ? 'insufficient_credits' : null)
  access.enabled = !access.reason
  return access
})
