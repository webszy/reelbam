/** Server-only template prompts. Do not import this module from app code or shared catalog data. */
import type { GenerationMode, GenerationParameters } from '../../packages/video-contracts/src/public.ts'
import type { ImageLimits, JsonObject } from '../../packages/video-contracts/src/internal.ts'
import { compileTemplatePrompt, TemplateEngineError, validateTemplateInputs, type TemplateInputField } from '../../packages/template-core/src/index.ts'
import { getTemplateBySlug } from '../../shared/templates.ts'
import { STANDARD_I2V } from '../../packages/video-core/src/fal-catalog.ts'

export interface PrivateTemplateConfig {
  readonly templateId: string
  readonly slug: string
  readonly templateVersion: number
  readonly generationMode: GenerationMode
  readonly modelId: string
  readonly providerModelId: string
  readonly offlineModelIds?: Readonly<Partial<Record<'development' | 'test', string>>>
  readonly defaultParameters: Partial<GenerationParameters>
  readonly privateParams?: JsonObject
  readonly imageLimits?: Partial<ImageLimits>
  readonly inputFields: readonly TemplateInputField[]
  readonly prompt: string
}

const PRIVATE_TEMPLATES: Readonly<Record<string, PrivateTemplateConfig>> = {
  'night-walk': {
    templateId: 'tmpl_01_night_walk',
    slug: 'night-walk',
    templateVersion: 2,
    generationMode: 'image-to-video',
    modelId: 'kling-2.5-turbo-standard',
    providerModelId: STANDARD_I2V,
    defaultParameters: { durationSeconds: 5, resolution: 'model-default' },
    inputFields: [{ key: 'imageAssetId', type: 'image-asset', required: true }],
    prompt: 'Animate the supplied photograph. Preserve the subject and framing. A gentle forward camera drift, subtle natural movement and reflected neon light give the scene the feeling of a quiet evening walk.',
  },
  'cinematic-portrait': {
    templateId: 'cinematic-portrait',
    slug: 'cinematic-portrait',
    templateVersion: 1,
    generationMode: 'image-to-video',
    modelId: 'kling-2.5-turbo-standard',
    providerModelId: STANDARD_I2V,
    defaultParameters: { durationSeconds: 5, resolution: 'model-default' },
    privateParams: {
      negative_prompt: 'facial distortion, identity drift, unnatural motion, excessive movement, warped anatomy, flickering, inconsistent lighting, background distortion, low quality, blur, sudden camera movement',
      cfg_scale: 0.5,
      enable_safety_checker: true,
    },
    inputFields: [{ key: 'imageAssetId', type: 'image-asset', required: true }],
    prompt: "Animate the person in the input portrait with subtle, natural movements. Preserve the person's facial identity, appearance, clothing, and the original scene as closely as possible. Add gentle breathing, natural blinking, a slight head movement, and subtle environmental motion. Use a slow cinematic camera push-in with consistent lighting and realistic motion. Maintain a coherent composition throughout the shot.",
  },
}

export function getPrivateTemplateConfig(slug: string): PrivateTemplateConfig | undefined {
  return Object.hasOwn(PRIVATE_TEMPLATES, slug) ? PRIVATE_TEMPLATES[slug] : undefined
}

export function listPrivateTemplateConfigs(): readonly PrivateTemplateConfig[] {
  return Object.values(PRIVATE_TEMPLATES)
}

export function renderPrivatePrompt(slug: string, fields: unknown): string | undefined {
  const config = getPrivateTemplateConfig(slug)
  const template = getTemplateBySlug(slug)
  if (!config || !template) return undefined
  if (config.templateId !== template.id || config.slug !== template.slug) {
    throw new TemplateEngineError('invalid_template', 'Public/private template identity mismatch')
  }
  return compileTemplatePrompt(config.prompt, validateTemplateInputs(config, fields), config.inputFields)
}
