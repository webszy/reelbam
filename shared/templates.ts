/** Public template catalog. Safe for the client, the list, and detail pages. No generation prompts. */
import { SINGLE_GENERATION_PRODUCTS, type SingleGenerationKey } from './billing-catalog.ts'

export type TemplateStatus = 'draft' | 'published' | 'archived'
export type TemplateFieldType = 'text' | 'textarea' | 'select'

export interface TemplateFieldOption {
  value: string
  label: string
}

export interface TemplateInputField {
  key: string
  label: string
  type: TemplateFieldType
  placeholder?: string
  required: boolean
  defaultValue?: string
  maxLength?: number
  options?: readonly TemplateFieldOption[]
}

export interface TemplateGenerationOptions {
  aspectRatio: string
  duration: number
  resolution: string
}

export interface TemplatePricing {
  revision: number
  creditCost: number
  singleGeneration: { enabled: boolean, productKey: SingleGenerationKey }
}

export function singleGenerationOffer(pricing: TemplatePricing) {
  const { productKey, enabled } = pricing.singleGeneration
  const product = SINGLE_GENERATION_PRODUCTS[productKey]
  return enabled && product?.enabled ? { productKey, ...product } : null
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
  previewVideoUrl: string
  /** Measured poster size for the local demo file. Omit when unknown. */
  posterWidth?: number
  posterHeight?: number
  /** ffprobe duration of previewVideoUrl. Omit when it has not been measured. */
  previewDurationSeconds?: number
  /** Calendar date the preview file was added. Omit when unknown. */
  previewUploadDate?: string
  inputFields: readonly TemplateInputField[]
  generationOptions: TemplateGenerationOptions
  pricing: TemplatePricing
  seoTitle: string
  seoDescription: string
  ogImage?: string
  featured: boolean
  publishedAt: string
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
const VERTICAL_6S: TemplateGenerationOptions = { aspectRatio: '9:16', duration: 6, resolution: '720p' }

function demoPoster(asset: string) {
  const posterUrl = `/assets/templates/${asset}/poster.jpg`
  return {
    posterUrl,
    posterWidth: 720,
    posterHeight: 1280,
    posterSrcset: `/exhibition/${asset}-still.webp 320w, /exhibition/${asset}.webp 480w, ${posterUrl} 720w`,
  }
}

function textFields(character: string, action: string, details: string): TemplateInputField[] {
  return [
    { key: 'character', label: 'Character', type: 'text', placeholder: character, required: true, maxLength: 80 },
    { key: 'action', label: 'Action', type: 'text', placeholder: action, required: true, maxLength: 140 },
    { key: 'details', label: 'Additional details', type: 'textarea', placeholder: details, required: false, maxLength: 280 },
  ]
}

export const DEMO_TEMPLATES: readonly PublicTemplate[] = [
  {
    id: 'tmpl_01_night_walk',
    slug: 'night-walk',
    pricing: { revision: 1, creditCost: 13, singleGeneration: { enabled: true, productKey: 'generation_199' } },
    title: 'Night Walk',
    description: 'A quiet neon street, wet pavement, and a slow walk into the lights.',
    category: 'Cinematic',
    tags: ['night', 'street', 'cinematic'],
    ...demoPoster('night-walk'),
    previewVideoUrl: '/assets/templates/night-walk/preview.mp4',
    previewDurationSeconds: DEMO_PREVIEW_DURATION_SECONDS,
    previewUploadDate: DEMO_PREVIEW_UPLOAD_DATE,
    inputFields: textFields('A person in a dark coat', 'Walks slowly toward the neon', 'Rain on the pavement, no extra crowd'),
    generationOptions: VERTICAL_6S,
    seoTitle: 'Night Walk AI Video Template',
    seoDescription: 'Explore the Night Walk video template. Watch a six-second neon street scene and try a photo in the single-image generator.',
    featured: true,
    publishedAt: '2026-10-12T00:00:00.000Z',
    status: 'published',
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

export function listFeaturedTemplates(): PublicTemplate[] {
  return listPublishedTemplates().filter(template => template.featured)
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
