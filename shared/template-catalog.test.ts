import { BILLING_PRODUCTS, DEFAULT_GENERATION_KEY, christmasSaleEnabled, productPrice } from './billing-catalog.ts'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { exhibitionFilms, getDemoFilm } from '../app/utils/exhibition-films.ts'
import { isQualifiedVideoSample, templateStructuredData } from './template-seo.ts'
import { DEMO_TEMPLATES, getTemplateBySlug, listFeaturedTemplates, listPublishedTemplates, listShowcaseTemplates, singleGenerationOffer } from './templates.ts'
import { imageGeneratorInput, resolveTemplateView } from './template-view.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('AI Christmas Snow Effect is a featured showcase with a gated generator', () => {
  assert.deepEqual(DEMO_TEMPLATES.map(template => template.slug), ['christmas-snow-effect', 'cinematic-portrait'])
  assert.deepEqual(listPublishedTemplates().map(template => template.slug), ['christmas-snow-effect'])
  assert.equal(resolveTemplateView('night-walk'), undefined)
  assert.deepEqual(listFeaturedTemplates().map(template => template.slug), ['christmas-snow-effect'])
  assert.equal(resolveTemplateView('missing-template'), undefined)
})

test('Cinematic Portrait is an unlisted single-image preview with a reference still and no generated sample', () => {
  const portrait = resolveTemplateView('cinematic-portrait')
  assert.ok(portrait)
  assert.equal(portrait.template.status, 'preview')
  assert.equal(portrait.template.category, 'Photo Animation')
  assert.equal(portrait.generator.generationMode, 'image-to-video')
  assert.equal(portrait.generator.durationSeconds, 5)
  assert.equal(portrait.generator.creditsCost, 13)
  assert.equal(portrait.generator.singleGenerationPrice?.amountMinor, BILLING_PRODUCTS[DEFAULT_GENERATION_KEY].amount)
  assert.equal(portrait.generator.previewVideoUrl, null)
  assert.equal(portrait.generator.sampleInputImage, undefined)
  assert.ok(statSync(path.join(root, 'public', portrait.generator.previewPosterUrl)).isFile())
  assert.equal(listShowcaseTemplates().some(template => template.slug === portrait.template.slug), false)
  assert.doesNotMatch(JSON.stringify(templateStructuredData(portrait, 'https://reelbam.app', 'ReelBam')), /VideoObject|\/api\/video/)
  assert.doesNotMatch(JSON.stringify(portrait), /Animate the person|identity drift|negative_prompt|cfg_scale|fal-ai\/kling/)
})

test('each home card links directly to its own published or demo generator', () => {
  assert.equal(new Set(exhibitionFilms.map(film => film.id)).size, exhibitionFilms.length)
  const published = exhibitionFilms.filter(film => film.type === 'published')
  assert.deepEqual(published.map(film => film.href), listFeaturedTemplates().map(template => `/templates/${template.slug}`))
  const placeholders = exhibitionFilms.filter(film => film.type === 'placeholder')
  assert.equal(placeholders.length, 15)
  for (const film of placeholders) {
    const url = new URL(film.href, 'https://reelbam.app')
    assert.equal(url.pathname, '/demo_templates')
    assert.equal(getDemoFilm(url.searchParams.get('template')), film)
    assert.equal('preview' in film, false)
    assert.equal(getTemplateBySlug(film.id), undefined)
    assert.equal(resolveTemplateView(film.id), undefined)
  }
  assert.equal(resolveTemplateView('demo_templates'), undefined)
})

test('the original demo URL opens the first concept and invalid selections have no generator', () => {
  const first = exhibitionFilms.find(film => film.type === 'placeholder')
  assert.ok(first)
  assert.equal(getDemoFilm(undefined), first)
  for (const id of ['christmas-snow-effect', 'missing', '', null, [first.id]]) {
    assert.equal(getDemoFilm(id), undefined)
  }
})

test('AI Christmas Snow Effect opens its own image generator with the catalog media, specifications and both quotes', () => {
  const snow = resolveTemplateView('christmas-snow-effect')
  assert.ok(snow)
  const { template, generator } = snow
  const offer = singleGenerationOffer(template.pricing)
  assert.ok(offer)
  assert.equal(`${generator.name} ${generator.nameAccent}`, template.title)
  assert.equal(generator.slug, template.slug)
  assert.equal(generator.previewVideoUrl, template.previewVideoUrl)
  assert.equal(generator.previewPosterUrl, template.posterUrl)
  assert.equal(generator.creditsCost, template.pricing.creditCost)
  assert.deepEqual(generator.singleGenerationPrice, { productKey: offer.productKey, amountMinor: offer.amount, regularAmountMinor: offer.regularAmount, discountPercent: offer.onSale ? offer.discountPercent : 0, currency: offer.currency })
  assert.deepEqual([generator.aspectRatio, generator.durationSeconds, generator.resolution], ['Source framing', 5, 'Native output'])
  assert.ok(generator.supportedMimeTypes.includes('image/jpeg'))
  assert.equal(Object.hasOwn(template, 'inputFields'), false)
  assert.doesNotMatch(JSON.stringify(snow), /internal-template-prompt/)
  assert.deepEqual(snow.page.relatedTemplates, [])
  assert.equal(generator.previewVideoUrl, null)
  assert.ok(statSync(path.join(root, 'public', template.posterUrl)).isFile())
  assert.deepEqual(template.tags, ['Christmas', 'Snow', 'Winter', 'Holiday'])
})

test('concept image inputs preserve the selected artwork identity without a video or quote', () => {
  for (const film of exhibitionFilms.filter(film => film.type === 'placeholder')) {
    const input = imageGeneratorInput({ ...film, slug: film.id, description: film.status })
    assert.equal([input.name, input.nameAccent].filter(Boolean).join(' '), film.title)
    assert.equal(input.category, film.category)
    assert.equal(input.slug, film.id)
    assert.equal('previewVideoUrl' in input, false)
    assert.equal('creditsCost' in input, false)
    assert.equal('singleGenerationPrice' in input, false)
  }
})

test('VideoObject is emitted only for measured preview files', () => {
  const snow = resolveTemplateView('christmas-snow-effect')
  assert.ok(snow)
  const data = templateStructuredData(snow, 'https://reelbam.app', 'reelbam')
  const graph = data['@graph'] as Array<Record<string, unknown>>
  const videos = graph.filter(item => item['@type'] === 'VideoObject')
  assert.equal(videos.length, 0)
  const sample = { ...snow.sample, videoUrl: '/approved.mp4', durationSeconds: 5.2, uploadDate: '2026-12-03' }
  const withVideo = templateStructuredData({ ...snow, sample }, 'https://reelbam.app', 'ReelBam')['@graph'] as Array<Record<string, unknown>>
  const video = withVideo.find(item => item['@type'] === 'VideoObject')
  assert.equal(video?.contentUrl, 'https://reelbam.app/approved.mp4')
  assert.equal(video?.duration, 'PT5.2S')
  assert.equal(isQualifiedVideoSample({ ...sample, durationSeconds: undefined }), false)
  const webpage = graph.find(item => item['@type'] === 'WebPage')
  assert.equal(webpage?.url, 'https://reelbam.app/templates/christmas-snow-effect')
  const faq = graph.find(item => item['@type'] === 'FAQPage')
  assert.deepEqual(faq?.mainEntity, snow.page.faqs?.map(({ question, answer }) => ({
    '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer },
  })))
})

test('app code does not contain the private prompt marker', () => {
  const appDir = path.join(root, 'app')
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry)
      if (statSync(full).isDirectory()) walk(full)
      else if (/\.(vue|ts|css)$/.test(entry)) files.push(full)
    }
  }
  walk(appDir)
  const sharedDir = path.join(root, 'shared')
  for (const entry of readdirSync(sharedDir)) {
    if (entry.endsWith('.ts') && !entry.endsWith('.test.ts')) files.push(path.join(sharedDir, entry))
  }
  const blob = files.map(file => readFileSync(file, 'utf8')).join('\n')
  assert.equal(blob.includes('internal-template-prompt'), false)
})

test('Christmas prices, rounded discounts and template credit costs come from the catalog', () => {
  for (const [key, regular, sale, discount] of [
    [DEFAULT_GENERATION_KEY, 299, 209, 30], ['credits_starter', 999, 909, 9],
    ['credits_creator', 1899, 1609, 15], ['credits_studio', 4999, 3909, 22],
  ] as const) {
    const product = BILLING_PRODUCTS[key]
    assert.deepEqual([product.regularAmount, product.saleAmount, product.amount, product.currency],
      [regular, sale, christmasSaleEnabled ? sale : regular, 'USD'])
    assert.equal(productPrice(regular, sale, true).discountPercent, discount)
    assert.deepEqual(productPrice(regular, sale, false), { regularAmount: regular, saleAmount: sale, amount: regular, onSale: false, discountPercent: discount })
  }
  const singles = Object.values(BILLING_PRODUCTS).filter(p => p.enabled && p.productType === 'single_generation')
  assert.equal(singles.length, 1)
  for (const template of DEMO_TEMPLATES) {
    const form = resolveTemplateView(template.slug)!.generator
    assert.equal(form.singleGenerationPrice?.productKey, DEFAULT_GENERATION_KEY)
    assert.equal(form.singleGenerationPrice?.amountMinor, singles[0]!.amount)
    assert.equal(form.creditsCost, 13)
  }
})
