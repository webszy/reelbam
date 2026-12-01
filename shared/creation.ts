export const creationFilters = ['all', 'in-progress', 'completed', 'failed'] as const
export type CreationFilter = typeof creationFilters[number]
export type CreationStatus = 'queued' | 'processing' | 'saving' | 'recovering' | 'needs_review' | 'succeeded' | 'failed'
export const creationLabels: Record<CreationStatus, string> = {
  queued: 'Queued', processing: 'Generating', saving: 'Saving', recovering: 'Recovering', needs_review: 'Awaiting review',
  succeeded: 'Completed', failed: 'Failed',
}
export function matchesCreationFilter(status: CreationStatus, filter: CreationFilter) {
  if (filter === 'all') return true
  if (filter === 'completed') return status === 'succeeded'
  if (filter === 'failed') return status === 'failed'
  return status !== 'failed' && status !== 'succeeded'
}

export interface Creation {
  id: string
  inputAssetId: string | null
  templateSlug: string
  title: string
  createdAt: string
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
  if (task.restoredCredits === null) return task.status === 'failed' ? 'A credit return has not been confirmed.' : null
  if (task.chargedCredits && task.restoredCredits === task.chargedCredits) return 'Your credits have been restored.'
  return `${task.restoredCredits} spendable Credits were restored to your balance.`
}

export interface GenerationAccess {
  tester: boolean
  uploadAllowed: boolean
  enabled: boolean
  creditCost: number | null
  quoteTag: string | null
  testCredits: number | null
  reason: 'model_unavailable' | 'insufficient_credits' | 'test_limit' | null
}
