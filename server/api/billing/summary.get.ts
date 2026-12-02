import type { BillingAccountSummaryResponse } from '../../types/api'
import { ensureLocalUser } from '../../services/users'
import { loadAccountSummary } from '../../services/billing/summary'
import { handleApiEnvelopeError } from '../../utils/errors'

export default defineEventHandler(
  async (event): Promise<BillingAccountSummaryResponse> => {
    setResponseHeader(event, 'cache-control', 'no-store')

    try {
      const localUser = await ensureLocalUser(event)
      return await loadAccountSummary(event, localUser.id)
    }
    catch (error) {
      return handleApiEnvelopeError(event, error)
    }
  },
)
