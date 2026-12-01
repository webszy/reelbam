import { createHmac, timingSafeEqual } from 'node:crypto'
import { createDatabase } from '../../../packages/data/src/client.ts'
import { readAsset, readGeneration } from '../../../packages/data/src/video/rows.ts'
import type { VideoWorkerEnv } from './bindings.ts'
import type { AssetUrlResolver } from '../../../packages/video-core/src/mappers.ts'
import { isImageAssetId } from '../../../packages/video-core/src/input-image.ts'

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
