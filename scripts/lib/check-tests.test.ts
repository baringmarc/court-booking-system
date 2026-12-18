// @vitest-environment node
// (On purpose: these are helpers for a node script. Without this line, the pragma text inside a fixture string
// below would still switch the file to node, by accident, since Vitest and check:tests both find it anywhere.)
import { describe, it, expect } from 'vitest'
import {
  appStrings,
  eslintProblems,
  formatReport,
  importProblems,
  importSpecifiers,
  lineAt,
  looseNameHits,
  packageName,
  pathProblems,
  sourceProblems,
  stripComments,
  typeErrorsFor,
} from './check-tests.mjs'

// The `tests` patterns in .claude/harness.json.
const PATTERNS = ['\\.test\\.tsx?$', '^e2e/.+\\.ts$', '^supabase/tests/.+\\.sql$', '^supabase/functions/.+\\.test\\.ts$']
const DEPS = new Set(['react', 'react-router-dom', 'vitest', '@testing-library/react', '@playwright/test'])

describe('lineAt', () => {
  it('counts lines from 1', () => {
    expect(lineAt('a\nb\nc', 0)).toBe(1)
    expect(lineAt('a\nb\nc', 4)).toBe(3)
  })
})

describe('pathProblems (T27.8)', () => {
  it('accepts every kind of test file the guard lets the test-writer write', () => {
    for (const file of ['src/lib/time.test.ts', 'src/features/a/B.test.tsx', 'e2e/booking.spec.ts', 'supabase/tests/database/01_x.test.sql', 'supabase/functions/_shared/x.test.ts']) {
      expect(pathProblems(file, PATTERNS)).toEqual([])
    }
  })

  it('flags a file the guard would refuse', () => {
    const problems = pathProblems('scripts/lib/x.test.mjs', PATTERNS)
    expect(problems).toHaveLength(1)
    expect(problems[0].rule).toBe('path')
  })
})

describe('importSpecifiers', () => {
  it('reads static, type-only, side-effect, multi-line, re-exported, dynamic and mocked modules with their lines', () => {
    const source = [
      "import { render } from '@testing-library/react'", // 1
      "import type { Row } from '../types'", // 2
      "import './setup'", // 3
      'import {', // 4
      '  a,', // 5
      "} from 'react'", // 6
      "export { b } from './b'", // 7
      "const m = await import('./lazy')", // 8
      "vi.mock('react-router-dom', async () => ({ ...(await vi.importActual<typeof import('react-router-dom')>('react-router-dom')) }))", // 9
    ].join('\n')
    expect(importSpecifiers(source)).toEqual([
      { spec: '@testing-library/react', line: 1 },
      { spec: '../types', line: 2 },
      { spec: './setup', line: 3 },
      { spec: 'react', line: 6 },
      { spec: './b', line: 7 },
      { spec: './lazy', line: 8 },
      { spec: 'react-router-dom', line: 9 },
      { spec: 'react-router-dom', line: 9 },
      { spec: 'react-router-dom', line: 9 },
    ])
  })
})

describe('packageName', () => {
  it('reduces a specifier to its package', () => {
    expect(packageName('@testing-library/react/pure')).toBe('@testing-library/react')
    expect(packageName('react-dom/client')).toBe('react-dom')
    expect(packageName('vitest')).toBe('vitest')
    expect(packageName('qrcode?raw')).toBe('qrcode')
  })
})

describe('importProblems (T27.5)', () => {
  it('accepts relative paths, node: modules, bare builtins and direct dependencies with subpaths', () => {
    const source = ["import a from './a'", "import fs from 'node:fs'", "import path from 'path'", "import { x } from '@testing-library/react/pure'", "import { y } from 'react-router-dom'"].join('\n')
    expect(importProblems(source, DEPS)).toEqual([])
  })

  it('flags react-router and points to react-router-dom', () => {
    const problems = importProblems("import { Link } from 'react-router'", DEPS)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({ rule: 'import', line: 1 })
    expect(problems[0].message).toContain('react-router-dom')
  })

  it('flags a transitive dependency without the react-router hint', () => {
    const problems = importProblems("import x from 'undici'", DEPS)
    expect(problems).toHaveLength(1)
    expect(problems[0].message).toContain("'undici' is not a direct dependency")
    expect(problems[0].message).not.toContain('react-router-dom')
  })

  it('flags a Deno specifier', () => {
    const problems = importProblems("import { assert } from 'jsr:@std/assert'", DEPS)
    expect(problems).toHaveLength(1)
    expect(problems[0].message).toContain("can't be loaded")
  })
})

describe('sourceProblems', () => {
  it('flags jest-dom matchers given an asymmetric matcher (T27.3)', () => {
    // Each call is split in two so this file's own source doesn't trip the check it tests.
    const source = ['expect(input).toHaveValue(' + 'expect.stringContaining("a"))', 'expect(el).toHaveTextContent(' + 'expect.stringMatching(/b/))', "expect(el).toHaveTextContent('ok')"].join('\n')
    const problems = sourceProblems('src/a.test.tsx', source, { deps: DEPS })
    expect(problems.map((p) => [p.rule, p.line])).toEqual([
      ['jest-dom', 1],
      ['jest-dom', 2],
    ])
  })

  it('flags import.meta.url in a Vitest file in the default jsdom environment (T52.1)', () => {
    const source = "const toml = readFileSync(new URL('../../config.toml', import.meta.url), 'utf8')"
    const problems = sourceProblems('supabase/functions/_shared/x.test.ts', source, { deps: DEPS })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({ rule: 'import-meta-url', line: 1 })
  })

  it('allows import.meta.url in a node-environment Vitest file and in e2e', () => {
    const node = "// @vitest-environment node\nconst root = fileURLToPath(new URL('..', import.meta.url))"
    expect(sourceProblems('worker/x.test.ts', node, { deps: DEPS })).toEqual([])
    expect(sourceProblems('e2e/x.spec.ts', "const here = new URL('.', import.meta.url)", { deps: DEPS })).toEqual([])
  })

  it('skips pgTAP files', () => {
    expect(sourceProblems('supabase/tests/database/01_x.test.sql', "select 'import.meta.url'", { deps: DEPS })).toEqual([])
  })
})

describe('eslintProblems', () => {
  it('keeps errors only, keyed by repo-relative path', () => {
    const json = JSON.stringify([
      {
        filePath: '/repo/src/a.test.ts',
        messages: [
          { ruleId: 'no-restricted-syntax', severity: 2, line: 4, message: 'Hooks never return a value' },
          { ruleId: 'no-console', severity: 1, line: 5, message: 'warning only' },
        ],
      },
      { filePath: '/repo/e2e/b.spec.ts', messages: [] },
    ])
    const out = eslintProblems(json, '/repo')
    expect([...out.keys()]).toEqual(['src/a.test.ts'])
    expect(out.get('src/a.test.ts')).toEqual([{ rule: 'eslint', line: 4, message: 'no-restricted-syntax: Hooks never return a value' }])
  })

  it('returns nothing for output that is not JSON', () => {
    expect(eslintProblems('Oops', '/repo').size).toBe(0)
  })
})

describe('typeErrorsFor', () => {
  it('keeps the errors in the given files', () => {
    const output = [
      "src/a.test.tsx(3,10): error TS2305: Module '\"./api\"' has no exported member 'fetchX'.",
      'src/other.ts(1,1): error TS2322: Type mismatch.',
      'e2e/b.spec.ts(7,3): error TS2345: Argument of type.',
    ].join('\n')
    expect(typeErrorsFor(output, ['src/a.test.tsx', 'e2e/b.spec.ts'])).toEqual([
      { file: 'src/a.test.tsx', line: 3, code: 'TS2305', message: "Module '\"./api\"' has no exported member 'fetchX'." },
      { file: 'e2e/b.spec.ts', line: 7, code: 'TS2345', message: 'Argument of type.' },
    ])
  })
})

describe('stripComments and appStrings', () => {
  it('drops comments so their apostrophes do not pair with quotes', () => {
    const source = ["// the venue's name", '/* it\'s a block */', "const label = 'Save changes' // it's trailing", "const url = 'https://plotline.fit'"].join('\n')
    expect(stripComments(source)).not.toContain("venue's")
    expect(stripComments(source)).toContain("'Save changes'")
    expect(stripComments(source)).toContain('https://plotline.fit')
  })

  it('reads copy from src files, not module paths or class lists', () => {
    const source = ["import { Panel } from './CheckoutPanel'", '<p className="page-head dashboard-head">You have unsaved changes.</p>'].join('\n')
    const strings = appStrings([{ path: 'src/features/a/A.tsx', source }])
    expect(strings).toContain('You have unsaved changes.')
    expect(strings).not.toContain('./CheckoutPanel')
    expect(strings).not.toContain('page-head dashboard-head')
  })
})

describe('looseNameHits (T29.6)', () => {
  const selector = (text: string, extra: Record<string, unknown> = {}) => ({ file: 'e2e/x.spec.ts', line: 3, kind: 'text', text, ...extra })

  it('lists longer app strings that contain a loose name, case-insensitively', () => {
    const hits = looseNameHits([selector('Saved')], ['Saved', 'You have unsaved changes.', 'Other'])
    expect(hits).toHaveLength(1)
    expect(hits[0].others).toEqual(['You have unsaved changes.'])
  })

  it('ignores the selector’s own target and regex, dynamic and role-filter selectors', () => {
    expect(looseNameHits([selector('Saved')], ['Saved', 'saved'])).toEqual([])
    expect(looseNameHits([selector('Save', { regex: true }), selector('Save', { dynamic: true }), selector('x', { kind: 'role-filter' })], ['Save changes'])).toEqual([])
  })
})

describe('formatReport', () => {
  it('marks each file, lists errors and counts them', () => {
    const problems = new Map([['src/a.test.ts', [{ rule: 'import', line: 2, message: "'undici' is not a direct dependency" }]]])
    const { text, errors } = formatReport({ files: ['src/a.test.ts', 'e2e/b.spec.ts'], problems, typeErrors: [], nameHits: [] })
    expect(errors).toBe(1)
    expect(text).toContain('✗ src/a.test.ts')
    expect(text).toContain("src/a.test.ts:2  [import] 'undici' is not a direct dependency")
    expect(text).toContain('✓ e2e/b.spec.ts')
    expect(text).toContain('check:tests: 1 error(s).')
  })

  it('says when type errors were not checked, and lists type errors and loose names without counting them', () => {
    const skipped = formatReport({ files: ['src/a.test.ts'], problems: new Map(), typeErrors: null, nameHits: [] })
    expect(skipped.text).toContain('not checked (--no-types)')

    const listed = formatReport({
      files: ['e2e/b.spec.ts'],
      problems: new Map(),
      typeErrors: [{ file: 'e2e/b.spec.ts', line: 7, code: 'TS2345', message: 'Argument of type.' }],
      nameHits: [{ selector: { file: 'e2e/b.spec.ts', line: 9, text: 'Saved' }, others: ['You have unsaved changes.', 'a', 'b', 'c'] }],
    })
    expect(listed.errors).toBe(0)
    expect(listed.text).toContain('e2e/b.spec.ts:7  TS2345 Argument of type.')
    expect(listed.text).toContain('e2e/b.spec.ts:9  "Saved" ⊂ "You have unsaved changes.", "a", "b" (+1 more)')
    expect(listed.text).toContain('check:tests: 1 file(s), no errors.')
  })
})
