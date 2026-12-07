import { and, eq, isNull, sql } from 'drizzle-orm'
import type { CreditPackKey } from '../../../shared/billing-catalog'
import type { Database } from '@reelbam/data/client'
import { billingOrders, type OrderProductSnapshot } from '@reelbam/data/schema'
import { paidGenerationTerms } from '@reelbam/data/video/admission'
import { creationStatus } from '@reelbam/data/video/creations'
import { generationCatalog } from '@reelbam/video-core/catalog'
import { getPrivateTemplateConfig } from '../../templates/private'
import { isStripeCheckoutUrl, type StripeProvider } from '../../utils/zBilling/providers/stripe'
import { getTemplateById } from '../../../shared/templates'
import type { TemplatePurchase } from '../../../shared/creation'

export function generationPurchaseSlug(snapshot: Extract<OrderProductSnapshot, { productType: 'single_generation' }>) {
  return snapshot.templateSlug ?? getTemplateById(snapshot.generation?.templateId)?.slug
}

interface PurchaseSelection {
  /** Return page inspects exactly this order. The generator only uses preferredOrder to break ties. */
  orderId?: string
  preferredOrder?: string
  imageId?: string
}

export function templatePurchaseQuery(owner: string, slug: string, selection: PurchaseSelection = {}) {
  const config = getPrivateTemplateConfig(slug)
  const model = config && generationCatalog({}).models.providerModel(config.providerModelId)
  const matches = config && model ? paidGenerationTerms({ ...config, revision: model.revision, mode: config.generationMode,
    parameters: { ...model.execution?.generationDefaults, ...config.defaultParameters } }) : sql`0`
  // This selection also guards the Checkout INSERT against concurrent purchases.
  return sql`with candidates as (
    select o.id, o.created_at as created, o.status as paymentStatus,
      case when o.status = 'pending' and o.checkout_completed_at is null then o.checkout_idempotency_key end as resumeKey,
      o.provider_checkout_id as checkoutId, o.provider_checkout_url as checkoutUrl, o.checkout_expires_at as expires,
      case
        when e.consumed_generation_id is not null then 'consumed'
        when g.id is not null then 'reserved'
        when o.status = 'pending' then case when o.checkout_completed_at is null then 'pending' else 'confirming' end
        when o.fulfilled_at is null or e.order_id is null then 'confirming'
        when ${matches} then 'available' else 'unavailable' end as state,
      coalesce(g.id, e.consumed_generation_id) as taskId, g.status as taskStatus, g.provider_phase as phase,
      (select count(*) from video_generations failed where failed.entitlement_order_id = o.id and failed.status = 'failed') as failedAttempts,
      a.id as imageId, a.content_type as mimeType, a.byte_size as sizeBytes,
      json_extract(o.product_snapshot, '$.generation.normalizedInputs.imageAssetId') as originalImageId
    from billing_orders o left join generation_entitlements e on e.order_id = o.id
    left join video_generations g on g.entitlement_order_id = o.id and g.user_id = o.user_id and g.status != 'failed'
    left join video_assets a on a.id = json_extract(o.product_snapshot, '$.generation.normalizedInputs.imageAssetId')
      and a.user_id = o.user_id and a.kind = 'image' and a.status = 'available' and (a.expires_at is null or a.expires_at > unixepoch())
    where o.provider = 'stripe' and o.user_id = ${owner} and o.status in ('pending','paid')
      and json_extract(o.product_snapshot, '$.productType') = 'single_generation'
      and (json_extract(o.product_snapshot, '$.templateSlug') = ${slug}
        or (json_extract(o.product_snapshot, '$.templateSlug') is null
          and json_extract(o.product_snapshot, '$.generation.templateId') = ${config?.templateId ?? null}))
      and ${selection.orderId ? sql`o.id = ${selection.orderId}` : sql`e.consumed_generation_id is null`}
  )
  select *, count(*) filter (where state = 'available') over () as availableCount from candidates
  order by case when state = 'reserved' then 0 when state = 'available' then 1 when paymentStatus = 'paid' and state = 'confirming' then 2
    when state = 'confirming' or (state = 'pending' and checkoutId is null) then 3 when state = 'pending' then 4 else 5 end,
    (id = ${selection.preferredOrder ?? ''}) desc,
    case when imageId = ${selection.imageId ?? ''} then 0 when imageId is null or failedAttempts > 0 then 1 else 2 end,
    created, id limit 1`
}

type PurchaseRow = Pick<TemplatePurchase, 'state' | 'availableCount' | 'paymentStatus' | 'taskId' | 'resumeKey' | 'originalImageId' | 'failedAttempts'> & {
  id: string, checkoutId: string | null, checkoutUrl: string | null, expires: number | null,
  taskStatus: Parameters<typeof creationStatus>[0] | null, phase: Parameters<typeof creationStatus>[1],
  imageId: string | null, mimeType: string, sizeBytes: number,
}

export async function recordCheckoutStatus(db: Database, owner: string, id: string, sessionId: string, status: 'expired' | 'complete') {
  const now = new Date()
  await db.update(billingOrders).set(status === 'expired' ? { status: 'expired', expiredAt: now, updatedAt: now }
    : { checkoutCompletedAt: now, updatedAt: now }).where(and(eq(billingOrders.userId, owner), eq(billingOrders.id, id),
    eq(billingOrders.providerCheckoutId, sessionId), eq(billingOrders.status, 'pending'), isNull(billingOrders.checkoutCompletedAt)))
}

type CheckoutRow = Pick<PurchaseRow, 'id' | 'checkoutId' | 'checkoutUrl' | 'expires' | 'resumeKey'>

async function readWithVerifiedCheckout<T extends CheckoutRow>(db: Database, owner: string, read: () => Promise<T | undefined>,
  sessionStatus?: StripeProvider['sessionStatus']) {
  let row = await read()
  if (!row?.resumeKey || !row.checkoutId || !sessionStatus) return { row, resumeKey: null }
  const sessionId = row.checkoutId
  const status = await sessionStatus(sessionId, row.id, row.checkoutUrl).catch(() => null)
  if (status === 'expired' || status === 'complete') await recordCheckoutStatus(db, owner, row.id, sessionId, status)
  // Re-read after Stripe. A webhook, another purchase or a booking may have changed the winner.
  row = await read()
  if (!row) return { row, resumeKey: null }
  const open = status === 'open' && row.checkoutId === sessionId && row.checkoutUrl && isStripeCheckoutUrl(row.checkoutUrl)
    && row.expires && row.expires * 1000 > Date.now()
  return { row, resumeKey: open ? row.resumeKey : null }
}

export async function findTemplatePurchase(db: Database, owner: string, slug: string, selection: string | PurchaseSelection = {},
  sessionStatus?: StripeProvider['sessionStatus']): Promise<TemplatePurchase | null> {
  const query = templatePurchaseQuery(owner, slug, typeof selection === 'string' ? { orderId: selection } : selection)
  const { row, resumeKey } = await readWithVerifiedCheckout(db, owner, () => db.get<PurchaseRow>(query), sessionStatus)
  if (!row) return null
  return { orderId: row.id, state: row.state, paymentStatus: row.paymentStatus, availableCount: row.availableCount,
    taskId: row.taskId, taskStatus: row.taskStatus ? creationStatus(row.taskStatus, row.phase) : null,
    image: row.imageId ? { id: row.imageId, mimeType: row.mimeType, sizeBytes: row.sizeBytes } : null,
    failedAttempts: row.failedAttempts, imageRequired: !!row.imageId && row.failedAttempts === 0,
    originalImageId: row.originalImageId, resumeKey }
}

// A top-up started from a template can be resumed even after closing the original tab.
export function pendingTopUpQuery(owner: string, slug: string) {
  return sql`select id, provider_checkout_id as checkoutId, provider_checkout_url as checkoutUrl, checkout_expires_at as expires,
    json_extract(product_snapshot, '$.productKey') as productKey,
    case when status = 'pending' and checkout_completed_at is null then checkout_idempotency_key end as resumeKey from billing_orders
    where user_id = ${owner} and provider = 'stripe' and status in ('pending','paid') and fulfilled_at is null
      and json_extract(product_snapshot, '$.productType') = 'credit_pack'
      and json_extract(product_snapshot, '$.returnTemplateSlug') = ${slug}
    order by created_at desc, id limit 1`
}

export async function findPendingTopUp(db: Database, owner: string, slug: string, sessionStatus?: StripeProvider['sessionStatus']) {
  const query = pendingTopUpQuery(owner, slug)
  const { row, resumeKey } = await readWithVerifiedCheckout(db, owner,
    () => db.get<CheckoutRow & { productKey: CreditPackKey }>(query), sessionStatus)
  return row ? { id: row.id, productKey: row.productKey, resumeKey } : null
}
