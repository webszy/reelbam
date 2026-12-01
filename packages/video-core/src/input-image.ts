import type { ImageLimits, InputImage } from '../../video-contracts/src/internal.ts'
import { VideoValidationError } from './validation.ts'
import { frozenCopy } from './value.ts'

export const PLATFORM_IMAGE_LIMITS: ImageLimits = frozenCopy({
  mimeTypes: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 10 * 1024 * 1024,
  minSide: 1, maxSide: 8192, maxPixels: 24_000_000, minAspectRatio: 1 / 8192, maxAspectRatio: 8192,
})

export const isImageAssetId = (id: unknown): id is string => typeof id === 'string' && /^img_[\w-]{1,100}$/.test(id)

function invalidLimits(): never {
  throw new VideoValidationError('imageLimits', 'Invalid or incompatible image constraints')
}

export function resolveImageLimits(...constraints: (Partial<ImageLimits> | undefined)[]): ImageLimits {
  const limits = { ...PLATFORM_IMAGE_LIMITS }
  for (const constraint of constraints) {
    if (!constraint) continue
    for (const [key, value] of Object.entries(constraint)) {
      if (key === 'mimeTypes') {
        if (!Array.isArray(value) || !value.every(t => typeof t === 'string')) invalidLimits()
        limits.mimeTypes = limits.mimeTypes.filter(type => value.includes(type))
      }
      else {
        if (key !== 'maxBytes' && key !== 'minSide' && key !== 'maxSide' && key !== 'maxPixels'
          && key !== 'minAspectRatio' && key !== 'maxAspectRatio') invalidLimits()
        if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0
          || (!key.endsWith('Ratio') && !Number.isSafeInteger(value))) invalidLimits()
        limits[key] = key === 'minSide' || key === 'minAspectRatio'
          ? Math.max(limits[key], value) : Math.min(limits[key], value)
      }
    }
  }
  if (!limits.mimeTypes.length || limits.minSide > limits.maxSide || limits.minAspectRatio > limits.maxAspectRatio
    || limits.minSide ** 2 > limits.maxPixels) invalidLimits()
  return frozenCopy(limits)
}

export function assertImageFits(image: Omit<InputImage, 'id' | 'userId'>, limits: ImageLimits) {
  if (!limits.mimeTypes.includes(image.contentType)) throw new VideoValidationError('image.type', 'Unsupported image type')
  if (!Number.isSafeInteger(image.byteSize) || image.byteSize < 1 || image.byteSize > limits.maxBytes) {
    throw new VideoValidationError('image.size', 'Unsupported image size')
  }
  const { width, height } = image
  const ratio = width / height
  if (![width, height].every(n => Number.isSafeInteger(n) && n >= limits.minSide && n <= limits.maxSide)
    || width * height > limits.maxPixels || ratio < limits.minAspectRatio || ratio > limits.maxAspectRatio) {
    throw new VideoValidationError('image.dimensions', 'Unsupported image dimensions')
  }
}
