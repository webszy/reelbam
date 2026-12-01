import type { Capability, GenerationInput, GenerationMode } from '../../video-contracts/src/public.ts'
import type { InputImage, JsonObject, ProviderModelExecution, RouteSnapshot } from '../../video-contracts/src/internal.ts'
import { ProviderError, type GenerationOutput } from './provider.ts'
import { assertImageFits, resolveImageLimits } from './input-image.ts'
import { estimateCost, resolveRetail } from './pricing.ts'
import { isNonBlank, isRecord } from './value.ts'
import { assertParametersMatchCapability } from './validation.ts'

export interface AssetUrlResolver {
  resolveForProvider(assetId: string): Promise<string>
}

export interface MappingContext {
  readonly snapshot: RouteSnapshot
  readonly image?: InputImage
  readonly urls?: AssetUrlResolver
}

export interface ProviderAssets {
  readonly image: InputImage
  readonly urls: AssetUrlResolver
}

interface Mapper {
  readonly key: string
  readonly modes: readonly GenerationMode[]
}

export interface ModelInputMapper extends Mapper {
  validateModel(config: ProviderModelExecution, capability: Capability): void
  validate(input: GenerationInput, context: MappingContext): void
  map(input: GenerationInput, context: MappingContext): Promise<JsonObject>
}

export interface ModelOutputMapper extends Mapper {
  map(response: unknown, snapshot: RouteSnapshot): GenerationOutput
}

function indexMappers<T extends Mapper>(mappers: readonly T[]) {
  const index = new Map<string, T>()
  for (const mapper of mappers) {
    if (!isNonBlank(mapper.key) || index.has(mapper.key) || !mapper.modes.length) throw new Error('Invalid or duplicate mapper')
    index.set(mapper.key, mapper)
  }
  return index
}

export function validEndpoint(id: unknown): id is string {
  return typeof id === 'string' && /^[a-z0-9_-]+(?:\/[a-z0-9_.-]+)+$/.test(id)
    && !id.split('/').some(part => part === '..' || part === '.')
}

export class MapperRegistry {
  readonly #inputs: Map<string, ModelInputMapper>
  readonly #outputs: Map<string, ModelOutputMapper>

  constructor(inputs: readonly ModelInputMapper[], outputs: readonly ModelOutputMapper[]) {
    this.#inputs = indexMappers(inputs)
    this.#outputs = indexMappers(outputs)
  }

  input(key: string, mode: GenerationMode) {
    const mapper = this.#inputs.get(key)
    if (!mapper?.modes.includes(mode)) throw new ProviderError('invalid_input', 'Input mapper unavailable for this mode')
    return mapper
  }

  output(key: string, mode: GenerationMode) {
    const mapper = this.#outputs.get(key)
    if (!mapper?.modes.includes(mode)) throw new ProviderError('invalid_result', 'Output mapper unavailable for this mode')
    return mapper
  }

  validateModel(config: ProviderModelExecution, capability: Capability) {
    const mapper = this.input(config.inputMapper, capability.mode)
    this.output(config.outputMapper, capability.mode)
    if (!validEndpoint(config.endpointId) || !isRecord(config.defaultParams) || !config.generationDefaults) {
      throw new Error('Invalid provider model configuration')
    }
    assertParametersMatchCapability(config.generationDefaults, capability)
    if (!isNonBlank(config.costRule?.source) || !Number.isFinite(Date.parse(config.costRule.effectiveAt))
      || !Number.isFinite(Date.parse(config.costRule.verifiedAt))) throw new Error('Invalid model cost provenance')
    for (const seconds of capability.durationSeconds) estimateCost(config.costRule, seconds)
    resolveRetail(config.defaultRetail)
    resolveImageLimits(config.imageLimits)
    mapper.validateModel(config, capability)
  }

  validate(snapshot: RouteSnapshot, image?: InputImage) {
    const config = snapshot.execution
    if (!config || !validEndpoint(config.endpointId)) throw new ProviderError('invalid_input', 'Invalid provider model endpoint')
    this.output(config.outputMapper, snapshot.input.mode)
    const mapper = this.input(config.inputMapper, snapshot.input.mode)
    if (image) {
      if (snapshot.input.mode !== 'image-to-video' || snapshot.input.imageAssetId !== image.id) {
        throw new ProviderError('invalid_input', 'Mismatched input asset')
      }
      assertImageFits(image, snapshot.inputImageLimits ?? resolveImageLimits(config.imageLimits))
    }
    mapper.validate(snapshot.input, { snapshot, ...(image ? { image } : {}) })
    return mapper
  }
}
