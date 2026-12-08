#!/usr/bin/env node
// e2e selector collision check (H30; L8). Lists the loose e2e selectors (no `exact: true`) that the
// copy and elements a change adds under src/ could now also match, so a UI task can fix them before
// its first full gate. A list to read, not a gate: it always exits 0 unless git fails.
//
//   npm run check:e2e-collisions            # working tree (staged, unstaged and untracked) vs HEAD
//   npm run check:e2e-collisions -- <ref>   # working tree vs <ref>, e.g. develop for a whole branch

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { addedFromDiff, findCollisions, formatCollisions, selectorsFromSource } from './lib/e2e-collisions.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const base = process.argv[2] ?? 'HEAD'
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const lines = (text) => text.split('\n').filter(Boolean)

// New files aren't in `git diff`: present each untracked one as all-added.
const untracked = lines(git('ls-files', '--others', '--exclude-standard', '--', 'src'))
const untrackedDiff = untracked
  .map((path) => `diff --git a/${path} b/${path}\n+++ b/${path}\n` + readFileSync(join(root, path), 'utf8').split('\n').map((l) => `+${l}`).join('\n'))
  .join('\n')
const added = addedFromDiff(git('diff', '--unified=0', base, '--', 'src') + '\n' + untrackedDiff)

const specs = [...lines(git('ls-files', '--', 'e2e')), ...lines(git('ls-files', '--others', '--exclude-standard', '--', 'e2e'))].filter((f) =>
  /\.tsx?$/.test(f),
)
const selectors = specs.flatMap((file) => selectorsFromSource(readFileSync(join(root, file), 'utf8'), file))
const collisions = findCollisions(added, selectors)

console.log(`e2e-collisions: ${added.strings.length} added strings and ${added.tags.length} tags under src/ (vs ${base}), ${selectors.length} loose selectors in e2e/.`)
if (collisions.length === 0) {
  console.log('No loose e2e selector matches the added copy or elements.')
} else {
  console.log(`${collisions.length} possible collision(s): check each, and make the selector exact or scope it if it can now match two elements.\n`)
  console.log(formatCollisions(collisions))
}
