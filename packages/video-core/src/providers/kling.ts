import type { JsonObject } from '@reelbam/video-contracts/internal'
import { isImageAssetId } from '../input-image.ts'
import type { ModelInputMapper, ModelOutputMapper } from '../mappers.ts'
import { ProviderError } from '../provider.ts'
import { isRecord } from '../value.ts'
import { falMediaUrl } from './fal-media.ts'
export { falMediaUrl }

function validPrompt(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 2 * 2500 && Array.from(value).length <= 2500
}

function modelOptions(params: JsonObject | undefined) {
  if (!params || Object.keys(params).some(key => !['negative_prompt', 'cfg_scale', 'enable_safety_checker'].includes(key))
    || !validPrompt(params.negative_prompt) || typeof params.cfg_scale !== 'number'
    || !Number.isFinite(params.cfg_scale) || params.cfg_scale < 0 || params.cfg_scale > 1
    || params.enable_safety_checker !== true) throw new ProviderError('invalid_input', 'Invalid Kling model parameters')
  return { negative_prompt: params.negative_prompt, cfg_scale: params.cfg_scale, enable_safety_checker: true }
}

export const klingImageMapper: ModelInputMapper = {
  key: 'kling25-i2v-v1',
  modes: ['image-to-video'],
  validateModel(config, capability) {
    modelOptions(config.defaultParams)
    if (capability.prompt !== 'required' || capability.durationSeconds.some(s => s !== 5 && s !== 10)
      || capability.resolutions.some(r => r !== 'model-default') || Object.keys(capability.optionalParameters).length) {
      throw new ProviderError('invalid_input', 'Unsupported Kling model capability')
    }
  },
  validate(input, { snapshot }) {
    if (input.mode !== 'image-to-video' || !isImageAssetId(input.imageAssetId) || !validPrompt(input.prompt) || !input.prompt.trim()
      || ![5, 10].includes(input.parameters.durationSeconds) || input.parameters.resolution !== 'model-default'
      || Object.keys(input.parameters).some(k => k !== 'durationSeconds' && k !== 'resolution')) {
      throw new ProviderError('invalid_input', 'Invalid Kling single-image input')
    }
    modelOptions(snapshot.modelParams ?? snapshot.execution?.defaultParams)
  },
  async map(input, context) {
    this.validate(input, context)
    if (input.mode !== 'image-to-video' || context.image?.id !== input.imageAssetId || !context.urls) {
      throw new ProviderError('invalid_input', 'Authorized input image required')
    }
    const source = await context.urls.resolveForProvider(input.imageAssetId)
    const image = context.image
    let imageUrl: string
    if (source.startsWith('data:')) {
      const prefix = `data:${image.contentType};base64,`
      const padding = (3 - image.byteSize % 3) % 3
      if (!context.snapshot.execution?.supportsBase64Image || !source.startsWith(prefix)
        || source.length !== prefix.length + 4 * Math.ceil(image.byteSize / 3)
        || !source.endsWith('='.repeat(padding)) || /[^A-Za-z0-9+/]/.test(source.slice(prefix.length, source.length - padding))) {
        throw new ProviderError('invalid_input', 'Invalid inline image')
      }
      imageUrl = source
    }
    else {
      const url = new URL(source)
      if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new ProviderError('invalid_input', 'Invalid image URL')
      imageUrl = url.href
    }
    return { image_url: imageUrl, prompt: input.prompt!, duration: String(input.parameters.durationSeconds),
      ...modelOptions(context.snapshot.modelParams ?? context.snapshot.execution?.defaultParams) }
  },
}

export const falVideoMapper: ModelOutputMapper = {
  key: 'fal-video-file-v1',
  modes: ['image-to-video'],
  map(body) {
    const file = isRecord(body) && body.video
    if (!isRecord(file) || (file.file_size != null && (typeof file.file_size !== 'number'
      || !Number.isSafeInteger(file.file_size) || file.file_size <= 0))
      || (file.file_name != null && typeof file.file_name !== 'string')
      || (file.content_type != null && (typeof file.content_type !== 'string'
        || !/^(?:video\/[a-z0-9.+-]+|(?:application|binary)\/octet-stream)(?:\s*;[^\r\n]*)?$/i.test(file.content_type)))) {
      throw new ProviderError('invalid_result', 'Invalid video file')
    }
    return { kind: 'remote', url: falMediaUrl(file.url).href,
      ...(typeof file.content_type === 'string' ? { contentType: file.content_type } : {}),
      ...(typeof file.file_name === 'string' ? { fileName: file.file_name } : {}),
      ...(typeof file.file_size === 'number' ? { fileSize: file.file_size } : {}) }
  },
}
