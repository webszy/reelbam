/** Public template catalog. Safe for the client, the list, and detail pages. No generation prompts. */
import { SINGLE_GENERATION_PRODUCTS, type SingleGenerationKey } from './billing-catalog.ts'
import { STANDARD_TEST_RETAIL } from './video-retail.ts'
import type { RetailPrice } from '../packages/video-contracts/src/internal.ts'
import { resolveRetail } from '../packages/video-core/src/pricing.ts'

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
  return enabled && product?.enabled ? { productKey, ...product, ...(pricing.retail
    ? { amount: pricing.retail.resolved.singlePriceCents, currency: pricing.retail.resolved.currency } : {}) } : null
}

export interface PublicTemplate {
  id: string
  slug: string
  title: string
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

/** ffprobe format.duration on 2026-10-31 for every file in public/assets/templates. */
const DEMO_PREVIEW_DURATION_SECONDS = 6.041667
const DEMO_PREVIEW_UPLOAD_DATE = '2026-10-31'
const nightWalkOverride = { creditCost: 13, singlePriceCents: 199 }
const nightWalkRetail = resolveRetail(STANDARD_TEST_RETAIL, nightWalkOverride)

function demoPoster(asset: string) {
  const posterUrl = `/assets/templates/${asset}/poster.jpg`
  return {
    posterUrl,
    posterWidth: 720,
    posterHeight: 1280,
    posterSrcset: `/exhibition/${asset}-still.webp 320w, /exhibition/${asset}.webp 480w, ${posterUrl} 720w`,
  }
}

export const DEMO_TEMPLATES: readonly PublicTemplate[] = [
  {
    id: 'tmpl_01_night_walk',
    slug: 'night-walk',
    pricing: { revision: 2, creditCost: nightWalkRetail.creditCost, retail: { override: nightWalkOverride, resolved: nightWalkRetail },
      singleGeneration: { enabled: true, productKey: 'generation_199' } },
    title: 'Night Walk',
    description: 'A quiet neon street, wet pavement, and a slow walk into the lights.',
    category: 'Cinematic',
    tags: ['night', 'street', 'cinematic'],
    ...demoPoster('night-walk'),
    previewVideoUrl: '/assets/templates/night-walk/preview.mp4',
    previewDurationSeconds: DEMO_PREVIEW_DURATION_SECONDS,
    previewUploadDate: DEMO_PREVIEW_UPLOAD_DATE,
    generationOptions: { duration: 5, aspectRatio: 'Source framing', resolution: 'Native output' },
    seoTitle: 'Night Walk AI Video Template',
    seoDescription: 'Explore the Night Walk video template. Watch a six-second neon street scene and try a photo in the single-image generator.',
    featured: true,
    publishedAt: '2026-10-12T00:00:00.000Z',
    status: 'preview',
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
      retail: { override: {}, resolved: STANDARD_TEST_RETAIL }, singleGeneration: { enabled: true, productKey: 'generation_199' } },
    seoTitle: 'Cinematic Portrait Photo Animation | ReelBam',
    seoDescription: 'Animate one portrait with natural facial movement and a slow camera push-in. Available to authorized ReelBam testers.',
    featured: false,
    status: 'preview',
  },
]

export const TEMPLATE_WHEEL_THEMES: Readonly<Record<string, TemplateWheelTheme>> = {
  tmpl_01_night_walk: {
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

export type ShowcaseTemplate = PublicTemplate & { previewVideoUrl: string }

export function listShowcaseTemplates(): ShowcaseTemplate[] {
  return DEMO_TEMPLATES.filter((template): template is ShowcaseTemplate =>
    Boolean(template.previewVideoUrl) && (template.status === 'preview' || isPublishedTemplate(template)))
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
