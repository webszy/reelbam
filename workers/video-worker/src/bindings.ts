import type { createDatabase } from '../../../packages/data/src/client.ts'
import { DLQ_QUEUE_NAME, MAIN_QUEUE_NAME } from '../../../packages/data/src/video/protocol.ts'
import type { TestGenerationSettings } from '../../../packages/video-core/src/test-access.ts'
import type { VideoReadBucket } from '../../../packages/data/src/video/output.ts'

export { DLQ_QUEUE_NAME, MAIN_QUEUE_NAME }

export type VideoWorkerEnvironment = 'development' | 'test' | 'production'

export function parseVideoWorkerEnvironment(value: unknown): VideoWorkerEnvironment {
  if (value === 'development' || value === 'test' || value === 'production') return value
  throw new Error('INVALID_APP_ENVIRONMENT: expected development, test or production')
}

type DatabaseBinding = Parameters<typeof createDatabase>[0]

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

export interface VideoQueueBinding {
  send(body: unknown, options?: { delaySeconds?: number }): Promise<unknown>
}

export interface VideoWorkerEnv extends TestGenerationSettings {
  DB: DatabaseBinding
  VIDEO_BUCKET: VideoObjectBinding
  VIDEO_QUEUE: VideoQueueBinding
  APP_ENVIRONMENT?: string
  FAL_KEY?: string
  VIDEO_INPUT_SIGNING_KEY?: string
  VIDEO_INPUT_ORIGIN?: string
  VIDEO_QUEUE_NAME?: string
  VIDEO_DLQ_NAME?: string
  VIDEO_OUTPUT_MAX_BYTES?: string
  VIDEO_OUTPUT_DOWNLOAD_TIMEOUT_MS?: string
  VIDEO_OUTPUT_MAX_REDIRECTS?: string
  VIDEO_OUTPUT_MAX_RETRY_ATTEMPTS?: string
}

export interface VideoQueueBatch {
  readonly queue: string
  readonly messages: readonly VideoQueueBatchMessage[]
}

export interface VideoQueueBatchMessage {
  readonly body: unknown
  ack(): void
  retry(options?: { delaySeconds?: number }): void
}
