import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { users } from '../../packages/data/src/schema/billing'
import { authorizedTester, generationBudget, type TestGenerationSettings } from '../../packages/video-core/src/test-access'
import { getDatabase } from '../database/client'
import { getPrivateTemplateConfig } from '../templates/private'
import { getTemplateBySlug } from '../../shared/templates'
import { generationCatalog } from '../../packages/video-core/src/catalog'
import type { VideoObjectBinding, VideoQueueBinding } from '../../workers/video-worker/src/bindings'

interface WebVideoEnv extends TestGenerationSettings {
  APP_ENVIRONMENT?: string
  VIDEO_BUCKET?: VideoObjectBinding
  VIDEO_QUEUE?: VideoQueueBinding
  VIDEO_ENGINE?: { fetch(input: Request | string, init?: RequestInit): Promise<Response> }
}

export function webVideoEnv(event: H3Event): WebVideoEnv {
  return event.context.cloudflare?.env ?? {}
}

export async function videoUser(event: H3Event) {
  setResponseHeader(event, 'cache-control', 'private, no-store')
  const auth = event.context.auth?.({ acceptsToken: 'session_token' })
  if (!auth?.isAuthenticated || !auth.userId) throw createError({ statusCode: 401, statusMessage: 'Sign in required' })
  const [user] = await getDatabase(event).select({ id: users.id }).from(users).where(eq(users.clerkUserId, auth.userId)).limit(1)
  if (user) return user
  const { ensureLocalUser } = await import('../services/users')
  return ensureLocalUser(event)
}

export async function testAvailable(env: WebVideoEnv, userId: string, slug: string) {
  const model = getPrivateTemplateConfig(slug)?.providerModelId
  const template = getTemplateBySlug(slug)
  if (!model || !template || !['published', 'preview'].includes(template.status)
    || !authorizedTester(env, userId) || !env.VIDEO_BUCKET || !env.VIDEO_QUEUE || !env.VIDEO_ENGINE
    || Object.values(generationBudget(env)).some(n => !n)) return false
  const { models } = generationCatalog(env)
  const route = models.providerModel(model)
  if (!route?.enabled || models.getModel(route.modelId)?.enabled === false) return false
  try {
    const result = await env.VIDEO_ENGINE.fetch(`https://video.internal/ready/${encodeURIComponent(model)}`,
      { headers: { 'x-reelbam-user': userId } })
    return result.status === 204
  }
  catch { return false }
}

export function videoRequestUrl(event: H3Event) {
  const request: Request | undefined = event.context.cloudflare?.request
  return request ? new URL(request.url) : getRequestURL(event)
}

export function requireSameOrigin(event: H3Event) {
  const origin = getRequestHeader(event, 'origin')
  if (getRequestHeader(event, 'sec-fetch-site') === 'cross-site' || (origin && origin !== videoRequestUrl(event).origin)) {
    throw createError({ statusCode: 403, statusMessage: 'Cross-site request refused' })
  }
}
