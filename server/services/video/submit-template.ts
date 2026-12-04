import type { GenerationFunding } from '../../../shared/creation'
import { createError } from 'h3'
import type { Database } from '@reelbam/data/client'
import { localVideoOwner, readyInputLimit, type WebVideoEnv } from './access.ts'
import { createGeneration, templateRequestHash } from './create-generation'
import { generationQuoteTag, resolvePublicTemplateGeneration, templateRetail } from '../../templates/engine'
import { getPrivateTemplateConfig } from '../../templates/private'
import { getTemplateBySlug } from '../../../shared/templates'
import { readGenerationByKey } from '@reelbam/data/video/rows'
import { generationCatalog } from '@reelbam/video-core/catalog'
import { generationBudget } from '@reelbam/video-core/test-access'
import { TemplateEngineError } from '@reelbam/template-core'
import { ImageError, ownedInputImage } from '@reelbam/data/video/images'

export async function submitTemplate(db: Database, env: WebVideoEnv, userId: string, key: string,
  body: { templateSlug: string, imageAssetId: string } & (GenerationFunding | { fundingSource?: undefined }), confirmedQuote: string | undefined) {
  const funding = body.fundingSource ? body : undefined
  const guest = localVideoOwner(env) === userId
  if (guest && funding) throw createError({ statusCode: 401, statusMessage: 'Sign in required' })
  const once = funding?.fundingSource === 'generate_once'
  const existing = await readGenerationByKey(db, userId, key)
  if (existing) {
    if (existing.canonicalInputHash !== templateRequestHash(body.templateSlug, body.imageAssetId, funding)) throw createError({ statusCode: 409, statusMessage: 'Request key already used' })
    return { id: existing.id, replay: true }
  }
  if (confirmedQuote === undefined) throw createError({ statusCode: 428, statusMessage: 'Confirm the generation quote' })
  const template = getTemplateBySlug(body.templateSlug)
  // The web process only resolves a route. Credentials and dispatch belong to the Video Worker.
  const { models, providers } = generationCatalog(env)
  const config = getPrivateTemplateConfig(body.templateSlug)
  const execution = config && models.providerModel(config.providerModelId)?.execution
  if (!template || !execution) throw createError({ statusCode: 403, statusMessage: 'Test generation unavailable' })
  const retail = templateRetail(template, execution.defaultRetail)
  if (confirmedQuote !== generationQuoteTag(template, guest ? 0 : retail.creditCost)) throw createError({ statusCode: 412, statusMessage: 'Generation quote changed' })
  const maxBytes = await readyInputLimit(env, userId, template.slug)
  if (!maxBytes) throw createError({ statusCode: 403, statusMessage: 'Test generation unavailable' })
  let resolved
  try {
    const image = await ownedInputImage(db, env.VIDEO_BUCKET!, userId, body.imageAssetId, { bookingTime: new Date(), maxBytes })
    resolved = resolvePublicTemplateGeneration({ slug: template.slug, environment: env.APP_ENVIRONMENT,
      owner: { userId, image },
      allowPreview: true, modelRegistry: models, providerRegistry: providers, userInputs: { imageAssetId: body.imageAssetId } })
  }
  catch (error) {
    if (error instanceof ImageError && error.message === 'image_too_large') throw createError({ statusCode: 413, statusMessage: 'Image exceeds the active input size limit' })
    if (error instanceof TemplateEngineError) {
      if (error.code === 'asset_unavailable') throw createError({ statusCode: 409, statusMessage: 'Image unavailable' })
      throw createError({ statusCode: 422, statusMessage: 'Template or image parameters unavailable' })
    }
    throw error
  }
  if (!resolved.retail || !resolved.estimatedCostMicros) throw createError({ statusCode: 422, statusMessage: 'Template pricing unavailable' })
  const quote = once ? { ...resolved.creditQuote, creditAmount: 0, pricingRuleId: 'generate_once' } : guest ? { ...resolved.creditQuote, creditAmount: 0, pricingRuleId: 'local-video-guest' } : resolved.creditQuote
  if (confirmedQuote !== generationQuoteTag(template, guest ? 0 : resolved.creditQuote.creditAmount)) {
    throw createError({ statusCode: 412, statusMessage: 'Generation quote changed' })
  }
  const now = Date.now()
  const result = await createGeneration(db, { userId, idempotencyKey: key, ...(funding ? { funding } : {}), nowMs: now, deadlineAtMs: now + 90 * 60_000,
    input: resolved.generationInput, quote, template: {
      templateId: template.id, templateSlug: template.slug, templateTitle: template.title, templateVersion: resolved.templateSnapshot.templateVersion,
      routeSnapshot: resolved.routeSnapshot, estimatedCostMicros: resolved.estimatedCostMicros, singlePriceCents: resolved.retail.singlePriceCents,
      retailCurrency: resolved.retail.currency, budget: generationBudget(env),
    } }, { models, providers, queue: env.VIDEO_QUEUE! })
  if (!result.ok) {
    const messages: Record<string, string> = { entitlement_unavailable: 'One-time entitlement unavailable', insufficient_credits: 'Insufficient credits', test_limit_reached: 'Test budget or concurrency limit reached',
      asset_not_owned: 'Image unavailable', asset_not_available: 'Image unavailable', idempotency_conflict: 'Request key already used' }
    throw createError({ statusCode: messages[result.reason] ? 409 : 503, statusMessage: messages[result.reason] ?? 'Request could not be confirmed. Retry with the same image.' })
  }
  return { id: result.generationId, replay: result.replay }
}
