import { describe, it, expect } from 'vitest'
import {
  addedFromDiff,
  selectorsFromSource,
  findCollisions,
  formatCollisions,
} from './e2e-collisions.mjs'

function diffFor(path: string, added: string[], removed: string[] = []): string {
  return [
    `diff --git a/${path} b/${path}`,
    'index 1111111..2222222 100644',
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -1,3 +1,3 @@',
    ' context line',
    ...removed.map((l) => `-${l}`),
    ...added.map((l) => `+${l}`),
  ].join('\n')
}

describe('addedFromDiff', () => {
  it('reads JSX text and the tag from an added line under src/', () => {
    const out = addedFromDiff(diffFor('src/features/booking/Pay.tsx', ['      <p>Your courts are held</p>']))
    expect(out.strings).toContain('Your courts are held')
    expect(out.tags).toContain('p')
  })

  it('reads quoted literals in all three quote styles', () => {
    const out = addedFromDiff(
      diffFor('src/lib/copy.ts', [
        "const a = 'Single quoted'",
        'const b = "Double quoted"',
        'const c = `Template quoted`',
      ]),
    )
    expect(out.strings).toEqual(expect.arrayContaining(['Single quoted', 'Double quoted', 'Template quoted']))
  })

  it('lowercases tags and reads tags that carry attributes', () => {
    const out = addedFromDiff(diffFor('src/a/B.tsx', ['<DD>{reference}</DD>', '<h2 className="x">Title</h2>']))
    expect(out.tags).toEqual(expect.arrayContaining(['dd', 'h2']))
    expect(out.strings).toContain('Title')
  })

  it('ignores test files and paths outside src/', () => {
    const diff = [
      diffFor('src/features/booking/Pay.test.tsx', ['<p>In a test file</p>']),
      diffFor('e2e/claim.spec.ts', ["await page.getByText('In e2e')"]),
      diffFor('docs/readme.md', ['<p>In docs</p>']),
      diffFor('src/lib/x.test.ts', ["const s = 'In a unit test'"]),
    ].join('\n')
    const out = addedFromDiff(diff)
    expect(out.strings).toEqual([])
    expect(out.tags).toEqual([])
  })

  it('ignores removed lines, context lines and the +++ header', () => {
    const out = addedFromDiff(
      diffFor('src/a/B.tsx', ['<span>New text</span>'], ['<section>Old removed text</section>']),
    )
    expect(out.strings).toContain('New text')
    expect(out.strings.join('|')).not.toContain('Old removed text')
    expect(out.strings.join('|')).not.toContain('context line')
    expect(out.tags).not.toContain('section')
    expect(out.strings.join('|')).not.toContain('b/src/a/B.tsx')
  })

  it('collects from several src files in one diff', () => {
    const diff = [
      diffFor('src/a/One.tsx', ['<li>First</li>']),
      diffFor('src/a/Two.tsx', ['<dt>Second</dt>']),
    ].join('\n')
    const out = addedFromDiff(diff)
    expect(out.strings).toEqual(expect.arrayContaining(['First', 'Second']))
    expect(out.tags).toEqual(expect.arrayContaining(['li', 'dt']))
  })

  it('returns empty lists for an empty diff', () => {
    expect(addedFromDiff('')).toEqual({ strings: [], tags: [] })
  })
})

describe('selectorsFromSource', () => {
  it('finds a role + name selector without exact (kind role-name) with a 1-based line', () => {
    const src = [
      "test('x', async ({ page }) => {",
      "  await expect(page.getByRole('heading', { name: 'Your courts', level: 2 })).toBeVisible()",
      '})',
    ].join('\n')
    const out = selectorsFromSource(src, 'e2e/multi-court-admin.spec.ts')
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({
      file: 'e2e/multi-court-admin.spec.ts',
      line: 2,
      kind: 'role-name',
      text: 'Your courts',
    })
  })

  it('does not return a role + name selector with exact: true', () => {
    const src = "await expect(page.getByRole('heading', { name: 'Your courts', exact: true })).toBeVisible()"
    expect(selectorsFromSource(src, 'e2e/a.spec.ts')).toEqual([])
  })

  it('finds getByText without exact and skips it with exact: true', () => {
    const src = [
      "await page.getByText('Loose text').click()",
      "await page.getByText('Exact text', { exact: true }).click()",
    ].join('\n')
    const out = selectorsFromSource(src, 'e2e/a.spec.ts')
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ kind: 'text', text: 'Loose text', line: 1 })
  })

  it('finds .filter({ hasText: string })', () => {
    const src = "const row = page.getByRole('row').filter({ hasText: 'Badminton 1' })"
    const out = selectorsFromSource(src, 'e2e/a.spec.ts')
    expect(out).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'has-text', text: 'Badminton 1', line: 1 })]),
    )
  })

  it('finds locator(..., { hasText }) with a string', () => {
    const src = "const card = page.locator('.card', { hasText: 'Court A' })"
    const out = selectorsFromSource(src, 'e2e/a.spec.ts')
    expect(out).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'has-text', text: 'Court A' })]),
    )
  })

  it('keeps the source text of a regex hasText', () => {
    const src = 'const x = page.locator(".row").filter({ hasText: /Paid in full/ })'
    const out = selectorsFromSource(src, 'e2e/a.spec.ts')
    const hit = out.find((s) => s.kind === 'has-text')
    expect(hit).toBeDefined()
    expect(hit?.text).toContain('Paid in full')
  })

  it('flags getByRole(role).filter({ hasText }) as role-filter with the role, line 33 case', () => {
    const src = [
      ...Array.from({ length: 32 }, () => ''),
      "  await expect(page.getByRole('definition').filter({ hasText: new RegExp(`^${reference}$`) })).toBeVisible()",
    ].join('\n')
    const out = selectorsFromSource(src, 'e2e/claim.spec.ts')
    const rf = out.find((s) => s.kind === 'role-filter')
    expect(rf).toBeDefined()
    expect(rf).toMatchObject({ file: 'e2e/claim.spec.ts', line: 33, role: 'definition' })
  })

  it('returns nothing for a file with no loose selectors', () => {
    const src = "await page.getByLabel('Name').fill('x')\nawait page.goto('/')"
    expect(selectorsFromSource(src, 'e2e/a.spec.ts')).toEqual([])
  })
})

describe('findCollisions', () => {
  const none = { strings: [] as string[], tags: [] as string[] }

  it('T46.4: "Your courts" heading name is a substring of the added "Your courts are held"', () => {
    const selectors = selectorsFromSource(
      "await expect(page.getByRole('heading', { name: 'Your courts', level: 2 })).toBeVisible()",
      'e2e/multi-court-admin.spec.ts',
    )
    const added = addedFromDiff(diffFor('src/features/booking/Pay.tsx', ['<p>Your courts are held</p>']))
    const out = findCollisions(added, selectors)
    expect(out).toHaveLength(1)
    expect(out[0].added).toBe('Your courts are held')
    expect(out[0].selector).toMatchObject({ file: 'e2e/multi-court-admin.spec.ts', text: 'Your courts' })
  })

  it('T46.4: the same selector with exact: true is not flagged', () => {
    const selectors = selectorsFromSource(
      "await expect(page.getByRole('heading', { name: 'Your courts', exact: true })).toBeVisible()",
      'e2e/multi-court-admin.spec.ts',
    )
    const added = addedFromDiff(diffFor('src/features/booking/Pay.tsx', ['<p>Your courts are held</p>']))
    expect(findCollisions(added, selectors)).toEqual([])
  })

  it('T46.5: a new <dd> collides with getByRole("definition").filter({ hasText }) (role-filter)', () => {
    const selectors = selectorsFromSource(
      "await expect(page.getByRole('definition').filter({ hasText: new RegExp(`^${reference}$`) })).toBeVisible()",
      'e2e/claim.spec.ts',
    )
    const added = addedFromDiff(diffFor('src/features/booking/Receipt.tsx', ['<dd>{reference}</dd>']))
    const out = findCollisions(added, selectors)
    expect(out.length).toBeGreaterThanOrEqual(1)
    expect(out.some((c) => c.selector.kind === 'role-filter' && c.selector.role === 'definition')).toBe(true)
  })

  it('a role-filter does not collide when no tag with that role was added', () => {
    const selectors = selectorsFromSource(
      "await page.getByRole('definition').filter({ hasText: 'x' })",
      'e2e/a.spec.ts',
    )
    expect(findCollisions({ strings: [], tags: ['p', 'div', 'span'] }, selectors)).toEqual([])
  })

  it.each([
    ['dd', 'definition'],
    ['dt', 'term'],
    ['li', 'listitem'],
    ['button', 'button'],
    ['a', 'link'],
    ['h3', 'heading'],
    ['td', 'cell'],
    ['th', 'columnheader'],
  ])('implicit role: <%s> is %s', (tag, role) => {
    const selectors = selectorsFromSource(
      `await page.getByRole('${role}').filter({ hasText: 'x' })`,
      'e2e/a.spec.ts',
    )
    const out = findCollisions({ strings: [], tags: [tag] }, selectors)
    expect(out.some((c) => c.selector.kind === 'role-filter')).toBe(true)
  })

  it('a loose getByText collides with an added string that contains it, case-insensitively', () => {
    const selectors = selectorsFromSource("await page.getByText('pay now').click()", 'e2e/a.spec.ts')
    const out = findCollisions({ strings: ['Pay now or later'], tags: [] }, selectors)
    expect(out).toHaveLength(1)
    expect(out[0].added).toBe('Pay now or later')
  })

  it('a loose getByText does not collide when exact: true', () => {
    const selectors = selectorsFromSource("await page.getByText('Pay now', { exact: true }).click()", 'e2e/a.spec.ts')
    expect(findCollisions({ strings: ['Pay now or later'], tags: [] }, selectors)).toEqual([])
  })

  it("hasText 'Badminton 1' collides with the added string 'Badminton 1 court'", () => {
    const selectors = selectorsFromSource(
      "const row = page.locator('.row').filter({ hasText: 'Badminton 1' })",
      'e2e/a.spec.ts',
    )
    const out = findCollisions({ strings: ['Badminton 1 court'], tags: [] }, selectors)
    expect(out).toHaveLength(1)
    expect(out[0].added).toBe('Badminton 1 court')
  })

  it('an equal string collides', () => {
    const selectors = selectorsFromSource("await page.getByText('Save').click()", 'e2e/a.spec.ts')
    expect(findCollisions({ strings: ['Save'], tags: [] }, selectors)).toHaveLength(1)
  })

  it('an anchored regex over a dynamic value does not match by text', () => {
    const selectors = selectorsFromSource(
      "await page.locator('dd').filter({ hasText: new RegExp(`^${reference}$`) })",
      'e2e/a.spec.ts',
    )
    expect(findCollisions({ strings: ['reference', '${reference}', 'Booking reference'], tags: [] }, selectors)).toEqual([])
  })

  it('an added string that matches nothing gives no collisions', () => {
    const selectors = selectorsFromSource(
      "await page.getByRole('heading', { name: 'Your courts' })\nawait page.getByText('Pay now')",
      'e2e/a.spec.ts',
    )
    expect(findCollisions({ strings: ['Totally unrelated copy'], tags: ['p'] }, selectors)).toEqual([])
    expect(findCollisions(none, selectors)).toEqual([])
  })

  it('a selector on a line the diff only removed is not an added string', () => {
    const added = addedFromDiff(
      diffFor('src/a/B.tsx', ['<p>Something else</p>'], ['<p>Your courts are held</p>']),
    )
    const selectors = selectorsFromSource("await page.getByText('Your courts')", 'e2e/a.spec.ts')
    expect(findCollisions(added, selectors)).toEqual([])
  })
})

describe('formatCollisions', () => {
  it('returns an empty string for no collisions', () => {
    expect(formatCollisions([])).toBe('')
  })

  it('prints one line per collision as file:line  <text> ⊂ "<added>"', () => {
    const selectors = selectorsFromSource(
      "\nawait expect(page.getByRole('heading', { name: 'Your courts' })).toBeVisible()",
      'e2e/multi-court-admin.spec.ts',
    )
    const out = formatCollisions(findCollisions({ strings: ['Your courts are held'], tags: [] }, selectors))
    expect(out).toBe('e2e/multi-court-admin.spec.ts:2  Your courts ⊂ "Your courts are held"')
  })

  it('joins several collisions with newlines', () => {
    const selectors = selectorsFromSource(
      "await page.getByText('Alpha')\nawait page.getByText('Beta')",
      'e2e/a.spec.ts',
    )
    const out = formatCollisions(findCollisions({ strings: ['Alpha one', 'Beta two'], tags: [] }, selectors))
    const lines = out.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toBe('e2e/a.spec.ts:1  Alpha ⊂ "Alpha one"')
    expect(lines[1]).toBe('e2e/a.spec.ts:2  Beta ⊂ "Beta two"')
  })
})
