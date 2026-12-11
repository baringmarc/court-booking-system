import { describe, it, expect } from 'vitest'
import { sedInPlace } from '../../.claude/hooks/lib/sed-in-place.mjs'

// Builder's edge cases for H27 (the reviewer's minor: find -exec and wrappers with their own options).
describe('sedInPlace: sed run through find -exec or a wrapper', () => {
  const blocked = [
    "find . -name '*.md' -exec sed -i 's/a/b/' {} \\;",
    "find . -execdir sed -i.bak 's/a/b/' {} +",
    "find . -type f -print0 | xargs -0 sed -i 's/a/b/'",
    "xargs -I {} sed -Ei 's/a/b/' {}",
    "sudo -u x sed -i 's/a/b/' f",
    "env -i sed -i 's/a/b/' f",
    "timeout 5 sed --in-place 's/a/b/' f",
    "sed --in-pl 's/a/b/' f",
    "sed --i=.bak 's/a/b/' f",
    `bash -c "sed -i 's/a/b/' f"`,
    `sh -ec "cd x && sed -i 's/a/b/' f"`,
    `eval "sed -i 's/a/b/' f"`,
  ]
  for (const cmd of blocked) {
    it(`blocks ${JSON.stringify(cmd)}`, () => {
      expect(sedInPlace(cmd)).toBe(true)
    })
  }

  const allowed = [
    "find . -exec sed -n '1p' {} \\; -name x",
    "find . -exec sed 's/a/b/' {} \\; -iname '*.md'",
    "xargs -0 sed -n '1p'",
    "find . -name sed",
    'grep -i sed f',
    "sed -l 5 's/a/b/' f",
    "sed --expression 's/i/x/' f",
    `bash -c "sed -n '1p' f"`,
    `bash -c "echo 'sed -i x'"`,
    'bash scripts/with-docker.sh docker ps',
  ]
  for (const cmd of allowed) {
    it(`allows ${JSON.stringify(cmd)}`, () => {
      expect(sedInPlace(cmd)).toBe(false)
    })
  }
})
