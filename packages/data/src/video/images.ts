import { createHash } from 'node:crypto'
import { and, asc, eq, inArray, lte, sql, type SQL } from 'drizzle-orm'
import type { Database } from '../client.ts'
import { videoAssets } from '../schema/video.ts'
import type { ImageLimits, InputImage } from '@reelbam/video-contracts/internal'
import { assertImageFits, isImageAssetId, PLATFORM_IMAGE_LIMITS } from '@reelbam/video-core/input-image'
import { VideoValidationError } from '@reelbam/video-core/validation'
import { imageMetadata, validPngPixels } from './image-metadata.ts'
import type { VideoObjectStore } from './protocol.ts'

import { availableImage } from './admission.ts'
import type { VideoReadBucket } from './output.ts'

export const MAX_IMAGE_BYTES = PLATFORM_IMAGE_LIMITS.maxBytes
export const IMAGE_RETENTION_MS = 24 * 3600_000

export class ImageError extends Error {}

export async function readImageBody(body: ReadableStream<Uint8Array> | null, length?: string | null, maxBytes = MAX_IMAGE_BYTES) {
  if (!body) throw new ImageError('invalid_image')
  if (length && Number(length) > maxBytes) throw new ImageError('image_too_large')
  const reader = body.getReader()
  let buffer = Buffer.allocUnsafe(Math.min(maxBytes, 32_768))
  let bytes = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      const end = bytes + chunk.value.length
      if (end > maxBytes) {
        await reader.cancel()
        throw new ImageError('image_too_large')
      }
      if (end > buffer.length) {
        const grown = Buffer.allocUnsafe(Math.min(maxBytes, Math.max(end, buffer.length * 2)))
        buffer.copy(grown, 0, 0, bytes)
        buffer = grown
      }
      buffer.set(chunk.value, bytes)
      bytes = end
    }
  }
  finally { reader.releaseLock() }
  return buffer.subarray(0, bytes)
}

export const imageType = (data: Buffer) => imageMetadata(data)?.contentType ?? null

type ImageStore = Pick<VideoObjectStore, 'put' | 'delete'>
type DeleteStore = Pick<VideoObjectStore, 'delete'>
type ImageReader = {
  get?(key: string): Promise<{ body: ReadableStream<Uint8Array>, size: number } | null>
  head?(key: string): Promise<{ size: number, checksums: { sha256?: ArrayBuffer } } | null>
}
const uploadLeaseMs = 15 * 60_000

export async function saveImage(database: Database, store: ImageStore, userId: string,
  data: Buffer, declared: string, now: Date, limits: ImageLimits = PLATFORM_IMAGE_LIMITS) {
  if (data.length > limits.maxBytes) throw new ImageError('image_too_large')
  const info = imageMetadata(data)
  if (!info || info.contentType !== declared) throw new ImageError('invalid_image')
  try { assertImageFits(info, limits) }
  catch (error) {
    if (error instanceof VideoValidationError) throw new ImageError(error.field === 'image.dimensions' ? 'image_dimensions' : 'invalid_image')
    throw error
  }
  if (info.contentType === 'image/png' && !await validPngPixels(data, info)) throw new ImageError('invalid_image')
  const id = 'img_' + crypto.randomUUID()
  const objectKey = `private/inputs/${id}`
  const hash = createHash('sha256').update(data).digest('hex')
  await database.insert(videoAssets).values({ id, userId, kind: 'image', status: 'pending', objectKey, ...info,
    contentHash: hash, hashAlgorithm: 'sha256', createdAt: now, expiresAt: new Date(now.getTime() + uploadLeaseMs) })
  try {
    await store.put(objectKey, data, info.contentType, hash)
    const [published] = await database.update(videoAssets).set({ status: 'available', expiresAt: new Date(now.getTime() + IMAGE_RETENTION_MS) })
      .where(and(eq(videoAssets.id, id), eq(videoAssets.status, 'pending'))).returning({ id: videoAssets.id })
    if (!published) throw new Error('upload_expired')
  }
  catch (error) {
    // A lost D1 reply may follow a successful publication. Only claim an unpublished reservation.
    await database.update(videoAssets).set({ status: 'expired', expiresAt: now })
      .where(and(eq(videoAssets.id, id), eq(videoAssets.status, 'pending')))
    const [current] = await database.select({ status: videoAssets.status }).from(videoAssets).where(eq(videoAssets.id, id))
    if (current?.status === 'available') return { assetId: id }
    await store.delete(objectKey)
    await database.delete(videoAssets).where(and(eq(videoAssets.id, id), inArray(videoAssets.status, ['expired', 'deleted']),
      sql`not exists (select 1 from video_generations where image_asset_id = ${id})`))
    throw error
  }
  return { assetId: id }
}

/** Re-open a private uploaded draft under the same ownership and expiry checks as a new booking. */
export async function inputPhotoResponse(database: Database, bucket: VideoReadBucket, userId: string, id: string, headOnly: boolean) {
  const [image] = await database.select({ key: videoAssets.objectKey, type: videoAssets.contentType,
    size: videoAssets.byteSize, hash: videoAssets.contentHash }).from(videoAssets).where(availableImage(userId, id, new Date()))
  const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
  const missing = () => new Response(null, { status: 404, headers })
  if (!image) return missing()
  const head = await bucket.head(image.key)
  if (!head?.httpEtag || head.size !== image.size || !head.checksums.sha256 || Buffer.from(head.checksums.sha256).toString('hex') !== image.hash) return missing()
  const contentHeaders = { ...headers, 'content-type': image.type, 'content-length': String(image.size) }
  if (headOnly) return new Response(null, { headers: contentHeaders })
  const object = await bucket.get?.(image.key)
  if (!object || object.httpEtag !== head.httpEtag || object.size !== image.size) {
    await object?.body.cancel()
    return missing()
  }
  return new Response(object.body, { headers: contentHeaders })
}

/** Old records have no dimensions. Inspect their original bytes once, under the same owner and size limit. */
export async function ownedInputImage(database: Database, bucket: ImageReader, userId: string, id: string,
  access: ({ bookingTime: Date } | { forDispatch: true }) & { maxBytes?: number }): Promise<InputImage | null> {
  if (!isImageAssetId(id)) return null
  const owned = and(eq(videoAssets.id, id), eq(videoAssets.userId, userId), eq(videoAssets.kind, 'image'), eq(videoAssets.status, 'available'))
  const [row] = await database.select().from(videoAssets).where(owned)
  if (!row || ('bookingTime' in access && row.expiresAt && row.expiresAt <= access.bookingTime)) return null
  const maxBytes = Math.min(MAX_IMAGE_BYTES, access.maxBytes ?? MAX_IMAGE_BYTES)
  if (row.byteSize > maxBytes) {
    if ('bookingTime' in access && access.maxBytes !== undefined) throw new ImageError('image_too_large')
    return null
  }
  let { width, height } = row
  if (width === null || height === null) {
    if (row.byteSize < 1 || row.byteSize > MAX_IMAGE_BYTES) return null
    const object = await bucket.get?.(row.objectKey)
    if (!object || object.size !== row.byteSize) return null
    const bytes = await readImageBody(object.body, String(object.size), row.byteSize)
    const info = imageMetadata(bytes)
    if (!info || info.byteSize !== row.byteSize || info.contentType !== row.contentType
      || createHash('sha256').update(bytes).digest('hex') !== row.contentHash) return null
    try { assertImageFits(info, PLATFORM_IMAGE_LIMITS) } catch { return null }
    if (info.contentType === 'image/png' && !await validPngPixels(bytes, info)) return null
    width = info.width
    height = info.height
    const [saved] = await database.update(videoAssets).set({ width, height }).where(owned).returning({ id: videoAssets.id })
    if (!saved) return null
  }
  else if ('forDispatch' in access) {
    const head = await bucket.head?.(row.objectKey)
    if (!head || head.size !== row.byteSize || !head.checksums.sha256
      || Buffer.from(head.checksums.sha256).toString('hex') !== row.contentHash) return null
  }
  return { id, userId, contentType: row.contentType, byteSize: row.byteSize, width, height }
}

const unreferenced = sql`not exists (select 1 from video_generations g
  where g.image_asset_id = ${videoAssets.id} and g.status not in ('succeeded','failed'))`

async function revokeImage(database: Database, store: DeleteStore, where: SQL, now: Date) {
  const [revoked] = await database.update(videoAssets).set({ status: 'expired', expiresAt: now })
    .where(and(where, eq(videoAssets.kind, 'image'), unreferenced)).returning({ id: videoAssets.id, key: videoAssets.objectKey })
  if (!revoked) return false
  await store.delete(revoked.key)
  await database.update(videoAssets).set({ status: 'deleted' }).where(and(eq(videoAssets.id, revoked.id), eq(videoAssets.status, 'expired')))
  return true
}

export async function deleteOwnedImage(database: Database, store: DeleteStore, userId: string, id: string, now: Date) {
  if (!isImageAssetId(id)) return 'not_found'
  const owned = and(eq(videoAssets.id, id), eq(videoAssets.userId, userId), eq(videoAssets.kind, 'image'))!
  if (await revokeImage(database, store, and(owned, inArray(videoAssets.status, ['available', 'expired']))!, now)) return 'deleted'
  const [row] = await database.select({ status: videoAssets.status }).from(videoAssets).where(owned)
  if (row?.status === 'deleted') return 'deleted'
  return row?.status === 'available' ? 'in_use' : 'not_found'
}

export async function expireImages(database: Database, store: DeleteStore, now: Date, limit: number) {
  const due = and(eq(videoAssets.kind, 'image'), inArray(videoAssets.status, ['pending', 'available', 'expired']),
    lte(videoAssets.expiresAt, now))
  const rows = await database.select({ id: videoAssets.id }).from(videoAssets).where(and(due, unreferenced))
    .orderBy(asc(videoAssets.expiresAt), asc(videoAssets.id)).limit(limit)
  for (const { id } of rows) {
    try { await revokeImage(database, store, and(eq(videoAssets.id, id), due)!, now) }
    catch {
      // Keep the object revoked and allow other due rows to progress during an R2 outage.
      await database.update(videoAssets).set({ expiresAt: new Date(now.getTime() + 60_000) })
        .where(and(eq(videoAssets.id, id), eq(videoAssets.status, 'expired')))
    }
  }
}
