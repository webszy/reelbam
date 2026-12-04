import { sql } from 'drizzle-orm'
import type { CreditPackKey } from '../../../shared/billing-catalog'
import type { Database } from '@reelbam/data/client'
import type { TemplatePurchase } from '../../../shared/creation'

// Also used inside the checkout INSERT. An open order keeps its identity across tabs and browser restarts.
export function templatePurchaseQuery(owner: string, slug: string, orderId?: string) {
  return sql`select o.id, o.status, o.checkout_idempotency_key as resumeKey, o.fulfilled_at as fulfilled,
      e.order_id as issued, e.consumed_generation_id as consumed, g.id as task,
      not exists (select 1 from video_generations failed where failed.entitlement_order_id = o.id and failed.status = 'failed') as initialUse,
      a.id as imageId, a.content_type as mimeType, a.byte_size as sizeBytes,
      json_extract(o.product_snapshot, '$.generation.normalizedInputs.imageAssetId') as originalImageId
    from billing_orders o left join generation_entitlements e on e.order_id = o.id
    left join video_generations g on g.entitlement_order_id = o.id and g.user_id = o.user_id and g.status != 'failed'
    left join video_assets a on a.id = json_extract(o.product_snapshot, '$.generation.normalizedInputs.imageAssetId')
      and a.user_id = o.user_id and a.kind = 'image' and a.status = 'available' and (a.expires_at is null or a.expires_at > unixepoch())
    where o.provider = 'stripe' and o.user_id = ${owner} and o.status in ('pending','paid')
      and json_extract(o.product_snapshot, '$.productType') = 'single_generation'
      and json_extract(o.product_snapshot, '$.templateSlug') = ${slug}
      and ${orderId ? sql`o.id = ${orderId}` : sql`e.consumed_generation_id is null`}
    order by (o.status = 'paid') desc, (g.id is null) desc, o.created_at asc, o.id asc limit 1`
}

export async function findTemplatePurchase(db: Database, owner: string, slug: string, orderId?: string): Promise<TemplatePurchase | null> {
  const row = await db.get<{ id: string, status: string, fulfilled: number | null, issued: string | null,
    task: string | null, consumed: string | null, resumeKey: string | null, originalImageId: string | null,
    initialUse: number, imageId: string | null, mimeType: string, sizeBytes: number }>(templatePurchaseQuery(owner, slug, orderId))
  if (!row) return null
  const state = row.status === 'pending' ? 'pending' : !row.fulfilled || !row.issued ? 'confirming'
    : row.consumed ? 'consumed' : row.task ? 'reserved' : 'available'
  return { orderId: row.id, state, taskId: row.task ?? row.consumed,
    image: row.imageId ? { id: row.imageId, mimeType: row.mimeType, sizeBytes: row.sizeBytes } : null,
    imageRequired: !!row.imageId && !!row.initialUse, originalImageId: row.originalImageId, resumeKey: state === 'pending' ? row.resumeKey : null }
}

// A top-up started from a template can be resumed even after closing the original tab.
export function pendingTopUpQuery(owner: string, slug: string) {
  return sql`select id, json_extract(product_snapshot, '$.productKey') as productKey,
    case when status = 'pending' then checkout_idempotency_key end as resumeKey from billing_orders
    where user_id = ${owner} and provider = 'stripe' and status in ('pending','paid') and fulfilled_at is null
      and json_extract(product_snapshot, '$.productType') = 'credit_pack'
      and json_extract(product_snapshot, '$.returnTemplateSlug') = ${slug}
    order by created_at desc, id limit 1`
}

export async function findPendingTopUp(db: Database, owner: string, slug: string) {
  return (await db.get<{ id: string, productKey: CreditPackKey, resumeKey: string | null }>(pendingTopUpQuery(owner, slug))) ?? null
}
