// H41: the owner manual's layout check. docs/owner-manual/build.mjs measures every page in Chromium and passes the
// measurement here, so both `--check` and the build list every problem instead of stopping at the first one.

/** Content must end at least this far above the footer's top rule. */
export const FOOTER_GAP_PX = 4
/** On a page with no footer (the cover), content must end this far above the page's bottom. */
export const COVER_MARGIN_PX = 20

const USAGE = 'Use --check to check the layout without writing a PDF, or no argument to build the PDF.'

/** No argument builds the PDF; `--check` only checks. Anything else is refused, so a typo can't write a PDF. */
export function parseManualArgs(argv) {
  if (argv.length === 0) return { check: false }
  if (argv.length === 1 && argv[0] === '--check') return { check: true }
  const unknown = argv.filter((arg, i) => arg !== '--check' || argv.indexOf(arg) !== i)
  throw new Error(`Unknown argument ${unknown.join(' ')}. ${USAGE}`)
}

// Rounded up to the next 0.1px, so a real overlap never prints as 0. The small epsilon keeps float noise
// (1003.7 - 996 = 7.700000000000045) from rounding an exact tenth up again.
const roundUpTenth = (px) => Math.max(1, Math.ceil(px * 10 - 1e-6)) / 10

const label = ({ tag, className, text }) => {
  const firstClass = className.trim().split(/\s+/)[0]
  return `${tag.toLowerCase()}${firstClass ? '.' + firstClass : ''} "${text}"`
}

function overlaps(pages) {
  const problems = []
  for (const page of pages) {
    const limit = page.footerTop === null ? page.bottom - COVER_MARGIN_PX : page.footerTop - FOOTER_GAP_PX
    let worst = null
    for (const block of page.blocks) {
      if (block.tag === 'HEADER' || block.tag === 'FOOTER') continue
      if (block.bottom > limit && (worst === null || block.bottom > worst.bottom)) worst = block
    }
    if (worst) {
      problems.push({ kind: 'overlap', page: page.id, number: page.number, px: roundUpTenth(worst.bottom - limit), block: label(worst) })
    }
  }
  return problems
}

function missingDestinations(ids, links) {
  const known = new Set(ids)
  const byTarget = new Map()
  for (const { target, page } of links) {
    if (!target || known.has(target)) continue
    const pages = byTarget.get(target) ?? []
    if (!pages.includes(page)) pages.push(page)
    byTarget.set(target, pages)
  }
  return [...byTarget].map(([target, pages]) => ({ kind: 'missing-destination', target, pages }))
}

/** Every layout problem in a measured manual: overlaps in page order, then missing link destinations, then script errors. */
export function manualProblems({ pages, ids, links, errors }) {
  return [
    ...overlaps(pages),
    ...missingDestinations(ids, links),
    ...errors.map((message) => ({ kind: 'script-error', message })),
  ]
}

const line = (problem) => {
  switch (problem.kind) {
    case 'overlap':
      return `Page ${problem.number} (${problem.page}): content overlaps the footer by ${problem.px.toFixed(1)}px at ${problem.block}`
    case 'missing-destination':
      return `Link to #${problem.target} has no destination (on ${problem.pages.join(', ')})`
    case 'script-error':
      return `Page script error: ${problem.message}`
  }
}

export function formatManualReport(problems, pageCount) {
  const head = `Owner manual check: ${pageCount} pages`
  if (problems.length === 0) return `${head}, no problems.`
  const count = problems.length === 1 ? '1 problem' : `${problems.length} problems`
  return [`${head}, ${count}:`, ...problems.map((p) => '  ' + line(p))].join('\n')
}
