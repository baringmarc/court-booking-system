#!/usr/bin/env node
// Test file check (H39). The test-writer runs it on every test file it writes or changes, and /implement step 4 won't
// start the build until it exits 0. Helpers and the reasons for each rule are in scripts/lib/check-tests.mjs.
//
//   npm run check:tests -- <file…>               # the files to check
//   npm run check:tests                          # the test files changed or added vs HEAD
//   npm run check:tests -- --no-types <file…>    # skip `tsc -b` (about 15 seconds)
//
// Exits 1 when a file has an error: a path the guard won't accept, an import that isn't a direct dependency, a
// jest-dom matcher given expect.…, a path built from import.meta.url, or an ESLint error. Two more lists are printed
// without failing, for the test-writer to explain in its report: type errors in these files (`tsc -b` covers src/,
// supabase/functions/_shared/, e2e/ and worker/; red is fine only for names the task adds), and loose e2e names that
// a longer string under src/ also contains. Exits 2 when ESLint can't run. Read-only.

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { selectorsFromSource } from './lib/e2e-collisions.mjs'
import { appStrings, eslintProblems, formatReport, isE2e, looseNameHits, pathProblems, sourceProblems, typeErrorsFor } from './lib/check-tests.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const maxBuffer = 64 * 1024 * 1024
const args = process.argv.slice(2)
const noTypes = args.includes('--no-types')
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer })
const lines = (text) => text.split('\n').filter(Boolean)

const patterns = JSON.parse(readFileSync(join(root, '.claude', 'harness.json'), 'utf8')).tests ?? []
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const deps = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})])

let files = args.filter((a) => !a.startsWith('--')).map((f) => relative(root, isAbsolute(f) ? f : join(process.cwd(), f)))
if (files.length === 0) {
  const changed = [...lines(git('diff', '--name-only', 'HEAD')), ...lines(git('ls-files', '--others', '--exclude-standard'))]
  files = [...new Set(changed)].filter((f) => patterns.some((re) => new RegExp(re).test(f)) && existsSync(join(root, f)))
  if (files.length === 0) {
    console.log('check:tests: no test files changed vs HEAD. Pass the files to check.')
    process.exit(0)
  }
  console.log(`check:tests: the test files changed vs HEAD: ${files.join(', ')}\n`)
}

const problems = new Map()
const add = (file, list) => {
  if (list.length) problems.set(file, [...(problems.get(file) ?? []), ...list])
}
const sources = new Map()
for (const file of files) {
  const abs = join(root, file)
  if (!existsSync(abs)) {
    add(file, [{ rule: 'missing', line: 0, message: 'no such file' }])
    continue
  }
  const source = readFileSync(abs, 'utf8')
  sources.set(file, source)
  add(file, pathProblems(file, patterns))
  add(file, sourceProblems(file, source, { deps }))
}

// ESLint: H10's hook-return rule, unused parameters and the rest of the project's config.
const lintable = files.filter((f) => sources.has(f) && /\.[cm]?[jt]sx?$/.test(f))
if (lintable.length) {
  const r = spawnSync('npx', ['eslint', '--no-warn-ignored', '--format', 'json', ...lintable], { cwd: root, encoding: 'utf8', maxBuffer })
  if (r.status !== 0 && !r.stdout.trim().startsWith('[')) {
    console.error(`check:tests: ESLint could not run:\n${r.stderr || r.stdout}`)
    process.exit(2)
  }
  for (const [file, list] of eslintProblems(r.stdout, root)) add(file, list)
}
for (const list of problems.values()) list.sort((a, b) => a.line - b.line)

let typeErrors = null
if (!noTypes) {
  const r = spawnSync('npx', ['tsc', '-b', '--pretty', 'false'], { cwd: root, encoding: 'utf8', maxBuffer })
  typeErrors = typeErrorsFor(`${r.stdout}\n${r.stderr}`, files)
}

// Loose e2e names: compared with every string literal and JSX text under src/ (tracked and new files, tests excluded).
let nameHits = []
const e2eFiles = files.filter((f) => isE2e(f) && sources.has(f))
if (e2eFiles.length) {
  const srcFiles = [...lines(git('ls-files', '--', 'src')), ...lines(git('ls-files', '--others', '--exclude-standard', '--', 'src'))].filter(
    (f) => /\.tsx?$/.test(f) && existsSync(join(root, f)),
  )
  const app = appStrings(srcFiles.map((f) => ({ path: f, source: readFileSync(join(root, f), 'utf8') })))
  nameHits = looseNameHits(e2eFiles.flatMap((f) => selectorsFromSource(sources.get(f), f)), app)
}

const { text, errors } = formatReport({ files, problems, typeErrors, nameHits })
console.log(text)
process.exit(errors ? 1 : 0)
