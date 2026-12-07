import { describe, it, expect } from 'vitest'
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join, resolve } from 'node:path'
import {
  readProjectId,
  lockPathFor,
  versionsFromFilenames,
  compareMigrations,
  formatMigrationReport,
  describeHolder,
} from './local-stack.mjs'

const repoRoot = resolve(__dirname, '..', '..')

describe('readProjectId (lock key)', () => {
  it('reads the top-level project_id', () => {
    expect(readProjectId('# header\nproject_id = "court-booking-system"\n\n[api]\nenabled = true\n')).toBe('court-booking-system')
  })

  it('ignores commented project_id lines', () => {
    const toml = '# project_id = "my-firebase-project"\n[api]\nenabled = true\n'
    expect(readProjectId(toml)).toBeNull()
  })

  it('prefers the real value over a commented one that comes first', () => {
    const toml = '# project_id = "commented"\nproject_id = "real-one"\n'
    expect(readProjectId(toml)).toBe('real-one')
  })

  it('returns null when absent', () => {
    expect(readProjectId('[api]\nenabled = true\n')).toBeNull()
  })

  it('reads the repo supabase/config.toml as court-booking-system', () => {
    expect(readProjectId(readFileSync(join(repoRoot, 'supabase', 'config.toml'), 'utf8'))).toBe('court-booking-system')
  })
})

describe('lockPathFor', () => {
  const dir = join(tmpdir(), 'some-dir')

  it('is absolute, inside tmpDir, named after the project id and ends in .lock', () => {
    const p = lockPathFor('court-booking-system', dir)
    expect(isAbsolute(p)).toBe(true)
    expect(p.startsWith(dir)).toBe(true)
    expect(basename(p)).toContain('court-booking-system')
    expect(p.endsWith('.lock')).toBe(true)
  })

  it('is the same for the same project id (two worktrees) and differs for different ids', () => {
    expect(lockPathFor('court-booking-system', dir)).toBe(lockPathFor('court-booking-system', dir))
    expect(lockPathFor('court-booking-system', dir)).not.toBe(lockPathFor('other-project', dir))
  })

  it('sanitises the project id to [A-Za-z0-9._-] in the file name', () => {
    const name = basename(lockPathFor('we ird/id:../x', dir))
    expect(name).toMatch(/^[A-Za-z0-9._-]+$/)
    expect(name.endsWith('.lock')).toBe(true)
    expect(lockPathFor('we ird/id:../x', dir).startsWith(dir)).toBe(true)
  })
})

describe('versionsFromFilenames', () => {
  it('returns the leading versions sorted ascending and ignores other files', () => {
    expect(
      versionsFromFilenames([
        '20261201091744_t37_1_extras.sql',
        '20260101000000_init.sql',
        'README.md',
        '.gitkeep',
        'notes_20261201.sql',
        '20260301_no_ext.txt',
      ]),
    ).toEqual(['20260101000000', '20261201091744'])
  })

  it('returns an empty list for no migrations', () => {
    expect(versionsFromFilenames([])).toEqual([])
  })
})

describe('compareMigrations', () => {
  it('equal sets are ok', () => {
    expect(compareMigrations(['1', '2'], ['2', '1'])).toEqual({ ok: true, missing: [], extra: [] })
  })

  it('reports missing (in folder, not applied locally)', () => {
    expect(compareMigrations(['20260101000000', '20260102000000'], ['20260101000000'])).toEqual({
      ok: false,
      missing: ['20260102000000'],
      extra: [],
    })
  })

  it('reports extra (applied locally, not in folder)', () => {
    expect(compareMigrations(['20260101000000'], ['20260101000000', '20260109000000'])).toEqual({
      ok: false,
      missing: [],
      extra: ['20260109000000'],
    })
  })

  it('reports both, sorted ascending with duplicates removed', () => {
    const r = compareMigrations(['3', '1', '1', '5'], ['2', '4', '4', '1'])
    expect(r).toEqual({ ok: false, missing: ['3', '5'], extra: ['2', '4'] })
  })
})

describe('formatMigrationReport', () => {
  it('ok is a single in-sync line', () => {
    const text = formatMigrationReport({ ok: true, missing: [], extra: [] })
    expect(text.trim().split('\n')).toHaveLength(1)
    expect(text.toLowerCase()).toContain('sync')
  })

  it('missing names every version and the fix', () => {
    const text = formatMigrationReport({ ok: false, missing: ['20261201091744', '20261202000000'], extra: [] })
    expect(text).toContain('20261201091744')
    expect(text).toContain('20261202000000')
    expect(text).toContain('npx supabase migration up --local')
  })

  it('extra names every version and says to reset from the other worktree branch', () => {
    const text = formatMigrationReport({ ok: false, missing: [], extra: ['20261209000000', '20261210000000'] })
    expect(text).toContain('20261209000000')
    expect(text).toContain('20261210000000')
    expect(text).toContain('db:reset:local')
  })

  it('both missing and extra gives both fixes', () => {
    const text = formatMigrationReport({ ok: false, missing: ['111'], extra: ['222'] })
    expect(text).toContain('111')
    expect(text).toContain('222')
    expect(text).toContain('npx supabase migration up --local')
    expect(text).toContain('db:reset:local')
  })
})

describe('describeHolder', () => {
  it('includes cmd, pid and the worktree path', () => {
    const text = describeHolder({ pid: 4242, cmd: 'playwright test', since: '2026-12-04T01:00:00.000Z', worktree: '/work/court-booking-system-venue-qr' })
    expect(text).toContain('playwright test')
    expect(text).toContain('4242')
    expect(text).toContain('/work/court-booking-system-venue-qr')
  })

  it('works without a worktree (old lock files)', () => {
    const text = describeHolder({ pid: 7, cmd: 'sh scripts/test-db.sh', since: '2026-12-04T01:00:00.000Z' })
    expect(text).toContain('sh scripts/test-db.sh')
    expect(text).toContain('7')
    expect(text).not.toContain('undefined')
  })
})

describe('package.json wiring', () => {
  const scripts = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).scripts as Record<string, string>

  it('test:e2e runs the migrations check inside the lock, before Playwright', () => {
    const s = scripts['test:e2e']
    expect(s).toContain('with-lock.mjs')
    expect(s).toContain('local-migrations-check')
    expect(s).toContain('playwright test')
    expect(s.indexOf('local-migrations-check')).toBeLessThan(s.indexOf('playwright test'))
  })

  it('test:db runs the migrations check inside the lock, before pgTAP', () => {
    const s = scripts['test:db']
    expect(s).toContain('with-lock.mjs')
    expect(s).toContain('local-migrations-check')
    expect(s).toContain('test-db.sh')
    expect(s.indexOf('local-migrations-check')).toBeLessThan(s.indexOf('test-db.sh'))
  })

  it('the CLI file exists', () => {
    expect(existsSync(join(repoRoot, 'scripts', 'local-migrations-check.mjs'))).toBe(true)
  })
})

describe('with-lock.mjs across worktrees (machine-wide lock)', () => {
  // os.tmpdir() honours the TMPDIR env var on macOS and Linux, so a child started with TMPDIR set
  // to a fresh directory must put its lock there. Each test uses its own directory.
  const script = join(repoRoot, 'scripts', 'with-lock.mjs')
  const stateDir = join(repoRoot, '.claude', 'state')

  type Run = { pid: number; stderr: () => string; done: Promise<{ code: number | null; at: number }> }

  function run(tmp: string, holdMs: number): Run {
    const child = spawn(process.execPath, [script, process.execPath, '-e', `setTimeout(()=>{},${holdMs})`], {
      cwd: repoRoot,
      env: { ...process.env, TMPDIR: tmp },
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let err = ''
    child.stderr.on('data', (d) => (err += d))
    const done = new Promise<{ code: number | null; at: number }>((res) => child.on('exit', (code) => res({ code, at: Date.now() })))
    return { pid: child.pid ?? -1, stderr: () => err, done }
  }

  const lockFiles = (tmp: string) => readdirSync(tmp).filter((f) => f.endsWith('.lock'))

  async function waitForLock(tmp: string, ms = 4000) {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (lockFiles(tmp).length > 0) return lockFiles(tmp)
      await new Promise((r) => setTimeout(r, 50))
    }
    return lockFiles(tmp)
  }

  it('keeps the lock file under TMPDIR, named by project id, recording the worktree, none in .claude/state', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'h21-lock-'))
    try {
      const first = run(tmp, 1500)
      const files = await waitForLock(tmp)
      expect(files).toHaveLength(1)
      const expectedName = basename(lockPathFor('court-booking-system', tmp))
      expect(files[0]).toBe(expectedName)
      const lock = JSON.parse(readFileSync(join(tmp, files[0]), 'utf8'))
      expect(lock.worktree).toBe(repoRoot)
      expect(lock.pid).toBe(first.pid)
      expect(existsSync(join(stateDir, 'local-stack.lock'))).toBe(false)
      expect((await first.done).code).toBe(0)
      expect(lockFiles(tmp)).toHaveLength(0)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 20000)

  it('a second run waits for the first, names its pid and worktree, and finishes after it', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'h21-lock-'))
    try {
      const first = run(tmp, 1500)
      await waitForLock(tmp)
      const second = run(tmp, 100)
      const [a, b] = await Promise.all([first.done, second.done])
      expect(a.code).toBe(0)
      expect(b.code).toBe(0)
      expect(b.at).toBeGreaterThanOrEqual(a.at)
      expect(second.stderr()).toContain('Waiting for another run to finish')
      expect(second.stderr()).toContain(String(first.pid))
      expect(second.stderr()).toContain(repoRoot)
      expect(first.stderr()).not.toContain('Waiting for another run')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 30000)
})
