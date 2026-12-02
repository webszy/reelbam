import type { BillingHistoryResponse } from '../../types/api'
import { ensureLocalUser } from '../../services/users'
import { loadHistoryPage, loadHistoryPreview } from '../../services/billing/history'
import { handleApiEnvelopeError } from '../../utils/errors'
import { parseBillingHistoryQuery } from '../../utils/zBilling/domain/billing-history'

function sendInvalidHistoryQuery(event: Parameters<typeof getQuery>[0]): BillingHistoryResponse {
  setResponseStatus(event, 400)
  return {
    success: false,
    data: null,
    code: 'INVALID_HISTORY_QUERY',
  }
}

export default defineEventHandler(
  async (event): Promise<BillingHistoryResponse> => {
    setResponseHeader(event, 'cache-control', 'no-store')

    try {
      const parsedQuery = parseBillingHistoryQuery(getQuery(event))
      if (parsedQuery.mode === 'invalid') {
        return sendInvalidHistoryQuery(event)
      }

      const localUser = await ensureLocalUser(event)

      if (parsedQuery.mode === 'page') {
        return await loadHistoryPage(event, localUser.id, parsedQuery.kind, parsedQuery.page)
      }

      return await loadHistoryPreview(event, localUser.id)
    }
    catch (error) {
      return handleApiEnvelopeError(event, error)
    }
  },
)
