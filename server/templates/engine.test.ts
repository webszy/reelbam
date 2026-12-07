import { DEFAULT_GENERATION_KEY, BILLING_PRODUCTS } from '../../shared/billing-catalog.ts'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { falModelRegistry, STANDARD_I2V } from '../../packages/video-core/src/fal-catalog.ts'
import { FalProviderAdapter } from '../../packages/video-core/src/providers/fal.ts'
import { ProviderRegistry } from '../../packages/video-core/src/providers/registry.ts'
import { validateGenerationInput } from '../../packages/video-core/src/validation.ts'
import { estimateSnapshotCost } from '../../packages/video-core/src/pricing.ts'
import { validateTemplateRegistry } from '../../packages/template-core/src/registry.ts'
import { parseCreditQuoteSnapshot } from '../../packages/data/src/credits/contract.ts'
import { DEMO_TEMPLATES, listShowcaseTemplates } from '../../shared/templates.ts'
import type { TemplatePricing } from '../../shared/templates.ts'
import { errorCode } from '../../packages/template-core/test/fixtures.ts'
import { createServerTemplateRegistry, getServerTemplateGenerationAvailability, resolvePublicTemplateGeneration, type ServerTemplateCatalog } from './engine.ts'
import { getPrivateTemplateConfig, listPrivateTemplateConfigs, renderPrivatePrompt } from './private.ts'

function context(environment = 'test') {
  return { environment, allowPreview: true, modelRegistry: falModelRegistry(), providerRegistry: new ProviderRegistry([new FalProviderAdapter()]),
    owner: { userId: 'owner', image: { id: 'img_photo', userId: 'owner', byteSize: 1024, contentType: 'image/jpeg', width: 720, height: 1280 } } }
}

const userInputs = { imageAssetId: 'img_photo' }

test('adapter preserves catalog publication status and original private prompts', () => {
  const registry = createServerTemplateRegistry()
  const definitions = registry.listDefinitions()
  assert.deepEqual(definitions.map(item => item.slug).sort(), ['christmas-snow-effect', 'cinematic-portrait'])
  assert.equal(definitions.length, listPrivateTemplateConfigs().length)
  validateTemplateRegistry(definitions, context())
  for (const definition of definitions) {
    const template = DEMO_TEMPLATES.find(item => item.id === definition.templateId)
    assert.ok(template)
    assert.equal(definition.status, template.status)
    assert.equal(definition.slug, template.slug)
    assert.equal(definition.promptTemplate, getPrivateTemplateConfig(template.slug)?.prompt)
    assert.equal(definition.defaultParameters.resolution, 'model-default')
    assert.equal(definition.providerModelId, STANDARD_I2V)
    assert.equal(definition.version, getPrivateTemplateConfig(template.slug)?.templateVersion)
  }
})

for (const template of DEMO_TEMPLATES) {
  test(`${template.slug} maps one image to a 5 s GenerationInput in development and test`, () => {
    for (const environment of ['development', 'test']) {
      const result = resolvePublicTemplateGeneration({ ...context(environment), templateId: template.id, userInputs })
      assert.deepEqual(validateGenerationInput(result.generationInput), result.generationInput)
      assert.deepEqual(result.generationInput.parameters, { durationSeconds: 5, resolution: 'model-default' })
      assert.equal(result.templateSnapshot.templateId, template.id)
      assert.equal(result.templateSnapshot.templateSlug, template.slug)
      assert.equal(result.routeSnapshot.providerId, 'fal')
      assert.equal(result.generationInput.mode, 'image-to-video')
      assert.deepEqual(getServerTemplateGenerationAvailability({ ...context(environment), slug: template.slug }), { generatable: true })
    }
  })
}

test('draft, archived and unknown public identities are rejected', () => {
  const [template] = listShowcaseTemplates()
  assert.ok(template)
  for (const status of ['draft', 'archived'] as const) {
    const catalog: ServerTemplateCatalog = { publicTemplates: [{ ...template, status }] }
    for (const identity of [{ slug: template.slug }, { templateId: template.id }]) {
      assert.throws(() => resolvePublicTemplateGeneration({ ...context(), ...identity, userInputs }, catalog), errorCode('template_not_published'))
      assert.deepEqual(getServerTemplateGenerationAvailability({ ...context(), ...identity }, catalog), { generatable: false, reason: 'template_not_published' })
    }
  }
  assert.throws(() => resolvePublicTemplateGeneration({ ...context(), slug: 'missing', userInputs }), errorCode('template_not_found'))
})

test('adapter rejects duplicate public IDs and slugs, including unpublished entries', () => {
  const template = DEMO_TEMPLATES[0]!
  for (const duplicate of [{ ...template, slug: 'duplicate' }, { ...template, id: 'duplicate' }]) {
    assert.throws(() => createServerTemplateRegistry({ publicTemplates: [...DEMO_TEMPLATES, duplicate] }), errorCode('invalid_template'))
  }
})

test('adapter rejects missing and duplicate private configurations', () => {
  const configs = listPrivateTemplateConfigs()
  assert.throws(() => createServerTemplateRegistry({ privateConfigs: configs.slice(1) }), errorCode('invalid_template'))
  assert.throws(() => createServerTemplateRegistry({ privateConfigs: [...configs, configs[0]!] }), errorCode('invalid_template'))
  assert.deepEqual(getServerTemplateGenerationAvailability({ ...context(), slug: 'christmas-snow-effect' }, { privateConfigs: [] }), { generatable: false, reason: 'invalid_template' })
})

test('server catalog rejects a missing provider model and extra execution steps before compiling', () => {
  const config = listPrivateTemplateConfigs()[0]!
  for (const invalid of [{ ...config, providerModelId: '' }, { ...config, steps: [STANDARD_I2V] },
    { ...config, workflow: {} }, { ...config, providerModelIds: [STANDARD_I2V] }]) {
    assert.throws(() => createServerTemplateRegistry({ privateConfigs: [invalid] }), errorCode('invalid_template'))
  }
})

test('adapter rejects public/private template ID mismatches', () => {
  const privateConfigs = listPrivateTemplateConfigs().map((config, index) => index === 0 ? { ...config, templateId: 'wrong-id' } : config)
  assert.throws(() => createServerTemplateRegistry({ privateConfigs }), errorCode('invalid_template'))
})

test('adapter rejects public/private slug mismatches', () => {
  const privateConfigs = listPrivateTemplateConfigs().map((config, index) => index === 0 ? { ...config, slug: 'wrong-slug' } : config)
  assert.throws(() => createServerTemplateRegistry({ privateConfigs }), errorCode('invalid_template'))
})

test('adapter rejects an invalid private template version', () => {
  const privateConfigs = listPrivateTemplateConfigs().map(config => ({ ...config, templateVersion: 0 }))
  assert.throws(() => createServerTemplateRegistry({ privateConfigs }), errorCode('invalid_template'))
})

test('preview execution requires an authorized resolver context and a registered provider', () => {
  const command = { ...context('production'), slug: 'cinematic-portrait', userInputs }
  assert.throws(() => resolvePublicTemplateGeneration({ ...command, allowPreview: false }), errorCode('template_not_published'))
  assert.throws(() => resolvePublicTemplateGeneration({ ...command, providerRegistry: new ProviderRegistry([]) }), errorCode('generation_unavailable'))
})

test('private helper shares strict compiler/validator rules and rejects prototype property lookup', () => {
  assert.throws(() => renderPrivatePrompt('christmas-snow-effect', { character: 'Courier' }), errorCode('invalid_inputs'))
  assert.throws(() => renderPrivatePrompt('christmas-snow-effect', { ...userInputs, extra: 'bad' }), errorCode('invalid_inputs'))
  assert.match(renderPrivatePrompt('christmas-snow-effect', userInputs)!, /Transform the uploaded image/)
  assert.equal(renderPrivatePrompt('neon-night', userInputs), undefined)
  assert.equal(getPrivateTemplateConfig('constructor'), undefined)
  assert.equal(getPrivateTemplateConfig('__proto__'), undefined)
  assert.equal(renderPrivatePrompt('constructor', {}), undefined)
})

test('server resolver rejects client attempts to override trusted generation parameters', () => {
  for (const key of ['providerId', 'modelId', 'providerModelId', 'endpointId', 'mode', 'privatePrompt', 'prompt', 'params', 'duration',
    'durationSeconds', 'resolution', 'safetySettings', 'enable_safety_checker', 'creditCost', 'estimatedCost', 'image_url']) {
    assert.throws(() => resolvePublicTemplateGeneration({ ...context(), slug: 'christmas-snow-effect', userInputs: { ...userInputs, [key]: 'override' } }), errorCode('invalid_inputs'))
  }
})

test('Kling generation defaults, private template parameters and the safety constraint resolve before pricing', () => {
  const template = listPrivateTemplateConfigs()[0]!
  const publicTemplates = DEMO_TEMPLATES.filter(item => item.id === template.templateId)
  const command = { ...context(), slug: template.slug, userInputs }
  const base = resolvePublicTemplateGeneration(command, { publicTemplates, privateConfigs: [{ ...template, defaultParameters: {} }] })
  assert.deepEqual(base.generationInput.parameters, { durationSeconds: 5, resolution: 'model-default' })
  const privateParams = { cfg_scale: 0.7 }
  const revised = resolvePublicTemplateGeneration(command, { publicTemplates, privateConfigs: [{ ...template, defaultParameters: { durationSeconds: 10 }, privateParams }] })
  privateParams.cfg_scale = 0.2
  assert.equal(revised.routeSnapshot.modelParams?.cfg_scale, 0.7)
  assert.ok(Object.isFrozen(revised.routeSnapshot.modelParams))
  assert.equal(revised.templateSnapshot.resolvedParameters.durationSeconds, 10)
  assert.equal(estimateSnapshotCost(revised.routeSnapshot), 420000)
  assert.equal(estimateSnapshotCost(base.routeSnapshot), 210000)
  assert.throws(() => resolvePublicTemplateGeneration(command, {
    publicTemplates, privateConfigs: [{ ...template, privateParams: { enable_safety_checker: false } }],
  }), errorCode('generation_unavailable'))
})

test('single-image resolution requires matching verified ownership and enforces template and model size limits', () => {
  const command = { ...context(), slug: 'christmas-snow-effect', userInputs }
  for (const owner of [{ ...command.owner, userId: 'other' }, { ...command.owner, image: null },
    { ...command.owner, image: { ...command.owner.image, id: 'img_other' } }]) {
    assert.throws(() => resolvePublicTemplateGeneration({ ...command, owner }), errorCode('asset_unavailable'))
  }
  const config = listPrivateTemplateConfigs()[0]!
  assert.throws(() => resolvePublicTemplateGeneration(command, { publicTemplates: DEMO_TEMPLATES.filter(item => item.id === config.templateId),
    privateConfigs: [{ ...config, imageLimits: { maxSide: 1024 } }] }),
    errorCode('generation_unavailable'))
  assert.throws(() => resolvePublicTemplateGeneration({ ...command, owner: { ...command.owner, image: { ...command.owner.image, width: 299 } } }),
    errorCode('generation_unavailable'))
})

test('credit costs and single-use offers are independently resolved from each template and frozen at quote time', () => {
  const command = { ...context(), slug: 'christmas-snow-effect', userInputs }
  const template = listShowcaseTemplates().find(item => item.slug === command.slug)!
  function quote(pricing: TemplatePricing) {
    const publicTemplates = DEMO_TEMPLATES.map(item => item === template ? { ...item, pricing } : item)
    return resolvePublicTemplateGeneration(command, { publicTemplates })
  }
  const initial = quote(template.pricing)
  const revised = quote({ revision: 3, creditCost: 17, singleGeneration: { enabled: true, productKey: DEFAULT_GENERATION_KEY } })
  assert.deepEqual(parseCreditQuoteSnapshot(revised.creditQuote), {
    schemaVersion: 1, unit: 'credit', creditAmount: 17, pricingRuleRevision: 3, pricingRuleId: template.id,
  })
  assert.deepEqual(revised.singleGenerationQuote, {
    productKey: DEFAULT_GENERATION_KEY, amount: BILLING_PRODUCTS[DEFAULT_GENERATION_KEY].amount, currency: 'USD',
    generation: { ...revised.templateSnapshot, successfulGenerations: 1 },
  })
  assert.equal(revised.singleGenerationQuote?.generation.normalizedInputs.imageAssetId, 'img_photo')
  assert.equal(revised.singleGenerationQuote?.generation.resolvedParameters.resolution, 'model-default')
  assert.ok(Object.isFrozen(revised.singleGenerationQuote?.generation))
  assert.equal(initial.creditQuote.creditAmount, 13)
  assert.equal(initial.singleGenerationQuote?.amount, BILLING_PRODUCTS[DEFAULT_GENERATION_KEY].amount)
  const creditsOnly = quote({ ...template.pricing, singleGeneration: { ...template.pricing.singleGeneration, enabled: false } })
  assert.deepEqual(creditsOnly.creditQuote, initial.creditQuote)
  assert.equal(creditsOnly.singleGenerationQuote, null)
  assert.throws(() => quote({ ...template.pricing, creditCost: 0.5 }), errorCode('invalid_template'))
})

test('resolving a test quote never sends a provider request and freezes the private execution snapshot', (t) => {
  const network = t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected provider call') })
  const resolved = resolvePublicTemplateGeneration({ ...context(), slug: 'christmas-snow-effect', userInputs })
  assert.equal(resolved.routeSnapshot.input, resolved.generationInput)
  assert.ok(Object.isFrozen(resolved.routeSnapshot.execution?.costRule))
  assert.equal(resolved.routeSnapshot.execution?.costRule.unitPriceMicros, 42_000)
  assert.equal(resolved.templateSnapshot.templateVersion, 1)
  assert.equal(network.mock.callCount(), 0)
  assert.doesNotMatch(JSON.stringify(listShowcaseTemplates()), /Transform the uploaded image|fal-ai\/kling|cfg_scale/)
})

test('Template Core imports only its own modules, contracts and Video Core', () => {
  const directory = new URL('../../packages/template-core/src/', import.meta.url)
  const dependencies = new Set<string>()
  for (const name of ['video-core', 'video-contracts']) {
    const manifest = JSON.parse(readFileSync(new URL(`../../packages/${name}/package.json`, import.meta.url), 'utf8'))
    for (const key of Object.keys(manifest.exports)) dependencies.add(manifest.name + key.slice(1))
  }
  for (const file of readdirSync(directory)) {
    const source = readFileSync(new URL(file, directory), 'utf8')
    for (const [, specifier] of source.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      assert.ok(specifier && (specifier.startsWith('./') || dependencies.has(specifier)), `${file}: ${specifier}`)
    }
    assert.doesNotMatch(source, /\beval\s*\(|new Function\b|\bfetch\s*\(/)
  }
})
