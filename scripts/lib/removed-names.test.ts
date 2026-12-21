import { describe, it, expect } from 'vitest'
import { parseRef, removedNames, checkRemovedNames, formatReport } from './removed-names.mjs'

type Change = { path: string; removed?: string[]; added?: string[]; deleted?: boolean; created?: boolean }

function diffFor(changes: Change[]): string {
  return changes
    .map((c) =>
      [
        `diff --git a/${c.path} b/${c.path}`,
        'index 1111111..2222222 100644',
        c.created ? '--- /dev/null' : `--- a/${c.path}`,
        c.deleted ? '+++ /dev/null' : `+++ b/${c.path}`,
        '@@ -1,4 +1,4 @@',
        ' context line',
        ...(c.removed ?? []).map((l) => `-${l}`),
        ...(c.added ?? []).map((l) => `+${l}`),
      ].join('\n'),
    )
    .join('\n')
}

const removedIn = (path: string, removed: string[]) => removedNames(diffFor([{ path, removed }]))
const namesOf = (list: { name: string }[]) => list.map((r) => r.name)
const ln = (path: string, line: number, text: string) => ({ path, line, text })

describe('parseRef', () => {
  it('defaults to HEAD with the working tree as the new state', () => {
    expect(parseRef()).toEqual({ diffArgs: ['HEAD'], newRef: null, label: 'HEAD' })
  })
  it('a single ref diffs against the working tree', () => {
    expect(parseRef('develop')).toEqual({ diffArgs: ['develop'], newRef: null, label: 'develop' })
  })
  it('A..B is a range whose new state is B', () => {
    expect(parseRef('A..B')).toEqual({ diffArgs: ['A', 'B'], newRef: 'B', label: 'A..B' })
  })
  it('A.. ends at HEAD', () => {
    const r = parseRef('A..')
    expect(r.diffArgs).toEqual(['A', 'HEAD'])
    expect(r.newRef).toBe('HEAD')
  })
  it('A...B keeps the three-dot form for diff and B as the new state', () => {
    expect(parseRef('A...B')).toEqual({ diffArgs: ['A...B'], newRef: 'B', label: 'A...B' })
  })
})

describe('removedNames', () => {
  it('collects exported declarations as export', () => {
    const out = removedIn('src/lib/x.ts', [
      'export function formatThing(a: number) {',
      'export async function loadThing() {',
      'export default function ThingPage() {',
      'export class ThingError extends Error {',
      'export const useThing = () => {',
      'export let counter = 0',
      'export var legacy = 1',
    ])
    for (const n of ['formatThing', 'loadThing', 'ThingPage', 'ThingError', 'useThing', 'counter', 'legacy']) {
      expect(out.find((r) => r.name === n)?.kind).toBe('export')
    }
  })

  it('collects a non-exported all-caps const as constant, not a lowercase helper', () => {
    const out = removedIn('src/lib/x.ts', [
      'const MAX_ATTACHMENT_BYTES = 5_000_000',
      'let RETRY2 = 3',
      'function helper() {',
      'const value = 1',
    ])
    expect(out.find((r) => r.name === 'MAX_ATTACHMENT_BYTES')?.kind).toBe('constant')
    expect(out.find((r) => r.name === 'RETRY2')?.kind).toBe('constant')
    expect(namesOf(out)).not.toContain('helper')
    expect(namesOf(out)).not.toContain('value')
  })

  it('an exported UPPER_SNAKE const is collected', () => {
    const out = removedIn('supabase/functions/_shared/ownerInvite.ts', ["export const OWNER_GUIDE_FILE = 'x.pdf'"])
    expect(namesOf(out)).toEqual(['OWNER_GUIDE_FILE'])
    expect(out[0].path).toBe('supabase/functions/_shared/ownerInvite.ts')
  })

  it('collects env reads in all four forms', () => {
    const out = removedIn('supabase/functions/x/index.ts', [
      "const a = Deno.env.get('DENO_SINGLE')",
      'const b = Deno.env.get("DENO_DOUBLE")',
      'const c = process.env.PROC_DOT',
      "const d = process.env['PROC_BRACKET']",
      'const e = import.meta.env.VITE_THING',
    ])
    for (const n of ['DENO_SINGLE', 'DENO_DOUBLE', 'PROC_DOT', 'PROC_BRACKET', 'VITE_THING']) {
      expect(out.find((r) => r.name === n)?.kind).toBe('env')
    }
  })

  it('reads NAME= and commented # NAME= in a .env file', () => {
    const out = removedIn('supabase/functions/.env.example', ['PAYMONGO_KEY=abc', '# OPTIONAL_FLAG=1'])
    expect(out.find((r) => r.name === 'PAYMONGO_KEY')?.kind).toBe('env')
    expect(out.find((r) => r.name === 'OPTIONAL_FLAG')?.kind).toBe('env')
  })

  it('reads env(NAME) in a toml file', () => {
    const out = removedIn('supabase/config.toml', ['client_id = "env(GOOGLE_CLIENT_ID)"'])
    expect(out.find((r) => r.name === 'GOOGLE_CLIENT_ID')?.kind).toBe('env')
  })

  it('reads create function and create or replace function in sql as rpc without the schema', () => {
    const out = removedIn('supabase/migrations/20260101000000_x.sql', [
      'create function public.old_rpc(p_id uuid)',
      'CREATE OR REPLACE FUNCTION private.helper_fn(',
      'create function bare_fn(',
    ])
    expect(out.find((r) => r.name === 'old_rpc')?.kind).toBe('rpc')
    expect(out.find((r) => r.name === 'helper_fn')?.kind).toBe('rpc')
    expect(out.find((r) => r.name === 'bare_fn')?.kind).toBe('rpc')
  })

  it('a removed sql comment (shown as ---) is content, not a file header', () => {
    const diff = [
      'diff --git a/supabase/migrations/a.sql b/supabase/migrations/a.sql',
      'index 1111111..2222222 100644',
      '--- a/supabase/migrations/a.sql',
      '+++ b/supabase/migrations/a.sql',
      '@@ -1,3 +1,2 @@',
      '--- create function public.commented_out(',
      '-create function public.real_one(',
      ' context',
    ].join('\n')
    expect(namesOf(removedNames(diff))).toEqual(['real_one'])
  })

  it('an added drop function line in a migration counts, with or without if exists', () => {
    const out = removedNames(
      diffFor([
        {
          path: 'supabase/migrations/20260201000000_drop.sql',
          added: ['drop function if exists public.gone_one(uuid);', 'DROP FUNCTION private.gone_two(int);', 'drop function gone_three();'],
        },
      ]),
    )
    for (const n of ['gone_one', 'gone_two', 'gone_three']) {
      expect(out.find((r) => r.name === n)?.kind).toBe('rpc')
    }
  })

  it('other added lines are not collected, and drop function outside migrations is not an rpc removal', () => {
    const out = removedNames(
      diffFor([
        { path: 'src/lib/y.ts', added: ['export const ADDED_THING = 1', 'export function addedFn() {}'] },
        { path: 'supabase/seed.sql', added: ['drop function public.in_a_seed();'] },
      ]),
    )
    expect(out).toEqual([])
  })

  it('a new migration file (--- /dev/null) with an added drop function line is an rpc removal', () => {
    const out = removedNames(
      diffFor([
        {
          path: 'supabase/migrations/20260501000000_new_drop.sql',
          added: ['drop function if exists public.new_file_gone(uuid);'],
          created: true,
        },
      ]),
    )
    expect(out.find((r) => r.name === 'new_file_gone')?.kind).toBe('rpc')
  })

  it('ignores test files, supabase/tests, and paths outside src, supabase and scripts', () => {
    const out = removedNames(
      diffFor([
        { path: 'src/lib/foo.test.ts', removed: ['export const TEST_ONLY = 1'] },
        { path: 'src/lib/a.extra.test.ts', removed: ['export const EXTRA_TEST = 1'] },
        { path: 'supabase/tests/database/01.sql', removed: ['create function public.in_tests('] },
        { path: 'e2e/flow.ts', removed: ['export const E2E_THING = 1'] },
        { path: 'docs/x.md', removed: ['export const DOC_THING = 1'] },
        { path: 'vite.config.ts', removed: ['export const ROOT_THING = 1'] },
      ]),
    )
    expect(out).toEqual([])
  })

  it('reads a deleted file (+++ /dev/null) and attributes the path to the --- a/ file', () => {
    const out = removedNames(diffFor([{ path: 'src/lib/old.ts', removed: ['export function oldHelper() {}'], deleted: true }]))
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ name: 'oldHelper', kind: 'export', path: 'src/lib/old.ts' })
  })

  it('a new file (--- /dev/null) has no removed lines', () => {
    const out = removedNames(diffFor([{ path: 'src/lib/new.ts', added: ['export function newHelper() {}'], created: true }]))
    expect(out).toEqual([])
  })

  it('keeps one entry per name, the first seen, with its path', () => {
    const out = removedNames(
      diffFor([
        { path: 'src/a.ts', removed: ['export const DUP_NAME = 1'] },
        { path: 'src/b.ts', removed: ['export const DUP_NAME = 2'] },
      ]),
    )
    expect(out).toHaveLength(1)
    expect(out[0].path).toBe('src/a.ts')
  })

  it('collects names from several files in one diff', () => {
    const out = removedNames(
      diffFor([
        { path: 'src/a.ts', removed: ['export function fromA() {}'] },
        { path: 'scripts/b.mjs', removed: ['const FROM_B = 1'] },
      ]),
    )
    expect(namesOf(out).sort()).toEqual(['FROM_B', 'fromA'])
  })
})

describe('checkRemovedNames: gone or still defined', () => {
  const diffOf = (removed: string[], path = 'src/lib/x.ts') => diffFor([{ path, removed }])

  it('a name defined in another code file (moved) is not gone, exported or not, any case', () => {
    const r = checkRemovedNames({
      diff: diffOf(['export function movedFn() {}', 'export const MOVED_CONST = 1', 'export class MovedClass {}']),
      codeLines: [
        ln('src/lib/z.ts', 3, 'function movedFn() {}'),
        ln('src/lib/z.ts', 4, 'const MOVED_CONST = 2'),
        ln('src/lib/z.ts', 5, 'class MovedClass {}'),
      ],
      docLines: [],
    })
    expect(r.removed).toEqual([])
  })

  it('a name still defined in e2e/ or a test file or a top-level code file is not gone', () => {
    const r = checkRemovedNames({
      diff: diffOf(['export const IN_E2E = 1', 'export const IN_TEST = 1', 'export const IN_ROOT = 1']),
      codeLines: [
        ln('e2e/support/x.ts', 1, 'const IN_E2E = 1'),
        ln('src/lib/x.test.ts', 1, 'const IN_TEST = 1'),
        ln('vite.config.ts', 1, 'const IN_ROOT = 1'),
      ],
      docLines: [],
    })
    expect(r.removed).toEqual([])
  })

  it('a mere use does not define the name', () => {
    const r = checkRemovedNames({
      diff: diffOf(['export function usedFn() {}', 'export const USED_CONST = 1']),
      codeLines: [ln('src/a.ts', 1, 'usedFn()'), ln('src/a.ts', 2, "import { USED_CONST } from './x'")],
      docLines: [],
    })
    expect(namesOf(r.removed).sort()).toEqual(['USED_CONST', 'usedFn'])
  })

  it('doc paths among codeLines do not keep a name defined', () => {
    const r = checkRemovedNames({
      diff: diffOf(['export const DOC_ONLY = 1']),
      codeLines: [ln('docs/x.md', 1, 'const DOC_ONLY = 1'), ln('SPEC.md', 2, 'const DOC_ONLY = 1')],
      docLines: [],
    })
    expect(namesOf(r.removed)).toEqual(['DOC_ONLY'])
  })

  it('an env read, a .env assignment or a toml env() keeps an env name defined', () => {
    const r = checkRemovedNames({
      diff: diffFor([
        { path: 'supabase/functions/a/index.ts', removed: ["const x = Deno.env.get('ENV_A')", "const y = Deno.env.get('ENV_B')", "const z = Deno.env.get('ENV_C')"] },
      ]),
      codeLines: [
        ln('supabase/functions/b/index.ts', 1, 'const x = Deno.env.get("ENV_A")'),
        ln('supabase/functions/.env.example', 1, 'ENV_B=1'),
        ln('supabase/config.toml', 1, 'k = "env(ENV_C)"'),
      ],
      docLines: [],
    })
    expect(r.removed).toEqual([])
  })

  it('a top-level .env file counts as code', () => {
    const r = checkRemovedNames({
      diff: diffFor([{ path: 'src/lib/env.ts', removed: ['const a = import.meta.env.VITE_KEPT'] }]),
      codeLines: [ln('.env.example', 1, 'VITE_KEPT=')],
      docLines: [],
    })
    expect(r.removed).toEqual([])
  })

  it('a name no code line defines is gone', () => {
    const r = checkRemovedNames({
      diff: diffOf(['export const TRULY_GONE = 1']),
      codeLines: [ln('src/a.ts', 1, 'const OTHER = 1')],
      docLines: [],
    })
    expect(r.removed).toEqual([expect.objectContaining({ name: 'TRULY_GONE', kind: 'export', path: 'src/lib/x.ts' })])
  })
})

describe('checkRemovedNames: rpc names', () => {
  const mig = (n: string) => `supabase/migrations/2026010100000${n}_m.sql`
  const rpcDiff = diffFor([{ path: 'supabase/migrations/20260101000000_old.sql', removed: ['create function public.my_rpc(a int)'] }])

  it('create-then-drop in later migrations removes the rpc', () => {
    const r = checkRemovedNames({
      diff: rpcDiff,
      codeLines: [ln(mig('1'), 1, 'create function public.my_rpc(a int)'), ln(mig('2'), 1, 'drop function if exists public.my_rpc(int);')],
      docLines: [],
    })
    expect(namesOf(r.removed)).toEqual(['my_rpc'])
  })

  it('drop-then-create in a later migration keeps the rpc', () => {
    const r = checkRemovedNames({
      diff: rpcDiff,
      codeLines: [
        ln(mig('1'), 1, 'drop function public.my_rpc(int);'),
        ln(mig('2'), 1, 'create or replace function public.my_rpc(a int, b int)'),
      ],
      docLines: [],
    })
    expect(r.removed).toEqual([])
  })

  it('drop then create later in the same file keeps it; create then drop in the same file removes it', () => {
    const keep = checkRemovedNames({
      diff: rpcDiff,
      codeLines: [ln(mig('1'), 1, 'drop function public.my_rpc(int);'), ln(mig('1'), 9, 'CREATE FUNCTION public.my_rpc(a int)')],
      docLines: [],
    })
    expect(keep.removed).toEqual([])
    const gone = checkRemovedNames({
      diff: rpcDiff,
      codeLines: [ln(mig('1'), 1, 'create function public.my_rpc(a int)'), ln(mig('1'), 9, 'drop function public.my_rpc(int);')],
      docLines: [],
    })
    expect(namesOf(gone.removed)).toEqual(['my_rpc'])
  })

  it('order is by path then line, not by the order codeLines are given', () => {
    const r = checkRemovedNames({
      diff: rpcDiff,
      codeLines: [ln(mig('2'), 1, 'create function public.my_rpc(a int)'), ln(mig('1'), 1, 'drop function public.my_rpc(int);')],
      docLines: [],
    })
    expect(r.removed).toEqual([])
  })

  it('an rpc with no create or drop in the migrations at the new state is gone', () => {
    const r = checkRemovedNames({ diff: rpcDiff, codeLines: [ln('src/a.ts', 1, 'const x = 1')], docLines: [] })
    expect(namesOf(r.removed)).toEqual(['my_rpc'])
  })

  it('an added drop function line removes the rpc when no later migration creates it', () => {
    const diff = diffFor([{ path: 'supabase/migrations/20260301000000_drop.sql', added: ['drop function if exists public.dropped_rpc(uuid);'] }])
    const gone = checkRemovedNames({
      diff,
      codeLines: [
        ln('supabase/migrations/20260101000000_a.sql', 1, 'create function public.dropped_rpc(a uuid)'),
        ln('supabase/migrations/20260301000000_drop.sql', 1, 'drop function if exists public.dropped_rpc(uuid);'),
      ],
      docLines: [],
    })
    expect(namesOf(gone.removed)).toEqual(['dropped_rpc'])
    const back = checkRemovedNames({
      diff,
      codeLines: [
        ln('supabase/migrations/20260301000000_drop.sql', 1, 'drop function if exists public.dropped_rpc(uuid);'),
        ln('supabase/migrations/20260401000000_again.sql', 1, 'create function public.dropped_rpc(a uuid)'),
      ],
      docLines: [],
    })
    expect(back.removed).toEqual([])
  })
})

describe('checkRemovedNames: doc search', () => {
  const diff = diffFor([{ path: 'src/lib/x.ts', removed: ['export const GONE_NAME = 1'] }])
  const run = (docLines: { path: string; line: number; text: string }[]) =>
    checkRemovedNames({ diff, codeLines: [], docLines })

  it('matches whole words only, case-sensitive', () => {
    const r = run([
      ln('SPEC.md', 1, 'uses `GONE_NAME` here'),
      ln('SPEC.md', 2, 'see (GONE_NAME; then more'),
      ln('SPEC.md', 3, 'the GONE_NAME_V2 constant'),
      ln('SPEC.md', 4, 'the MY_GONE_NAME constant'),
      ln('SPEC.md', 5, 'the $GONE_NAME constant'),
      ln('SPEC.md', 6, 'the gone_name constant'),
    ])
    // `$` is not a word character, so a shell reference like "$GONE_NAME" is a hit (line 5)
    expect(r.hits.map((h) => h.line)).toEqual([1, 2, 5])
  })

  it('searches only SPEC.md, TASKS.md, docs/ (not archive), e2e/ and scripts/', () => {
    const r = run([
      ln('SPEC.md', 1, 'GONE_NAME'),
      ln('TASKS.md', 2, 'GONE_NAME'),
      ln('docs/ops/x.md', 3, 'GONE_NAME'),
      ln('e2e/a.spec.ts', 4, 'GONE_NAME'),
      ln('scripts/s.mjs', 5, 'GONE_NAME'),
      ln('README.md', 6, 'GONE_NAME'),
      ln('src/y.ts', 7, 'GONE_NAME'),
      ln('docs/archive/TASKS-done.md', 8, 'GONE_NAME'),
    ])
    expect(r.hits.map((h) => h.path).sort()).toEqual(['SPEC.md', 'TASKS.md', 'docs/ops/x.md', 'e2e/a.spec.ts', 'scripts/s.mjs'])
  })

  it('orders hits by path, then line, and lists every searched name on a line once', () => {
    const d = diffFor([{ path: 'src/a.ts', removed: ['export const NAME_ONE = 1', 'export const NAME_TWO = 2'] }])
    const r = checkRemovedNames({
      diff: d,
      codeLines: [],
      docLines: [
        ln('TASKS.md', 9, 'NAME_ONE'),
        ln('SPEC.md', 20, 'NAME_TWO'),
        ln('SPEC.md', 3, 'NAME_ONE and NAME_TWO together'),
      ],
    })
    expect(r.hits.map((h) => `${h.path}:${h.line}`)).toEqual(['SPEC.md:3', 'SPEC.md:20', 'TASKS.md:9'])
    expect([...r.hits[0].names].sort()).toEqual(['NAME_ONE', 'NAME_TWO'])
    expect(r.hits[0].text).toContain('NAME_ONE and NAME_TWO')
  })

  it('a line with superseded or dropped (any case) goes to skipped, not hits', () => {
    const r = run([
      ln('SPEC.md', 1, 'GONE_NAME *(superseded by T52.1)*'),
      ln('SPEC.md', 2, 'GONE_NAME was Dropped in T52.1'),
      ln('SPEC.md', 3, 'GONE_NAME still described'),
    ])
    expect(r.hits.map((h) => h.line)).toEqual([3])
    expect(r.skipped.map((s) => s.line)).toEqual([1, 2])
    expect(r.skipped[0]).toMatchObject({ path: 'SPEC.md', names: ['GONE_NAME'] })
  })

  it('a one-lowercase-word name is reported as ordinary and not searched', () => {
    const d = diffFor([{ path: 'src/a.ts', removed: ['export const config = {}', 'export function camelCase() {}'] }])
    const r = checkRemovedNames({
      diff: d,
      codeLines: [],
      docLines: [ln('SPEC.md', 1, 'the config is set'), ln('SPEC.md', 2, 'camelCase helper')],
    })
    expect(r.ordinary).toEqual(['config'])
    expect(namesOf(r.removed).sort()).toEqual(['camelCase', 'config'])
    expect(r.hits.map((h) => h.line)).toEqual([2])
    expect(r.hits[0].names).toEqual(['camelCase'])
  })

  it('a name still defined elsewhere is not searched', () => {
    const r = checkRemovedNames({
      diff,
      codeLines: [ln('src/other.ts', 1, 'const GONE_NAME = 2')],
      docLines: [ln('SPEC.md', 1, 'GONE_NAME')],
    })
    expect(r.removed).toEqual([])
    expect(r.hits).toEqual([])
  })

  it('returns empty lists for an empty diff', () => {
    const r = checkRemovedNames({ diff: '', codeLines: [], docLines: [ln('SPEC.md', 1, 'anything')] })
    expect(r).toEqual({ removed: [], ordinary: [], hits: [], skipped: [] })
  })
})

describe('checkRemovedNames: the acceptance case', () => {
  it('lists the doc line for a dropped constant, skips a superseded one, ignores a name still defined elsewhere', () => {
    const diff = diffFor([
      {
        path: 'supabase/functions/_shared/ownerInvite.ts',
        removed: ["export const OWNER_GUIDE_FILE = 'x.pdf'", "export const KEPT_ELSEWHERE = 'k'"],
      },
    ])
    const r = checkRemovedNames({
      diff,
      codeLines: [ln('supabase/functions/_shared/other.ts', 4, "export const KEPT_ELSEWHERE = 'k'")],
      docLines: [
        ln('SPEC.md', 10, 'The invite attaches `OWNER_GUIDE_FILE` to the email.'),
        ln('SPEC.md', 11, 'The invite attached OWNER_GUIDE_FILE *(superseded by T52.1: the guide is a link)*.'),
        ln('SPEC.md', 12, 'KEPT_ELSEWHERE is still the cap.'),
      ],
    })
    expect(namesOf(r.removed)).toEqual(['OWNER_GUIDE_FILE'])
    expect(r.hits).toEqual([expect.objectContaining({ path: 'SPEC.md', line: 10, names: ['OWNER_GUIDE_FILE'] })])
    expect(r.skipped).toEqual([expect.objectContaining({ path: 'SPEC.md', line: 11, names: ['OWNER_GUIDE_FILE'] })])
    expect(r.hits.map((h) => h.line)).not.toContain(12)
  })
})

describe('formatReport', () => {
  const diff = diffFor([{ path: 'src/a.ts', removed: ['export const GONE_NAME = 1', 'export const config = {}'] }])
  const result = checkRemovedNames({
    diff,
    codeLines: [],
    docLines: [ln('SPEC.md', 7, 'uses GONE_NAME'), ln('docs/x.md', 3, 'GONE_NAME is dropped')],
  })

  it('contains the label, each hit on its own line, and the skipped file:line', () => {
    const out = formatReport(result, 'A..B')
    const lines = out.split('\n')
    expect(out).toContain('A..B')
    const hitLine = lines.find((l) => l.startsWith('SPEC.md:7'))
    expect(hitLine).toBeDefined()
    expect(hitLine).toContain('GONE_NAME')
    const skipLine = lines.find((l) => l.includes('Skipped'))
    expect(skipLine).toBeDefined()
    expect(out).toContain('docs/x.md:3')
  })

  it('lists ordinary names on a Not searched line', () => {
    const lines = formatReport(result, 'HEAD').split('\n')
    const line = lines.find((l) => l.includes('Not searched'))
    expect(line).toBeDefined()
    expect(line).toContain('config')
  })

  it('with no removed names still returns a non-empty string with the label', () => {
    const empty = checkRemovedNames({ diff: '', codeLines: [], docLines: [] })
    const out = formatReport(empty, 'develop')
    expect(out.length).toBeGreaterThan(0)
    expect(out).toContain('develop')
  })
})
