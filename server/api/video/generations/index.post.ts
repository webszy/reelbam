import { getDatabase } from '../../../database/client'
import { requireSameOrigin, videoUser, webVideoEnv } from '../../../utils/video-access'
import { submitTemplate } from '../../../services/video/submit-template'
import { isImageAssetId } from '@reelbam/video-core/input-image'

export default defineEventHandler(async (event) => {
  requireSameOrigin(event)
  const user = await videoUser(event)
  const body = await readBody(event)
  const key = getRequestHeader(event, 'idempotency-key')
  if (!key || !/^[\w-]{8,128}$/.test(key) || !body || typeof body !== 'object' || Object.keys(body).some(field => !['templateSlug', 'imageAssetId', 'fundingSource', 'entitlementId'].includes(field))
    || (body.fundingSource !== undefined && !['generate_once', 'credits'].includes(body.fundingSource))
    || (body.fundingSource === 'generate_once' ? typeof body.entitlementId !== 'string' || !/^[a-f\d-]{36}$/i.test(body.entitlementId) : body.entitlementId !== undefined)
    || typeof body.templateSlug !== 'string' || !isImageAssetId(body.imageAssetId)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid generation request' })
  }
  const env = webVideoEnv(event)
  const result = await submitTemplate(getDatabase(event), env, user.id, key, body, getRequestHeader(event, 'if-match'))
  if (!result.replay) console.info(JSON.stringify({ event: 'generation_task_created', task_id: result.id,
    template_slug: body.templateSlug, environment: env.APP_ENVIRONMENT, test_mode: true }))
  setResponseStatus(event, result.replay ? 200 : 202)
  return { id: result.id }
})
