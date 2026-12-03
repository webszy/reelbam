import type { Capability, LogicalModel } from '@reelbam/video-contracts'
import type { ProviderRoute } from '@reelbam/video-contracts/internal'
import { ModelRegistry } from './model-registry.ts'
import { videoMappers } from './mapper-catalog.ts'
import { FAL_ADAPTER_VERSION } from './providers/fal.ts'
import { STANDARD_TEST_RETAIL, PRO_TEST_RETAIL } from '../../../shared/video-retail.ts'

export const STANDARD_I2V = 'fal-kling-25-turbo-standard-i2v'
export const PRO_I2V = 'fal-kling-25-turbo-pro-i2v'
export { FAL_ADAPTER_VERSION }

const tiers = [
  { tier: 'standard', providerModelId: STANDARD_I2V, rate: 42_000, retail: STANDARD_TEST_RETAIL },
  { tier: 'pro', providerModelId: PRO_I2V, rate: 70_000, retail: PRO_TEST_RETAIL },
] as const

/** Composition for new tasks. Recovery uses the versioned adapter and saved execution snapshot. */
export function falModelRegistry(proEnabled = false, falEnabled = true, mappers = videoMappers) {
  const models: LogicalModel[] = []
  const routes: ProviderRoute[] = []
  for (const { tier, providerModelId, rate, retail } of tiers) {
    const modelId = `kling-2.5-turbo-${tier}`
    const endpointId = `fal-ai/kling-video/v2.5-turbo/${tier}/image-to-video`
    const capability: Capability = { id: 'single-image', mode: 'image-to-video', prompt: 'required',
      durationSeconds: [5, 10], resolutions: ['model-default'], optionalParameters: {} }
    models.push({ id: modelId, name: `Kling 2.5 Turbo ${tier}`, revision: 1, capabilities: [capability] })
    routes.push({ routeId: providerModelId, providerModelId, modelId, revision: tier === 'standard' ? 3 : 2, priority: 1, providerId: 'fal',
      adapterVersion: FAL_ADAPTER_VERSION, enabled: falEnabled && (tier === 'standard' || proEnabled),
      capabilityConstraints: [capability], execution: {
        endpointId, inputMapper: 'kling25-i2v-v1', outputMapper: 'fal-video-file-v1',
        generationDefaults: { durationSeconds: 5, resolution: 'model-default' },
        ...(tier === 'standard' ? { supportsBase64Image: true as const, imageLimits: { minSide: 300, minAspectRatio: 0.4, maxAspectRatio: 2.5,
          maxBytes: 10_485_760 } } : {}),
        defaultParams: { negative_prompt: 'blur, distort, and low quality', cfg_scale: 0.5, enable_safety_checker: true },
        costRule: { version: '2026-12-02.v1', currency: 'USD', billingUnit: 'per_second', unitPriceMicros: rate,
          source: `https://fal.ai/models/${endpointId}`, effectiveAt: '2026-12-02', verifiedAt: tier === 'standard' ? '2026-12-03' : '2026-12-02' },
        defaultRetail: retail,
      } })
  }
  return new ModelRegistry(models, routes, mappers)
}
