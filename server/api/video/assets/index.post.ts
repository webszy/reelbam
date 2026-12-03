import { readyInputLimit } from '../../../services/video/access'
import { getRequestWebStream } from 'h3'
import { ImageError, readImageBody, saveImage } from '@reelbam/data/video/images'
import { resolveImageLimits } from '@reelbam/video-core/input-image'
import { generationCatalog } from '@reelbam/video-core/catalog'
import { getPrivateTemplateConfig } from '../../../templates/private'
import { getDatabase } from '../../../database/client'
import { requireSameOrigin, videoUser, webVideoEnv } from '../../../utils/video-access'

export default defineEventHandler(async (event) => {
  requireSameOrigin(event)
  const user = await videoUser(event)
  const env = webVideoEnv(event)
  const slug = getQuery(event).template
  const maxBytes = typeof slug === 'string' && await readyInputLimit(env, user.id, slug)
  if (typeof slug !== 'string' || !env.VIDEO_BUCKET || !maxBytes) {
    throw createError({ statusCode: 403, statusMessage: 'Test generation unavailable' })
  }
  const bucket = env.VIDEO_BUCKET
  const template = getPrivateTemplateConfig(slug)!
  const model = generationCatalog(env).models.providerModel(template.providerModelId)!
  const limits = resolveImageLimits(model.execution?.imageLimits, template.imageLimits, { maxBytes })
  try {
    const body = await readImageBody(getRequestWebStream(event) ?? null, getRequestHeader(event, 'content-length'), limits.maxBytes)
    return await saveImage(getDatabase(event), { async put(key, bytes, contentType, sha256) {
      const written = await bucket.put(key, bytes, { httpMetadata: { contentType }, sha256, onlyIf: { etagDoesNotMatch: '*' } })
      if (!written) throw new Error('Image upload was not stored')
    }, delete: key => bucket.delete(key) }, user.id, body, getRequestHeader(event, 'content-type') ?? '', new Date(), limits)
  }
  catch (error) {
    if (error instanceof ImageError) {
      if (error.message === 'image_dimensions') throw createError({ statusCode: 422, data: { category: 'invalid_dimensions' },
        statusMessage: `Use an image with each side between ${limits.minSide} and ${limits.maxSide} pixels, up to ${limits.maxPixels} pixels in total and a width-to-height ratio between ${limits.minAspectRatio} and ${limits.maxAspectRatio}.` })
      if (error.message === 'image_too_large') throw createError({ statusCode: 413, data: { category: 'image_too_large' },
        statusMessage: `This input accepts up to ${limits.maxBytes} bytes. Choose a smaller image.` })
      throw createError({ statusCode: 415, statusMessage: 'Invalid image upload' })
    }
    throw createError({ statusCode: 503, statusMessage: 'Image storage unavailable' })
  }
})
