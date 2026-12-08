export type SingleImageGenerationMode = 'image-to-video' | 'reference-to-video'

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
  /** Active pre-tax unit amount in cents. */
  readonly amountMinor: number
  readonly regularAmountMinor?: number
  readonly discountPercent?: number
  /** ISO 4217 currency code (e.g. 'USD') */
  readonly currency: string
  /** Optional explicit formatted label. */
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
  readonly uploadPrivacyNotice?: string | { readonly text: string, readonly faqId: string }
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
  readonly id: string
  readonly question: string
  readonly answer: string
  readonly link?: { readonly text: string, readonly href: string }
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
