import { and, asc, eq, inArray, lte, or, sql } from 'drizzle-orm'
import { videoAttempts, videoGenerations } from '../schema/video.ts'
import { readAssetByKey } from './rows.ts'
import type { VideoEngineDeps } from './engine.ts'

const RETENTION_MS = 24 * 60 * 60_000

/** Review retains final objects as evidence. Its lease-scoped staging files can expire. */
export async function cleanupTerminalObjects(deps: VideoEngineDeps, now: Date): Promise<void> {
  if (!deps.store.list) return
  const cutoff = new Date(now.getTime() - RETENTION_MS)
  const rows = await deps.database.select({ attempt: videoAttempts, status: videoGenerations.status, version: videoGenerations.statusVersion }).from(videoAttempts)
    .innerJoin(videoGenerations, eq(videoAttempts.generationId, videoGenerations.id))
    .where(or(and(inArray(videoGenerations.status, ['succeeded', 'failed']), lte(videoGenerations.terminalAt, cutoff)),
      and(eq(videoGenerations.status, 'needs_review'), lte(videoGenerations.errorAt, cutoff))))
    .orderBy(asc(sql`coalesce(json_extract(${videoAttempts.recoveryMetadata}, '$.cleanupCheckedAtMs'), 0)`), asc(videoAttempts.id))
    .limit(deps.limits?.maintenanceLimit ?? 20)
  for (const { attempt, status, version } of rows) {
    const cursor = attempt.recoveryMetadata?.cleanupScope === status ? attempt.recoveryMetadata?.cleanupCursor : undefined
    const prefix = `private/${deps.environment}/generations/${attempt.generationId}/attempts/${attempt.id}/` + (status === 'needs_review' ? 'tmp/' : '')
    const page = await deps.store.list(prefix, 100, typeof cursor === 'string' ? cursor : undefined)
    for (const object of page.objects) {
      if (!object.key.startsWith(prefix) || object.uploadedAtMs > cutoff.getTime()) continue
      if (!(await readAssetByKey(deps.database, object.key))) await deps.store.delete(object.key)
    }
    // Keep a durable cursor, and merge rather than replacing provider metadata.
    await deps.database.update(videoAttempts).set({
      recoveryMetadata: sql`json_set(json_remove(coalesce(${videoAttempts.recoveryMetadata}, '{}'), '$.remoteOutput'),
        '$.cleanupScope', ${status}, '$.cleanupCursor', ${page.cursor ?? null}, '$.cleanupCheckedAtMs', ${now.getTime()})`,
    }).where(and(eq(videoAttempts.id, attempt.id), sql`exists (select 1 from video_generations g
      where g.id = ${attempt.generationId} and g.status = ${status} and g.status_version = ${version})`))
  }
}
