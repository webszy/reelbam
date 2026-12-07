import type { CreationStatus } from '../../../../shared/creation'

/**
 * Public generation mode & status unions aligned with ReelBam video contracts.
 * Kept self-contained so `SingleImageGenerator` has zero coupling to internal packages,
 * payment SDKs, database schemas, or model APIs.
 */
import type { SingleGenerationPriceConfig } from '../../../../shared/single-image-template'
export type { SampleInputAsset, SingleGenerationPriceConfig, SingleImageInputConfig, SingleImageTemplateConfig, SingleImageGeneratorConfig, TemplateExamplePair, TemplateHowItWorksStep, TemplateImageRequirementsBlock, RelatedTemplateLinkItem, TemplateFaqItem, SingleImageTemplatePageData, SingleImageGenerationMode } from '../../../../shared/single-image-template'
export type PublicGenerationStatus = CreationStatus
export type OnceActionState = 'checking' | 'error' | 'purchase' | 'resume' | 'confirming' | 'fulfilling'
  | 'available' | 'starting' | 'generating' | 'recovering' | 'unavailable'

/**
 * Full 10-state UI lifecycle for Single Image Generator V2.
 */
export type GeneratorLifecycleState =
  | 'initial'
  | 'image_selected'
  | 'uploading'
  | 'image_uploaded'
  | 'ready'
  | 'sign_in_required'
  | 'insufficient_credits'
  | 'payment_pending'
  | 'preparing'
  | 'saving'
  | 'recovering'
  | 'needs_review'
  | 'queued'
  | 'generating'
  | 'completed'
  | 'failed'

/**
 * Explicit 7-state lifecycle for the Image Uploader region.
 */
export type ImageUploadState =
  | 'empty'
  | 'selected'
  | 'dragging'
  | 'validating'
  | 'uploading'
  | 'ready'
  | 'invalid_file'
  | 'upload_failed'

export interface GeneratorUserContext {
  readonly isAuthenticated: boolean
  readonly availableCredits: number | null
  readonly displayName?: string
  /** Safe internal return path after authentication, e.g. `/templates/neon-rain-walk` */
  readonly returnToPath?: string
}

export interface SelectedInputImage {
  readonly id: string
  readonly file?: File
  readonly previewUrl: string
  readonly name: string
  readonly sizeBytes: number
  readonly mimeType: string
  readonly width?: number
  readonly height?: number
  /** Distinguishes genuine user-selected files from explicit demo sample selection */
  readonly isSample?: boolean
}

export interface GeneratedVideoResult {
  readonly generationId: string
  readonly videoUrl: string
  readonly posterUrl?: string
  readonly downloadFilename?: string
  readonly durationSeconds?: number | null
  readonly aspectRatio?: string
  readonly resolution?: string
  /** Marks development preview simulation output */
  readonly isPreviewMock?: boolean
}

export interface GenerationFailureDetail {
  readonly title?: string
  readonly message: string
  readonly errorCode?: string
  /** Driven by external server entitlement state — determines whether Retry is offered */
  readonly canRetry: boolean
}

export interface GenerationProgressDetail {
  readonly headline?: string
  readonly description?: string
}

export type GeneratorActionIntent = 'credits_generation' | 'single_purchase' | 'buy_credits'

export function formatSinglePrice(price: SingleGenerationPriceConfig): string {
  if (price.formatted) return price.formatted
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: price.currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(price.amountMinor / 100)
}

export function formatCompactSeconds(seconds: number): string {
  const rounded = Math.max(1, Math.round(seconds))
  return `${rounded}s`
}

export function formatClockDuration(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds))
  const mins = String(Math.floor(whole / 60)).padStart(2, '0')
  const secs = String(whole % 60).padStart(2, '0')
  return `${mins}:${secs}`
}

export function mapPublicStatusToLifecycle(status: PublicGenerationStatus): GeneratorLifecycleState {
  switch (status) {
    case 'queued':
      return 'queued'
    case 'processing': return 'generating'
    case 'saving': case 'recovering': case 'needs_review': return status
    case 'succeeded':
      return 'completed'
    case 'failed':
    default:
      return 'failed'
  }
}
