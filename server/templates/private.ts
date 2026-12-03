/** Server-only template prompts. Do not import this module from app code or shared catalog data. */
import type { GenerationMode, GenerationParameters } from '@reelbam/video-contracts'
import type { ImageLimits, JsonObject } from '@reelbam/video-contracts/internal'
import { compileTemplatePrompt, TemplateEngineError, validateTemplateInputs, type TemplateInputField } from '@reelbam/template-core'
import { getTemplateBySlug } from '../../shared/templates.ts'
import { STANDARD_I2V } from '@reelbam/video-core/fal-catalog'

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
  'christmas-snow-effect': {
    templateId: 'christmas-snow-effect',
    slug: 'christmas-snow-effect',
    templateVersion: 1,
    generationMode: 'image-to-video',
    modelId: 'kling-2.5-turbo-standard',
    providerModelId: STANDARD_I2V,
    defaultParameters: { durationSeconds: 5, resolution: 'model-default' },
    inputFields: [{ key: 'imageAssetId', type: 'image-asset', required: true }],
    privateParams: {
      negative_prompt: 'Face distortion, identity change, unnatural facial expressions, deformed hands, extra limbs, flickering, jitter, sudden camera movement, excessive motion, warped objects, blurry face, cartoon appearance, text, watermark, low quality.',
      cfg_scale: 0.5,
    },
    prompt: `Transform the uploaded image into a magical cinematic Christmas winter scene.

Soft snowflakes gently fall throughout the scene. Warm golden Christmas lights create a cozy festive atmosphere with subtle background bokeh.

Introduce gentle and natural motion, subtle movement in hair and clothing where applicable, and a slow cinematic camera push-in.

Preserve the original subject's identity, facial features, clothing, body proportions, and overall composition.

Maintain realistic lighting, smooth motion, natural details, and temporal consistency.

Photorealistic, cinematic, elegant, festive winter atmosphere.`,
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
