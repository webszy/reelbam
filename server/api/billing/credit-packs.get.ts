import { listCreditPacks } from '../../../shared/billing-catalog'
import { runDatabaseOperation } from '../../database/client'
import { AppError } from '../../utils/errors'
import { loadCheckoutCatalog } from '../../utils/zBilling/application/create-checkout'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  const config = useRuntimeConfig(event)
  if (config.creemPaymentEnabled !== true || !config.public.clerkConfigured) return { purchasable: [] }
  return runDatabaseOperation(event, async (database) => {
    const keys = await Promise.all(listCreditPacks().map(async ({ productKey }) => {
      try {
        await loadCheckoutCatalog(database, productKey)
        return productKey
      } catch (error) {
        if (error instanceof AppError && error.code === 'SERVICE_UNAVAILABLE') return null
        throw error
      }
    }))
    return { purchasable: keys.filter(key => key !== null) }
  })
})
