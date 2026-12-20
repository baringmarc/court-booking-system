// Builder's edge cases for scripts/lib/removed-names.mjs (H34 review, minor finding): a declaration
// counts only at the start of a line, so a test fixture's string or code after other code on the line
// doesn't keep a removed name defined.
import { describe, it, expect } from 'vitest'
import { checkRemovedNames } from './removed-names.mjs'

const diff = [
  'diff --git a/supabase/functions/_shared/ownerInvite.ts b/supabase/functions/_shared/ownerInvite.ts',
  'index 1111111..2222222 100644',
  '--- a/supabase/functions/_shared/ownerInvite.ts',
  '+++ b/supabase/functions/_shared/ownerInvite.ts',
  '@@ -1,3 +1,1 @@',
  "-export const OWNER_GUIDE_FILE = 'x.pdf'",
  '-const MAX_ATTACHMENT_BYTES = 10',
  '-export function ownerGuideUrl() {}',
].join('\n')
const ln = (path: string, line: number, text: string) => ({ path, line, text })
const gone = (codeLines: { path: string; line: number; text: string }[]) =>
  checkRemovedNames({ diff, codeLines, docLines: [] }).removed.map((r) => r.name).sort()

describe('checkRemovedNames: declarations only at the start of a line', () => {
  it('a declaration inside a string literal does not keep a name defined', () => {
    expect(
      gone([
        ln('scripts/lib/x.test.ts', 77, `    const out = removedIn('a.ts', ["export const OWNER_GUIDE_FILE = 'x.pdf'"])`),
        ln('scripts/lib/x.test.ts', 65, "      'const MAX_ATTACHMENT_BYTES = 5_000_000',"),
        ln('scripts/lib/x.test.ts', 90, "      removed: ['export function ownerGuideUrl() {}'],"),
      ]),
    ).toEqual(['MAX_ATTACHMENT_BYTES', 'OWNER_GUIDE_FILE', 'ownerGuideUrl'])
  })

  it('a declaration after other code on the line does not count', () => {
    expect(gone([ln('src/a.ts', 1, 'foo(); const MAX_ATTACHMENT_BYTES = 1')])).toContain('MAX_ATTACHMENT_BYTES')
  })

  it('an indented declaration still counts', () => {
    expect(
      gone([
        ln('src/a.ts', 1, "  export const OWNER_GUIDE_FILE = 'y.pdf'"),
        ln('src/a.ts', 2, '\tconst MAX_ATTACHMENT_BYTES = 1'),
        ln('src/a.ts', 3, '    export default async function ownerGuideUrl() {}'),
      ]),
    ).toEqual([])
  })
})
