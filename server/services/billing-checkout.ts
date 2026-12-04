import { resolveCreditPackKey, type CreditPackKey } from '../../shared/billing-catalog'
import { isImageAssetId } from '@reelbam/video-core/input-image'
import { getTemplateBySlug } from '../../shared/templates'
import { CheckoutError } from '../utils/errors'

export type PurchaseIntent = { productKey: CreditPackKey, returnTemplateSlug?: string } | { templateSlug: string, imageAssetId?: string }

export function parseIdempotencyKey(raw: string | undefined): string {
  if (!raw || !/^[\x21-\x7E]{1,128}$/.test(raw)) throw new CheckoutError('INVALID_IDEMPOTENCY_KEY')
  return raw
}

export function parsePurchaseIntent(body: unknown): PurchaseIntent {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const keys = Object.keys(body)
    if (keys.length === 2 && 'productKey' in body && 'priceCode' in body) {
      const key = resolveCreditPackKey(body.productKey)
      if (key && key === resolveCreditPackKey(body.priceCode)) return { productKey: key }
    }
    if ('templateSlug' in body && typeof body.templateSlug === 'string' && /^[a-z0-9-]{1,100}$/.test(body.templateSlug)) {
      if (keys.length === 1) return { templateSlug: body.templateSlug }
      if (keys.length === 2 && 'imageAssetId' in body && typeof body.imageAssetId === 'string' && isImageAssetId(body.imageAssetId)) {
        return { templateSlug: body.templateSlug, imageAssetId: body.imageAssetId }
      }
      throw new CheckoutError('INVALID_PURCHASE')
    }
    const pack = resolveCreditPackKey('productKey' in body ? body.productKey : 'priceCode' in body ? body.priceCode : null)
    if (pack && keys.length === 1) return { productKey: pack }
    if (pack && keys.length === 2 && 'productKey' in body && 'returnTemplateSlug' in body && typeof body.returnTemplateSlug === 'string'
      && getTemplateBySlug(body.returnTemplateSlug)?.status === 'published') return { productKey: pack, returnTemplateSlug: body.returnTemplateSlug }
  }
  throw new CheckoutError('INVALID_PURCHASE')
}
