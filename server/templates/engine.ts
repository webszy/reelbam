/** Server adapter. Public catalog data and private prompts are combined only here. */
import {
  getTemplateGenerationAvailability,
  resolveTemplateGeneration,
  TemplateEngineError,
  TemplateRegistry,
} from '../../packages/template-core/src/index.ts'
import type {
  TemplateDefinition, TemplateGenerationResolution, TemplateIdentity, TemplateResolverContext,
} from '../../packages/template-core/src/index.ts'
import { createHash } from 'node:crypto'
import { DEMO_TEMPLATES, singleGenerationOffer } from '../../shared/templates.ts'
import { SINGLE_GENERATION_PRODUCTS } from '../../shared/billing-catalog.ts'
import type { RetailPrice } from '../../packages/video-contracts/src/internal.ts'
import type { CreditQuoteSnapshot } from '../../packages/data/src/credits/contract.ts'
import type { SingleGenerationScope } from '../../packages/data/src/schema/billing-values.ts'
import { frozenCopy } from '../../packages/video-core/src/value.ts'
import { estimateSnapshotCost, resolveRetail } from '../../packages/video-core/src/pricing.ts'
import type { PublicTemplate } from '../../shared/templates.ts'
import { listPrivateTemplateConfigs } from './private.ts'
import type { PrivateTemplateConfig } from './private.ts'

export interface ServerTemplateCatalog {
  readonly publicTemplates?: readonly PublicTemplate[]
  readonly privateConfigs?: readonly PrivateTemplateConfig[]
}

export function createServerTemplateRegistry(catalog: ServerTemplateCatalog = {}): TemplateRegistry {
  const publicTemplates = catalog.publicTemplates ?? DEMO_TEMPLATES
  const privateConfigs = catalog.privateConfigs ?? listPrivateTemplateConfigs()
  const ids = new Set<string>()
  const slugs = new Set<string>()
  const fail = (message: string): never => { throw new TemplateEngineError('invalid_template', message) }
  for (const template of publicTemplates) {
    if (!template.id || !template.slug || ids.has(template.id) || slugs.has(template.slug)) fail('Duplicate or missing public template identity')
    const pricing = template.pricing
    if (!pricing || !Number.isSafeInteger(pricing.creditCost) || pricing.creditCost < 1
      || !Number.isSafeInteger(pricing.revision) || pricing.revision < 1
      || typeof pricing.singleGeneration?.enabled !== 'boolean'
      || !Object.hasOwn(SINGLE_GENERATION_PRODUCTS, pricing.singleGeneration.productKey)) fail('Invalid template pricing')
    ids.add(template.id)
    slugs.add(template.slug)
  }
  const configs = new Map<string, PrivateTemplateConfig>()
  const privateIds = new Set<string>()
  for (const config of privateConfigs) {
    if (configs.has(config.slug) || privateIds.has(config.templateId)) fail('Duplicate private template identity')
    if (typeof config.providerModelId !== 'string' || !config.providerModelId.trim()
      || 'steps' in config || 'workflow' in config || 'providerModelIds' in config) fail('Template must bind one provider model')
    const template = publicTemplates.find(item => item.slug === config.slug || item.id === config.templateId)
    if (!template || template.id !== config.templateId || template.slug !== config.slug) fail('Public/private template identity mismatch')
    privateIds.add(config.templateId)
    configs.set(config.slug, config)
  }
  const definitions: TemplateDefinition[] = []
  for (const template of publicTemplates) {
    const config = configs.get(template.slug)
    if (!config) {
      if (template.status === 'published' || template.status === 'preview') fail('Template has no private configuration')
      continue
    }
    definitions.push({
      templateId: template.id,
      slug: template.slug,
      version: config.templateVersion,
      status: template.status,
      generationMode: config.generationMode,
      modelId: config.modelId,
      providerModelId: config.providerModelId,
      ...(config.offlineModelIds ? { offlineModelIds: config.offlineModelIds } : {}),
      promptTemplate: config.prompt,
      defaultParameters: config.generationMode === 'text-to-video'
        ? { ...config.defaultParameters, durationSeconds: template.generationOptions.duration, aspectRatio: template.generationOptions.aspectRatio }
        : config.defaultParameters,
      ...(config.privateParams ? { privateParams: config.privateParams } : {}),
      ...(config.imageLimits ? { imageLimits: config.imageLimits } : {}),
      inputFields: config.inputFields,
    })
  }
  return new TemplateRegistry(definitions)
}

function publishedTemplate(identity: TemplateIdentity, catalog: ServerTemplateCatalog, allowPreview = false): PublicTemplate {
  if ((typeof identity.templateId === 'string') === (typeof identity.slug === 'string')) {
    throw new TemplateEngineError('template_not_found', 'Supply exactly one template identity')
  }
  const template = (catalog.publicTemplates ?? DEMO_TEMPLATES).find(item => identity.templateId === undefined
    ? item.slug === identity.slug
    : item.id === identity.templateId)
  if (!template) throw new TemplateEngineError('template_not_found', 'Template does not exist')
  if (template.status !== 'published' && !(allowPreview && template.status === 'preview')) throw new TemplateEngineError('template_not_published', 'Template is not published')
  return template
}

/** If-Match lets a browser confirm a server quote across a catalog update. */
export function generationQuoteTag(template: PublicTemplate, credits: number) {
  const snapshot = JSON.stringify([template.id, template.pricing.revision, credits])
  return `"${createHash('sha256').update(snapshot).digest('hex')}"`
}

export function templateRetail(template: PublicTemplate, defaults: RetailPrice) {
  return resolveRetail(defaults, template.pricing.retail?.override ?? {
    creditCost: template.pricing.creditCost, singlePriceCents: singleGenerationOffer(template.pricing)?.amount ?? defaults.singlePriceCents,
  })
}

/** No DB, billing, submission, runtime-config lookup, or HTTP response. */
export function resolvePublicTemplateGeneration(
  command: TemplateIdentity & TemplateResolverContext & { readonly userInputs: unknown },
  catalog: ServerTemplateCatalog = {},
) {
  const template = publishedTemplate(command, catalog, command.allowPreview)
  const resolution: TemplateGenerationResolution = resolveTemplateGeneration({ ...command, templateRegistry: createServerTemplateRegistry(catalog) })
  const execution = resolution.routeSnapshot.execution
  const retail = execution && templateRetail(template, execution.defaultRetail)
  const creditQuote: CreditQuoteSnapshot = {
    schemaVersion: 1, unit: 'credit', creditAmount: retail?.creditCost ?? template.pricing.creditCost,
    pricingRuleId: template.id, pricingRuleRevision: template.pricing.revision,
  }
  const offer = singleGenerationOffer(template.pricing)
  const scope: SingleGenerationScope = { ...resolution.templateSnapshot, successfulGenerations: 1 }
  return frozenCopy({
    ...resolution,
    creditQuote,
    retail,
    estimatedCostMicros: execution ? estimateSnapshotCost(resolution.routeSnapshot) : null,
    singleGenerationQuote: offer ? { productKey: offer.productKey, amount: retail?.singlePriceCents ?? offer.amount, currency: retail?.currency ?? offer.currency, generation: scope } : null,
  })
}

export function getServerTemplateGenerationAvailability(
  command: TemplateIdentity & TemplateResolverContext,
  catalog: ServerTemplateCatalog = {},
): { readonly generatable: true } | { readonly generatable: false, readonly reason: string } {
  try {
    publishedTemplate(command, catalog, command.allowPreview)
    return getTemplateGenerationAvailability({ ...command, templateRegistry: createServerTemplateRegistry(catalog) })
  }
  catch (error) {
    if (!(error instanceof TemplateEngineError)) throw error
    return { generatable: false, reason: error.code }
  }
}
