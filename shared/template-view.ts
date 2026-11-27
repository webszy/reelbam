import type {
  SingleImageInputConfig,
  SingleImageTemplateConfig,
  SingleImageTemplatePageData,
} from '../app/components/generator/single-image/types'
import { formatProductPrice } from './billing-catalog'
import { getPublishedTemplateBySlug, listPublishedTemplates, singleGenerationOffer, type PublicTemplate } from './templates'

export interface TemplateSample {
  videoUrl: string
  posterUrl: string
  label: string
  description: string
  credit: string
  durationSeconds?: number
  uploadDate?: string
}

export interface TemplateView {
  template: PublicTemplate
  generator: SingleImageTemplateConfig
  page: SingleImageTemplatePageData
  sample: TemplateSample
}

export function imageGeneratorInput(template: Pick<PublicTemplate, 'id' | 'slug' | 'title' | 'category' | 'description'>): SingleImageInputConfig {
  const split = template.title.lastIndexOf(' ')
  return {
    id: template.id,
    slug: template.slug,
    name: split > 0 ? template.title.slice(0, split) : template.title,
    nameAccent: split > 0 ? template.title.slice(split + 1) : undefined,
    category: template.category,
    description: template.description,
    uploadRequirements: ['One clear subject', 'Even lighting'],
    supportedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    maxFileSizeMb: 10,
    uploadPrivacyNotice: 'Your photo stays in this browser.',
  }
}

export function resolveTemplateView(slug: string): TemplateView | undefined {
  const template = getPublishedTemplateBySlug(slug)
  if (!template) return undefined

  const { aspectRatio, duration, resolution } = template.generationOptions
  const { creditCost } = template.pricing
  const offer = singleGenerationOffer(template.pricing)
  const generator: SingleImageTemplateConfig = {
    ...imageGeneratorInput(template),
    previewPosterUrl: template.posterUrl,
    previewPosterSrcset: template.posterSrcset,
    previewVideoUrl: template.previewVideoUrl,
    durationSeconds: duration,
    aspectRatio,
    resolution,
    creditsCost: creditCost,
    singleGenerationPrice: offer
      ? { productKey: offer.productKey, amountMinor: offer.amount, currency: offer.currency }
      : null,
  }

  return {
    template,
    generator,
    sample: {
      videoUrl: template.previewVideoUrl,
      posterUrl: template.posterUrl,
      label: `${template.title} preview`,
      description: template.description,
      credit: 'ReelBam',
      durationSeconds: template.previewDurationSeconds,
      uploadDate: template.previewUploadDate,
    },
    page: {
      seo: {
        title: template.seoTitle,
        description: template.seoDescription,
        canonicalPath: `/templates/${template.slug}`,
        ogImage: template.ogImage || template.posterUrl,
      },
      howItWorks: [
        { title: 'Watch the scene', body: `Play the ${duration}-second example to see the movement and ${aspectRatio} framing.` },
        { title: 'Choose a photo', body: `Drop a JPG, PNG, or WebP image up to ${generator.maxFileSizeMb} MB into the uploader.` },
        { title: 'Check your image', body: 'Review the photo and its dimensions. You can replace it to try a different take.' },
      ],
      relatedTemplates: listPublishedTemplates().filter(item => item.id !== template.id).slice(0, 3).map(item => ({
        id: item.id, slug: item.slug, name: item.title, category: item.category,
        posterUrl: item.posterUrl, href: `/templates/${item.slug}`,
      })),
      faqs: [
        { question: 'What kind of photo works best?', answer: 'Choose a clear, evenly lit photo with one subject in focus.' },
        { question: 'Where does my photo go?', answer: 'You can preview, replace, and remove your photo in this browser. Leaving the page clears it.' },
        { question: 'How much will a video cost?', answer: `The price for ${template.title} is ${creditCost} Credits${offer ? ` or ${formatProductPrice(offer)}` : ''} per video. Generation is coming soon.` },
      ],
    },
  }
}
