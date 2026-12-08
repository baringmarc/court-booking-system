// e2e selector collision check (H30): pure helpers behind scripts/e2e-collisions.mjs.
//
// Playwright matches role names, getByText and hasText as substrings unless `exact: true`, so new copy
// under src/ can make an old, loose e2e selector match two elements (T46.4's "Your courts are held"
// against a "Your courts" heading) or make a `getByRole(role).filter({ hasText })` match a new element
// with the same role (T46.5's new <dd>). These helpers list such pairs for a person to check.

/** Implicit ARIA roles of the tags a role-filter collision looks for. */
const TAG_ROLES = {
  dd: 'definition',
  dt: 'term',
  li: 'listitem',
  button: 'button',
  a: 'link',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
  td: 'cell',
  th: 'columnheader',
  tr: 'row',
  ul: 'list',
  ol: 'list',
}

// Lowercase identifiers, paths, class names and keys: not copy a user reads.
const NOT_COPY = /^[a-z0-9_\-./@:#?=&%[\]]*$/

function isTestFile(path) {
  return /\.test\.tsx?$/.test(path)
}

/**
 * Strings and opened tags on the added lines of a unified diff, for files under src/ that aren't tests.
 * @param {string} diffText
 * @returns {{ strings: string[], tags: string[] }}
 */
export function addedFromDiff(diffText) {
  const strings = new Set()
  const tags = new Set()
  let inScope = false
  for (const line of diffText.split('\n')) {
    if (line.startsWith('+++ ')) {
      const path = line.slice(4).trim().replace(/^b\//, '')
      inScope = path.startsWith('src/') && !isTestFile(path)
      continue
    }
    if (line.startsWith('diff --git ')) {
      inScope = false
      continue
    }
    if (!inScope || !line.startsWith('+')) continue
    const code = line.slice(1)

    for (const m of code.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)[\s>/]/g)) tags.add(m[1].toLowerCase())

    for (const m of code.matchAll(/>([^<>]+)</g)) addCopy(strings, m[1])

    for (const m of code.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) {
      addCopy(strings, m[1] ?? m[2] ?? m[3])
    }
  }
  return { strings: [...strings], tags: [...tags] }
}

function addCopy(set, raw) {
  const text = raw.trim()
  if (text.length < 2) return
  if (/^\{.*\}$/.test(text)) return // a JSX expression, not text
  if (NOT_COPY.test(text)) return
  set.add(text)
}

/** Index of the `)` that closes the `(` at `open`, skipping quoted text; -1 if unbalanced. */
function closingParen(src, open) {
  let depth = 0
  for (let i = open; i < src.length; i++) {
    const ch = src[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      i = endOfQuote(src, i)
      continue
    }
    if (ch === '(') depth++
    else if (ch === ')') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

function endOfQuote(src, start) {
  const q = src[start]
  for (let i = start + 1; i < src.length; i++) {
    if (src[i] === '\\') i++
    else if (src[i] === q) return i
  }
  return src.length
}

function lineAt(src, offset) {
  let n = 1
  for (let i = 0; i < offset; i++) if (src[i] === '\n') n++
  return n
}

const isExact = (args) => /\bexact\s*:\s*true\b/.test(args)

/** A leading string literal: { text, dynamic } or null. */
function literalAt(text) {
  const m = /^\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`)/.exec(text)
  if (!m) return null
  if (m[3] !== undefined) return { text: m[3], dynamic: m[3].includes('${') }
  return { text: m[1] ?? m[2], dynamic: false }
}

/** A leading string, regex literal or `new RegExp(...)`: { text, regex, flags, dynamic } or null. */
function matcherAt(text) {
  const lit = literalAt(text)
  if (lit) return { ...lit, regex: false, flags: '' }
  const re = /^\s*\/((?:[^/\\\n]|\\.)+)\/([a-z]*)/.exec(text)
  if (re) return { text: re[1], regex: true, flags: re[2], dynamic: false }
  const ctor = /^\s*new RegExp\(/.exec(text)
  if (ctor) {
    const open = ctor[0].length - 1
    const close = closingParen(text, open)
    const inner = close === -1 ? '' : text.slice(open + 1, close)
    const src = literalAt(inner)
    const flags = /,\s*['"]([a-z]*)['"]/.exec(inner)?.[1] ?? ''
    if (src) return { text: src.text, regex: true, flags, dynamic: src.dynamic }
    return { text: inner.trim(), regex: true, flags, dynamic: true }
  }
  return null
}

/**
 * Loose e2e selectors in one spec file: role names, getByText and hasText without `exact: true`,
 * and getByRole(role) chained into a hasText filter.
 * @param {string} source
 * @param {string} file
 */
export function selectorsFromSource(source, file) {
  const found = []
  const calls = /\b(getByRole|getByText|filter|locator)\(/g
  for (const m of source.matchAll(calls)) {
    const open = m.index + m[0].length - 1
    const close = closingParen(source, open)
    if (close === -1) continue
    const args = source.slice(open + 1, close)
    const line = lineAt(source, m.index)
    const push = (kind, matcher, extra = {}) =>
      found.push({ file, line, kind, text: matcher.text, ...extra, ...(matcher.regex ? { regex: true, flags: matcher.flags } : {}), ...(matcher.dynamic ? { dynamic: true } : {}) })

    if (m[1] === 'getByRole') {
      const role = literalAt(args)?.text
      const nameAt = /\bname\s*:\s*/.exec(args)
      if (nameAt && !isExact(args)) {
        const name = matcherAt(args.slice(nameAt.index + nameAt[0].length))
        if (name) push('role-name', name)
      }
      if (role && /^\s*\.filter\(\s*\{\s*hasText\b/.test(source.slice(close + 1))) {
        found.push({ file, line, kind: 'role-filter', text: `getByRole('${role}').filter({ hasText })`, role })
      }
    } else if (m[1] === 'getByText') {
      if (isExact(args)) continue
      const text = matcherAt(args)
      if (text) push('text', text)
    } else {
      const at = /\bhasText\s*:\s*/.exec(args)
      if (!at) continue
      const text = matcherAt(args.slice(at.index + at[0].length))
      if (text) push('has-text', text)
    }
  }
  return found
}

function textMatches(selector, added) {
  if (selector.dynamic) return false
  if (selector.regex) {
    try {
      return new RegExp(selector.text, selector.flags ?? '').test(added)
    } catch {
      return false
    }
  }
  return selector.text.length > 0 && added.toLowerCase().includes(selector.text.toLowerCase())
}

/**
 * Pairs of a loose selector and the added string (or `<tag>`) it could now also match.
 * @param {{ strings: string[], tags: string[] }} added
 * @param {ReturnType<typeof selectorsFromSource>} selectors
 */
export function findCollisions(added, selectors) {
  const out = []
  for (const selector of selectors) {
    if (selector.kind === 'role-filter') {
      const tag = added.tags.find((t) => TAG_ROLES[t] === selector.role)
      if (tag) out.push({ selector, added: `<${tag}>` })
      continue
    }
    for (const s of added.strings) {
      if (textMatches(selector, s)) out.push({ selector, added: s })
    }
  }
  return out
}

/** One line per collision: `file:line  text ⊂ "added"`. */
export function formatCollisions(collisions) {
  return collisions.map((c) => `${c.selector.file}:${c.selector.line}  ${c.selector.text} ⊂ "${c.added}"`).join('\n')
}
