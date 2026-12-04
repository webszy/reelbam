import { DEMO_TEMPLATES, singleGenerationOffer } from '../../../shared/templates'
import { listCreditPacks, type BILLING_PRODUCTS } from '../../../shared/billing-catalog'
import { runDatabaseOperation } from '../../database/client'
import { checkoutOrigin, stripeConfig } from '../../utils/zBilling/providers/stripe'
import { AppError } from '../../utils/errors'
import { loadCheckoutCatalog } from '../../utils/zBilling/application/create-checkout'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  const config = useRuntimeConfig(event)
  if (config.stripePaymentEnabled !== true || !config.public.clerkConfigured) return { purchasable: [], templates: [] }
  const env = event.context.cloudflare?.env ?? {}
  try { stripeConfig(env); checkoutOrigin(env) } catch { return { purchasable: [], templates: [] } }
  return runDatabaseOperation(event, async (database) => {
    async function available(key: keyof typeof BILLING_PRODUCTS) {
      try { await loadCheckoutCatalog(database, key); return true } catch (error) {
        if (error instanceof AppError && error.code === 'SERVICE_UNAVAILABLE') return false
        throw error
      }
    }
    const keys = await Promise.all(listCreditPacks().map(async pack => await available(pack.productKey) ? pack.productKey : null))
    const templates = await Promise.all(DEMO_TEMPLATES.filter(t => t.status === 'published').map(async (template) => {
      const offer = singleGenerationOffer(template.pricing)
      return offer && await available(offer.productKey) ? template.slug : null
    }))
    return { purchasable: keys.filter(Boolean), templates: templates.filter(Boolean) }
  })
})
