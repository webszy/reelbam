import { createHash } from 'node:crypto'
import type { GenerationOutput } from '@reelbam/video-core/provider'
import { OUTPUT_LIMITS, OutputPersistenceError, outputMetadata, verifyRemoteObject, type OutputPersistenceContext, type VideoObjectBinding } from '@reelbam/data/video/output'
import { Mp4Inspector } from './mp4.ts'

export const MAX_VIDEO_BYTES = OUTPUT_LIMITS.maximumFileSize
const PART_BYTES = 5 * 1024 * 1024
const httpMetadata = { contentType: 'video/mp4', cacheControl: 'private, no-store' }
const invalid = () => new OutputPersistenceError('invalid_video_output')
declare const FixedLengthStream: new (length: number) => ReadableWritablePair<Uint8Array, Uint8Array>

function videoMime(type: string | undefined | null) {
  return !type || ['video/mp4', 'application/octet-stream', 'binary/octet-stream'].includes(type.split(';')[0]!.trim().toLowerCase())
}

async function download(output: GenerationOutput, context: OutputPersistenceContext, signal: AbortSignal,
  trustedUrl: (url: string) => URL, request: typeof fetch) {
  if (!videoMime(output.contentType) || (output.fileSize !== undefined
    && (!Number.isSafeInteger(output.fileSize) || output.fileSize <= 0))) throw invalid()
  function checked(value: string, base?: URL) {
    try {
      const url = trustedUrl(new URL(value, base).href)
      const host = url.hostname
      if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || !host.includes('.')
        || host.includes(':') || /^[\d.]+$/.test(host) || /\.(localhost|local|internal)\.?$/.test(host)) throw invalid()
      return url
    }
    catch { throw new OutputPersistenceError('output_url_untrusted') }
  }
  let url = checked(output.url)
  for (let hop = 0; ; hop++) {
    const response = await request(url.href, { redirect: 'manual', credentials: 'omit', headers: { 'accept-encoding': 'identity' }, signal })
      .catch(() => { throw new OutputPersistenceError('output_download_interrupted') })
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel()
      if (hop >= context.maxRedirects) throw new OutputPersistenceError('output_redirect_limit')
      const location = response.headers.get('location')
      if (!location) throw invalid()
      url = checked(location, url)
      continue
    }
    try {
      if ([404, 410].includes(response.status)) throw new OutputPersistenceError('output_remote_missing')
      if ([401, 403].includes(response.status)) throw new OutputPersistenceError('output_remote_denied')
      if (response.status === 429) throw new OutputPersistenceError('output_rate_limited')
      if (response.status >= 500) throw new OutputPersistenceError('output_source_unavailable')
      const encoding = (response.headers.get('content-encoding') ?? 'identity').trim().toLowerCase()
      if (response.status !== 200 || !response.body || !videoMime(response.headers.get('content-type'))
        || !['identity', 'gzip', 'br', 'deflate'].includes(encoding)) throw invalid()
      const raw = response.headers.get('content-length')
      const length = raw === null ? undefined : Number(raw)
      if (raw !== null && (!/^\d+$/.test(raw) || !Number.isSafeInteger(length) || !length)) throw invalid()
      if (length !== undefined && length > context.maximumFileSize) throw new OutputPersistenceError('output_too_large')
      // Fetch exposes decoded bytes. Only an identity transfer has a comparable body length.
      return { reader: response.body.getReader(), httpContentLength: length, expectedBytes: encoding === 'identity' ? length : undefined }
    }
    catch (error) {
      await response.body?.cancel()
      throw error
    }
  }
}

export async function headVideoObject(bucket: VideoObjectBinding, key: string) {
  const object = await bucket.head(key)
  return object && { byteSize: object.size, contentType: object.httpMetadata?.contentType ?? '',
    contentHash: object.checksums.sha256 ? Buffer.from(object.checksums.sha256).toString('hex') : '',
    ...(object.customMetadata ? { customMetadata: object.customMetadata } : {}) }
}

type Pump = (write: (chunk: Uint8Array) => Promise<void>) => Promise<void>

async function stageMultipart(bucket: VideoObjectBinding, temp: string, pump: Pump) {
  if (!bucket.createMultipartUpload) throw new OutputPersistenceError('storage_unavailable')
  const upload = await bucket.createMultipartUpload(temp, { httpMetadata })
  const parts: { partNumber: number, etag: string }[] = []
  const part = Buffer.alloc(PART_BYTES)
  let used = 0
  try {
    await pump(async (value) => {
      for (let at = 0; at < value.length;) {
        const n = Math.min(part.length - used, value.length - at)
        part.set(value.subarray(at, at + n), used)
        used += n
        at += n
        if (used === part.length) {
          parts.push(await upload.uploadPart(parts.length + 1, part))
          used = 0
        }
      }
    })
    if (used) parts.push(await upload.uploadPart(parts.length + 1, part.subarray(0, used)))
    await upload.complete(parts)
  }
  catch (error) {
    await upload.abort().catch(() => {})
    throw error
  }
}

async function stageFixed(bucket: VideoObjectBinding, temp: string, length: number, pump: Pump, abort: AbortController) {
  const stream = new FixedLengthStream(length)
  const writer = stream.writable.getWriter()
  const feed = pump(chunk => writer.write(chunk)).then(() => writer.close()).catch(async (error) => {
    await writer.abort(error).catch(() => {})
    throw error
  })
  const store = bucket.put(temp, stream.readable, { httpMetadata }).catch(async (error) => {
    abort.abort(new OutputPersistenceError('storage_unavailable'))
    await stream.readable.cancel().catch(() => {})
    throw error
  })
  const [fed, stored] = await Promise.allSettled([feed, store])
  if (fed.status === 'rejected') throw fed.reason
  if (stored.status === 'rejected') throw new OutputPersistenceError('storage_unavailable')
}

/** Stage under the lease token. Only validated bytes can reach the immutable, user-visible object key. */
export async function persistRemoteVideo(bucket: VideoObjectBinding, context: OutputPersistenceContext, output: GenerationOutput,
  trustedUrl: (url: string) => URL, request = fetch) {
  const started = Date.now()
  const head = await headVideoObject(bucket, context.objectKey)
  if (head) return { ...verifyRemoteObject(head, context), recovered: true,
    downloadDurationMs: 0, storageDurationMs: Date.now() - started }
  if (!bucket.get) throw new OutputPersistenceError('storage_unavailable')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new OutputPersistenceError('output_download_timeout')), context.downloadTimeoutMs)
  const hash = createHash('sha256')
  const inspector = new Mp4Inspector(context.maximumFileSize)
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let staging = false
  let total = 0
  let downloadDurationMs = 0
  const cancel = () => { void reader?.cancel().catch(() => {}) }
  controller.signal.addEventListener('abort', cancel, { once: true })
  try {
    const fetching = Date.now()
    const source = await download(output, context, controller.signal, trustedUrl, request)
      .finally(() => { downloadDurationMs += Date.now() - fetching })
    reader = source.reader
    const length = source.expectedBytes
    const pump: Pump = async (write) => {
      for (;;) {
        controller.signal.throwIfAborted()
        const reading = Date.now()
        const { value, done } = await source.reader.read()
          .catch(() => { throw new OutputPersistenceError('output_download_interrupted') })
          .finally(() => { downloadDurationMs += Date.now() - reading })
        controller.signal.throwIfAborted()
        if (done) break
        total += value.byteLength
        if (total > context.maximumFileSize) throw new OutputPersistenceError('output_too_large')
        if (length !== undefined && total > length) throw new OutputPersistenceError('output_length_mismatch')
        inspector.write(value)
        hash.update(value)
        await write(value)
      }
      if (length !== undefined && total !== length) throw new OutputPersistenceError('output_length_mismatch')
      inspector.finish()
      if (output.fileSize !== undefined && output.fileSize !== total) {
        console.warn(JSON.stringify({ event: 'video_provider_size_mismatch', generationId: context.generationId,
          providerRequestId: context.providerRequestId, providerReportedSize: output.fileSize,
          httpContentLength: source.httpContentLength ?? null, actualDownloadedSize: total }))
      }
    }
    staging = true
    if (length !== undefined && typeof FixedLengthStream !== 'undefined') {
      await stageFixed(bucket, context.tempKey, length, pump, controller)
    }
    else await stageMultipart(bucket, context.tempKey, pump)
    controller.signal.throwIfAborted()
    clearTimeout(timer)
    const contentHash = hash.digest('hex')
    if (context.expectedHash !== null && context.expectedHash !== contentHash) throw new OutputPersistenceError('storage_object_mismatch')
    const staged = await bucket.get(context.tempKey)
    if (!staged || staged.size !== total) {
      await staged?.body.cancel()
      throw new OutputPersistenceError('storage_unavailable')
    }
    let recovered: boolean
    try {
      const published = await bucket.put(context.objectKey, staged.body, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata,
        customMetadata: outputMetadata(context), sha256: contentHash })
      recovered = published === null
    }
    finally { if (!staged.body.locked) await staged.body.cancel().catch(() => {}) }
    const saved = await headVideoObject(bucket, context.objectKey)
    if (!saved) throw new OutputPersistenceError('storage_unavailable')
    const verified = verifyRemoteObject(saved, context, total)
    if (verified.contentHash !== contentHash) throw new OutputPersistenceError('storage_object_mismatch')
    return { ...verified, recovered, downloadDurationMs, storageDurationMs: Date.now() - started - downloadDurationMs }
  }
  catch (error) {
    const reason: unknown = controller.signal.aborted && (!(error instanceof OutputPersistenceError) || error.code === 'output_download_interrupted')
      ? controller.signal.reason : error
    const failure = reason instanceof OutputPersistenceError ? reason : new OutputPersistenceError('storage_unavailable')
    failure.metrics = { downloadDurationMs, storageDurationMs: Date.now() - started - downloadDurationMs, outputBytes: total }
    throw failure
  }
  finally {
    clearTimeout(timer)
    controller.signal.removeEventListener('abort', cancel)
    await reader?.cancel().catch(() => {})
    if (staging) await bucket.delete(context.tempKey).catch(() => {
      console.warn(JSON.stringify({ event: 'video_temp_cleanup_deferred', generationId: context.generationId }))
    })
  }
}
