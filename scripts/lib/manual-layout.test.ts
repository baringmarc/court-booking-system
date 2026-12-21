// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  FOOTER_GAP_PX,
  COVER_MARGIN_PX,
  parseManualArgs,
  manualProblems,
  formatManualReport,
} from './manual-layout.mjs'

type Block = { tag: string; className: string; text: string; bottom: number }
type MeasuredPage = { id: string; number: number; footerTop: number | null; bottom: number; blocks: Block[] }
type Measurement = {
  pages: MeasuredPage[]
  ids: string[]
  links: { target: string; page: string }[]
  errors: string[]
}
type Problem =
  | { kind: 'overlap'; page: string; number: number; px: number; block: string }
  | { kind: 'missing-destination'; target: string; pages: string[] }
  | { kind: 'script-error'; message: string }

const block = (bottom: number, over: Partial<Block> = {}): Block => ({
  tag: 'DIV',
  className: '',
  text: 'x',
  bottom,
  ...over,
})

const page = (id: string, number: number, blocks: Block[], over: Partial<MeasuredPage> = {}): MeasuredPage => ({
  id,
  number,
  footerTop: 1000,
  bottom: 1100,
  blocks,
  ...over,
})

const measure = (over: Partial<Measurement> = {}): Measurement => ({
  pages: [],
  ids: [],
  links: [],
  errors: [],
  ...over,
})

describe('constants', () => {
  it('uses a 4px footer gap and a 20px cover margin', () => {
    expect(FOOTER_GAP_PX).toBe(4)
    expect(COVER_MARGIN_PX).toBe(20)
  })
})

describe('parseManualArgs', () => {
  it('no arguments is the normal build', () => {
    expect(parseManualArgs([])).toEqual({ check: false })
  })
  it('--check turns check mode on', () => {
    expect(parseManualArgs(['--check'])).toEqual({ check: true })
  })
  it('an unknown argument throws naming it and --check', () => {
    expect(() => parseManualArgs(['--chek'])).toThrow(/--chek/)
    expect(() => parseManualArgs(['--chek'])).toThrow(/--check/)
  })
  it('an extra argument beside --check throws naming it', () => {
    expect(() => parseManualArgs(['--check', 'extra'])).toThrow(/extra/)
    expect(() => parseManualArgs(['--check', 'extra'])).toThrow(/--check/)
  })
})

describe('manualProblems: overlap', () => {
  it('no problems gives an empty list', () => {
    const m = measure({ pages: [page('a', 1, [block(900)])] })
    expect(manualProblems(m)).toEqual([])
  })

  it('a block ending exactly at footerTop - gap fits', () => {
    const m = measure({ pages: [page('a', 1, [block(996)])] })
    expect(manualProblems(m)).toEqual([])
  })

  it('a block past the limit overlaps, with px rounded up to 0.1', () => {
    const m = measure({
      pages: [page('access', 5, [block(1003.66, { className: 'warn extra', text: 'Keep links private' })])],
    })
    expect(manualProblems(m)).toEqual([
      { kind: 'overlap', page: 'access', number: 5, px: 7.7, block: 'div.warn "Keep links private"' },
    ])
  })

  it('rounds a tiny overlap up to 0.1', () => {
    const m = measure({ pages: [page('a', 1, [block(996.01)])] })
    const [p] = manualProblems(m) as Extract<Problem, { kind: 'overlap' }>[]
    expect(p.px).toBe(0.1)
  })

  it('an exact 7.7 overlap stays 7.7 despite floating point', () => {
    const m = measure({ pages: [page('a', 1, [block(1003.7)])] })
    const [p] = manualProblems(m) as Extract<Problem, { kind: 'overlap' }>[]
    expect(p.px).toBe(7.7)
  })

  it('labels the block with the largest overlap; no class gives tag and text only', () => {
    const m = measure({
      pages: [
        page('a', 1, [
          block(1000, { tag: 'DIV', className: 'small', text: 'first' }),
          block(1013, { tag: 'P', className: '', text: 'Players can cancel' }),
          block(1005, { tag: 'UL', className: 'list', text: 'third' }),
        ]),
      ],
    })
    expect(manualProblems(m)).toEqual([
      { kind: 'overlap', page: 'a', number: 1, px: 17, block: 'p "Players can cancel"' },
    ])
  })

  it('ignores HEADER and FOOTER blocks', () => {
    const m = measure({
      pages: [
        page('a', 1, [
          block(5000, { tag: 'HEADER', text: 'head' }),
          block(5000, { tag: 'FOOTER', text: 'foot' }),
          block(900),
        ]),
      ],
    })
    expect(manualProblems(m)).toEqual([])
  })

  it('a page with no footer uses bottom - 20 as the limit (the cover)', () => {
    const fits = measure({ pages: [page('cover', 1, [block(1080)], { footerTop: null })] })
    expect(manualProblems(fits)).toEqual([])
    const over = measure({ pages: [page('cover', 1, [block(1090, { tag: 'H1', text: 'Title' })], { footerTop: null })] })
    expect(manualProblems(over)).toEqual([
      { kind: 'overlap', page: 'cover', number: 1, px: 10, block: 'h1 "Title"' },
    ])
  })

  it('reports every overlapping page in page order', () => {
    const m = measure({
      pages: [
        page('a', 1, [block(1010)]),
        page('b', 2, [block(900)]),
        page('c', 3, [block(1020)]),
      ],
    })
    const problems = manualProblems(m)
    expect(problems.map((p) => (p.kind === 'overlap' ? [p.page, p.number, p.px] : null))).toEqual([
      ['a', 1, 14],
      ['c', 3, 24],
    ])
  })
})

describe('manualProblems: links', () => {
  it('a link whose target exists is fine; an empty target is ignored', () => {
    const m = measure({
      pages: [page('a', 1, [])],
      ids: ['a', 'how'],
      links: [
        { target: 'how', page: 'a' },
        { target: '', page: 'a' },
      ],
    })
    expect(manualProblems(m)).toEqual([])
  })

  it('one problem per distinct missing target, pages listed once each in order', () => {
    const m = measure({
      ids: ['a'],
      links: [
        { target: 'nope', page: 'how' },
        { target: 'gone', page: 'how' },
        { target: 'nope', page: 'money' },
        { target: 'nope', page: 'how' },
      ],
    })
    expect(manualProblems(m)).toEqual([
      { kind: 'missing-destination', target: 'nope', pages: ['how', 'money'] },
      { kind: 'missing-destination', target: 'gone', pages: ['how'] },
    ])
  })
})

describe('manualProblems: unknown data-ref cross-references', () => {
  it('every data-ref left unresolved (the page script stops at the first) is a missing destination, plus the script error', () => {
    const m = measure({
      pages: [page('how', 1, [])],
      ids: ['how'],
      links: [
        { target: 'ghost', page: 'how' },
        { target: 'phantom', page: 'how' },
      ],
      errors: ['Unknown page ghost'],
    })
    expect(manualProblems(m)).toEqual([
      { kind: 'missing-destination', target: 'ghost', pages: ['how'] },
      { kind: 'missing-destination', target: 'phantom', pages: ['how'] },
      { kind: 'script-error', message: 'Unknown page ghost' },
    ])
  })
})

describe('manualProblems: script errors and ordering', () => {
  it('each page script error becomes a problem, in order', () => {
    const m = measure({ errors: ['Unknown page nope', 'Second'] })
    expect(manualProblems(m)).toEqual([
      { kind: 'script-error', message: 'Unknown page nope' },
      { kind: 'script-error', message: 'Second' },
    ])
  })

  it('lists overlaps, then missing destinations, then script errors', () => {
    const m = measure({
      pages: [page('a', 1, [block(1010)])],
      ids: [],
      links: [{ target: 'nope', page: 'a' }],
      errors: ['boom'],
    })
    expect(manualProblems(m).map((p) => p.kind)).toEqual(['overlap', 'missing-destination', 'script-error'])
  })
})

describe('formatManualReport', () => {
  it('no problems', () => {
    expect(formatManualReport([], 27)).toBe('Owner manual check: 27 pages, no problems.')
  })

  it('one problem uses the singular', () => {
    const problems: Problem[] = [{ kind: 'script-error', message: 'Unknown page nope' }]
    expect(formatManualReport(problems, 27)).toBe(
      'Owner manual check: 27 pages, 1 problem:\n  Page script error: Unknown page nope',
    )
  })

  it('several problems, one indented line each, in the given order', () => {
    const problems: Problem[] = [
      { kind: 'overlap', page: 'access', number: 5, px: 7.7, block: 'div.warn "Keep links private"' },
      { kind: 'overlap', page: 'cash', number: 6, px: 13, block: 'p "Players can cancel"' },
      { kind: 'missing-destination', target: 'nope', pages: ['how', 'money'] },
      { kind: 'script-error', message: 'Unknown page nope' },
    ]
    expect(formatManualReport(problems, 27)).toBe(
      [
        'Owner manual check: 27 pages, 4 problems:',
        '  Page 5 (access): content overlaps the footer by 7.7px at div.warn "Keep links private"',
        '  Page 6 (cash): content overlaps the footer by 13.0px at p "Players can cancel"',
        '  Link to #nope has no destination (on how, money)',
        '  Page script error: Unknown page nope',
      ].join('\n'),
    )
  })
})
