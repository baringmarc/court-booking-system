#!/usr/bin/env node
// Removed names still in the docs (H34; promotes L2's dropped-name search). Lists the lines of SPEC.md,
// TASKS.md, docs/ (not docs/archive/), e2e/ and scripts/ that still name a constant, env var, export or RPC
// that the diff removes under src/, supabase/ or scripts/ and that no code at the new state still defines.
// A list to read, not a gate: it exits 0 unless git fails. Read-only.
//
//   npm run check:removed-names             # working tree (staged, unstaged and untracked) vs HEAD
//   npm run check:removed-names -- <ref>    # working tree vs <ref>, e.g. develop for a task committed in parts
//   npm run check:removed-names -- A..B     # the commits A..B, with B as the new state

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkRemovedNames, formatReport, parseRef, removedNames } from './lib/removed-names.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const lines = (text) => text.split('\n').filter(Boolean)

function git(args, { noMatchOk = false } = {}) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (error) {
    // git grep exits 1 with nothing on stderr when no line matches.
    if (noMatchOk && error.status === 1 && !error.stderr) return ''
    throw error
  }
}

/** `[<ref>:]<path>:<line>:<text>` lines from git grep -n. */
function parseGrep(text, ref) {
  const prefix = ref ? `${ref}:` : ''
  return lines(text).flatMap((raw) => {
    const m = /^(.+?):(\d+):(.*)$/.exec(raw.startsWith(prefix) ? raw.slice(prefix.length) : raw)
    return m ? [{ path: m[1], line: Number(m[2]), text: m[3] }] : []
  })
}

function main() {
  const { diffArgs, newRef, label } = parseRef(process.argv[2])
  let diff = git(['diff', '--unified=0', '--no-color', '--no-ext-diff', ...diffArgs, '--', 'src', 'supabase', 'scripts'])
  if (newRef === null) {
    // Untracked files aren't in `git diff`, and add lines only: of those, just a new migration's
    // `drop function` counts. Present each untracked migration as git presents a new file.
    for (const path of lines(git(['ls-files', '--others', '--exclude-standard', '--', 'supabase/migrations']))) {
      const body = readFileSync(join(root, path), 'utf8').split('\n')
      diff += `\ndiff --git a/${path} b/${path}\nnew file mode 100644\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${body.length} @@\n${body.map((l) => `+${l}`).join('\n')}`
    }
  }

  // One grep at the new state finds both the code that may still define a name and the doc lines that
  // name it; checkRemovedNames sorts out which path is which. `:(glob)*` is the top-level files.
  const names = removedNames(diff).map((r) => r.name)
  let found = []
  if (names.length > 0) {
    const where = newRef ? [newRef] : ['--untracked']
    const paths = ['src', 'supabase', 'scripts', 'e2e', 'docs', ':(exclude)docs/archive', ':(glob)*']
    const out = git(['grep', '-I', '-n', '-w', '-F', ...names.flatMap((n) => ['-e', n]), ...where, '--', ...paths], { noMatchOk: true })
    found = parseGrep(out, newRef)
  }
  console.log(formatReport(checkRemovedNames({ diff, codeLines: found, docLines: found }), label))
}

try {
  main()
} catch (error) {
  process.stderr.write(`check:removed-names: git failed: ${(error.stderr || error.message || String(error)).trim()}\n`)
  process.exit(1)
}
