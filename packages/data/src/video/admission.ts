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

export function bookingAllowed(booking: AdmissionQuote, now: Date) {
  const { estimatedCostMicros: estimate, budget } = booking
  const start = Math.floor(now.getTime() / 86_400_000) * 86400
  const active = sql`status in ('queued','submitting','submission_unknown','processing','storing','needs_review')`
  return sql`${estimate} between 1 and ${budget.maxTaskMicros}
    and (select count(*) from video_generations where estimated_cost_micros is not null and ${active}) < ${budget.maxConcurrent}
    and (select coalesce(sum(estimated_cost_micros), 0) from video_generations g
      where estimated_cost_micros is not null and (${active} or
        (coalesce(terminal_at, created_at) >= ${start} and
          (status = 'succeeded' or exists (select 1 from video_attempts a
            where a.generation_id = g.id and a.acceptance_status in ('accepted','unknown'))))))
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
