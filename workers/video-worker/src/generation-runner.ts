import { createDatabase } from '@reelbam/data/client'
import { handleVideoMessage, type VideoEngineDeps } from '@reelbam/data/video/engine'
import { DEFAULT_LIMITS } from '@reelbam/data/video/protocol'
import { parseVideoWorkerEnvironment, type VideoWorkerEnv } from './bindings.ts'
import { localEngineFixture } from './catalog.ts'
import { r2ObjectStore } from './storage.ts'
import { generationCatalog } from '@reelbam/video-core/catalog'
import { authorizedTester, generationBudget } from '@reelbam/video-core/test-access'
import { estimateSnapshotCost } from '@reelbam/video-core/pricing'
import { ownedInputImage } from '@reelbam/data/video/images'
import { inputUrlResolver, signingReady } from './input-media.ts'
import { ProviderError } from '@reelbam/video-core/provider'

export function canSubmit(env: VideoWorkerEnv, userId: string, providerModelId: string, catalog = generationCatalog(env, env)) {
  const route = catalog.models.providerModel(providerModelId)
  return authorizedTester(env, userId) && signingReady(env) && generationBudget(env).maxTaskMicros > 0
    && route?.enabled === true && catalog.models.getModel(route.modelId)?.enabled !== false
    && catalog.providers.get(route.providerId, route.adapterVersion)?.readyForSubmission?.() === true
}

export function engineDeps(env: VideoWorkerEnv): VideoEngineDeps {
  const environment = parseVideoWorkerEnvironment(env.APP_ENVIRONMENT)
  const database = createDatabase(env.DB)
  // Wrangler replaces NODE_ENV at bundle time. Runtime environment validation also applies to local builds.
  const local = process.env.NODE_ENV !== 'production' && environment !== 'production' ? localEngineFixture(environment) : null
  const catalog = generationCatalog(env, env, local ? [local.adapter] : [])
  return {
    database,
    providers: catalog.providers,
    async authorizeInput(task, now) {
      const route = task.routeSnapshot
      if (!route.execution || !task.imageAssetId || !canSubmit(env, task.userId, route.providerModelId, catalog)
        || !task.estimatedCostMicros || task.estimatedCostMicros > generationBudget(env).maxTaskMicros
        || estimateSnapshotCost(route) !== task.estimatedCostMicros) return null
      const image = await ownedInputImage(database, env.VIDEO_BUCKET, task.userId, task.imageAssetId, { forDispatch: true })
      if (!image) throw new ProviderError('invalid_input', 'Input image unavailable')
      return { image, urls: inputUrlResolver(env, image.id, task.id, now) }
    },
    limits: { leaseMs: 120_000, maxPolls: 96, pollMaxDelaySeconds: 60,
      maximumFileSize: bounded(env.VIDEO_OUTPUT_MAX_BYTES, DEFAULT_LIMITS.maximumFileSize),
      downloadTimeoutMs: bounded(env.VIDEO_OUTPUT_DOWNLOAD_TIMEOUT_MS, DEFAULT_LIMITS.downloadTimeoutMs),
      maxRedirects: bounded(env.VIDEO_OUTPUT_MAX_REDIRECTS, DEFAULT_LIMITS.maxRedirects, 0),
      maxStorageAttempts: bounded(env.VIDEO_OUTPUT_MAX_RETRY_ATTEMPTS, DEFAULT_LIMITS.maxStorageAttempts) },
    store: r2ObjectStore(env.VIDEO_BUCKET),
    clock: { nowMs: () => Date.now() },
    workerId: 'reelbam-video-worker',
    environment,
    ...(local ? { fixture: local.fixture } : {}),
  }
}

function bounded(value: string | undefined, maximum: number, minimum = 1) {
  if (value === undefined || value === '') return maximum
  const limit = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(limit) || limit < minimum || limit > maximum) {
    throw new Error('INVALID_VIDEO_OUTPUT_LIMIT')
  }
  return limit
}

export async function runQueueMessage(env: VideoWorkerEnv, body: unknown, source: 'queue' | 'dlq') {
  return handleVideoMessage(engineDeps(env), body, source)
}
