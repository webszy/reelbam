/** Server-only template prompts. Do not import this module from app code or shared catalog data. */
import type { GenerationMode, GenerationParameters } from '../../packages/video-contracts/src/public.ts'
import { compileTemplatePrompt, TemplateEngineError, validateTemplateInputs, type TemplateInputField } from '../../packages/template-core/src/index.ts'
import { getPublishedTemplateBySlug } from '../../shared/templates.ts'

export interface PrivateTemplateConfig {
  readonly templateId: string
  readonly slug: string
  readonly templateVersion: number
  readonly generationMode: GenerationMode
  /** No production model is assigned. Generation stays closed until a real route exists. */
  readonly modelId: string
  readonly offlineModelIds?: Readonly<Partial<Record<'development' | 'test', string>>>
  readonly defaultParameters: Omit<GenerationParameters, 'durationSeconds' | 'aspectRatio'>
  readonly inputFields: readonly TemplateInputField[]
  readonly prompt: string
}

const PRIVATE_TEMPLATES: Readonly<Record<string, PrivateTemplateConfig>> = {
  'night-walk': {
    templateId: 'tmpl_01_night_walk',
    slug: 'night-walk',
    templateVersion: 1,
    generationMode: 'text-to-video',
    modelId: 'unassigned',
    offlineModelIds: { development: 'mock-motion', test: 'mock-motion' },
    defaultParameters: { resolution: '720p' },
    inputFields: [
      { key: 'character', type: 'text', required: true, maxLength: 80 },
      { key: 'action', type: 'text', required: true, maxLength: 140 },
      { key: 'details', type: 'textarea', required: false, maxLength: 280 },
    ],
    prompt: 'internal-template-prompt night-walk. Quiet neon street, wet pavement, slow walk. Subject: {{character}}. Action: {{action}}. Detail: {{details}}. No readable text. No logos.',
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
  const template = getPublishedTemplateBySlug(slug)
  if (!config || !template) return undefined
  if (config.templateId !== template.id || config.slug !== template.slug) {
    throw new TemplateEngineError('invalid_template', 'Public/private template identity mismatch')
  }
  return compileTemplatePrompt(config.prompt, validateTemplateInputs(config, fields), config.inputFields)
}
