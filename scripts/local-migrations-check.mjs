#!/usr/bin/env node
// H21: fails fast when the LOCAL database's applied migrations don't match supabase/migrations at HEAD.
// Several worktrees share one local Supabase stack, so another branch's reset or migrations can leave this
// branch's tests running against the wrong schema. `npm run test:e2e` and `npm run test:db` run this first,
// inside scripts/with-lock.mjs.
//
//   node scripts/local-migrations-check.mjs [--pending-ok] [--then <command> [args…]]
//
// --pending-ok: missing versions are fine (test:db applies pending migrations itself); extra ones still fail.
// --then: after a passing check, run that command (args npm appends land on it) and exit with its code.
// Read-only. Exit 0 in sync, 1 out of sync, 2 when the local database can't be reached.

import { spawn, spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compareMigrations, formatMigrationReport, readProjectId, versionsFromFilenames } from './lib/local-stack.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const thenAt = argv.indexOf('--then')
const own = thenAt === -1 ? argv : argv.slice(0, thenAt)
const then = thenAt === -1 ? [] : argv.slice(thenAt + 1)
const pendingOk = own.includes('--pending-ok')
const projectId = readProjectId(readFileSync(join(root, 'supabase', 'config.toml'), 'utf8')) ?? 'court-booking-system'
const container = `supabase_db_${projectId}`

const local = versionsFromFilenames(readdirSync(join(root, 'supabase', 'migrations')))
const query = spawnSync(
  'docker',
  ['exec', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c',
    'select version from supabase_migrations.schema_migrations order by version'],
  { encoding: 'utf8' },
)
if (query.error || query.status !== 0) {
  const detail = (query.error?.message ?? query.stderr ?? '').trim()
  if (/schema_migrations" does not exist/.test(detail)) {
    // A fresh database with no migrations applied yet: everything is pending.
    report(compareMigrations(local, []))
  } else if (pendingOk) {
    // test:db starts the local database itself when it's down; it checks nothing more here.
    console.log(`[local-migrations] Local database (${container}) not reachable yet; skipping the check (test:db starts it).`)
    pass()
  } else {
    console.error(`[local-migrations] Could not read the local database (${container}). Is it up? npx supabase start`)
    if (detail) console.error(detail)
    process.exit(2)
  }
} else {
  report(compareMigrations(local, query.stdout.split('\n').map((s) => s.trim()).filter(Boolean)))
}

function report(result) {
  const effective = pendingOk ? { ...result, missing: [], ok: result.extra.length === 0 } : result
  if (!effective.ok) {
    console.error(formatMigrationReport(effective))
    process.exit(1)
  }
  if (pendingOk && result.missing.length) {
    console.log(`[local-migrations] ${result.missing.length} pending migration(s) to apply: ${result.missing.join(', ')}`)
  } else {
    console.log(formatMigrationReport(effective))
  }
  pass()
}

function pass() {
  if (then.length === 0) process.exit(0)
  const child = spawn(then[0], then.slice(1), { stdio: 'inherit' })
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig)) // with-lock forwards these here
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
  child.on('error', (e) => {
    console.error(`[local-migrations] ${e.message}`)
    process.exit(1)
  })
}
