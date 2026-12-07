import type { Database } from '../../database/client'
import type { EntitlementSnapshot, EntitlementSnapshotItem } from '../../types/billing'
import { assessImmutableCreditFulfillment, ensureImmutableOrderCreditGrant, readFulfillment } from '@reelbam/data/credits/fulfillment'

const PURCHASE_PERIOD_KEY = 'purchase'
const MS_PER_DAY = 24 * 60 * 60 * 1000

/**
 * D1/SQLite integer timestamps store whole seconds. Normalize before writing or
 * comparing so fulfillment verification does not fail on millisecond noise.
 */
export function toSqliteTimestamp(date: Date): Date {
  return new Date(Math.floor(date.getTime() / 1000) * 1000)
}

/** Expected grant row derived from a paid local order (deterministic identity). */
export interface ExpectedCreditGrant {
  id: string
  userId: string
  entitlementKey: string
  entitlementType: 'consumable'
  sourceType: 'order'
  sourceId: string
  periodKey: typeof PURCHASE_PERIOD_KEY
  grantedQuantity: number
  remainingQuantity: number
  effectiveAt: Date
  expiresAt: Date
  status: 'active'
}

/** Expected positive grant ledger row for the order-derived grant. */
export interface ExpectedCreditGrantTransaction {
  id: string
  userId: string
  grantId: string
  transactionType: 'grant'
  quantity: number
  sourceType: 'order'
  sourceId: string
  balanceBefore: 0
  balanceAfter: number
  idempotencyKey: string
}

export interface ExpectedOrderCreditFulfillment {
  grant: ExpectedCreditGrant
  transaction: ExpectedCreditGrantTransaction
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isInteger(value)
    && value > 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Stable grant primary key from the grant source tuple.
 * Must never be regenerated randomly across retries.
 */
export function buildOrderCreditGrantId(
  orderId: string,
  entitlementKey: string,
  periodKey: string = PURCHASE_PERIOD_KEY,
): string {
  return `eg:order:${orderId}:${entitlementKey}:${periodKey}`
}

/**
 * Stable grant-transaction identity + ledger idempotency key.
 */
export function buildOrderCreditGrantTransactionIds(
  orderId: string,
  entitlementKey: string,
  periodKey: string = PURCHASE_PERIOD_KEY,
): { id: string, idempotencyKey: string } {
  const base = `order:${orderId}:${entitlementKey}:${periodKey}:grant`
  return {
    id: `et:${base}`,
    idempotencyKey: `entitlement:${base}`,
  }
}

function parseSupportedCreditSnapshotItem(
  snapshot: unknown,
):
  | { ok: true, item: EntitlementSnapshotItem & {
    entitlement_key: 'credits'
    entitlement_type: 'consumable'
    quantity: number
    grant_cadence: 'purchase'
    expiration_policy: 'fixed_duration'
    duration_days: number
  } }
  | { ok: false, errorCode: string } {
  if (!Array.isArray(snapshot) || snapshot.length !== 1) {
    return { ok: false, errorCode: 'ENTITLEMENT_SNAPSHOT_INVALID' }
  }

  const raw = snapshot[0]
  if (!isRecord(raw)) {
    return { ok: false, errorCode: 'ENTITLEMENT_SNAPSHOT_INVALID' }
  }

  if (raw.entitlement_key !== 'credits') {
    return { ok: false, errorCode: 'ENTITLEMENT_SNAPSHOT_UNSUPPORTED' }
  }
  if (raw.entitlement_type !== 'consumable') {
    return { ok: false, errorCode: 'ENTITLEMENT_SNAPSHOT_UNSUPPORTED' }
  }
  if (raw.grant_cadence !== 'purchase') {
    return { ok: false, errorCode: 'ENTITLEMENT_SNAPSHOT_UNSUPPORTED' }
  }
  if (raw.expiration_policy !== 'fixed_duration') {
    return { ok: false, errorCode: 'ENTITLEMENT_SNAPSHOT_UNSUPPORTED' }
  }
  if (!isPositiveInteger(raw.quantity)) {
    return { ok: false, errorCode: 'ENTITLEMENT_SNAPSHOT_INVALID' }
  }
  if (!isPositiveInteger(raw.duration_days)) {
    return { ok: false, errorCode: 'ENTITLEMENT_SNAPSHOT_INVALID' }
  }

  return {
    ok: true,
    item: {
      entitlement_key: 'credits',
      entitlement_type: 'consumable',
      quantity: raw.quantity,
      grant_cadence: 'purchase',
      expiration_policy: 'fixed_duration',
      duration_days: raw.duration_days,
    },
  }
}

/**
 * Convert a paid local order's immutable snapshot into expected grant + ledger
 * descriptors. Provider payload fields must never control quantity or expiry.
 */
export function buildExpectedOrderCreditFulfillment(input: {
  orderId: string
  userId: string
  entitlementSnapshot: EntitlementSnapshot | unknown
  paidAt: Date
}):
  | { ok: true, fulfillment: ExpectedOrderCreditFulfillment }
  | { ok: false, errorCode: string } {
  const parsed = parseSupportedCreditSnapshotItem(input.entitlementSnapshot)
  if (!parsed.ok) {
    return parsed
  }

  if (!(input.paidAt instanceof Date) || Number.isNaN(input.paidAt.getTime())) {
    return { ok: false, errorCode: 'ENTITLEMENT_PAID_AT_INVALID' }
  }

  const paidAt = toSqliteTimestamp(input.paidAt)
  const { item } = parsed
  const quantity = item.quantity
  const grantId = buildOrderCreditGrantId(input.orderId, item.entitlement_key)
  const txIds = buildOrderCreditGrantTransactionIds(
    input.orderId,
    item.entitlement_key,
  )
  const expiresAt = toSqliteTimestamp(
    new Date(paidAt.getTime() + item.duration_days * MS_PER_DAY),
  )

  if (Number.isNaN(expiresAt.getTime())) {
    return { ok: false, errorCode: 'ENTITLEMENT_SNAPSHOT_INVALID' }
  }

  const grant: ExpectedCreditGrant = {
    id: grantId,
    userId: input.userId,
    entitlementKey: item.entitlement_key,
    entitlementType: 'consumable',
    sourceType: 'order',
    sourceId: input.orderId,
    periodKey: PURCHASE_PERIOD_KEY,
    grantedQuantity: quantity,
    remainingQuantity: quantity,
    effectiveAt: paidAt,
    expiresAt,
    status: 'active',
  }

  const transaction: ExpectedCreditGrantTransaction = {
    id: txIds.id,
    userId: input.userId,
    grantId,
    transactionType: 'grant',
    quantity,
    sourceType: 'order',
    sourceId: input.orderId,
    balanceBefore: 0,
    balanceAfter: quantity,
    idempotencyKey: txIds.idempotencyKey,
  }

  return {
    ok: true,
    fulfillment: { grant, transaction },
  }
}

/**
 * Confirm the immutable grant identity and original grant transaction.
 * Remaining and status may already have changed after consume, expiry, or refund.
 * A consumed grant with a missing original transaction is left for review.
 */
export async function ensureOrderCreditFulfillment(
  database: Database,
  fulfillment: ExpectedOrderCreditFulfillment,
): Promise<{ ok: true } | { ok: false, errorCode: string }> {
  const assessment = await ensureImmutableOrderCreditGrant(database, fulfillment)
  if (!assessment.ok) {
    return { ok: false, errorCode: assessment.errorCode }
  }
  return { ok: true }
}

/** A return-page read must never repair a missing grant or transaction. */
export async function readPurchasedCredits(database: Database, order: Parameters<typeof buildExpectedOrderCreditFulfillment>[0]) {
  const plan = buildExpectedOrderCreditFulfillment(order)
  if (!plan.ok) return null
  const facts = await readFulfillment(database, plan.fulfillment)
  const verified = assessImmutableCreditFulfillment({ ...facts, expectedGrant: plan.fulfillment.grant,
    expectedTransaction: plan.fulfillment.transaction })
  return verified.ok ? facts.transaction!.quantity : null
}
