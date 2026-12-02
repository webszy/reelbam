import { eq, sql } from 'drizzle-orm'
import type { Database } from '../client.ts'
import { videoReturnOperationKey } from '../credits/contract.ts'
import { returnCreditsForFailedGeneration } from '../credits/return.ts'
import { videoAttempts, videoCreditOperations, videoProviderCosts } from '../schema/video.ts'
import { budgetExposure, occupiesSlot } from './admission.ts'
import { commitVideoBatch } from './batch.ts'
import { attemptFence, claimAttempt, generationAdvanceStatement, outboxInsert, releaseAttemptLease, releaseAttemptStatement, settlementEvidenceUpdate } from './durable.ts'
import { readAttempts, readCosts, readGeneration, secondsOf } from './rows.ts'

export type ReviewAction = 'recover' | 'resolve-absent' | 'resolve-failed' | 'resolve-output-lost' | 'record-cost'
export interface ReviewCommand {
  taskId: string
  version: number
  action: ReviewAction
  actor: string
  reason: string
  evidence: string
  requestId?: string
  bill?: { id: string, micros: number }
}

export async function inspectReview(db: Database, taskId: string, now = new Date()) {
  const task = await readGeneration(db, taskId)
  if (!task) throw new Error('Task not found')
  const attempts = await readAttempts(db, taskId)
  const attempt = attempts.at(-1)
  const [occupancy, credits, costs] = await Promise.all([
    db.get<{ slot: number, micros: number }>(sql`select (${occupiesSlot}) as slot, (${budgetExposure(now)}) as micros from video_generations g where g.id=${taskId}`),
    db.select({ operation: videoCreditOperations.operationType, status: videoCreditOperations.status, intended: videoCreditOperations.intendedQuantity,
      spendable: videoCreditOperations.spendableQuantity }).from(videoCreditOperations).where(eq(videoCreditOperations.generationId, taskId)),
    Promise.all(attempts.map(a => readCosts(db, a.id))),
  ])
  const outputProduced = task.providerPhase === 'COMPLETED' || typeof attempt?.recoveryMetadata?.storageStartedAtMs === 'number'
  const actions: ReviewAction[] = []
  if (task.status === 'needs_review' && attempt) {
    if (attempt.providerRequestId) {
      actions.push('recover', outputProduced ? 'resolve-output-lost' : 'resolve-failed')
    } else actions.push('resolve-absent')
  }
  if (attempt?.providerRequestId && ['succeeded','failed'].includes(task.status) && !costs.at(-1)?.some(c => c.costKind === 'actual')) actions.push('record-cost')
  return { taskId, status: task.status, version: task.statusVersion, error: task.errorCode, phase: task.providerPhase,
    attempts: attempts.map((a, i) => ({ id: a.id, providerId: a.providerId, acceptance: a.acceptanceStatus, requestId: a.providerRequestId, submittedAt: a.submittedAt,
      storageStartedAtMs: a.recoveryMetadata?.storageStartedAtMs, awaitingBill: a.recoveryMetadata?.awaitingBill === 1,
      leaseUntil: a.leaseUntil, settlement: a.settlementEvent, evidence: a.settlementEvidenceId, reviews: a.recoveryMetadata?.reviews ?? [], costs: costs[i] })),
    credits, estimatedCostMicros: task.estimatedCostMicros, budgetMicros: occupancy!.micros, concurrent: Boolean(occupancy!.slot),
    outputAssetId: task.outputAssetId, actions }
}

/** An operator can re-arm polling/storage or settle on documented upstream evidence. There is no submit path. */
export async function applyReview(db: Database, command: ReviewCommand, maxConcurrent: number, now = new Date()) {
  const { taskId, action, actor, reason, evidence, version, bill } = command
  if (![actor, reason, evidence].every(s => typeof s === 'string' && s.trim() && s.length <= 256)
    || !Number.isSafeInteger(version) || version < 1) throw new Error('Provide the inspected version, operator, reason and evidence reference')
  if (bill && (!bill.id?.trim() || bill.id.length > 200 || !Number.isSafeInteger(bill.micros) || bill.micros < 0)) throw new Error('Invalid USD billing evidence')
  if ((action === 'record-cost' && !bill) || (action === 'recover' && bill)) throw new Error('Invalid billing action')
  const inspection = await inspectReview(db, taskId, now)
  const attempt = inspection.attempts.at(-1)
  const record = { action, version, actor, reason, evidence, requestId: command.requestId ?? null, bill: bill ?? null }
  if (attempt && Array.isArray(attempt.reviews) && attempt.reviews.some(item => item && typeof item === 'object' && !Array.isArray(item)
    && Object.entries(record).every(([k,v]) => JSON.stringify(item[k]) === JSON.stringify(v)))) return inspection
  if (!attempt || version !== inspection.version || !inspection.actions.includes(action)) throw new Error('Action unavailable for the inspected version')
  if ((command.requestId ?? null) !== attempt.requestId) throw new Error('Original provider request ID mismatch')
  const audit = JSON.stringify({ ...record, at: now.toISOString() })
  const charge = attempt.costs?.find(c => c.costKind === 'actual')
  if (bill && charge && (charge.amountMicros !== bill.micros || charge.currency !== 'USD' || charge.providerBillId !== bill.id)) throw new Error('Conflicting actual cost')
  const actual = bill && !charge ? [db.insert(videoProviderCosts).values({ id: `cost_${attempt.id}_actual`, attemptId: attempt.id,
    providerId: attempt.providerId, costKind: 'actual', amountMicros: bill.micros, currency: 'USD', amountUnit: 'micro',
    providerBillId: bill.id, source: evidence, observedAt: now, createdAt: now })] : []
  const append = sql`json_insert(coalesce(recovery_metadata,'{}'), '$.reviews', json('[]'), '$.reviews[#]', json(${audit}))`
  if (action === 'record-cost') {
    const noted = db.update(videoAttempts).set({ recoveryMetadata: sql`json_set(${append}, '$.awaitingBill', 0)`, updatedAt: now,
      attemptNumber: sql`case when exists (select 1 from video_generations where id=${taskId} and status_version=${version}
        and status in ('failed','succeeded')) then attempt_number else -1 end` }).where(eq(videoAttempts.id, attempt.id))
    if (await commitVideoBatch(db, [...actual, noted]) !== 'ok') throw new Error('Conflicting bill or task state. Inspect again.')
    return inspectReview(db, taskId, now)
  }
  const lease = { owner: 'video-review', token: crypto.randomUUID(), until: new Date(now.getTime() + 120_000) }
  if (!await claimAttempt(db, attempt.id, lease, now, version)) throw new Error('Task has a live lease or changed. Inspect again.')
  try {
    const task = (await readGeneration(db, taskId))!
    // Retention removes the short-lived CDN descriptor. The original storage checkpoint survives.
    const storing = typeof attempt.storageStartedAtMs === 'number'
    // A released storage slot must still fit the environment cap before it becomes active again.
    const slotAvailable = sql`(select count(*) from video_generations g where g.id != ${taskId} and ${occupiesSlot}) < ${maxConcurrent}`
    const withBillState = sql`json_set(${append}, '$.awaitingBill', ${attempt.requestId && !charge && !bill ? 1 : 0})`
    const note = db.update(videoAttempts).set({ updatedAt: now,
      recoveryMetadata: action === 'recover' ? sql`json_set(${withBillState}, '$.pollCount', 0, '$.storageCount', 0, '$.storageRecoveryStartedAtMs', ${storing ? now.getTime() : null})`
        : withBillState,
      attemptNumber: sql`case when ${attemptFence(lease, secondsOf(now))} and ${action === 'recover' ? slotAvailable : sql`1`}
        then attempt_number else -1 end`,
    }).where(eq(videoAttempts.id, attempt.id))
    if (action === 'recover') {
      const next = storing ? 'store_output' : 'poll_status'
      const advanced = generationAdvanceStatement(db, { generationId: taskId, userId: task.userId, fromStatus: 'needs_review', expectedVersion: version,
        event: storing ? 'provider_completed' : 'recovered_accepted', now, attemptId: attempt.id, lease,
        ...(!storing ? { recoveryDeadline: new Date(now.getTime() + 10 * 60_000) } : {}) })
      const result = await commitVideoBatch(db, [note, advanced, outboxInsert(db, { id: `obx_${crypto.randomUUID()}`, generationId: taskId,
        eventType: next, attemptId: attempt.id, notBefore: now, now }), releaseAttemptStatement(db, attempt.id, lease, now)])
      if (result !== 'ok') throw new Error('Recovery busy or concurrent limit reached. Inspect again.')
    } else {
      const event = action === 'resolve-absent' ? 'recovery_confirmed_absent' : action === 'resolve-output-lost' ? 'storage_irrecoverable' : 'provider_failed'
      const result = await returnCreditsForFailedGeneration(db, { userId: task.userId, generationId: taskId, operationId: videoReturnOperationKey(taskId),
        event, expectedVersion: version, leaseOwner: lease.owner, leaseToken: lease.token, errorCode: event, nowMs: now.getTime(), attemptId: attempt.id,
        evidenceId: evidence, ...(attempt.requestId ? { providerRequestId: attempt.requestId } : {}), composeBefore: [note, ...actual,
          settlementEvidenceUpdate(db, { attemptId: attempt.id, lease, event, evidenceId: evidence, providerRequestId: attempt.requestId, now })] })
      if (!result.ok) throw new Error(`Settlement refused: ${result.reason}`)
    }
  } finally {
    // Fenced release is harmless if the successful recovery batch already released the lease.
    await releaseAttemptLease(db, { attemptId: attempt.id, lease, now })
  }
  return inspectReview(db, taskId, now)
}
