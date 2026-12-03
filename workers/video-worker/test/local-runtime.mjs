import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { entitlementGrants, entitlementTransactions } from '../../../packages/data/src/schema/billing.ts'
import { readFileSync, realpathSync } from 'node:fs'
import { migrationFiles } from '../../../scripts/migrations.ts'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const require = createRequire(realpathSync(join(root, 'node_modules/wrangler/package.json')))
const { build } = require('esbuild')
export const { Miniflare } = require('miniflare')

export async function runtimeOptions(directory, { withApp = false, localWebEntry = false } = {}) {
  const bundle = await build({ entryPoints: [join(root, 'workers/video-worker/src/index.ts')],
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022', external: ['node:crypto', 'node:zlib'],
    write: false, tsconfig: join(root, 'tsconfig.video.json') })
  const shared = { modules: true, d1Databases: { DB: 'reliability' }, r2Buckets: { VIDEO_BUCKET: 'output' },
    compatibilityDate: '2026-07-28', compatibilityFlags: ['nodejs_compat'] }
  const web = { ...shared, name: 'web', script: 'export default { fetch() { return new Response("local only") } }',
    queueProducers: { VIDEO_QUEUE: 'reelbam-video-jobs' } }
  if (withApp) {
    const app = await build({ entryPoints: [join(root, localWebEntry ? 'scripts/video-local-web.mjs' : '.output/server/index.mjs')], bundle: true, format: 'esm',
      platform: 'browser', target: 'es2022', external: ['node:*', 'cloudflare:*'], write: false })
    Object.assign(web, { script: app.outputFiles[0].text, serviceBindings: { VIDEO_ENGINE: 'video' },
      assets: { directory: join(root, '.output/public'), binding: 'ASSETS', routerConfig: { has_user_worker: true } },
      bindings: { APP_ENVIRONMENT: 'development', ENABLE_REAL_VIDEO_GENERATION: 'false' },
      outboundService: () => new Response(null, { status: 403 }) })
  }
  return {
    d1Persist: join(directory, 'd1'), r2Persist: join(directory, 'r2'),
    workers: [
      web,
      { ...shared, name: 'video', script: bundle.outputFiles[0].text, bindings: { APP_ENVIRONMENT: 'test' },
        queueProducers: { VIDEO_QUEUE: 'reelbam-video-jobs' },
        queueConsumers: {
          'reelbam-video-jobs': { maxBatchTimeout: 0.01, maxRetries: 3, deadLetterQueue: 'reelbam-video-jobs-dlq' },
          'reelbam-video-jobs-dlq': { maxBatchTimeout: 0.01, maxRetries: 1 },
        } },
    ],
  }
}

export async function migrate(binding, beforeAssetMigration) {
  const files = migrationFiles()
  const assetMigration = files.indexOf('0006_input_asset_management.sql')
  for (const file of files.slice(0, assetMigration)) {
    for (const statement of readFileSync(join(root, 'drizzle', file), 'utf8').split('--> statement-breakpoint')) {
      if (statement.trim()) await binding.prepare(statement).run()
    }
  }
  await beforeAssetMigration?.()
  for (const file of files.slice(assetMigration)) {
    const migration = readFileSync(join(root, 'drizzle', file), 'utf8')
    await binding.batch(migration.split('--> statement-breakpoint').filter(sql => sql.trim()).map(sql => binding.prepare(sql)))
  }
}

export async function seed(database, quantity = 10, sourceId = 'runtime-test') {
  const now = new Date()
  const { users } = await import('../../../packages/data/src/schema/billing.ts')
  await database.insert(users).values({ id: 'runtime-user', clerkUserId: 'runtime-clerk', createdAt: now, updatedAt: now, lastSeenAt: now })
  await database.batch([
    database.insert(entitlementGrants).values({
      id: 'runtime-grant', userId: 'runtime-user', entitlementKey: 'credits', entitlementType: 'consumable',
      sourceType: 'promotion', sourceId, periodKey: 'once', grantedQuantity: quantity, remainingQuantity: quantity,
      effectiveAt: new Date(now.getTime() - 1000), status: 'active', createdAt: now, updatedAt: now,
    }),
    database.insert(entitlementTransactions).values({
      id: 'runtime-initial', userId: 'runtime-user', grantId: 'runtime-grant', transactionType: 'grant', quantity,
      sourceType: 'promotion', sourceId, balanceBefore: 0, balanceAfter: quantity,
      idempotencyKey: 'runtime-initial', createdAt: now,
    }),
  ])
}
