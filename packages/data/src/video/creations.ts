import { and, desc, eq, gt, isNotNull, isNull, lt, ne, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { matchesCreationFilter, type Creation, type CreationFilter } from '../../../../shared/creation.ts'
import type { Database } from '../client.ts'
import { videoAssets, videoCreditOperations, videoGenerations } from '../schema/video.ts'
import type { VideoReadBucket } from './output.ts'

const g = videoGenerations
const debit = alias(videoCreditOperations, 'debit')
const refund = alias(videoCreditOperations, 'refund')
const fields = { id: g.id, inputAssetId: g.imageAssetId, templateSlug: g.templateSlug, title: g.templateTitle, createdAt: g.createdAt,
  status: g.status, phase: g.providerPhase, error: g.errorCode, asset: videoAssets.id, outputUnavailable: videoAssets.outputUnavailable,
  key: videoAssets.objectKey, size: videoAssets.byteSize, hash: videoAssets.contentHash,
  width: videoAssets.width, height: videoAssets.height, durationMs: videoAssets.durationMs,
  charged: debit.spendableQuantity, restored: refund.spendableQuantity }

function availableOutput() {
  return and(eq(g.outputAssetId, videoAssets.id), eq(g.userId, videoAssets.userId), eq(videoAssets.kind, 'output_video'),
    eq(videoAssets.status, 'available'), or(isNull(videoAssets.expiresAt), gt(videoAssets.expiresAt, new Date())))
}

function creationQuery(database: Database) {
  return database.select(fields).from(g).leftJoin(videoAssets, availableOutput())
    .leftJoin(debit, and(eq(debit.generationId, g.id), eq(debit.operationType, 'consume'), eq(debit.status, 'completed')))
    .leftJoin(refund, and(eq(refund.generationId, g.id), eq(refund.operationType, 'return'), eq(refund.status, 'completed')))
}

function failure(code: string | null): [Creation['errorCategory'], string] {
  if (code === 'content_policy') return ['content_safety', 'The image was declined by the content safety check. Choose another photo.']
  if (code === 'invalid_input') return ['invalid_input', 'The image could not be used. Check the upload requirements and choose another photo.']
  if (code && /^(storage_|output_|invalid_result|invalid_video_output|provider_result_expired)/.test(code)) {
    return ['output_processing', 'The generated video could not be prepared for playback.']
  }
  if (code && ['authentication_error', 'rate_limited', 'generation_disabled', 'provider_unavailable', 'provider_balance'].includes(code)) {
    return ['model_unavailable', 'This template’s video model is currently unavailable.']
  }
  return ['generation_failed', 'The video could not be created.']
}

type CreationRow = Awaited<ReturnType<typeof creationQuery>>[number]

async function outputMissing(database: Database, row: CreationRow, source?: VideoReadBucket, listRead = false) {
  if (!row.asset || !row.key || !row.size || !row.hash || !source) return true
  let missing: boolean
  try { missing = !await verifiedOutputHead(source, { key: row.key, size: row.size, hash: row.hash }) }
  catch (error) {
    // Fail closed for this card. An interrupted HEAD is not evidence for changing the durable flag.
    if (listRead) return true
    throw error
  }
  if (row.outputUnavailable !== missing) {
    await database.update(videoAssets).set({ outputUnavailable: missing }).where(and(
      eq(videoAssets.id, row.asset), eq(videoAssets.status, 'available'), eq(videoAssets.outputUnavailable, !missing)))
  }
  return missing
}

async function publicCreation(database: Database, row: CreationRow, source?: VideoReadBucket, listRead = false): Promise<Creation> {
  let status: Creation['status']
  switch (row.status) {
    case 'submitting': status = 'queued'; break
    case 'processing': status = row.phase === 'IN_QUEUE' ? 'queued' : 'processing'; break
    case 'submission_unknown': status = 'recovering'; break
    case 'storing': status = 'saving'; break
    default: status = row.status
  }
  const missing = status === 'succeeded' && await outputMissing(database, row, source, listRead)
  if (missing) status = 'needs_review'
  let message: string | null = null
  let errorCategory: Creation['errorCategory'] = null
  if (status === 'failed') [errorCategory, message] = failure(row.error)
  else if (status === 'recovering' || status === 'needs_review') {
    const output = missing || failure(row.error)[0] === 'output_processing'
    errorCategory = output ? 'output_processing' : 'recovery_pending'
    message = output ? 'Your video is temporarily unavailable while we check the saved output.'
      : status === 'recovering' ? 'We’re checking the status of your existing generation.' : 'Your generation is awaiting review.'
  }
  const ready = status === 'succeeded'
  return { id: row.id, inputAssetId: row.inputAssetId, templateSlug: row.templateSlug!, title: row.title!, createdAt: row.createdAt.toISOString(), status, message,
    errorCategory, chargedCredits: row.charged, restoredCredits: row.restored,
    durationSeconds: ready && row.durationMs ? row.durationMs / 1000 : null, width: ready ? row.width : null, height: ready ? row.height : null,
    videoUrl: ready && row.asset ? `/api/video/assets/${encodeURIComponent(row.asset)}` : null }
}

export async function getCreation(database: Database, userId: string, id: string, bucket?: VideoReadBucket) {
  const [row] = await creationQuery(database).where(and(eq(g.id, id), eq(g.userId, userId), isNotNull(g.templateId)))
  return row ? publicCreation(database, row, bucket) : null
}

export async function listCreations(database: Database, userId: string, before?: { time: number, id: string }, bucket?: VideoReadBucket, filter: CreationFilter = 'all') {
  const date = before && new Date(before.time)
  // Detail and library reads record missing output. Progress pages can then select review items before applying the cursor.
  const predicate = filter === 'completed' ? eq(g.status, 'succeeded') : filter === 'failed' ? eq(g.status, 'failed')
    : filter === 'in-progress' ? and(ne(g.status, 'failed'), or(ne(g.status, 'succeeded'), isNull(videoAssets.id),
      eq(videoAssets.byteSize, 0), eq(videoAssets.outputUnavailable, true))) : undefined
  const rows = await creationQuery(database).where(and(eq(g.userId, userId), isNotNull(g.templateId), predicate,
    before && date ? or(lt(g.createdAt, date), and(eq(g.createdAt, date), lt(g.id, before.id))) : undefined))
    .orderBy(desc(g.createdAt), desc(g.id)).limit(21)
  const last = rows[19]
  const items = await Promise.all(rows.slice(0, 20).map(row => publicCreation(database, row, bucket, true)))
  return { items: items.filter(item => matchesCreationFilter(item.status, filter)), next: rows.length > 20 && last ? `${last.createdAt.getTime()}.${last.id}` : null }
}

export async function ownedOutput(database: Database, userId: string, id: string) {
  const [row] = await database.select({ key: videoAssets.objectKey, size: videoAssets.byteSize, hash: videoAssets.contentHash,
    taskId: g.id, templateSlug: g.templateSlug }).from(videoAssets)
    .innerJoin(g, availableOutput()).where(and(eq(videoAssets.id, id), eq(g.userId, userId), eq(g.status, 'succeeded')))
  return row
}

async function verifiedOutputHead(bucket: VideoReadBucket, asset: { key: string, size: number, hash: string }) {
  const head = await bucket.head(asset.key)
  return head?.httpEtag && head.size > 0 && head.size === asset.size && head.httpMetadata?.contentType === 'video/mp4'
    && head.checksums.sha256 && Buffer.from(head.checksums.sha256).toString('hex') === asset.hash
    ? { etag: head.httpEtag, size: head.size, modified: head.uploaded?.toUTCString() } : null
}

function byteRange(value: string | null, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value?.trim() ?? '')
  if (!match || (!match[1] && !match[2])) return
  if (match[1] && match[2] && Number(match[2]) < Number(match[1])) return
  const offset = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  if (offset >= size) return 'unsatisfiable'
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  return { offset, length: end - offset + 1 }
}

function attachmentName(templateSlug: string | null, taskId: string) {
  const safe = (value: string) => value.replace(/[^a-zA-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '')
  return `reelbam-${safe(templateSlug ?? '').slice(0, 64) || 'video'}-${safe(taskId.replace(/^gen_/, '')).slice(0, 12) || 'output'}.mp4`
}

export async function outputResponse(asset: NonNullable<Awaited<ReturnType<typeof ownedOutput>>>,
  bucket: VideoReadBucket, request: Headers, download: boolean, head = false) {
  const privateHeaders = { 'cache-control': 'private, no-store' }
  const missing = () => new Response(null, { status: 404, headers: privateHeaders })
  const object = await verifiedOutputHead(bucket, asset)
  if (!object) return missing()
  const { etag, modified } = object
  const headers = new Headers({ ...privateHeaders, 'content-type': 'video/mp4', 'accept-ranges': 'bytes', etag,
    'x-content-type-options': 'nosniff', 'content-disposition': download
      ? `attachment; filename="${attachmentName(asset.templateSlug, asset.taskId)}"` : 'inline' })
  if (modified) headers.set('last-modified', modified)
  const noneMatch = request.get('if-none-match')
  if (noneMatch !== null ? noneMatch.split(',').some(tag => tag.trim() === '*' || tag.trim().replace(/^W\//, '') === etag)
    : modified && Date.parse(modified) <= Date.parse(request.get('if-modified-since') ?? '')) {
    return new Response(null, { status: 304, headers })
  }
  const ifRange = request.get('if-range')
  const range = head || (ifRange !== null && ifRange !== etag && ifRange !== modified) ? undefined
    : byteRange(request.get('range'), object.size)
  function unsatisfied(size: number) {
    headers.delete('content-length')
    headers.set('content-range', `bytes */${size}`)
    return new Response(null, { status: 416, headers })
  }
  if (range === 'unsatisfiable') return unsatisfied(object.size)
  if (range) headers.set('content-range', `bytes ${range.offset}-${range.offset + range.length - 1}/${object.size}`)
  headers.set('content-length', String(range?.length ?? object.size))
  if (head) return new Response(null, { headers })
  let content
  try { content = await bucket.get?.(asset.key, range ? { range } : {}) }
  catch (error) {
    if (!range || !(error instanceof Error) || !error.message.endsWith('(10039)')) throw error
    const current = await verifiedOutputHead(bucket, asset)
    return current ? unsatisfied(current.size) : missing()
  }
  if (!content || content.size !== object.size || content.httpEtag !== etag) {
    await content?.body.cancel()
    return missing()
  }
  return new Response(content.body, { status: range ? 206 : 200, headers })
}
