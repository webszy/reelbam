import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkAppliedMigrations, migrationFiles, migrationsDir } from './migrations.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const [target, ...args] = process.argv.slice(2)
if (!['local', 'preview', 'production'].includes(target) || (args.length && !(target === 'local' && args.length === 2 && args[0] === '--persist-to'))) {
  throw new Error('Specify local [--persist-to DIRECTORY], preview or production')
}
const webPath = target === 'preview' ? 'wrangler.preview.jsonc' : target === 'local' ? 'wrangler.video-local.jsonc' : 'wrangler.jsonc'
const videoPath = 'workers/video-worker/wrangler.jsonc'
const config = path => JSON.parse(readFileSync(resolve(root, path), 'utf8'))
const binding = config => config.d1_databases?.find(db => db.binding === 'DB')
const web = config(webPath), video = config(videoPath)
const db = binding(web), peer = binding(target === 'preview' ? video.env.preview : video)
if (!db?.database_id || !db.database_name || db.database_id !== peer?.database_id || db.database_name !== peer.database_name
  || [ [webPath, db], [videoPath, peer] ].some(([path, d]) => resolve(root, dirname(path), d.migrations_dir) !== resolve(migrationsDir))) {
  throw new Error('Web and Video must bind the same D1 and migration directory')
}
if (target !== 'local' && (db.database_id === '00000000-0000-0000-0000-000000000000'
  || binding(config('wrangler.jsonc')).database_id === binding(config('wrangler.preview.jsonc')).database_id)) {
  throw new Error('Configure distinct, non-placeholder D1 targets before deployment')
}
const expected = migrationFiles()
// Read-only SQL also catches a ledger that claims the media migration ran on an incompatible schema.
const command = "SELECT name FROM d1_migrations ORDER BY id; PRAGMA table_info('video_assets')"
const result = JSON.parse(execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'DB',
  '--config', webPath, target === 'local' ? '--local' : '--remote',
  ...(target === 'local' && !args.length ? ['--persist-to', '.wrangler/state/video-local'] : args), '--json', '--command', command],
{ cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }))
if (result.length !== 2 || !result.every(item => item.success === true)) throw new Error('D1 migration inspection failed')
checkAppliedMigrations(result[0].results.map(row => row.name), expected)
const availability = result[1].results.find(column => column.name === 'output_unavailable')
if (availability?.type.toLowerCase() !== 'integer' || availability.notnull !== 1 || !/^(0|false)$/i.test(availability.dflt_value)) {
  throw new Error('D1 video_assets.output_unavailable disagrees with the schema')
}
console.log(`${target} / ${db.database_name}: both Workers match ${expected.at(-1)}`)
