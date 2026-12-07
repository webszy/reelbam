import type { GenerationMode, GenerationParameters } from '@reelbam/video-contracts'
import { and, eq, sql } from 'drizzle-orm'
import type { Database } from '../client.ts'
import { videoAssets } from '../schema/video.ts'

export interface GenerationBudget {
  readonly maxConcurrent: number
  readonly dailyMicros: number
  readonly maxTaskMicros: number
}

export interface GenerationBooking {
  readonly templateId: string
  readonly templateSlug: string
  readonly templateTitle: string
  readonly templateVersion: number
  readonly singlePriceCents: number
  readonly retailCurrency: string
  readonly estimatedCostMicros: number
  readonly budget: GenerationBudget
}

/** D1 evaluates these predicates again inside the same write transaction as the debit. */
type AdmissionQuote = Pick<GenerationBooking, 'estimatedCostMicros' | 'budget'>

// All expressions refer to video_generations AS g. Inspection and the atomic INSERT use the same predicates.
export const occupiesSlot = sql`g.estimated_cost_micros is not null and (
  g.status in ('queued','submitting','submission_unknown','processing','storing') or
  (g.status = 'needs_review' and exists (select 1 from video_attempts a where a.generation_id = g.id and
    (a.acceptance_status = 'unknown' or (a.acceptance_status = 'not_submitted' and
       (a.submitted_at is not null or json_extract(a.recovery_metadata,'$.phase') = 'dispatch_started'))
     or (a.acceptance_status = 'accepted' and coalesce(g.provider_phase,'') != 'COMPLETED'
       and json_extract(a.recovery_metadata,'$.storageStartedAtMs') is null)))))`

export function budgetExposure(now: Date) {
  const start = Math.floor(now.getTime() / 86_400_000) * 86400
  const actual = sql`(select sum(c.amount_micros) from video_provider_costs c join video_attempts a on a.id=c.attempt_id
    where a.generation_id=g.id and c.cost_kind='actual' and c.currency='USD')`
  const accepted = sql`exists (select 1 from video_attempts a where a.generation_id=g.id and a.acceptance_status in ('unknown','accepted'))`
  const awaitingBill = sql`exists (select 1 from video_attempts a where a.generation_id=g.id
    and json_extract(a.recovery_metadata,'$.awaitingBill')=1)`
  const billedToday = sql`exists (select 1 from video_provider_costs c join video_attempts a on a.id=c.attempt_id
    where a.generation_id=g.id and c.cost_kind='actual' and c.currency='USD' and c.observed_at>=${start})`
  return sql`case when g.estimated_cost_micros is null then 0
    when g.status not in ('failed','succeeded') then max(g.estimated_cost_micros,coalesce(${actual},0))
    when ${awaitingBill} and ${actual} is null then g.estimated_cost_micros
    when coalesce(g.terminal_at,g.created_at)>=${start} or ${billedToday} then coalesce(${actual},
      case when g.status='succeeded' or ${accepted} then g.estimated_cost_micros else 0 end)
    else 0 end`
}

export function bookingAllowed(booking: AdmissionQuote, now: Date) {
  const { estimatedCostMicros: estimate, budget } = booking
  return sql`${estimate} between 1 and ${budget.maxTaskMicros}
    and (select count(*) from video_generations g where ${occupiesSlot}) < ${budget.maxConcurrent}
    and (select coalesce(sum(${budgetExposure(now)}), 0) from video_generations g where g.estimated_cost_micros is not null)
      <= ${budget.dailyMicros - estimate}`
}

export function availableImage(userId: string, assetId: string, now: Date) {
  return and(eq(videoAssets.id, assetId), eq(videoAssets.userId, userId), eq(videoAssets.kind, 'image'),
    eq(videoAssets.status, 'available'), sql`(${videoAssets.expiresAt} is null or ${videoAssets.expiresAt} > ${Math.floor(now.getTime() / 1000)})`)
}

export async function hasBudget(database: Database, booking: AdmissionQuote, now: Date) {
  const row = await database.get<{ allowed: number }>(sql`select (${bookingAllowed(booking, now)}) as allowed`)
  return row?.allowed === 1
}

// Both the template read and the atomic booking use billing_orders AS o and generation_entitlements AS e.
export function paidGenerationTerms(terms: {
  templateId: string, templateVersion: number, modelId: string, providerModelId: string, revision: number,
  mode: GenerationMode, parameters: Partial<GenerationParameters>,
}) {
  const scope = sql`json_extract(o.product_snapshot, '$.generation')`
  const parameters = JSON.stringify(terms.parameters)
  return sql`o.status = 'paid' and o.paid_at is not null and o.fulfilled_at is not null
      and o.provider_order_id is not null and o.provider_checkout_id is not null
      and (o.provider_paid_amount = o.amount or (json_extract(o.product_snapshot, '$.managedPayments') = 1
        and o.provider_paid_amount > o.amount))
      and e.template_id = ${terms.templateId}
      and json_extract(o.product_snapshot, '$.productType') = 'single_generation'
      and json_extract(${scope}, '$.successfulGenerations') = 1
      and json_extract(${scope}, '$.templateId') = e.template_id
      and json_extract(${scope}, '$.templateVersion') = ${terms.templateVersion}
      and json_extract(${scope}, '$.modelId') = ${terms.modelId}
      and coalesce(json_extract(${scope}, '$.providerModelId'), ${terms.providerModelId}) = ${terms.providerModelId}
      and coalesce(json_extract(${scope}, '$.providerModelRevision'), ${terms.revision}) = ${terms.revision}
      and json_extract(${scope}, '$.generationMode') = ${terms.mode}
      and json_type(${scope}, '$.resolvedParameters') = 'object'
      and not exists (select key,type,value from json_each(${scope}, '$.resolvedParameters')
        except select key,type,value from json_each(${parameters}))
      and not exists (select key,type,value from json_each(${parameters})
        except select key,type,value from json_each(${scope}, '$.resolvedParameters'))`
}
