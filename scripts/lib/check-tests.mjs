// Test file check (H39): pure helpers behind scripts/check-tests.mjs.
//
// The test-writer's pre-handoff checklist had grown to 25 items, several of them mechanical. These helpers check the
// mechanical ones, so a test that can't pass whatever the code does is caught before the build instead of in a
// dispute: a path the guard won't accept (T27.8), an import that isn't a direct dependency (T27.5's `react-router`),
// a jest-dom matcher given an asymmetric matcher (T27.3) and a file read through `import.meta.url`, which isn't a
// file: URL under Vitest (T52.1). ESLint (H10's hook-return rule, unused parameters) and the type errors are run by
// the CLI; the helpers here parse and format their output.

import { builtinModules } from 'node:module'
import { addedFromDiff } from './e2e-collisions.mjs'

const BUILTINS = new Set(builtinModules)

/** 1-based line number of `index` in `source`. */
export function lineAt(source, index) {
  let line = 1
  for (let i = 0; i < index && i < source.length; i++) if (source[i] === '\n') line++
  return line
}

/** True for a test file Playwright runs (everything under e2e/); the rest run under Vitest or pgTAP. */
export function isE2e(file) {
  return file.startsWith('e2e/')
}

/** True for a pgTAP file. */
export function isSql(file) {
  return file.endsWith('.sql')
}

/**
 * A problem when `file` matches none of the guard's test patterns (.claude/harness.json `tests`): the guard won't let
 * the test-writer write it, and the builder may edit it freely.
 * @param {string} file repo-relative path
 * @param {string[]} patterns regex sources
 */
export function pathProblems(file, patterns) {
  if (patterns.some((re) => new RegExp(re).test(file))) return []
  return [{ rule: 'path', line: 0, message: `matches none of the test patterns in .claude/harness.json (${patterns.join(', ')}), so the guard won't let the test-writer write it (T27.8)` }]
}

// Static imports and re-exports start a line, so an import written inside a string (a fixture) isn't read as one.
const IMPORT_PATTERNS = [
  /^[ \t]*import\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?['"]([^'"\n]+)['"]/gm, // import x from 'y', import 'y', import type
  /^[ \t]*export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s*(?:as\s+\w+\s+)?from\s+['"]([^'"\n]+)['"]/gm, // export … from 'y'
  /\bimport\(\s*['"]([^'"\n]+)['"]\s*\)/g, // import('y')
  /\bvi\.(?:mock|doMock|unmock|importActual|importMock)(?:<[^>]*>)?\(\s*['"]([^'"\n]+)['"]/g, // vi.mock('y')
]

/**
 * Every module specifier the source imports, re-exports, imports dynamically or mocks, with its line.
 * @param {string} source
 * @returns {{ spec: string, line: number }[]}
 */
export function importSpecifiers(source) {
  const seen = new Map()
  for (const re of IMPORT_PATTERNS) {
    for (const m of source.matchAll(re)) {
      const at = m.index + m[0].lastIndexOf(m[1])
      const key = `${m[1]}@${at}`
      if (!seen.has(key)) seen.set(key, { spec: m[1], line: lineAt(source, at), at })
    }
  }
  return [...seen.values()].sort((a, b) => a.at - b.at).map(({ spec, line }) => ({ spec, line }))
}

/** The package a bare specifier names: `@scope/pkg/sub` → `@scope/pkg`, `pkg/sub?raw` → `pkg`. */
export function packageName(spec) {
  const bare = spec.split('?')[0]
  const parts = bare.split('/')
  return bare.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

/**
 * Problems with the modules a test imports: a bare specifier must be a direct dependency in package.json (a
 * transitive one can resolve to a second copy under Vitest: T27.5's `react-router` gave `Link` no router), and only
 * `node:` may carry a scheme (Vitest and Playwright can't load `jsr:`, `npm:` or URL imports).
 * @param {string} source
 * @param {Set<string>} deps names in package.json dependencies and devDependencies
 */
export function importProblems(source, deps) {
  const problems = []
  for (const { spec, line } of importSpecifiers(source)) {
    if (spec.startsWith('.') || spec.startsWith('/')) continue
    if (spec.startsWith('node:')) continue
    if (/^[a-z][a-z0-9+.-]*:/i.test(spec)) {
      problems.push({ rule: 'import', line, message: `'${spec}' can't be loaded by Vitest or Playwright: import from a relative path or a package in package.json` })
      continue
    }
    const name = packageName(spec)
    if (BUILTINS.has(name) || deps.has(name)) continue
    const hint = name === 'react-router' && deps.has('react-router-dom') ? ': import from react-router-dom, as src/ does (T27.5)' : ''
    problems.push({ rule: 'import', line, message: `'${spec}' is not a direct dependency in package.json${hint}` })
  }
  return problems
}

// jest-dom compares these with plain equality or a string/RegExp, so expect.stringContaining() never matches (T27.3).
const JEST_DOM_LITERAL = /\.(toHaveValue|toHaveTextContent|toHaveDisplayValue)\(\s*expect\./g

/**
 * Problems a test file has whatever the code does.
 * @param {string} file repo-relative path
 * @param {string} source
 * @param {{ deps: Set<string> }} context
 */
export function sourceProblems(file, source, { deps }) {
  if (isSql(file)) return []
  const problems = importProblems(source, deps)
  for (const m of source.matchAll(JEST_DOM_LITERAL)) {
    problems.push({ rule: 'jest-dom', line: lineAt(source, m.index), message: `${m[1]}() doesn't accept expect.… matchers: read the value (input.value, textContent) and use toContain (T27.3)` })
  }
  // vitest.config.ts runs every file in jsdom unless it opts into node (the worker/ tests do).
  if (!isE2e(file) && !/@vitest-environment\s+node\b/.test(source)) {
    for (const m of source.matchAll(/\bimport\.meta\.url\b/g)) {
      problems.push({ rule: 'import-meta-url', line: lineAt(source, m.index), message: "import.meta.url isn't a file: URL in Vitest's jsdom environment (this project's default), so a path built from it can't be read: use readFileSync(resolve(__dirname, …)), import.meta.glob(…, { query: '?raw' }) under src/, or a `// @vitest-environment node` first line (T52.1, L1)" })
    }
  }
  return problems.sort((a, b) => a.line - b.line)
}

/**
 * ESLint errors (severity 2) from `eslint --format json` output, keyed by repo-relative file.
 * @param {string} json
 * @param {string} root absolute repo root
 * @returns {Map<string, { rule: string, line: number, message: string }[]>}
 */
export function eslintProblems(json, root) {
  const out = new Map()
  let results = []
  try {
    results = JSON.parse(json)
  } catch {
    return out
  }
  for (const r of results) {
    const file = relativeTo(root, r.filePath)
    for (const m of r.messages ?? []) {
      if (m.severity !== 2) continue
      if (!out.has(file)) out.set(file, [])
      out.get(file).push({ rule: 'eslint', line: m.line ?? 0, message: `${m.ruleId ?? 'parse'}: ${m.message}` })
    }
  }
  return out
}

function relativeTo(root, path) {
  const prefix = root.endsWith('/') ? root : root + '/'
  return path.startsWith(prefix) ? path.slice(prefix.length) : path
}

/**
 * Type errors for the given files from `tsc -b --pretty false` output ("path(line,col): error TS1234: message").
 * @param {string} output
 * @param {string[]} files repo-relative paths
 * @returns {{ file: string, line: number, code: string, message: string }[]}
 */
export function typeErrorsFor(output, files) {
  const wanted = new Set(files)
  const out = []
  for (const raw of output.split('\n')) {
    const m = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/.exec(raw.trim())
    if (m && wanted.has(m[1])) out.push({ file: m[1], line: Number(m[2]), code: m[3], message: m[4] })
  }
  return out
}

/**
 * Source without comments, so an apostrophe in a comment doesn't pair with a quote and read as app text. Rough on
 * purpose: block comments, whole-line `//` comments and a trailing ` // …` (spaces on both sides, so `https://` stays).
 * @param {string} source
 */
export function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => (/^\s*\/\//.test(line) ? '' : line.replace(/\s\/\/\s.*$/, '')))
    .join('\n')
}

/**
 * The strings and JSX text a person could read in the app: every quoted literal and JSX text under src/ outside tests
 * and comments, without module paths.
 * @param {{ path: string, source: string }[]} files
 */
export function appStrings(files) {
  const asAdded = files
    .map(({ path, source }) => `+++ b/${path}\n` + stripComments(source).split('\n').map((l) => `+${l}`).join('\n'))
    .join('\n')
  return addedFromDiff(asAdded).strings.filter((s) => !/^\.{0,2}\//.test(s) && !isClassList(s))
}

/** "page-head dashboard-head": lowercase tokens, one with a hyphen. Copy has capitals, punctuation or plain words. */
function isClassList(s) {
  return /^[a-z0-9_-]+(\s+[a-z0-9_-]+)*$/.test(s) && s.includes('-')
}

/**
 * Loose e2e selectors whose text is part of a longer app string, so Playwright's substring match could also find
 * that string's element (T29.6: "Saved" in "You have unsaved changes."). Strings equal to the selector are its target.
 * @param {{ file: string, line: number, kind: string, text: string, regex?: boolean, dynamic?: boolean }[]} selectors
 * @param {string[]} appStrings
 * @returns {{ selector: object, others: string[] }[]}
 */
export function looseNameHits(selectors, appStrings) {
  const out = []
  for (const selector of selectors) {
    if (selector.kind === 'role-filter' || selector.dynamic || selector.regex || !selector.text) continue
    const needle = selector.text.toLowerCase()
    const others = appStrings.filter((s) => s.toLowerCase() !== needle && s.toLowerCase().includes(needle))
    if (others.length) out.push({ selector, others })
  }
  return out
}

/**
 * The report: one block per file with its errors, then the type errors and loose e2e names to read.
 * @param {{ files: string[], problems: Map<string, { rule: string, line: number, message: string }[]>, typeErrors: ReturnType<typeof typeErrorsFor> | null, nameHits: ReturnType<typeof looseNameHits> }} input
 */
export function formatReport({ files, problems, typeErrors, nameHits }) {
  const lines = []
  let errors = 0
  for (const file of files) {
    const list = problems.get(file) ?? []
    errors += list.length
    lines.push(`${list.length ? '✗' : '✓'} ${file}${isSql(file) ? ' (pgTAP: run npm run test:db:check -- <file> too)' : ''}`)
    for (const p of list) lines.push(`    ${p.line ? `${file}:${p.line}` : file}  [${p.rule}] ${p.message}`)
  }
  if (typeErrors === null) {
    lines.push('', 'Type errors: not checked (--no-types).')
  } else if (typeErrors.length) {
    lines.push('', `Type errors in these files (${typeErrors.length}). Fine only when they name something this task adds; anything else is a broken test:`)
    for (const t of typeErrors) lines.push(`    ${t.file}:${t.line}  ${t.code} ${t.message}`)
  } else {
    lines.push('', 'Type errors: none in these files.')
  }
  if (nameHits.length) {
    lines.push('', `Loose e2e names that other app text also contains (${nameHits.length}). Make each exact or scope it, unless that text can't be on the page:`)
    for (const { selector, others } of nameHits) {
      const shown = others.slice(0, 3).map((s) => `"${s}"`).join(', ')
      lines.push(`    ${selector.file}:${selector.line}  "${selector.text}" ⊂ ${shown}${others.length > 3 ? ` (+${others.length - 3} more)` : ''}`)
    }
  }
  lines.push('', errors ? `check:tests: ${errors} error(s). Fix them before the build.` : `check:tests: ${files.length} file(s), no errors.`)
  return { text: lines.join('\n'), errors }
}
