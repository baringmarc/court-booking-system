// H21: helpers for sharing one local Supabase stack across several worktrees.
// - the machine-wide lock key (scripts/with-lock.mjs), from supabase/config.toml's project_id
// - the local migrations check (scripts/local-migrations-check.mjs): HEAD's migrations folder vs the local database

import { join } from 'node:path'

/** The top-level `project_id = "…"` of a supabase/config.toml, or null. Commented lines don't count. */
export function readProjectId(configToml) {
  for (const raw of configToml.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('[')) return null // past the top level
    const m = /^project_id\s*=\s*"([^"]*)"/.exec(line)
    if (m) return m[1]
  }
  return null
}

/** The lock file for a project: one per project id per machine, so every worktree of that project shares it. */
export function lockPathFor(projectId, tmpDir) {
  const safe = String(projectId).replace(/[^A-Za-z0-9._-]/g, '_')
  return join(tmpDir, `plotline-local-stack-${safe}.lock`)
}

const VERSION_FILE = /^(\d+)_.+\.sql$/

/** Leading versions of `<digits>_<name>.sql` file names, sorted ascending; other names are ignored. */
export function versionsFromFilenames(names) {
  return uniqueSorted(names.map((n) => VERSION_FILE.exec(n)?.[1]).filter(Boolean))
}

/** missing = in the folder at HEAD but not applied locally; extra = applied locally but not in the folder. */
export function compareMigrations(localVersions, appliedVersions) {
  const local = new Set(localVersions)
  const applied = new Set(appliedVersions)
  const missing = uniqueSorted([...local].filter((v) => !applied.has(v)))
  const extra = uniqueSorted([...applied].filter((v) => !local.has(v)))
  return { ok: missing.length === 0 && extra.length === 0, missing, extra }
}

export function formatMigrationReport({ ok, missing, extra }) {
  if (ok) return '[local-migrations] Local database is in sync with supabase/migrations.'
  const lines = ['[local-migrations] The local database does not match this branch\'s supabase/migrations:']
  if (missing.length) {
    lines.push(`  Missing locally (${missing.length}): ${missing.join(', ')}`)
    lines.push('  Fix: npx supabase migration up --local')
  }
  if (extra.length) {
    lines.push(`  Applied locally but not on this branch (${extra.length}): ${extra.join(', ')}`)
    lines.push('  These come from another worktree\'s branch, which shares this local stack (docs/ops/LOCAL-STACK.md).')
    lines.push('  Fix: wait for that worktree\'s runs to finish, then `npm run db:reset:local` here (the other worktree re-applies its own with `npx supabase migration up --local` or a reset from its branch).')
  }
  return lines.join('\n')
}

/** Who holds the lock, for the "Waiting for another run to finish" message. */
export function describeHolder(holder) {
  const parts = [`${holder.cmd ?? 'unknown command'} (pid ${holder.pid ?? '?'}`]
  if (holder.since) parts.push(`, since ${holder.since}`)
  if (holder.worktree) parts.push(`, worktree ${holder.worktree}`)
  return parts.join('') + ')'
}

function uniqueSorted(xs) {
  return [...new Set(xs)].sort()
}
