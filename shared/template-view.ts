import type {
  SingleImageInputConfig,
  SingleImageTemplateConfig,
  SingleImageTemplatePageData,
} from './single-image-template'
import { formatProductPrice } from './billing-catalog'
import { photoPrivacyNotice, sharedTemplateFaqs } from './template-faq'
import { getTemplateBySlug, listPublishedTemplates, singleGenerationOffer, type PublicTemplate } from './templates'

export interface TemplateSample {
  videoUrl: string | null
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
  const template = getTemplateBySlug(slug)
  if (!template || (template.status !== 'preview' && template.status !== 'published')) return undefined

  const { aspectRatio, duration, resolution } = template.generationOptions
  const { creditCost } = template.pricing
  const offer = singleGenerationOffer(template.pricing)
  const generator: SingleImageTemplateConfig = {
    ...imageGeneratorInput(template),
    uploadTitle: template.uploadTitle,
    generationMode: 'image-to-video',
    uploadPrivacyNotice: photoPrivacyNotice,
    previewPosterUrl: template.posterUrl,
    previewPosterSrcset: template.posterSrcset,
    previewVideoUrl: template.previewVideoUrl,
    durationSeconds: duration,
    aspectRatio,
    resolution,
    creditsCost: creditCost,
    singleGenerationPrice: offer
      ? { productKey: offer.productKey, amountMinor: offer.amount, regularAmountMinor: offer.regularAmount, discountPercent: offer.onSale ? offer.discountPercent : 0, currency: offer.currency }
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
      howItWorks: template.howItWorks ?? [
        ...(template.previewVideoUrl ? [{ title: 'Watch the scene', body: 'Play the sample to see the intended mood and movement.' }] : []),
        { title: 'Choose a photo', body: `Drop a JPG, PNG, or WebP image up to ${generator.maxFileSizeMb} MB into the uploader.` },
        { title: 'Check your image', body: 'Review the photo and its dimensions. You can replace it to try a different take.' },
        ...(!template.previewVideoUrl ? [{ title: 'Run a test', body: 'Authorized testers can start one video and follow its progress in My Creations.' }] : []),
      ],
      relatedTemplates: listPublishedTemplates().filter(item => item.id !== template.id).slice(0, 3).map(item => ({
        id: item.id, slug: item.slug, name: item.title, category: item.category,
        posterUrl: item.posterUrl, href: `/templates/${item.slug}`,
      })),
      faqs: [
        { id: 'faq-photo-tips', question: 'What kind of photo works best?', answer: 'Choose a clear, evenly lit photo with one subject in focus.' },
        { id: 'faq-photo-destination', question: 'Where does my photo go?', answer: 'Upload saves your photo in private storage. Starting a test sends it to fal.ai. Uploads expire after 24 hours. We keep photos longer while a task is running or under review. You can find your video in My Creations.' },
        { id: 'faq-video-cost', question: 'How much will a video cost?', answer: `Authorized tests use ${creditCost} test Credits.${offer ? ` Generate once costs ${formatProductPrice(offer)} before tax${offer.onSale ? ' during the Christmas Sale' : ''}.` : ''}` },
        ...sharedTemplateFaqs,
      ],
    },
  }
}
