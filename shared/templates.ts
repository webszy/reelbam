/** Public template catalog. Safe for the client, the list, and detail pages. No generation prompts. */
import { DEFAULT_GENERATION_KEY, SINGLE_GENERATION_PRODUCTS, type SingleGenerationKey } from './billing-catalog.ts'
import { STANDARD_TEST_RETAIL } from './video-retail.ts'
import type { TemplateHowItWorksStep } from './single-image-template'
import type { RetailPrice } from '@reelbam/video-contracts'

export type TemplateStatus = 'draft' | 'published' | 'archived' | 'preview'

export interface TemplateGenerationOptions {
  aspectRatio: string
  duration: number
  resolution: string
}

export interface TemplatePricing {
  revision: number
  creditCost: number
  singleGeneration: { enabled: boolean, productKey: SingleGenerationKey }
  retail?: { override: Partial<RetailPrice>, resolved: RetailPrice }
}

export function singleGenerationOffer(pricing: TemplatePricing) {
  const { productKey, enabled } = pricing.singleGeneration
  const product = SINGLE_GENERATION_PRODUCTS[productKey]
  return enabled && product?.enabled ? { productKey, ...product } as const : null
}

export interface PublicTemplate {
  id: string
  slug: string
  title: string
  shortName?: string
  uploadTitle?: string
  howItWorks?: readonly TemplateHowItWorksStep[]
  description: string
  category: string
  tags: readonly string[]
  posterUrl: string
  posterSrcset?: string
  previewVideoUrl: string | null
  /** Measured poster size for the local demo file. Omit when unknown. */
  posterWidth?: number
  posterHeight?: number
  /** ffprobe duration of previewVideoUrl. Omit when it has not been measured. */
  previewDurationSeconds?: number
  /** Calendar date the preview file was added. Omit when unknown. */
  previewUploadDate?: string
  generationOptions: TemplateGenerationOptions
  pricing: TemplatePricing
  seoTitle: string
  seoDescription: string
  ogImage?: string
  featured: boolean
  publishedAt?: string
  status: TemplateStatus
}

/** Wheel-only presentation. Not part of the public template contract. */
export interface TemplateWheelTheme {
  backBg: string
  backInk: string
  sheenHue: string
  sheenBlend: string
}

function demoPoster(asset: string) {
  const posterUrl = `/assets/templates/${asset}/poster.jpg`
  return {
    posterUrl,
    posterWidth: 720,
    posterHeight: 1280,
    posterSrcset: `/exhibition/${asset}-still.webp 320w, /exhibition/${asset}.webp 480w, ${posterUrl} 720w`,
  }
}

const singlePriceCents = SINGLE_GENERATION_PRODUCTS[DEFAULT_GENERATION_KEY].amount
const templateRetail = { override: {}, resolved: { ...STANDARD_TEST_RETAIL, singlePriceCents } }

export const DEMO_TEMPLATES: readonly PublicTemplate[] = [
  {
    id: 'christmas-snow-effect',
    slug: 'christmas-snow-effect',
    title: 'AI Christmas Snow Effect',
    shortName: 'Christmas Snow Effect',
    description: 'Turn your photo into a magical Christmas video with falling snow, warm festive lights, and cinematic motion.',
    category: 'Christmas',
    tags: ['Christmas', 'Snow', 'Winter', 'Holiday'],
    uploadTitle: 'Upload Your Photo',
    howItWorks: [
      { title: 'Upload your photo.', body: 'Choose a clear photo with the subject in focus.' },
      { title: 'Generate your Christmas video.', body: 'Authorized testers can confirm the Credits shown and start the five-second animation.' },
      { title: 'Preview and download your creation.', body: 'Open My Creations to play the video and save the MP4.' },
    ],
    posterUrl: '/assets/templates/christmas-snow-effect/poster.jpg',
    posterWidth: 720, posterHeight: 1280,
    previewVideoUrl: null,
    generationOptions: { duration: 5, aspectRatio: 'Source framing', resolution: 'Native output' },
    pricing: { revision: 1, creditCost: STANDARD_TEST_RETAIL.creditCost,
      retail: templateRetail, singleGeneration: { enabled: true, productKey: DEFAULT_GENERATION_KEY } },
    seoTitle: 'AI Christmas Snow Effect Video Generator | ReelBam',
    seoDescription: "Turn your photos into magical Christmas videos with AI. Add falling snow, warm holiday lights, and cinematic motion with ReelBam's Christmas Snow Effect.",
    featured: true,
    status: 'published',
  },
  {
    id: 'cinematic-portrait',
    slug: 'cinematic-portrait',
    title: 'Cinematic Portrait',
    description: 'Turn a still portrait into a cinematic moving shot with natural motion and subtle camera movement.',
    category: 'Photo Animation',
    tags: ['portrait', 'photo animation'],
    ...demoPoster('soft-portrait'),
    previewVideoUrl: null,
    generationOptions: { duration: 5, aspectRatio: 'Source framing', resolution: 'Native output' },
    pricing: { revision: 1, creditCost: STANDARD_TEST_RETAIL.creditCost,
      retail: templateRetail, singleGeneration: { enabled: true, productKey: DEFAULT_GENERATION_KEY } },
    seoTitle: 'Cinematic Portrait Photo Animation | ReelBam',
    seoDescription: 'Animate one portrait with natural facial movement and a slow camera push-in. Available to authorized ReelBam testers.',
    featured: false,
    status: 'preview',
  },
]

export const TEMPLATE_WHEEL_THEMES: Readonly<Record<string, TemplateWheelTheme>> = {
  'christmas-snow-effect': {
    backBg: 'linear-gradient(165deg,#0b1020,#1a2340)',
    backInk: '#dce7ff',
    sheenHue: 'rgba(180,210,255,0.42)',
    sheenBlend: 'screen',
  },
}

export function isPublishedTemplate(template: PublicTemplate): boolean {
  return template.status === 'published'
}

export function listPublishedTemplates(): PublicTemplate[] {
  return DEMO_TEMPLATES.filter(isPublishedTemplate)
}

export function listFeaturedTemplates() {
  return listShowcaseTemplates().filter(template => template.featured)
}

export function listShowcaseTemplates(): PublicTemplate[] {
  return DEMO_TEMPLATES.filter(template => isPublishedTemplate(template) || (template.status === 'preview' && !!template.previewVideoUrl))
}

export function getTemplateBySlug(slug: string): PublicTemplate | undefined {
  return DEMO_TEMPLATES.find(template => template.slug === slug)
}

export function getPublishedTemplateBySlug(slug: string): PublicTemplate | undefined {
  const template = getTemplateBySlug(slug)
  return template && isPublishedTemplate(template) ? template : undefined
}

export function getTemplateById(id: string): PublicTemplate | undefined {
  return DEMO_TEMPLATES.find(template => template.id === id)
}

export function toWheelCard(template: PublicTemplate) {
  const theme = TEMPLATE_WHEEL_THEMES[template.id]
  return {
    name: template.title,
    img: template.posterUrl,
    caption: template.description,
    backBg: theme?.backBg ?? 'linear-gradient(165deg,#111,#222)',
    backInk: theme?.backInk ?? '#f5f5f5',
    sheenHue: theme?.sheenHue ?? 'rgba(255,255,255,0.4)',
    sheenBlend: theme?.sheenBlend ?? 'screen',
  }
}
