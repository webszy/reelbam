import { ProviderRouter, RoutingError } from '@reelbam/video-core/router'
import { validateGenerationInput, VideoValidationError } from '@reelbam/video-core/validation'
import type { ModelRegistry } from '@reelbam/video-core/model-registry'
import type { ProviderRegistry } from '@reelbam/video-core/providers/registry'
import type { GenerationInput } from '@reelbam/video-contracts'
import type { RouteSnapshot } from '@reelbam/video-contracts/internal'
import { ProviderError } from '@reelbam/video-core/provider'
import type { Database } from '@reelbam/data/client'
import {
  canonicalizeGenerationInput,
  hashCanonicalInput,
  parseCreditQuoteSnapshot,
  videoConsumeOperationKey,
} from '@reelbam/data/credits/contract'
import { commitConsumePlan, prepareConsumeCharge } from '@reelbam/data/credits/consume'
import { floorToSqliteMs, LedgerCommitUnknown } from '@reelbam/data/credits/runtime'
import { getAvailableCredits, listChargeCandidates, videoTestCreditPrefix } from '@reelbam/data/credits/spendable'
import { dispatchOutboxRow } from '@reelbam/data/video/dispatch'
import { generationInsert, outboxInsert } from '@reelbam/data/video/durable'
import type { VideoQueueSender } from '@reelbam/data/video/protocol'
import { readAsset, readGenerationByKey, readUser } from '@reelbam/data/video/rows'
import { hasBudget, type GenerationBooking } from '@reelbam/data/video/admission'
import { estimateSnapshotCost } from '@reelbam/video-core/pricing'
import type { GenerationFunding } from '../../../shared/creation'
import { createHash } from 'node:crypto'

export function templateRequestHash(slug: string, assetId: string, funding?: GenerationFunding) {
  return createHash('sha256').update(JSON.stringify(funding?.fundingSource === 'generate_once' ? [slug, assetId, 'generate_once', funding.entitlementId] : [slug, assetId])).digest('hex')
}

export interface CreateGenerationCommand {
  /** Trusted server identity. Callers must not copy this from a client body. */
  readonly userId: string
  readonly idempotencyKey: string
  readonly input: unknown
  /** Server price snapshot. There is no separate client credit amount. */
  readonly quote: unknown
  readonly nowMs: number
  readonly deadlineAtMs: number
  readonly funding?: GenerationFunding
  readonly template?: GenerationBooking & { readonly routeSnapshot: RouteSnapshot }
}

export interface CreateGenerationDeps {
  readonly models: ModelRegistry
  readonly providers: ProviderRegistry
  readonly queue?: VideoQueueSender
  readonly workerId?: string
}

export type CreateGenerationResult =
  | {
    readonly ok: true
    readonly replay: boolean
    readonly generationId: string
    readonly status: string
    readonly canonicalInputHash: string
  }
  | { readonly ok: false, readonly reason: string }

/**
 * Create one queued generation, consume credits, and write the first outbox row
 * in the same database batch. Queue delivery happens after that commit.
 */
export async function createGeneration(
  database: Database,
  command: CreateGenerationCommand,
  deps: CreateGenerationDeps,
): Promise<CreateGenerationResult> {
  if (command.userId.trim() === '') return { ok: false, reason: 'user_not_found' }
  if (command.idempotencyKey.trim() === '' || command.idempotencyKey.length > 200) {
    return { ok: false, reason: 'invalid_input' }
  }
  // Replay depends on the original business input, never today's catalog,
  // price, asset availability, or a deadline supplied for another creation.
  let canonical: GenerationInput
  try {
    canonical = validateGenerationInput(command.input)
  }
  catch (error) {
    if (error instanceof VideoValidationError) return { ok: false, reason: 'invalid_input' }
    throw error
  }
  const canonicalHash = command.template && canonical.mode === 'image-to-video'
    ? templateRequestHash(command.template.templateSlug, canonical.imageAssetId, command.funding) : hashCanonicalInput(canonical)
  async function replayOrFailure(reason: string): Promise<CreateGenerationResult> {
    const current = await readGenerationByKey(database, command.userId, command.idempotencyKey)
    return current ? sameOrConflict(current.canonicalInputHash, canonicalHash, current.id, current.status) : { ok: false, reason }
  }
  const existing = await readGenerationByKey(database, command.userId, command.idempotencyKey)
  if (existing) return sameOrConflict(existing.canonicalInputHash, canonicalHash, existing.id, existing.status)
  const nowMs = floorToSqliteMs(command.nowMs)
  const deadlineMs = floorToSqliteMs(command.deadlineAtMs)
  if (nowMs === null || deadlineMs === null || deadlineMs <= nowMs) return { ok: false, reason: 'invalid_deadline' }
  const quote = parseCreditQuoteSnapshot(command.quote)
  if (!quote) return { ok: false, reason: 'invalid_quote' }
  let snapshot: RouteSnapshot
  try {
    snapshot = command.template?.routeSnapshot ?? new ProviderRouter(deps.models, deps.providers).select(canonical)
    if (command.template && (!snapshot.execution || !deps.providers.get(snapshot.providerId, snapshot.adapterVersion)
      || snapshot.template?.templateId !== command.template.templateId || snapshot.template.templateSlug !== command.template.templateSlug
      || snapshot.template.templateVersion !== command.template.templateVersion
      || canonicalizeGenerationInput(snapshot.input) !== canonicalizeGenerationInput(canonical))) return { ok: false, reason: 'invalid_input' }
  }
  catch (error) {
    if (error instanceof VideoValidationError) return { ok: false, reason: 'invalid_input' }
    if (error instanceof RoutingError) return { ok: false, reason: error.code }
    throw error
  }
  const user = await readUser(database, command.userId)
  if (!user) return { ok: false, reason: 'user_not_found' }
  const assetError = await rejectAssets(database, command.userId, snapshot, deps.models, new Date(nowMs))
  if (assetError) return assetError

  const now = new Date(nowMs)
  let booking: GenerationBooking | undefined
  if (snapshot.execution) {
    if (!command.template || canonical.mode !== 'image-to-video') return { ok: false, reason: 'template_required' }
    try {
      if (estimateSnapshotCost(snapshot) !== command.template.estimatedCostMicros) return { ok: false, reason: 'invalid_quote' }
      booking = command.template
    }
    catch { return { ok: false, reason: 'invalid_cost_rule' } }
    if (!await hasBudget(database, booking, now)) return replayOrFailure('test_limit_reached')
  }
  const generationId = `gen_${crypto.randomUUID()}`
  const outboxId = `obx_${crypto.randomUUID()}`
  const orderId = command.funding?.fundingSource === 'generate_once' ? command.funding.entitlementId : undefined
  if (command.funding && (!booking || (command.funding.fundingSource === 'generate_once'
    ? !orderId || quote.creditAmount !== 0 : quote.creditAmount < 1))) return { ok: false, reason: 'invalid_quote' }
  const grants = orderId ? [] : await listChargeCandidates(database, command.userId, now)
  const prepared = prepareConsumeCharge({
    userId: command.userId,
    generationId,
    operationId: videoConsumeOperationKey(generationId),
    creditAmount: quote.creditAmount,
    nowMs,
    generation: {
      userId: command.userId,
      status: 'queued',
      statusVersion: 1,
      quotedCredits: quote.creditAmount,
      quote,
    },
    grants: booking && !command.funding ? grants.filter(grant => grant.sourceType === 'promotion' && grant.sourceId.startsWith(videoTestCreditPrefix)) : grants,
  })
  if (!prepared.ok) return replayOrFailure(prepared.reason)

  const row = {
    id: generationId,
    userId: command.userId,
    idempotencyKey: command.idempotencyKey,
    ...(orderId ? { entitlementOrderId: orderId } : {}),
    canonicalInput: canonical,
    canonicalHash,
    route: snapshot,
    quote,
    deadlineAt: new Date(deadlineMs),
    now,
    ...(booking ? { booking } : {}),
  }
  try {
    const committed = await commitConsumePlan(database, prepared.plan, {
      composeBefore: [generationInsert(database, row)],
      composeAfter: [outboxInsert(database, {
        id: outboxId,
        generationId,
        eventType: 'start_submission',
        attemptId: null,
        notBefore: now,
        now,
      })],
    })
    if (!committed.ok) {
      const changedAsset = await rejectAssets(database, command.userId, snapshot, deps.models, now)
      if (changedAsset && !changedAsset.ok) return replayOrFailure(changedAsset.reason)
      const capped = booking && !await hasBudget(database, booking, now)
      if (capped) return replayOrFailure('test_limit_reached')
      if (orderId) return replayOrFailure('entitlement_unavailable')
      if (await getAvailableCredits(database, command.userId, now, !!booking && !command.funding) < quote.creditAmount) {
        return replayOrFailure('insufficient_credits')
      }
      return replayOrFailure(committed.reason)
    }
  }
  catch (error) {
    if (error instanceof LedgerCommitUnknown) {
      return replayOrFailure('commit_unknown')
    }
    throw error
  }

  if (deps.queue) {
    try {
      await dispatchOutboxRow({
        database,
        queue: deps.queue,
        workerId: deps.workerId ?? 'create-generation',
        nowMs,
      }, outboxId, now)
    }
    catch {
      // The outbox row remains the delivery source of truth.
    }
  }
  return { ok: true, replay: false, generationId, status: 'queued', canonicalInputHash: canonicalHash }
}

function sameOrConflict(savedHash: string, hash: string, generationId: string, status: string): CreateGenerationResult {
  if (savedHash !== hash) return { ok: false, reason: 'idempotency_conflict' }
  return { ok: true, replay: true, generationId, status, canonicalInputHash: hash }
}

async function rejectAssets(
  database: Database,
  userId: string,
  snapshot: RouteSnapshot,
  models: ModelRegistry,
  now: Date,
): Promise<CreateGenerationResult | null> {
  const input = snapshot.input
  if (input.mode === 'text-to-video') return null
  const image = await readAsset(database, input.imageAssetId)
  const imageError = assetProblem(image, userId, 'image')
  if (imageError) return imageError
  if (image?.expiresAt && image.expiresAt <= now) return { ok: false, reason: 'asset_not_available' }
  if (snapshot.execution) {
    if (!image?.width || !image.height) return { ok: false, reason: 'asset_not_available' }
    try {
      models.mappers.validate(snapshot, { id: image.id, userId, width: image.width, height: image.height,
        byteSize: image.byteSize, contentType: image.contentType })
    }
    catch (error) {
      if (error instanceof VideoValidationError || error instanceof ProviderError) return { ok: false, reason: 'invalid_input' }
      throw error
    }
  }
  if (input.mode === 'reference-to-video') {
    const video = await readAsset(database, input.referenceVideoAssetId)
    return assetProblem(video, userId, 'reference_video')
  }
  return null
}

function assetProblem(
  asset: { readonly userId: string | null, readonly kind: string, readonly status: string } | null,
  userId: string,
  kind: 'image' | 'reference_video',
): CreateGenerationResult | null {
  if (!asset || asset.userId !== userId) return { ok: false, reason: 'asset_not_owned' }
  if (asset.kind !== kind || asset.status !== 'available') return { ok: false, reason: 'asset_not_available' }
  return null
}
