import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { exhibitionFilms } from '../app/utils/exhibition-films.ts'
import { validateTemplateFields } from './template-form.ts'
import { isQualifiedVideoSample, templateStructuredData } from './template-seo.ts'
import { DEMO_TEMPLATES, getPublishedTemplateBySlug, getTemplateBySlug, listFeaturedTemplates, listPublishedTemplates } from './templates.ts'
import { resolveTemplateView } from './template-view.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('only Night Walk is published and featured, and placeholders have no detail page', () => {
  assert.deepEqual(listPublishedTemplates().map(template => template.slug), ['night-walk'])
  assert.deepEqual(listFeaturedTemplates(), listPublishedTemplates())
  for (const template of DEMO_TEMPLATES.filter(item => item.slug !== 'night-walk')) {
    assert.equal(template.status, 'draft')
    assert.equal(template.featured, false)
    assert.equal(getPublishedTemplateBySlug(template.slug), undefined)
    assert.equal(resolveTemplateView(template.slug), undefined)
  }
  assert.equal(resolveTemplateView('missing-template'), undefined)
})

test('homepage exhibition slots only link to live featured templates', () => {
  assert.equal(new Set(exhibitionFilms.map(film => film.id)).size, exhibitionFilms.length)
  const linked = exhibitionFilms.filter(film => film.type === 'published')
  assert.deepEqual(linked.map(film => film.templateHref), listFeaturedTemplates().map(template => `/templates/${template.slug}`))
  for (const film of exhibitionFilms.filter(item => item.type === 'placeholder')) {
    assert.equal('templateHref' in film, false)
    assert.equal('preview' in film, false)
  }
})

test('Night Walk keeps its own form and has no placeholder recommendations or private prompt', () => {
  const night = resolveTemplateView('night-walk')
  assert.ok(night)
  assert.equal(night.page.h1, 'Night Walk AI Video')
  assert.deepEqual(night.template.inputFields.map(field => field.key), ['character', 'action', 'details'])
  assert.deepEqual(night.template.generationOptions, { aspectRatio: '9:16', duration: 6 })
  assert.doesNotMatch(JSON.stringify(night), /internal-template-prompt/)
  assert.deepEqual(night.related, [])
})

test('template fields validate text, length, and select options', () => {
  const fields = getTemplateBySlug('neon-night')!.inputFields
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
  assert.equal(isQualifiedVideoSample({ ...night.page.samples[0]!, durationSeconds: undefined }), false)
  const webpage = graph.find(item => item['@type'] === 'WebPage')
  assert.equal(webpage?.url, 'https://reelbam.app/templates/night-walk')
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
