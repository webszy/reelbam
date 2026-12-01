import { createDatabase } from '../../../packages/data/src/client.ts'
import { handleVideoMessage, type VideoEngineDeps } from '../../../packages/data/src/video/engine.ts'
import { DEFAULT_LIMITS, MOCK_FIXTURE_ID } from '../../../packages/data/src/video/protocol.ts'
import { parseVideoWorkerEnvironment, type VideoWorkerEnv } from './bindings.ts'
import { localMockRegistries } from './catalog.ts'
import { MOCK_FIXTURE_BYTES, MOCK_FIXTURE_SHA256 } from './fixture.ts'
import { r2ObjectStore } from './storage.ts'
import { generationCatalog } from '../../../packages/video-core/src/catalog.ts'
import { authorizedTester, generationBudget } from '../../../packages/video-core/src/test-access.ts'
import { estimateSnapshotCost } from '../../../packages/video-core/src/pricing.ts'
import { ownedInputImage } from '../../../packages/data/src/video/images.ts'
import { inputUrlResolver, signingReady } from './input-media.ts'
import { ProviderError } from '../../../packages/video-core/src/provider.ts'

export function canSubmit(env: VideoWorkerEnv, userId: string, providerModelId: string, catalog = generationCatalog(env, env)) {
  const route = catalog.models.providerModel(providerModelId)
  return authorizedTester(env, userId) && signingReady(env) && generationBudget(env).maxTaskMicros > 0
    && route?.enabled === true && catalog.models.getModel(route.modelId)?.enabled !== false
    && catalog.providers.get(route.providerId, route.adapterVersion)?.readyForSubmission?.() === true
}

export function engineDeps(env: VideoWorkerEnv): VideoEngineDeps {
  const environment = parseVideoWorkerEnvironment(env.APP_ENVIRONMENT)
  const database = createDatabase(env.DB)
  const mock = environment !== 'production' && localMockRegistries(environment, { nowMs: Date.now }).providers.get('mock-local', 'mock-v1')
  const catalog = generationCatalog(env, env, mock ? [mock] : [])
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
    fixture: { fixtureId: MOCK_FIXTURE_ID, bytes: MOCK_FIXTURE_BYTES, contentType: 'video/mp4', contentHash: MOCK_FIXTURE_SHA256 },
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
