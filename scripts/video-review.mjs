import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { getPlatformProxy } from 'wrangler'
import { createDatabase } from '@reelbam/data/client'
import { applyReview, inspectReview } from '@reelbam/data/video/review'
import { generationBudget } from '@reelbam/video-core/test-access'

const options = Object.fromEntries(['env', 'task', 'confirm', 'actor', 'reason', 'evidence', 'request-id', 'bill', 'actual-micros', 'persist-to'].map(k => [k, { type: 'string' }]))
const { positionals, values } = parseArgs({ options, allowPositionals: true })
const [action = 'inspect'] = positionals
const target = values.env, taskId = values.task
if (positionals.length > 1 || !['inspect', 'recover', 'resolve-absent', 'resolve-failed', 'resolve-output-lost', 'record-cost'].includes(action)
  || !['local', 'preview', 'production'].includes(target) || !/^gen_[\w-]{1,100}$/.test(taskId ?? '') || (values['persist-to'] && target !== 'local')) {
  throw new Error('Usage: pnpm video:review [inspect|recover|resolve-absent|resolve-failed|resolve-output-lost|record-cost] --env local|preview|production --task gen_...')
}
const config = async path => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8'))
const web = await config(target === 'preview' ? 'wrangler.preview.jsonc' : target === 'local' ? 'wrangler.video-local.jsonc' : 'wrangler.jsonc')
const video = await config('workers/video-worker/wrangler.jsonc')
const binding = web.d1_databases.find(db => db.binding === 'DB')
const peer = (target === 'preview' ? video.env.preview : video).d1_databases.find(db => db.binding === 'DB')
if (!binding?.database_id || binding.database_id !== peer?.database_id || binding.database_name !== peer.database_name
  || (target !== 'local' && (binding.database_id.startsWith('00000000-')
    || (await config(target === 'preview' ? 'wrangler.jsonc' : 'wrangler.preview.jsonc')).d1_databases.some(db => db.database_id === binding.database_id)))) throw new Error('Unsafe or mismatched D1 target')
const directory = await mkdtemp(join(tmpdir(), 'reelbam-review-'))
let platform
try {
  // Only D1 is bound to the operator process. The existing consumer owns provider and R2 work.
  const path = join(directory, 'wrangler.json')
  await writeFile(path, JSON.stringify({ name: 'reelbam-review', compatibility_date: web.compatibility_date,
    ...(web.account_id ? { account_id: web.account_id } : {}), d1_databases: [{ ...binding, remote: target !== 'local' }] }))
  platform = await getPlatformProxy({ configPath: path, envFiles: [], remoteBindings: target !== 'local',
    persist: target === 'local' ? { path: resolve(values['persist-to'] ?? '.wrangler/state/video-local', 'v3') } : false })
  const db = createDatabase(platform.env.DB)
  const inspected = await inspectReview(db, taskId)
  const prefix = `${target}:${binding.database_id}:${taskId}:`
  const confirmation = prefix + inspected.version
  console.log(JSON.stringify({ target, database: binding.database_name, confirmation, ...inspected }, null, 2))
  if (action !== 'inspect') {
    const version = Number(values.confirm?.slice(prefix.length))
    if (!Number.isSafeInteger(version) || version < 1 || values.confirm !== prefix + version) {
      throw new Error('Supply --confirm from inspection of this environment and task')
    }
    if (values['actual-micros'] !== undefined && !/^\d+$/.test(values['actual-micros'])) throw new Error('Specify integer USD micros')
    const result = await applyReview(db, { taskId, version, action, actor: values.actor, reason: values.reason, evidence: values.evidence,
      requestId: values['request-id'], ...(values.bill || values['actual-micros'] !== undefined ? { bill: { id: values.bill, micros: Number(values['actual-micros']) } } : {}) },
    generationBudget(web.vars).maxConcurrent)
    console.log(JSON.stringify(result, null, 2))
  }
} finally {
  try { await platform?.dispose() } finally { await rm(directory, { recursive: true, force: true }) }
}
