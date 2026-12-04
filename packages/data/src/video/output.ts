export const OUTPUT_LIMITS = {
  maximumFileSize: 64 * 1024 * 1024,
  downloadTimeoutMs: 50_000,
  maxRedirects: 3,
}

export interface OutputPersistenceContext {
  generationId: string
  assetId: string
  userId: string
  providerId: string
  providerModelId: string
  providerRequestId: string
  objectKey: string
  tempKey: string
  maximumFileSize: number
  downloadTimeoutMs: number
  maxRedirects: number
  /** Only populated from this accepted attempt's durable object checkpoint. */
  expectedHash: string | null
}

export interface StoredVideoObject {
  byteSize: number
  contentType: string
  contentHash: string
  customMetadata?: Record<string, string>
}

export interface VideoReadBucket {
  get?(key: string, options?: { range?: { offset: number, length: number } }): Promise<{
    body: ReadableStream<Uint8Array>, size: number, httpEtag?: string
  } | null>
  head(key: string): Promise<{ size: number, httpEtag?: string, uploaded?: Date, customMetadata?: Record<string, string>,
    httpMetadata?: { contentType?: string }, checksums: { sha256?: ArrayBuffer } } | null>
}

export interface VideoObjectBinding extends VideoReadBucket {
  put(key: string, value: ArrayBuffer | Uint8Array | ReadableStream<Uint8Array>, options?: {
    httpMetadata?: { contentType?: string, cacheControl?: string }, customMetadata?: Record<string, string>,
    onlyIf?: { etagDoesNotMatch?: string }, sha256?: string,
  }): Promise<unknown>
  createMultipartUpload?(key: string, options?: { httpMetadata: { contentType: string } }): Promise<{
    uploadPart(number: number, value: Uint8Array): Promise<{ partNumber: number, etag: string }>
    complete(parts: { partNumber: number, etag: string }[]): Promise<unknown>
    abort(): Promise<void>
  }>
  delete(key: string): Promise<void>
  list(options: { prefix: string, limit: number, cursor?: string }): Promise<{
    objects: { key: string, uploaded: Date }[], truncated: boolean, cursor?: string,
  }>
}

type OutputErrorCode = 'invalid_video_output' | 'output_url_untrusted' | 'output_redirect_limit'
  | 'output_download_timeout' | 'output_download_interrupted' | 'output_remote_missing' | 'output_remote_denied'
  | 'output_rate_limited' | 'output_source_unavailable' | 'output_too_large' | 'output_length_mismatch'
  | 'storage_object_mismatch' | 'storage_unavailable'

export class OutputPersistenceError extends Error {
  metrics?: { downloadDurationMs: number, storageDurationMs: number, outputBytes: number }

  constructor(readonly code: OutputErrorCode) {
    super(code)
  }
}

export function outputMetadata(context: OutputPersistenceContext) {
  return { schemaVersion: '1', generationTaskId: context.generationId, assetId: context.assetId,
    providerId: context.providerId, providerModelId: context.providerModelId }
}

export function verifyRemoteObject(object: StoredVideoObject, context: OutputPersistenceContext, verifiedByteSize?: number) {
  const metadata = object.customMetadata ?? {}
  // Older writers did not stamp ownership. Only a pre-existing D1 checkpoint can attest those objects.
  const legacy = !Object.keys(metadata).length && context.expectedHash === object.contentHash
  if ((!legacy && !Object.entries(outputMetadata(context)).every(([key, value]) => metadata[key] === value))
    || object.contentType !== 'video/mp4' || !/^[a-f0-9]{64}$/.test(object.contentHash)
    || (context.expectedHash !== null && context.expectedHash !== object.contentHash)
    || !Number.isSafeInteger(object.byteSize) || object.byteSize <= 0 || object.byteSize > context.maximumFileSize
    || (verifiedByteSize !== undefined && verifiedByteSize !== object.byteSize)) {
    throw new OutputPersistenceError('storage_object_mismatch')
  }
  return { byteSize: object.byteSize, contentHash: object.contentHash }
}
