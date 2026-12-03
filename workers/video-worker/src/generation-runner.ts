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
import { base64InputResolver, inputTransport, inputUrlResolver } from './input-media.ts'
import { ProviderError } from '@reelbam/video-core/provider'

export function submissionTransport(env: VideoWorkerEnv, userId: string, providerModelId: string, catalog = generationCatalog(env, env)) {
  const route = catalog.models.providerModel(providerModelId)
  if (!authorizedTester(env, userId) || !route?.enabled || catalog.models.getModel(route.modelId)?.enabled === false
    || !generationBudget(env).maxTaskMicros || !catalog.providers.get(route.providerId, route.adapterVersion)?.readyForSubmission?.()) return null
  return inputTransport(env, route.execution)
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
      const transport = submissionTransport(env, task.userId, route.providerModelId, catalog)
      if (!route.execution || !task.imageAssetId || !transport
        || !task.estimatedCostMicros || task.estimatedCostMicros > generationBudget(env).maxTaskMicros
        || estimateSnapshotCost(route) !== task.estimatedCostMicros) return null
      if (transport.mode === 'base64' && !route.execution.supportsBase64Image) throw new ProviderError('invalid_input', 'Unsupported input transport')
      const image = await ownedInputImage(database, env.VIDEO_BUCKET, task.userId, task.imageAssetId, { forDispatch: true, maxBytes: transport.maxBytes })
      if (!image) throw new ProviderError('invalid_input', 'Input image unavailable')
      return { image, urls: transport.mode === 'base64' ? base64InputResolver(env, image, transport.maxBytes) : inputUrlResolver(env, image.id, task.id, now) }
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
