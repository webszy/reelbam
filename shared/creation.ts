import type { CreditPackKey } from './billing-catalog'

export const creationFilters = ['all', 'in-progress', 'completed', 'failed'] as const
export const creationPageSize = 20
export type CreationFilter = typeof creationFilters[number]
export type CreationStatus = 'queued' | 'processing' | 'saving' | 'recovering' | 'needs_review' | 'succeeded' | 'failed'
export const creationLabels: Record<CreationStatus, string> = {
  queued: 'Queued', processing: 'Generating', saving: 'Processing video', recovering: 'Pending review', needs_review: 'Pending review',
  succeeded: 'Completed', failed: 'Failed',
}
export function matchesCreationFilter(status: CreationStatus, filter: CreationFilter) {
  if (filter === 'all') return true
  if (filter === 'completed') return status === 'succeeded'
  if (filter === 'failed') return status === 'failed'
  return status === 'queued' || status === 'processing' || status === 'saving'
}

export function shouldPollCreation(status: CreationStatus) {
  return matchesCreationFilter(status, 'in-progress') || status === 'recovering'
}

export type GenerationFunding = { fundingSource: 'credits' } | { fundingSource: 'generate_once', entitlementId: string }

export interface TemplatePurchase {
  failedAttempts: number
  orderId: string
  paymentStatus: 'paid' | 'pending'
  availableCount: number
  state: 'pending' | 'confirming' | 'available' | 'reserved' | 'consumed' | 'unavailable'
  taskStatus: CreationStatus | null
  taskId: string | null
  image: { id: string, mimeType: string, sizeBytes: number } | null
  imageRequired: boolean
  originalImageId: string | null
  resumeKey: string | null
}

export interface Creation {
  fundingSource?: GenerationFunding['fundingSource']
  id: string
  inputAssetId: string | null
  templateId: string | null
  templateSlug: string | null
  title: string
  createdAt: string
  completedAt: string | null
  fileSizeBytes: number | null
  status: CreationStatus
  message: string | null
  errorCategory: 'invalid_input' | 'model_unavailable' | 'content_safety' | 'generation_failed' | 'output_processing' | 'recovery_pending' | null
  videoUrl: string | null
  durationSeconds: number | null
  width: number | null
  height: number | null
  chargedCredits: number | null
  /** Spendable amount actually returned. Null until the return operation commits. */
  restoredCredits: number | null
}

export function returnMessage(task: Creation) {
  if (task.fundingSource === 'generate_once') {
    // A committed zero-credit settlement records the end of this attempt’s reservation.
    return task.status === 'failed' && task.chargedCredits === 0 && task.restoredCredits === 0
      ? 'The one-time entitlement reservation for this attempt was released.' : null
  }
  if (task.restoredCredits === null) return task.status === 'failed' ? 'A credit return has not been confirmed.' : null
  if (task.chargedCredits && task.restoredCredits === task.chargedCredits) return 'Your credits have been restored.'
  return `${task.restoredCredits} spendable Credits were restored to your balance.`
}

export interface GenerationAccess {
  checkoutOnly?: boolean
  availableCredits?: number
  topUp?: { id: string, productKey: CreditPackKey, resumeKey: string | null } | null
  purchase?: TemplatePurchase | null
  tester: boolean
  uploadAllowed: boolean
  enabled: boolean
  creditCost: number | null
  quoteTag: string | null
  testCredits: number | null
  reason: 'model_unavailable' | 'insufficient_credits' | 'test_limit' | null
}
