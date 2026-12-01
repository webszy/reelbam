import { ProviderRouter, RoutingError } from '../../video-core/src/router.ts'
import { VideoValidationError } from '../../video-core/src/validation.ts'
import { frozenCopy } from '../../video-core/src/value.ts'
import type { InputImage } from '@reelbam/video-contracts/internal'
import { compileTemplatePrompt } from './compiler.ts'
import { TemplateEngineError } from './errors.ts'
import { assertTemplateModel, parseTemplateEnvironment, templateInput } from './registry.ts'
import type { TemplateRegistry } from './registry.ts'
import type { TemplateDefinition, TemplateGenerationResolution, TemplateIdentity, TemplateResolverContext } from './types.ts'
import { validateTemplateInputs } from './validator.ts'

function definitionFor(registry: TemplateRegistry, identity: TemplateIdentity, allowPreview = false): TemplateDefinition {
  if ((typeof identity.templateId === 'string') === (typeof identity.slug === 'string')) {
    throw new TemplateEngineError('template_not_found', 'Supply exactly one template identity')
  }
  const definition = identity.templateId === undefined
    ? registry.getTemplateDefinitionBySlug(identity.slug)
    : registry.getTemplateDefinitionById(identity.templateId)
  if (!definition) throw new TemplateEngineError('template_not_found', 'Template does not exist')
  if (definition.status !== 'published' && !(allowPreview && definition.status === 'preview')) throw new TemplateEngineError('template_not_published', 'Template is not published')
  return definition
}

function routeFor(definition: TemplateDefinition, context: TemplateResolverContext, prompt: string, image?: InputImage) {
  const environment = parseTemplateEnvironment(context.environment)
  const modelId = assertTemplateModel(definition, context)
  const routes = context.modelRegistry.routesFor(modelId)
  const binding = definition.providerModelId ?? (routes.length === 1 ? routes[0]?.providerModelId : undefined)
  if (!binding) throw new TemplateEngineError('generation_unavailable', 'Template requires one provider model binding')
  try {
    const defaults = context.modelRegistry.providerModel(binding)?.execution?.generationDefaults
    const snapshot = new ProviderRouter(context.modelRegistry, context.providerRegistry).select(
      templateInput(definition, modelId, prompt, image?.id, defaults), binding, {
        identity: { templateId: definition.templateId, templateSlug: definition.slug, templateVersion: definition.version },
        ...(definition.privateParams ? { privateParams: definition.privateParams } : {}),
        ...(definition.imageLimits ? { imageLimits: definition.imageLimits } : {}), ...(image ? { image } : {}),
      })
    // Defense in depth for incorrectly injected development registries. The Mock
    // factory and the application composition root retain their existing guards.
    if (environment === 'production'
      && context.providerRegistry.forSnapshot(snapshot).submissionIdempotency === 'deterministic_mock') {
      throw new TemplateEngineError('generation_unavailable', 'Mock generation is unavailable in production', { reason: 'mock_not_allowed' })
    }
    return snapshot
  }
  catch (error) {
    if (error instanceof RoutingError || error instanceof VideoValidationError) {
      throw new TemplateEngineError('generation_unavailable', 'No compatible template route is available', { reason: error instanceof RoutingError ? error.code : error.field })
    }
    throw error
  }
}

export function resolveTemplateGeneration(
  command: TemplateIdentity & TemplateResolverContext & {
    readonly templateRegistry: TemplateRegistry
    readonly userInputs: unknown
  },
): TemplateGenerationResolution {
  parseTemplateEnvironment(command.environment)
  const definition = definitionFor(command.templateRegistry, command, command.allowPreview)
  const normalizedInputs = validateTemplateInputs(definition, command.userInputs)
  const image = command.owner?.image
  if (definition.generationMode === 'image-to-video' && (!image || image.id !== normalizedInputs.imageAssetId
    || image.userId !== command.owner?.userId)) throw new TemplateEngineError('asset_unavailable', 'Image unavailable')
  const prompt = compileTemplatePrompt(definition.promptTemplate, normalizedInputs, definition.inputFields)
  const routeSnapshot = routeFor(definition, command, prompt, image ?? undefined)
  return frozenCopy({
    generationInput: routeSnapshot.input,
    templateSnapshot: {
      schemaVersion: 1,
      source: 'template',
      templateId: definition.templateId,
      templateSlug: definition.slug,
      templateVersion: definition.version,
      normalizedInputs,
      generationMode: definition.generationMode,
      modelId: routeSnapshot.input.modelId,
      resolvedParameters: routeSnapshot.input.parameters,
    },
    routeSnapshot,
  })
}

/** Availability is internal readiness, independent of the still-closed product UI. */
export function getTemplateGenerationAvailability(
  command: TemplateIdentity & TemplateResolverContext & { readonly templateRegistry: TemplateRegistry },
): { readonly generatable: true } | { readonly generatable: false, readonly reason: string } {
  try {
    parseTemplateEnvironment(command.environment)
    routeFor(definitionFor(command.templateRegistry, command, command.allowPreview), command, 'Template availability check')
    return { generatable: true }
  }
  catch (error) {
    if (!(error instanceof TemplateEngineError)) throw error
    return { generatable: false, reason: error.code }
  }
}
