import { getDatabase } from '../../../database/client'
import { requireSameOrigin, testAvailable, videoUser, webVideoEnv } from '../../../utils/video-access'
import { createGeneration, templateRequestHash } from '../../../services/video/create-generation'
import { generationQuoteTag, resolvePublicTemplateGeneration } from '../../../templates/engine'
import { getTemplateBySlug } from '../../../../shared/templates'
import { readGenerationByKey } from '../../../../packages/data/src/video/rows'
import { generationCatalog } from '../../../../packages/video-core/src/catalog'
import { generationBudget } from '../../../../packages/video-core/src/test-access'
import { TemplateEngineError } from '../../../../packages/template-core/src/errors'
import { ownedInputImage } from '../../../../packages/data/src/video/images'
import { isImageAssetId } from '../../../../packages/video-core/src/input-image'

export default defineEventHandler(async (event) => {
  requireSameOrigin(event)
  const user = await videoUser(event)
  const body = await readBody(event)
  const key = getRequestHeader(event, 'idempotency-key')
  if (!key || !/^[\w-]{8,128}$/.test(key) || !body || typeof body !== 'object' || Object.keys(body).length !== 2
    || typeof body.templateSlug !== 'string' || !isImageAssetId(body.imageAssetId)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid generation request' })
  }
  const db = getDatabase(event)
  const existing = await readGenerationByKey(db, user.id, key)
  if (existing) {
    if (existing.canonicalInputHash !== templateRequestHash(body.templateSlug, body.imageAssetId)) throw createError({ statusCode: 409, statusMessage: 'Request key already used' })
    return { id: existing.id }
  }
  const env = webVideoEnv(event)
  const template = getTemplateBySlug(body.templateSlug)
  if (!template || !await testAvailable(env, user.id, template.slug)) throw createError({ statusCode: 403, statusMessage: 'Test generation unavailable' })
  // The web process only resolves a route. Credentials and dispatch belong to the Video Worker.
  const { models, providers } = generationCatalog(env)
  let resolved
  try {
    const image = await ownedInputImage(db, env.VIDEO_BUCKET!, user.id, body.imageAssetId, { bookingTime: new Date() })
    resolved = resolvePublicTemplateGeneration({ slug: template.slug, environment: env.APP_ENVIRONMENT,
      owner: { userId: user.id, image },
      allowPreview: true, modelRegistry: models, providerRegistry: providers, userInputs: { imageAssetId: body.imageAssetId } })
  }
  catch (error) {
    if (error instanceof TemplateEngineError) {
      if (error.code === 'asset_unavailable') throw createError({ statusCode: 409, statusMessage: 'Image unavailable' })
      throw createError({ statusCode: 422, statusMessage: 'Template or image parameters unavailable' })
    }
    throw error
  }
  if (!resolved.retail || !resolved.estimatedCostMicros) throw createError({ statusCode: 422, statusMessage: 'Template pricing unavailable' })
  const confirmedQuote = getRequestHeader(event, 'if-match')
  if (confirmedQuote !== undefined && confirmedQuote !== generationQuoteTag(template, resolved.creditQuote.creditAmount)) {
    throw createError({ statusCode: 412, statusMessage: 'Generation quote changed' })
  }
  const now = Date.now()
  const result = await createGeneration(db, { userId: user.id, idempotencyKey: key, nowMs: now, deadlineAtMs: now + 90 * 60_000,
    input: resolved.generationInput, quote: resolved.creditQuote, template: {
      templateId: template.id, templateSlug: template.slug, templateTitle: template.title, templateVersion: resolved.templateSnapshot.templateVersion,
      routeSnapshot: resolved.routeSnapshot, estimatedCostMicros: resolved.estimatedCostMicros, singlePriceCents: resolved.retail.singlePriceCents,
      retailCurrency: resolved.retail.currency, budget: generationBudget(env),
    } }, { models, providers, queue: { async send(message, options) { await env.VIDEO_QUEUE!.send(message, options) } } })
  if (!result.ok) {
    const messages: Record<string, string> = { insufficient_credits: 'Insufficient test credits', test_limit_reached: 'Test budget or concurrency limit reached',
      asset_not_owned: 'Image unavailable', asset_not_available: 'Image unavailable', idempotency_conflict: 'Request key already used' }
    throw createError({ statusCode: messages[result.reason] ? 409 : 503, statusMessage: messages[result.reason] ?? 'Request could not be confirmed. Retry with the same image.' })
  }
  if (!result.replay) console.info(JSON.stringify({ event: 'generation_task_created', task_id: result.generationId,
    template_slug: template.slug, environment: env.APP_ENVIRONMENT, test_mode: true }))
  setResponseStatus(event, result.replay ? 200 : 202)
  return { id: result.generationId }
})
