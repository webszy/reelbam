import { findPendingTopUp, findTemplatePurchase } from '../../services/billing/template-purchase'
import { localVideoOwner, readyInputLimit } from '../../services/video/access'
import type { GenerationAccess } from '../../../shared/creation'
import { authorizedTester, generationBudget } from '@reelbam/video-core/test-access'
import { generationCatalog } from '@reelbam/video-core/catalog'
import { estimateCost } from '@reelbam/video-core/pricing'
import { getAvailableCredits } from '@reelbam/data/credits/spendable'
import { hasBudget } from '@reelbam/data/video/admission'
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
    access.topUp = await findPendingTopUp(db, user.id, slug)
    if (typeof requestedOrder === 'string') access.purchase = await findTemplatePurchase(db, user.id, slug, requestedOrder)
    access.purchase ??= await findTemplatePurchase(db, user.id, slug)
  }
  if (!authorizedTester(env, user.id)) return access
  const execution = generationCatalog(env).models.providerModel(config.providerModelId)?.execution
  const now = new Date()
  access.tester = true
  access.creditCost = guest ? 0 : execution ? templateRetail(template, execution.defaultRetail).creditCost : template.pricing.creditCost
  access.quoteTag = generationQuoteTag(template, access.creditCost)
  access.testCredits = await getAvailableCredits(db, user.id, now, true)
  access.availableCredits = guest ? access.testCredits : await getAvailableCredits(db, user.id, now)
  access.uploadAllowed = !!execution && !!await readyInputLimit(env, user.id, slug)
  if (!execution || !access.uploadAllowed) access.reason = 'model_unavailable'
  else if (!await hasBudget(db, { budget: generationBudget(env), estimatedCostMicros: estimateCost(execution.costRule,
    config.defaultParameters.durationSeconds ?? execution.generationDefaults?.durationSeconds ?? template.generationOptions.duration) }, now)) access.reason = 'test_limit'
  else if (access.availableCredits < access.creditCost) access.reason = 'insufficient_credits'
  access.enabled = !access.reason
  return access
})
