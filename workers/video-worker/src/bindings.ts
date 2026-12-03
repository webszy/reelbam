import type { createDatabase } from '@reelbam/data/client'
import { DLQ_QUEUE_NAME, MAIN_QUEUE_NAME, type VideoQueueSender } from '@reelbam/data/video/protocol'
import type { TestGenerationSettings } from '@reelbam/video-core/test-access'
import type { VideoObjectBinding } from '@reelbam/data/video/output'

export { DLQ_QUEUE_NAME, MAIN_QUEUE_NAME }

export type VideoWorkerEnvironment = 'development' | 'test' | 'production'

export function parseVideoWorkerEnvironment(value: unknown): VideoWorkerEnvironment {
  if (value === 'development' || value === 'test' || value === 'production') return value
  throw new Error('INVALID_APP_ENVIRONMENT: expected development, test or production')
}

type DatabaseBinding = Parameters<typeof createDatabase>[0]

export interface VideoWorkerEnv extends TestGenerationSettings {
  DB: DatabaseBinding
  VIDEO_BUCKET: VideoObjectBinding
  VIDEO_QUEUE: VideoQueueSender
  APP_ENVIRONMENT?: string
  FAL_KEY?: string
  VIDEO_INPUT_TRANSPORT?: string
  VIDEO_INPUT_BASE64_MAX_BYTES?: string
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
