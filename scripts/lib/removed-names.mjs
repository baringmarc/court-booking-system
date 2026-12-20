// Removed names still in the docs (H34): pure helpers behind scripts/check-removed-names.mjs.
//
// A task that drops or renames a constant, env var, export or RPC must also fix every doc line that still
// names it (L2). T52.1 missed some: SPEC rows still named the dropped OWNER_GUIDE_FILE. These helpers read
// the names a diff removes, keep the ones no code at the new state still defines, and list the lines of
// SPEC.md, TASKS.md, docs/ (not the archive), e2e/ and scripts/ that name them, for a person to check.

const JS_FILE = /\.[cm]?[jt]sx?$/
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/
const ALL_CAPS = /^[A-Z][A-Z0-9_]*$/
// One lowercase word (`config`): prose would match it, so it is reported but not searched.
const ORDINARY = /^[a-z]+$/
// A doc line that already says so is not stale.
const SKIP = /superseded|dropped/i

const ID = '[A-Za-z_$][\\w$]*'
const ENV = '[A-Z_][A-Z0-9_]*'
const SQL_ID = '"?[A-Za-z_]\\w*"?'

// Declarations, exported or not, at the start of a line: one inside a string (a test fixture such as
// "export const OWNER_GUIDE_FILE = 'x.pdf'") or after other code doesn't define the name. Group 1 is
// `export` when present, group 2 the name.
const JS_FUNCTION = new RegExp(`^\\s*(?:(export)\\s+(?:default\\s+)?)?(?:async\\s+)?function\\b\\s*\\*?\\s*(${ID})`, 'g')
const JS_CLASS = new RegExp(`^\\s*(?:(export)\\s+(?:default\\s+)?)?(?:abstract\\s+)?class\\s+(${ID})`, 'g')
const JS_VARIABLE = new RegExp(`^\\s*(?:(export)\\s+)?(?:const|let|var)\\s+(${ID})(?=\\s*(?:[=:;,]|$))`, 'g')
const ENV_READS = [
  new RegExp(`\\bDeno\\.env\\.get\\(\\s*['"\`](${ENV})['"\`]`, 'g'),
  new RegExp(`\\bprocess\\.env\\.(${ENV})\\b`, 'g'),
  new RegExp(`\\bprocess\\.env\\[\\s*['"\`](${ENV})['"\`]\\s*\\]`, 'g'),
  new RegExp(`\\bimport\\.meta\\.env\\.(${ENV})\\b`, 'g'),
]
const ENV_FILE_LINE = new RegExp(`^\\s*(?:#\\s*)?(?:export\\s+)?(${ENV})\\s*=`)
const TOML_ENV = new RegExp(`\\benv\\(\\s*(${ENV})\\s*\\)`, 'g')
// One pattern for both, so statements on one line keep their order. Group 1 says which, group 2 is the name.
const SQL_FUNCTION = new RegExp(`\\b(create\\s+(?:or\\s+replace\\s+)?|drop\\s+)function\\s+(?:if\\s+exists\\s+)?(?:${SQL_ID}\\s*\\.\\s*)?(${SQL_ID})`, 'gi')

const basename = (path) => path.slice(path.lastIndexOf('/') + 1)
const isTestFile = (path) => TEST_FILE.test(path) || path.startsWith('supabase/tests/')
const isMigration = (path) => /^supabase\/migrations\/.+\.sql$/.test(path)
const inRemovalScope = (path) => /^(?:src|supabase|scripts)\//.test(path) && !isTestFile(path)

/** Paths whose lines can still define a name: the code folders and top-level code files. */
function isCodePath(path) {
  if (/^(?:src|supabase|scripts|e2e)\//.test(path)) return true
  if (path.includes('/')) return false
  return JS_FILE.test(path) || path.endsWith('.sql') || path.endsWith('.toml') || path.startsWith('.env')
}

/** Paths searched for stale mentions. docs/archive/ is the word-for-word history (H38), so it is left out. */
function isDocPath(path) {
  if (path === 'SPEC.md' || path === 'TASKS.md') return true
  if (path.startsWith('docs/archive/')) return false
  return /^(?:docs|e2e|scripts)\//.test(path)
}

/**
 * The names one line of a file defines.
 * kind: 'function' | 'class' | 'variable' (JS, with `exported`), 'env', 'rpc' (create function), 'drop' (drop function).
 * @param {string} path
 * @param {string} text
 * @returns {{ name: string, kind: string, exported?: boolean }[]}
 */
function definitions(path, text) {
  const out = []
  if (JS_FILE.test(path)) {
    if (/^\s*(?:\/\/|\/\*|\*)/.test(text)) return out // a comment line
    for (const [re, kind] of [
      [JS_FUNCTION, 'function'],
      [JS_CLASS, 'class'],
      [JS_VARIABLE, 'variable'],
    ]) {
      for (const m of text.matchAll(re)) out.push({ name: m[2], kind, exported: Boolean(m[1]) })
    }
    for (const re of ENV_READS) for (const m of text.matchAll(re)) out.push({ name: m[1], kind: 'env' })
  } else if (basename(path).startsWith('.env')) {
    const m = ENV_FILE_LINE.exec(text)
    if (m) out.push({ name: m[1], kind: 'env' })
  } else if (path.endsWith('.toml')) {
    for (const m of text.matchAll(TOML_ENV)) out.push({ name: m[1], kind: 'env' })
  } else if (path.endsWith('.sql')) {
    const code = text.replace(/--.*$/, '')
    for (const m of code.matchAll(SQL_FUNCTION)) {
      out.push({ name: m[2].replaceAll('"', '').toLowerCase(), kind: /^drop/i.test(m[1]) ? 'drop' : 'rpc' })
    }
  }
  return out
}

/**
 * The content lines of a unified diff, with the file each belongs to: removed lines to the old path,
 * added lines to the new one (null for /dev/null). File headers are read only before a file's first
 * hunk, so a removed `-- comment` (shown as `--- comment`) stays content.
 * @param {string} diffText
 */
function* diffContent(diffText) {
  let oldPath = null
  let newPath = null
  let inHunk = false
  const headerPath = (raw, prefix) => {
    const path = raw.replace(/\t.*$/, '').trim()
    if (path === '/dev/null') return null
    return path.startsWith(prefix) ? path.slice(prefix.length) : path
  }
  for (const line of diffText.split('\n')) {
    if (line.startsWith('diff --git ')) {
      oldPath = newPath = null
      inHunk = false
    } else if (line.startsWith('@@')) {
      inHunk = true
    } else if (!inHunk) {
      if (line.startsWith('--- ')) oldPath = headerPath(line.slice(4), 'a/')
      else if (line.startsWith('+++ ')) newPath = headerPath(line.slice(4), 'b/')
    } else if (line.startsWith('-')) {
      if (oldPath) yield { side: 'removed', path: oldPath, text: line.slice(1) }
    } else if (line.startsWith('+')) {
      if (newPath) yield { side: 'added', path: newPath, text: line.slice(1) }
    }
  }
}

/**
 * Which ref to diff against and which state is new: the working tree by default, or B for a range A..B.
 * @param {string} [arg]
 * @returns {{ diffArgs: string[], newRef: string | null, label: string }}
 */
export function parseRef(arg) {
  if (!arg) return { diffArgs: ['HEAD'], newRef: null, label: 'HEAD' }
  const threeDots = arg.indexOf('...')
  if (threeDots !== -1) return { diffArgs: [arg], newRef: arg.slice(threeDots + 3) || 'HEAD', label: arg }
  const twoDots = arg.indexOf('..')
  if (twoDots !== -1) {
    const from = arg.slice(0, twoDots) || 'HEAD'
    const to = arg.slice(twoDots + 2) || 'HEAD'
    return { diffArgs: [from, to], newRef: to, label: arg }
  }
  return { diffArgs: [arg], newRef: null, label: arg }
}

/**
 * Names that removed lines under src/, supabase/ or scripts/ (test files aside) define: exported
 * functions, classes and variables, all-caps constants, env var names and `create function` names;
 * plus RPCs an added `drop function` line in a migration drops. One entry per name, the first seen.
 * @param {string} diffText
 * @returns {{ name: string, kind: 'constant' | 'env' | 'export' | 'rpc', path: string }[]}
 */
export function removedNames(diffText) {
  const found = new Map()
  const add = (name, kind, path) => {
    if (!found.has(name)) found.set(name, { name, kind, path })
  }
  for (const { side, path, text } of diffContent(diffText)) {
    if (side === 'removed') {
      if (!inRemovalScope(path)) continue
      for (const d of definitions(path, text)) {
        if (d.kind === 'env' || d.kind === 'rpc') add(d.name, d.kind, path)
        else if (d.exported) add(d.name, 'export', path)
        else if (d.kind === 'variable' && d.name.length >= 2 && ALL_CAPS.test(d.name)) add(d.name, 'constant', path)
      }
    } else if (isMigration(path)) {
      for (const d of definitions(path, text)) if (d.kind === 'drop') add(d.name, 'rpc', path)
    }
  }
  return [...found.values()]
}

const byPathThenLine = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line)
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The removed names that are gone at the new state, and the doc lines that still name them.
 * An RPC is gone when the last create or drop of it, in migration order, is a drop (or there is none);
 * any other name is gone when no code line defines it, exported or not.
 * @param {{ diff: string, codeLines: { path: string, line: number, text: string }[], docLines: { path: string, line: number, text: string }[] }} input
 */
export function checkRemovedNames({ diff, codeLines, docLines }) {
  const candidates = removedNames(diff)
  const code = codeLines.filter((l) => isCodePath(l.path))

  const defined = new Set()
  for (const l of code) {
    for (const d of definitions(l.path, l.text)) if (d.kind !== 'rpc' && d.kind !== 'drop') defined.add(d.name)
  }
  const lastSqlStatement = new Map()
  for (const l of code.filter((c) => isMigration(c.path)).sort(byPathThenLine)) {
    for (const d of definitions(l.path, l.text)) lastSqlStatement.set(d.name, d.kind)
  }

  const removed = candidates.filter((c) => (c.kind === 'rpc' ? lastSqlStatement.get(c.name) !== 'rpc' : !defined.has(c.name)))
  const ordinary = removed.map((r) => r.name).filter((n) => ORDINARY.test(n))
  // A whole word: no letter, digit or underscore on either side (`$NAME` in a shell line still matches).
  const matchers = removed
    .map((r) => r.name)
    .filter((n) => !ORDINARY.test(n))
    .map((name) => ({ name, re: new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`) }))

  const hits = []
  const skipped = []
  if (matchers.length > 0) {
    for (const l of docLines) {
      if (!isDocPath(l.path)) continue
      const names = matchers.filter((m) => m.re.test(l.text)).map((m) => m.name)
      if (names.length === 0) continue
      if (SKIP.test(l.text)) skipped.push({ path: l.path, line: l.line, names })
      else hits.push({ path: l.path, line: l.line, names, text: l.text })
    }
  }
  return { removed, ordinary, hits: hits.sort(byPathThenLine), skipped: skipped.sort(byPathThenLine) }
}

/** A part of a long doc line around the first name, on one line. */
function excerpt(text, name, width = 140) {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= width) return flat
  const at = Math.max(0, flat.indexOf(name))
  const end = Math.min(flat.length, Math.max(0, at - 50) + width)
  const start = Math.max(0, end - width)
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`
}

const SEARCHED = 'SPEC.md, TASKS.md, docs/ (not docs/archive/), e2e/ or scripts/'

/**
 * The report check:removed-names prints: the gone names, one line per doc line that still names them
 * (`path:line  names  excerpt`), and the skipped lines by path:line.
 * @param {ReturnType<typeof checkRemovedNames>} result
 * @param {string} label
 */
export function formatReport({ removed, ordinary, hits, skipped }, label) {
  if (removed.length === 0) {
    return `removed-names: no constant, env var, export or RPC that the diff removes under src/, supabase/ or scripts/ is gone (vs ${label}).`
  }
  const out = [`removed-names: ${removed.length} name(s) the diff removes under src/, supabase/ or scripts/ are gone (vs ${label}):`]
  for (const r of removed) out.push(`  ${r.name}  (${r.kind}, ${r.path})`)
  if (ordinary.length > 0) out.push(`Not searched (one lowercase word, which prose would match): ${ordinary.join(', ')}.`)
  if (hits.length === 0) {
    out.push(`No line in ${SEARCHED} still names them.`)
  } else {
    out.push(`${hits.length} line(s) in ${SEARCHED} still name them: update each one, or add a superseded note to a decision row.`, '')
    for (const h of hits) out.push(`${h.path}:${h.line}  ${h.names.join(', ')}  ${excerpt(h.text, h.names[0])}`)
  }
  if (skipped.length > 0) {
    out.push('', `Skipped ${skipped.length} line(s) that say superseded or dropped: ${skipped.map((s) => `${s.path}:${s.line}`).join(', ')}.`)
  }
  return out.join('\n')
}
