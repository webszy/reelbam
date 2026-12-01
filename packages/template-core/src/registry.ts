import type { GenerationParameters } from '@reelbam/video-contracts'
import { assertInputMatchesCapability, validateGenerationInput, validateGenerationParameters, VideoValidationError } from '../../video-core/src/validation.ts'
import { frozenCopy, isRecord } from '../../video-core/src/value.ts'
import { resolveImageLimits } from '../../video-core/src/input-image.ts'
import { templatePromptVariables } from './compiler.ts'
import { TemplateEngineError } from './errors.ts'
import type { TemplateDefinition, TemplateEnvironment, TemplateModelContext } from './types.ts'

export function parseTemplateEnvironment(value: unknown): TemplateEnvironment {
  if (value === 'development' || value === 'test' || value === 'production') return value
  throw new TemplateEngineError('invalid_environment', 'Expected explicit development, test or production environment')
}

export function templateModelId(definition: TemplateDefinition, environment: TemplateEnvironment): string {
  return environment === 'production' ? definition.modelId : definition.offlineModelIds?.[environment] ?? definition.modelId
}

export function templateInput(definition: TemplateDefinition, modelId: string, prompt: string, imageAssetId = 'img_capability_check',
  defaults?: GenerationParameters) {
  return validateGenerationInput({ modelId, mode: definition.generationMode, prompt, parameters: { ...defaults, ...definition.defaultParameters },
    ...(definition.generationMode === 'image-to-video' ? { imageAssetId } : {}) })
}

export function assertTemplateModel(definition: TemplateDefinition, context: TemplateModelContext): string {
  const environment = parseTemplateEnvironment(context.environment)
  const modelId = templateModelId(definition, environment)
  if (modelId === 'unassigned') {
    throw new TemplateEngineError('generation_unavailable', 'Template generation is unavailable', { reason: 'model_unassigned' })
  }
  const model = context.modelRegistry.getModel(modelId)
  if (!model) throw new TemplateEngineError('generation_unavailable', 'Template model is unavailable', { reason: 'model_not_found' })
  const capability = model.capabilities.find(item => item.mode === definition.generationMode)
  if (!capability) throw new TemplateEngineError('generation_unavailable', 'Template mode is unavailable', { reason: 'mode_not_supported' })
  try {
    const defaults = definition.providerModelId && context.modelRegistry.providerModel(definition.providerModelId)?.execution
    const input = templateInput(definition, modelId, 'Template capability check', undefined, defaults ? defaults.generationDefaults : undefined)
    assertInputMatchesCapability(input, capability)
  }
  catch (error) {
    if (!(error instanceof VideoValidationError)) throw error
    throw new TemplateEngineError('generation_unavailable', 'Template parameters are unsupported', { reason: error.field })
  }
  return modelId
}

/** Structural validation always runs. Passing context also checks current model capabilities. */
export function validateTemplateRegistry(definitions: readonly TemplateDefinition[], context?: TemplateModelContext): void {
  const ids = new Set<string>()
  const slugs = new Set<string>()
  if (context) parseTemplateEnvironment(context.environment)
  for (const definition of definitions) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(definition.templateId) || ids.has(definition.templateId)
      || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(definition.slug) || slugs.has(definition.slug)
      || !Number.isSafeInteger(definition.version) || definition.version < 1
      || !['published', 'draft', 'archived', 'preview'].includes(definition.status)
      || !['image-to-video', 'text-to-video'].includes(definition.generationMode)
      || typeof definition.modelId !== 'string' || !definition.modelId.trim()) {
      throw new TemplateEngineError('invalid_template', 'Invalid or duplicate template identity, version or mode')
    }
    ids.add(definition.templateId)
    slugs.add(definition.slug)
    if ('steps' in definition || 'workflow' in definition || 'providerModelIds' in definition) {
      throw new TemplateEngineError('invalid_template', 'Templates support one execution step')
    }
    if (definition.generationMode === 'image-to-video'
      && (typeof definition.providerModelId !== 'string' || !definition.providerModelId.trim() || definition.offlineModelIds
        || definition.inputFields.length !== 1 || definition.inputFields[0]?.type !== 'image-asset'
        || definition.inputFields[0].key !== 'imageAssetId' || !definition.inputFields[0].required)) {
      throw new TemplateEngineError('invalid_template', 'Single-image templates require one provider model and one image asset')
    }
    if (definition.offlineModelIds) {
      for (const [environment, modelId] of Object.entries(definition.offlineModelIds)) {
        if (!['development', 'test'].includes(environment) || typeof modelId !== 'string' || !modelId.trim()) {
          throw new TemplateEngineError('invalid_template', 'Invalid offline model binding')
        }
      }
    }
    templatePromptVariables(definition.promptTemplate, definition.inputFields)
    try {
      validateGenerationParameters(definition.defaultParameters, definition.generationMode === 'image-to-video')
      if (definition.privateParams !== undefined && !isRecord(definition.privateParams)) throw new TemplateEngineError('invalid_template', 'Invalid model parameters')
      if (definition.imageLimits) resolveImageLimits(definition.imageLimits)
    }
    catch (error) {
      if (!(error instanceof VideoValidationError)) throw error
      throw new TemplateEngineError('invalid_template', 'Invalid template default parameters', { field: error.field })
    }
    if (context && definition.status === 'published') assertTemplateModel(definition, context)
  }
}

export class TemplateRegistry {
  readonly #definitions: readonly TemplateDefinition[]

  constructor(definitions: readonly TemplateDefinition[]) {
    validateTemplateRegistry(definitions)
    this.#definitions = frozenCopy(definitions)
  }

  getTemplateDefinitionById(templateId: string): TemplateDefinition | undefined {
    return this.#definitions.find(definition => definition.templateId === templateId)
  }

  getTemplateDefinitionBySlug(slug: string): TemplateDefinition | undefined {
    return this.#definitions.find(definition => definition.slug === slug)
  }

  listDefinitions(): readonly TemplateDefinition[] {
    return this.#definitions
  }
}
