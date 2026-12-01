import type { GenerationAccess } from '../../../shared/creation'
import { authorizedTester, generationBudget } from '../../../packages/video-core/src/test-access'
import { generationCatalog } from '../../../packages/video-core/src/catalog'
import { estimateCost } from '../../../packages/video-core/src/pricing'
import { getAvailableCredits } from '../../../packages/data/src/credits/spendable'
import { hasBudget } from '../../../packages/data/src/video/admission'
import { getTemplateBySlug } from '../../../shared/templates'
import { getDatabase } from '../../database/client'
import { generationQuoteTag, templateRetail } from '../../templates/engine'
import { getPrivateTemplateConfig } from '../../templates/private'
import { testAvailable, videoUser, webVideoEnv } from '../../utils/video-access'

export default defineEventHandler(async (event): Promise<GenerationAccess> => {
  setResponseHeader(event, 'cache-control', 'private, no-store')
  const slug = getQuery(event).template
  const env = webVideoEnv(event)
  const access: GenerationAccess = { tester: false, uploadAllowed: false, enabled: false, creditCost: null, quoteTag: null, testCredits: null, reason: null }
  if (typeof slug !== 'string' || !event.context.auth?.()?.isAuthenticated) return access
  const user = await videoUser(event)
  if (!authorizedTester(env, user.id)) return access
  const template = getTemplateBySlug(slug)
  const config = getPrivateTemplateConfig(slug)
  if (!template || !config || !['published', 'preview'].includes(template.status)) return access
  const execution = generationCatalog(env).models.providerModel(config.providerModelId)?.execution
  const db = getDatabase(event)
  const now = new Date()
  access.tester = true
  access.creditCost = execution ? templateRetail(template, execution.defaultRetail).creditCost : template.pricing.creditCost
  access.quoteTag = generationQuoteTag(template, access.creditCost)
  access.testCredits = await getAvailableCredits(db, user.id, now, true)
  access.uploadAllowed = !!execution && await testAvailable(env, user.id, slug)
  if (!execution || !access.uploadAllowed) access.reason = 'model_unavailable'
  else if (access.testCredits < access.creditCost) access.reason = 'insufficient_credits'
  else if (!await hasBudget(db, { budget: generationBudget(env), estimatedCostMicros: estimateCost(execution.costRule,
    config.defaultParameters.durationSeconds ?? execution.generationDefaults?.durationSeconds ?? template.generationOptions.duration) }, now)) access.reason = 'test_limit'
  access.enabled = !access.reason
  return access
})
