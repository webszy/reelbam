import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const migrationsDir = fileURLToPath(new URL('../drizzle/', import.meta.url))

export function migrationFiles(directory = migrationsDir): string[] {
  const journal = JSON.parse(readFileSync(join(directory, 'meta/_journal.json'), 'utf8'))
  const files: string[] = journal.entries.map(({ idx, tag }: { idx: number, tag: string }, index: number) => {
    if (idx !== index || !tag.startsWith(`${String(index).padStart(4, '0')}_`)) throw new Error('Invalid migration journal order')
    return `${tag}.sql`
  })
  const disk = readdirSync(directory).filter(name => name.endsWith('.sql')).sort()
  if (!files.length || JSON.stringify(files) !== JSON.stringify(disk)) throw new Error('Migration SQL files disagree with Drizzle journal')
  return files
}

export function checkAppliedMigrations(applied: string[], expected = migrationFiles()) {
  if (applied.length === expected.length && applied.every((file, index) => file === expected[index])) return
  const missing = expected.filter(file => !applied.includes(file))
  throw new Error(missing.length ? `Missing D1 migrations: ${missing.join(', ')}` : 'D1 migration history differs from this checkout')
}
