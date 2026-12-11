import { describe, it, expect } from 'vitest'
import { sedInPlace } from '../../.claude/hooks/lib/sed-in-place.mjs'

describe('sedInPlace: blocked forms', () => {
  const blocked = [
    "sed -i 's/a/b/' f",
    "sed -i.bak 's/a/b/' f",
    "sed -i '' 's/a/b/' f",
    "sed --in-place 's/a/b/' f",
    "sed --in-place=.bak 's/a/b/' f",
    "sed -Ei 's/a/b/' f",
    "sed -ni 's/a/b/p' f",
    "sed -n -i 's/a/b/p' f",
    "sed -e 's/a/b/' -i f",
    "cd x && sed -i 's/a/b/' f",
    "cat f | sed -i 's/a/b/' g",
    "echo hi; sed -i 's/a/b/' f",
    "false || sed -i 's/a/b/' f",
    "echo hi\nsed -i 's/a/b/' f",
    "FOO=1 sed -i 's/a/b/' f",
    "/usr/bin/sed -i 's/a/b/' f",
    "git commit -m \"never sed -i\" && sed -i 's/a/b/' f",
  ]
  for (const cmd of blocked) {
    it(`blocks ${JSON.stringify(cmd)}`, () => {
      expect(sedInPlace(cmd)).toBe(true)
    })
  }
})

describe('sedInPlace: allowed forms', () => {
  const allowed = [
    "sed -n '1,5p' f",
    "sed -e 's/a/b/' f",
    "sed 's/a/b/' f > g",
    "cat f | sed 's/a/b/'",
    "sed -E 's/a|b/c/' f",
    "sed --expression='s/a/b/' f",
    'git commit -m "never sed -i"',
    "echo 'sed -i x'",
    'grep -n "sed -i" CLAUDE.md',
    "grep -n 'sed --in-place' CLAUDE.md",
    "cd x && echo 'sed -i x' && ls",
    'ls -la',
    'git status',
    'npm run test',
    'perl -i -pe "s/a/b/" f',
    '',
  ]
  for (const cmd of allowed) {
    it(`allows ${JSON.stringify(cmd)}`, () => {
      expect(sedInPlace(cmd)).toBe(false)
    })
  }
})
