import { authorizedTester, generationBudget, type TestGenerationSettings } from '@reelbam/video-core/test-access'
import { getPrivateTemplateConfig } from '../../templates/private.ts'
import { getTemplateBySlug } from '../../../shared/templates.ts'
import { resolveImageLimits } from '@reelbam/video-core/input-image'
import { generationCatalog } from '@reelbam/video-core/catalog'
import type { VideoObjectBinding } from '@reelbam/data/video/output'
import type { VideoQueueSender } from '@reelbam/data/video/protocol'

export interface WebVideoEnv extends TestGenerationSettings {
  APP_ENVIRONMENT?: string
  VIDEO_BUCKET?: VideoObjectBinding
  VIDEO_QUEUE?: VideoQueueSender
  VIDEO_ENGINE?: { fetch(input: Request | string, init?: RequestInit): Promise<Response> }
}

// Only the loopback Wrangler entry attaches this per-request symbol to bindings.
export function localVideoOwner(env: WebVideoEnv): string | null {
  const owner = Reflect.get(env, Symbol.for('reelbam.localVideoOwner'))
  return env.APP_ENVIRONMENT === 'development' && env.LOCAL_VIDEO_GUEST === 'true' && typeof owner === 'string' ? owner : null
}

export async function readyInputLimit(env: WebVideoEnv, userId: string, slug: string) {
  const model = getPrivateTemplateConfig(slug)?.providerModelId
  const template = getTemplateBySlug(slug)
  if (!model || !template || !['published', 'preview'].includes(template.status)
    || !authorizedTester(env, userId) || !env.VIDEO_BUCKET || !env.VIDEO_QUEUE || !env.VIDEO_ENGINE
    || Object.values(generationBudget(env)).some(n => !n)) return null
  const { models } = generationCatalog(env)
  const route = models.providerModel(model)
  if (!route?.enabled || models.getModel(route.modelId)?.enabled === false) return null
  try {
    const result = await env.VIDEO_ENGINE.fetch(`https://video.internal/ready/${encodeURIComponent(model)}`,
      { headers: { 'x-reelbam-user': userId } })
    if (result.status !== 204) return null
    // Older signed-URL workers returned an empty 204. Keep their model limit.
    const maxBytes = Number(result.headers.get('x-reelbam-input-max-bytes') ?? resolveImageLimits(route.execution?.imageLimits).maxBytes)
    return Number.isSafeInteger(maxBytes) && maxBytes > 0 ? maxBytes : null
  }
  catch { return null }
}
