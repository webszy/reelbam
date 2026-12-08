import { DEFAULT_GENERATION_KEY, SINGLE_GENERATION_PRODUCTS } from '~~/shared/billing-catalog'
import { photoPrivacyNotice, sharedTemplateFaqs } from '~~/shared/template-faq'
import type {
  GeneratedVideoResult,
  GenerationFailureDetail,
  GenerationProgressDetail,
  GeneratorLifecycleState,
  GeneratorUserContext,
  SelectedInputImage,
  SingleImageTemplateConfig,
  SingleImageTemplatePageData,
} from './types'

/**
 * Fixed single-template mock configuration for `/preview/single-image-generator`.
 * One Template, One Page: no template list or switcher state is defined here.
 * Contains zero real payment product IDs, live API keys, or user records.
 */

const singleOffer = SINGLE_GENERATION_PRODUCTS[DEFAULT_GENERATION_KEY]

export const MOCK_SAMPLE_SELECTED_IMAGE: SelectedInputImage = {
  id: 'sample_neon_rain_portrait',
  previewUrl: '/preview/neon-rain-walk-sample.jpg',
  name: 'overcoat-street-portrait.jpg',
  sizeBytes: 729_088,
  mimeType: 'image/jpeg',
  width: 896,
  height: 1200,
  isSample: true,
}

export const MOCK_NEON_RAIN_WALK_TEMPLATE: SingleImageTemplateConfig = {
  id: 'tmpl_single_neon_rain_walk',
  slug: 'neon-rain-walk',
  name: 'Neon Rain',
  nameAccent: 'Walk.',
  category: 'Character Swap',
  description: 'Place yourself into a rain-slicked midnight city street lit by magenta and cyan neon reflections — generated from a single photo.',
  workflowId: 'wf_char_swap_neon_rain_v2',
  generationMode: 'reference-to-video',
  previewVideoUrl: '/preview/neon-rain-walk/preview.mp4',
  previewPosterUrl: '/preview/neon-rain-walk/poster.jpg',
  previewPosterSrcset: '/preview/neon-rain-walk/still.webp 320w, /preview/neon-rain-walk/cover.webp 480w, /preview/neon-rain-walk/poster.jpg 720w',
  durationSeconds: 6,
  aspectRatio: '9:16',
  resolution: '720p HD',
  sampleInputImage: {
    url: '/preview/neon-rain-walk-sample.jpg',
    label: 'Sample Photo',
    fileName: 'overcoat-street-portrait.jpg',
    mimeType: 'image/jpeg',
    width: 896,
    height: 1200,
    sizeBytes: 729_088,
  },
  uploadRequirements: [
    'Clear single subject',
    'Upper or full body',
    'Even lighting',
    'No heavy occlusion',
  ],
  supportedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  maxFileSizeMb: 10,
  uploadPrivacyNotice: photoPrivacyNotice,
  creditsCost: 13,
  creditsAvailable: true,
  singleGenerationPrice: {
    productKey: 'preview_single_gen_neon_rain_walk',
    amountMinor: singleOffer.amount,
    regularAmountMinor: singleOffer.regularAmount,
    discountPercent: singleOffer.onSale ? singleOffer.discountPercent : 0,
    currency: 'USD',
    available: true,
  },
}

export const MOCK_NEON_RAIN_WALK_PAGE_DATA: SingleImageTemplatePageData = {
  seo: {
    title: 'Neon Rain Walk — AI Character Video Generator',
    description: 'Upload one photo and step into a cinematic 9:16 neon rain street video on ReelBam. Generate with credits or a single one-time payment.',
    canonicalPath: '/templates/neon-rain-walk',
    ogImage: '/preview/neon-rain-walk/poster.jpg',
  },
  examples: [
    {
      id: 'pair_neon_walk',
      title: 'Overcast Portrait → Midnight Neon Walk',
      tag: 'Character Swap',
      originalImageUrl: '/preview/neon-rain-walk-sample.jpg',
      originalLabel: 'Original Photo',
      generatedVideoUrl: '/preview/neon-rain-walk/preview.mp4',
      generatedPosterUrl: '/preview/neon-rain-walk/poster.jpg',
      durationSeconds: 6,
      aspectRatio: '9:16',
    },
    {
      id: 'pair_window_light',
      title: 'Indoor Still → Living Window Light',
      tag: 'Portrait Motion',
      originalImageUrl: '/exhibition/soft-portrait-still.webp',
      originalLabel: 'Original Photo',
      generatedVideoUrl: '/assets/templates/soft-portrait/preview.mp4',
      generatedPosterUrl: '/assets/templates/soft-portrait/poster.jpg',
      durationSeconds: 6,
      aspectRatio: '9:16',
    },
    {
      id: 'pair_studio_bottle',
      title: 'Product Still → Studio Light Sweep',
      tag: 'Object Motion',
      originalImageUrl: '/exhibition/product-orbit-still.webp',
      originalLabel: 'Original Photo',
      generatedVideoUrl: '/assets/templates/product-orbit/preview.mp4',
      generatedPosterUrl: '/assets/templates/product-orbit/poster.jpg',
      durationSeconds: 6,
      aspectRatio: '9:16',
    },
  ],
  howItWorks: [
    {
      title: 'Upload one clear photo',
      body: 'Choose a sharp portrait or half-body image. No text prompts, camera settings, or AI parameters required.',
    },
    {
      title: 'Preset scene & motion transfer',
      body: 'Neon Rain Walk automatically applies wet-pavement reflections, pacing, and vertical 9:16 framing around your subject.',
    },
    {
      title: 'Download & share your MP4',
      body: 'Generate using your ReelBam credits or unlock a single video render with a one-time payment.',
    },
  ],
  imageRequirements: {
    title: 'Image requirements for best results',
    subtitle: 'A clean, well-lit everyday photo produces the sharpest subject fidelity.',
    recommended: [
      'One primary subject clearly visible in the frame',
      'Natural daylight or balanced indoor lighting',
      'Front-facing or slight three-quarter angle',
      'Unobstructed face and upper silhouette',
    ],
    avoid: [
      'Crowded group photos with multiple overlapping people',
      'Heavy sunglasses, masks, or extreme motion blur',
      'Very dark, grainy, or heavily filtered screenshots',
      'Images where the subject is cropped at the forehead or chin',
    ],
    sampleImageUrl: '/preview/neon-rain-walk-sample.jpg',
    sampleCaption: 'Sample input photo · Even daylight, clear features, natural framing',
  },
  relatedTemplates: [
    {
      id: 'rel_prism_portrait',
      slug: 'soft-portrait',
      name: 'Soft Portrait',
      category: 'Motion Transfer',
      posterUrl: '/assets/templates/soft-portrait/poster.jpg',
      creditsCost: 10,
      href: '/templates',
    },
    {
      id: 'rel_coastal_haze',
      slug: 'coastal-haze',
      name: 'Coastal Haze',
      category: 'Transformation',
      posterUrl: '/assets/templates/coastal-haze/poster.jpg',
      creditsCost: 15,
      href: '/templates',
    },
    {
      id: 'rel_product_orbit',
      slug: 'product-orbit',
      name: 'Product Orbit',
      category: 'AI Video Effects',
      posterUrl: '/assets/templates/product-orbit/poster.jpg',
      creditsCost: 8,
      href: '/templates',
    },
  ],
  faqs: [
    {
      id: 'faq-prompt',
      question: 'Do I need to write a prompt or configure AI settings?',
      answer: 'No. Lighting, rain reflections, camera movement, and timing are predefined by the Neon Rain Walk template. You only upload your image.',
    },
    {
      id: 'faq-single-video',
      question: 'Can I generate just one video without buying a credit pack?',
      answer: 'Yes. Choose Generate once to purchase a single render on this template with one payment and no subscription.',
    },
    {
      id: 'faq-sample-photo',
      question: 'Is the sample photo used for paid generation by default?',
      answer: 'No. Sample images illustrate how an input photo relates to the template output. Paid generation requires your own uploaded image.',
    },
    {
      id: 'faq-task-retry',
      question: 'What happens if a generation task fails?',
      answer: 'If a task fails before completion, the page displays the failure status and shows a retry option when your server entitlement remains eligible.',
    },
    ...sharedTemplateFaqs,
  ],
}

export interface MockUserScenario {
  readonly id: 'sufficient_credits' | 'insufficient_credits' | 'signed_out'
  readonly label: string
  readonly user: GeneratorUserContext
}

export const MOCK_USER_SCENARIOS: readonly MockUserScenario[] = [
  {
    id: 'sufficient_credits',
    label: 'Signed in · 42 Credits',
    user: {
      isAuthenticated: true,
      availableCredits: 42,
      displayName: 'Maya Lin',
      returnToPath: '/preview/single-image-generator',
    },
  },
  {
    id: 'insufficient_credits',
    label: 'Signed in · 4 Credits',
    user: {
      isAuthenticated: true,
      availableCredits: 4,
      displayName: 'Maya Lin',
      returnToPath: '/preview/single-image-generator',
    },
  },
  {
    id: 'signed_out',
    label: 'Signed out',
    user: {
      isAuthenticated: false,
      availableCredits: null,
      returnToPath: '/preview/single-image-generator',
    },
  },
]

export const MOCK_PROGRESS_BY_STATE: Readonly<Partial<Record<GeneratorLifecycleState, GenerationProgressDetail>>> = {
  payment_pending: {
    headline: 'Confirming single-generation payment',
    description: 'Waiting for verified server webhook confirmation before queuing your render.',
  },
  queued: {
    headline: 'Queued for rendering',
    description: 'Your image is staged with Neon Rain Walk and waiting for an available worker.',
  },
  generating: {
    headline: 'Generating your video',
    description: 'Rendering 6 seconds of 9:16 motion and neon street reflections.',
  },
}

export const MOCK_FAILURE_RETRYABLE: GenerationFailureDetail = {
  title: 'Generation interrupted',
  message: 'The video worker timed out before finishing your render. Your entitlement remains eligible to retry.',
  errorCode: 'PREVIEW_WORKER_TIMEOUT',
  canRetry: true,
}

export const MOCK_FAILURE_NON_RETRYABLE: GenerationFailureDetail = {
  title: 'Unable to process this image',
  message: 'No clear subject could be detected in the uploaded image. Please choose another photo and try again.',
  errorCode: 'PREVIEW_SUBJECT_NOT_FOUND',
  canRetry: false,
}

export const MOCK_COMPLETED_RESULT: GeneratedVideoResult = {
  generationId: 'preview_gen_neon_rain_01',
  videoUrl: '/preview/neon-rain-walk/preview.mp4',
  posterUrl: '/preview/neon-rain-walk/poster.jpg',
  downloadFilename: 'reelbam-neon-rain-walk-preview.mp4',
  durationSeconds: 6,
  aspectRatio: '9:16',
  resolution: '720p HD',
  isPreviewMock: true,
}
