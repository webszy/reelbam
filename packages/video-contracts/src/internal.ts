/** 仅供服务端/核心使用；不可将此入口作为浏览器 DTO barrel。 */
import type { Capability, GenerationInput, GenerationParameters, LogicalModel } from './public.ts'

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue }
export type JsonObject = { readonly [key: string]: JsonValue }
export type ProviderId = string

export interface ImageLimits {
  readonly mimeTypes: readonly string[]
  readonly maxBytes: number
  readonly minSide: number
  readonly maxSide: number
  readonly maxPixels: number
  readonly minAspectRatio: number
  readonly maxAspectRatio: number
}

export interface InputImage {
  readonly id: string
  readonly userId: string
  readonly contentType: string
  readonly byteSize: number
  readonly width: number
  readonly height: number
}

export interface CostRule {
  readonly version: string
  readonly currency: 'USD'
  readonly billingUnit: 'per_request' | 'per_second' | 'per_unit' | 'tiered'
  readonly unitPriceMicros: number
  readonly source: string
  readonly effectiveAt: string
  readonly verifiedAt: string
}

export interface RetailPrice {
  readonly creditCost: number
  readonly singlePriceCents: number
  readonly currency: string
}

export interface ProviderModelExecution {
  readonly endpointId: string
  readonly inputMapper: string
  readonly outputMapper: string
  readonly defaultParams: JsonObject
  /** Absent on historical v1 snapshots, whose input already contains the duration. */
  readonly generationDefaults?: GenerationParameters
  readonly imageLimits?: Partial<ImageLimits>
  readonly costRule: CostRule
  readonly defaultRetail: RetailPrice
}

export interface ProviderRoute {
  readonly routeId: string
  readonly revision: number
  readonly modelId: string
  readonly providerId: ProviderId
  readonly providerModelId: string
  readonly adapterVersion: string
  readonly enabled: boolean
  /** 数字越小优先级越高；同优先级按 routeId 的字符顺序选择。 */
  readonly priority: number
  readonly capabilityConstraints: readonly Capability[]
  readonly simulation?: true
  readonly execution?: ProviderModelExecution
}

export interface RouteSnapshot {
  readonly schemaVersion: 1
  readonly routeId: string
  readonly revision: number
  readonly model: Pick<LogicalModel, 'id' | 'revision'>
  readonly providerId: ProviderId
  readonly providerModelId: string
  readonly adapterVersion: string
  readonly capability: Capability
  readonly input: GenerationInput
  readonly execution?: ProviderModelExecution
  readonly modelParams?: JsonObject
  readonly inputImageLimits?: ImageLimits
  readonly template?: { readonly templateId: string, readonly templateSlug: string, readonly templateVersion: number }
}

export interface ProviderJobHandle {
  readonly providerId: ProviderId
  readonly providerModelId: string
  readonly adapterVersion: string
  readonly jobId: string
  readonly metadata: JsonObject
}

export type InternalGenerationStatus =
  | 'queued' | 'submitting' | 'submission_unknown' | 'processing' | 'storing'
  | 'succeeded' | 'failed' | 'needs_review'

export interface InternalGeneration {
  readonly id: string
  readonly route: RouteSnapshot
  readonly status: InternalGenerationStatus
  readonly errorCode: string | null
  readonly outputAssetId: string | null
  readonly handle?: ProviderJobHandle
}

