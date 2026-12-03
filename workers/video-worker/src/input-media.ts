import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { createDatabase } from '@reelbam/data/client'
import { readAsset, readGeneration } from '@reelbam/data/video/rows'
import type { VideoWorkerEnv } from './bindings.ts'
import type { AssetUrlResolver } from '@reelbam/video-core/mappers'
import { imageType, readImageBody } from '@reelbam/data/video/images'
import { ProviderError } from '@reelbam/video-core/provider'
import type { InputImage, ProviderModelExecution } from '@reelbam/video-contracts/internal'
import { isImageAssetId, PLATFORM_IMAGE_LIMITS } from '@reelbam/video-core/input-image'

export const INPUT_TTL = 7200

export function signingReady(env: Pick<VideoWorkerEnv, 'VIDEO_INPUT_SIGNING_KEY' | 'VIDEO_INPUT_ORIGIN'>) {
  try {
    const url = new URL(env.VIDEO_INPUT_ORIGIN ?? '')
    return url.protocol === 'https:' && url.origin === env.VIDEO_INPUT_ORIGIN && (env.VIDEO_INPUT_SIGNING_KEY?.length ?? 0) >= 32
  }
  catch { return false }
}

function sign(secret: string, origin: string, assetId: string, taskId: string, expiry: number) {
  return createHmac('sha256', secret).update(JSON.stringify(['read-image-v1', origin, assetId, taskId, expiry])).digest('base64url')
}

type InputTransport = { mode: 'signed_url' | 'base64', maxBytes: number }

export function inputTransport(env: VideoWorkerEnv, execution?: ProviderModelExecution): InputTransport | null {
  const mode = env.VIDEO_INPUT_TRANSPORT ?? 'signed_url'
  const modelMax = Math.min(PLATFORM_IMAGE_LIMITS.maxBytes, execution?.imageLimits?.maxBytes ?? PLATFORM_IMAGE_LIMITS.maxBytes)
  if (mode === 'signed_url') return signingReady(env) ? { mode, maxBytes: modelMax } : null
  if (mode !== 'base64' || env.APP_ENVIRONMENT !== 'development' || !execution?.supportsBase64Image) return null
  const raw = env.VIDEO_INPUT_BASE64_MAX_BYTES ?? '5242880'
  const maxBytes = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 5 * 1024 * 1024) return null
  return { mode, maxBytes: Math.min(maxBytes, modelMax) }
}

/** Resolve only inside the adapter's submit call, after the durable dispatch claim. */
export function base64InputResolver(env: VideoWorkerEnv, image: InputImage, maxBytes: number): AssetUrlResolver {
  return { async resolveForProvider(id) {
    const invalid = () => new ProviderError('invalid_input', 'Input image unavailable')
    if (id !== image.id || image.byteSize < 1 || image.byteSize > maxBytes) throw invalid()
    const asset = await readAsset(createDatabase(env.DB), id)
    if (!asset || asset.userId !== image.userId || asset.kind !== 'image' || asset.status !== 'available'
      || asset.contentType !== image.contentType || asset.byteSize !== image.byteSize) throw invalid()
    const object = await env.VIDEO_BUCKET.get?.(asset.objectKey)
    if (!object || object.size !== asset.byteSize) {
      await object?.body.cancel()
      throw invalid()
    }
    const bytes = await readImageBody(object.body, String(object.size), asset.byteSize)
    if (bytes.length !== asset.byteSize || imageType(bytes) !== asset.contentType
      || createHash('sha256').update(bytes).digest('hex') !== asset.contentHash) throw invalid()
    return `data:${asset.contentType};base64,${bytes.toString('base64')}`
  } }
}

export function signInput(env: VideoWorkerEnv, assetId: string, taskId: string, now: Date) {
  if (!signingReady(env) || !isImageAssetId(assetId) || !/^gen_[\w-]{1,128}$/.test(taskId)) throw new Error('media_signing_unavailable')
  const expiry = Math.floor(now.getTime() / 1000) + INPUT_TTL
  const url = new URL(`/api/video/input/${encodeURIComponent(assetId)}`, env.VIDEO_INPUT_ORIGIN)
  url.search = new URLSearchParams({ task: taskId, exp: String(expiry),
    sig: sign(env.VIDEO_INPUT_SIGNING_KEY!, url.origin, assetId, taskId, expiry) }).toString()
  return url.href
}

export function inputUrlResolver(env: VideoWorkerEnv, boundId: string, taskId: string, now: Date): AssetUrlResolver {
  return { async resolveForProvider(assetId) {
    if (assetId !== boundId) throw new Error('image_not_bound')
    return signInput(env, assetId, taskId, now)
  } }
}

export async function serveSignedInput(request: Request, env: VideoWorkerEnv, now = new Date()) {
  const deny = () => new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } })
  if (!signingReady(env) || !['HEAD', 'GET'].includes(request.method)) return deny()
  const url = new URL(request.url)
  if (url.origin !== env.VIDEO_INPUT_ORIGIN) return deny()
  const id = /^\/api\/video\/input\/(img_[\w-]+)$/.exec(url.pathname)?.[1]
  const task = url.searchParams.get('task')
  const rawExp = url.searchParams.get('exp')
  const exp = Number(rawExp)
  const sig = url.searchParams.get('sig') ?? ''
  const seconds = Math.floor(now.getTime() / 1000)
  if (!isImageAssetId(id) || !task || !/^gen_[\w-]{1,128}$/.test(task) || url.searchParams.size !== 3
    || !/^[A-Za-z0-9_-]{43}$/.test(sig) || !Number.isSafeInteger(exp) || String(exp) !== rawExp
    || exp <= seconds || exp > seconds + INPUT_TTL) return deny()
  const expected = sign(env.VIDEO_INPUT_SIGNING_KEY!, env.VIDEO_INPUT_ORIGIN!, id, task, exp)
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return deny()
  const db = createDatabase(env.DB)
  const [asset, generation] = await Promise.all([readAsset(db, id), readGeneration(db, task)])
  if (!asset || !generation || generation.imageAssetId !== id || generation.userId !== asset.userId
    || !['submitting', 'submission_unknown', 'processing', 'needs_review'].includes(generation.status)
    || asset.kind !== 'image' || asset.status !== 'available') return deny()
  const headers = { 'content-type': asset.contentType, 'content-length': String(asset.byteSize),
    'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' }
  if (request.method === 'HEAD') {
    const head = await env.VIDEO_BUCKET.head(asset.objectKey)
    return head?.size === asset.byteSize ? new Response(null, { headers }) : deny()
  }
  const object = await env.VIDEO_BUCKET.get?.(asset.objectKey)
  if (!object || object.size !== asset.byteSize) {
    await object?.body.cancel()
    return deny()
  }
  return new Response(object.body, { headers })
}
