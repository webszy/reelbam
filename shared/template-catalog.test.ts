import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { exhibitionFilms, getDemoFilm } from '../app/utils/exhibition-films.ts'
import { validateTemplateFields } from './template-form.ts'
import { isQualifiedVideoSample, templateStructuredData } from './template-seo.ts'
import { DEMO_TEMPLATES, getPublishedTemplateBySlug, getTemplateBySlug, listFeaturedTemplates, listPublishedTemplates, singleGenerationOffer, type TemplateInputField } from './templates.ts'
import { imageGeneratorInput, resolveTemplateView } from './template-view.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('Night Walk is the only registered template and is both published and featured', () => {
  assert.deepEqual(DEMO_TEMPLATES.map(template => template.slug), ['night-walk'])
  assert.deepEqual(listPublishedTemplates(), DEMO_TEMPLATES)
  assert.deepEqual(listFeaturedTemplates(), listPublishedTemplates())
  assert.equal(resolveTemplateView('missing-template'), undefined)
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
  for (const id of ['night-walk', 'missing', '', null, [first.id]]) {
    assert.equal(getDemoFilm(id), undefined)
  }
})

test('Night Walk opens its own image generator with the catalog media, specifications and both quotes', () => {
  const night = resolveTemplateView('night-walk')
  assert.ok(night)
  const { template, generator } = night
  const offer = singleGenerationOffer(template.pricing)
  assert.ok(offer)
  assert.equal(`${generator.name} ${generator.nameAccent}`, template.title)
  assert.equal(generator.slug, template.slug)
  assert.equal(generator.previewVideoUrl, template.previewVideoUrl)
  assert.equal(generator.previewPosterUrl, template.posterUrl)
  assert.equal(generator.creditsCost, template.pricing.creditCost)
  assert.deepEqual(generator.singleGenerationPrice, { productKey: offer.productKey, amountMinor: offer.amount, currency: offer.currency })
  assert.deepEqual([generator.aspectRatio, generator.durationSeconds, generator.resolution], ['9:16', 6, '720p'])
  assert.ok(generator.supportedMimeTypes.includes('image/jpeg'))
  assert.doesNotMatch(JSON.stringify(night), /internal-template-prompt/)
  assert.deepEqual(night.page.relatedTemplates, [])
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

test('template fields validate text, length, and select options', () => {
  const fields: TemplateInputField[] = [
    ...getPublishedTemplateBySlug('night-walk')!.inputFields,
    { key: 'mood', label: 'Mood', type: 'select', required: false, options: [{ value: 'quiet', label: 'Quiet' }] },
  ]
  assert.deepEqual(Object.keys(validateTemplateFields(fields, { character: '', action: '', mood: 'quiet', details: '' })), ['character', 'action'])
  const long = { character: 'courier', action: 'walks', mood: 'quiet', details: 'x'.repeat(281) }
  assert.match(validateTemplateFields(fields, long).details ?? '', /280/)
  assert.ok(validateTemplateFields(fields, { character: 'courier', action: 'walks', mood: 'nope', details: '' }).mood)
  assert.deepEqual(validateTemplateFields(fields, { character: ' courier ', action: 'walks', mood: '', details: '' }), {})
})

test('VideoObject is emitted only for measured preview files', () => {
  const night = resolveTemplateView('night-walk')
  assert.ok(night)
  const data = templateStructuredData(night, 'https://reelbam.app', 'reelbam')
  const graph = data['@graph'] as Array<Record<string, unknown>>
  const videos = graph.filter(item => item['@type'] === 'VideoObject')
  assert.equal(videos.length, 1)
  assert.equal(videos[0]?.contentUrl, 'https://reelbam.app/assets/templates/night-walk/preview.mp4')
  assert.equal(videos[0]?.duration, 'PT6.042S')
  assert.equal(isQualifiedVideoSample({ ...night.sample, durationSeconds: undefined }), false)
  const webpage = graph.find(item => item['@type'] === 'WebPage')
  assert.equal(webpage?.url, 'https://reelbam.app/templates/night-walk')
  const faq = graph.find(item => item['@type'] === 'FAQPage')
  assert.deepEqual(faq?.mainEntity, night.page.faqs?.map(({ question, answer }) => ({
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
