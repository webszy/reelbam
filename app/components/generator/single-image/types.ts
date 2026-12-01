import type { CreationStatus } from '../../../../shared/creation'

/**
 * Public generation mode & status unions aligned with ReelBam video contracts.
 * Kept self-contained so `SingleImageGenerator` has zero coupling to internal packages,
 * payment SDKs, database schemas, or model APIs.
 */
export type SingleImageGenerationMode = 'image-to-video' | 'reference-to-video'
export type PublicGenerationStatus = CreationStatus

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

export interface SampleInputAsset {
  readonly url: string
  readonly label?: string
  readonly fileName?: string
  readonly mimeType?: string
  readonly width?: number
  readonly height?: number
  readonly sizeBytes?: number
}

export interface SingleGenerationPriceConfig {
  /** Logical product/price identifier validated on the server during checkout */
  readonly productKey: string
  /** Price in minor currency units (e.g. 199 = $1.99 USD) */
  readonly amountMinor: number
  /** ISO 4217 currency code (e.g. 'USD') */
  readonly currency: string
  /** Optional explicit formatted label, e.g. '$1.99 USD' */
  readonly formatted?: string
  readonly available?: boolean
}

export interface SingleImageInputConfig {
  readonly id: string
  readonly slug: string
  /** Primary template name (supports arbitrary length & localization) */
  readonly name: string
  /** Optional italic trailing word/phrase for ReelBam's editorial serif display style */
  readonly nameAccent?: string
  readonly category: string
  readonly description: string
  /**
   * Optional 1-to-1 Original Photo corresponding to `previewVideoUrl`
   * for illustrating `Original Photo -> Generated Video`.
   * Never treated as a user-uploaded paid asset by default.
   */
  readonly sampleInputImage?: SampleInputAsset
  /** Step 01 title override, e.g. 'CAST YOUR PHOTO' | 'UPLOAD YOUR PET PHOTO' (defaults to 'UPLOAD YOUR IMAGE') */
  readonly uploadTitle?: string
  /** Concise subject/framing hints shown in the upload box */
  readonly uploadRequirements: readonly string[]
  /** Allowed MIME types, e.g. ['image/jpeg', 'image/png', 'image/webp'] */
  readonly supportedMimeTypes: readonly string[]
  /** Max file size in MB */
  readonly maxFileSizeMb: number
  /** Concise authorization & privacy notice tailored to this template type */
  readonly uploadPrivacyNotice?: string
}

export interface SingleImageTemplateConfig extends SingleImageInputConfig {
  readonly workflowId?: string
  readonly generationMode?: SingleImageGenerationMode
  readonly previewVideoUrl: string | null
  readonly previewPosterUrl: string
  readonly previewPosterSrcset?: string
  readonly durationSeconds: number
  readonly aspectRatio: string
  readonly resolution: string
  readonly creditsCost: number
  readonly creditsAvailable?: boolean
  readonly singleGenerationPrice: SingleGenerationPriceConfig | null
}

export type SingleImageGeneratorConfig = SingleImageInputConfig | SingleImageTemplateConfig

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

/* -------------------------------------------------------------------------- */
/* Outer Template Page SEO & Below-the-Fold Content Contracts                 */
/* (Owned by the outer page route, NOT embedded inside SingleImageGenerator)  */
/* -------------------------------------------------------------------------- */

export interface TemplateExamplePair {
  readonly id: string
  readonly title: string
  readonly tag: string
  /** Matching Original Input Photo for this specific output video */
  readonly originalImageUrl: string
  readonly originalLabel?: string
  readonly generatedVideoUrl: string
  readonly generatedPosterUrl: string
  readonly durationSeconds: number
  readonly aspectRatio: string
}

export interface TemplateHowItWorksStep {
  readonly title: string
  readonly body: string
}

export interface TemplateImageRequirementsBlock {
  readonly title: string
  readonly subtitle?: string
  readonly recommended: readonly string[]
  readonly avoid: readonly string[]
  readonly sampleImageUrl?: string
  readonly sampleCaption?: string
}

export interface RelatedTemplateLinkItem {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly category: string
  readonly posterUrl: string
  readonly creditsCost?: number
  readonly href: string
}

export interface TemplateFaqItem {
  readonly question: string
  readonly answer: string
}

export interface SingleImageTemplatePageData {
  readonly seo: {
    readonly title: string
    readonly description: string
    readonly canonicalPath: string
    readonly ogImage?: string
  }
  readonly examples?: readonly TemplateExamplePair[]
  readonly howItWorks?: readonly TemplateHowItWorksStep[]
  readonly imageRequirements?: TemplateImageRequirementsBlock
  readonly relatedTemplates?: readonly RelatedTemplateLinkItem[]
  readonly faqs?: readonly TemplateFaqItem[]
}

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
