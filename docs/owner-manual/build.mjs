// Print the editable HTML with the fonts and browser already used by the app.
// `--check` (H41) only checks the layout and writes no PDF. Both modes list every page that runs into its footer and
// every link with no destination; the build stops before writing a PDF if there is any.
import { mkdir, copyFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { parseManualArgs, manualProblems, formatManualReport } from '../../scripts/lib/manual-layout.mjs'

let args
try {
  args = parseManualArgs(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exit(1)
}

// Runs in the page, so it can't use anything from this module.
async function measure() {
  await Promise.all([...document.images].map(img => img.decode()))
  await document.fonts.ready
  const pageOf = el => el.closest('article')?.id ?? ''
  const pages = [...document.querySelectorAll('article')].map((article, index) => {
    const footer = article.querySelector(':scope > footer')
    const blocks = [...article.children].map(el => {
      const text = el.textContent.trim().replace(/\s+/g, ' ')
      return {
        tag: el.tagName,
        className: typeof el.className === 'string' ? el.className : '',
        text: text.length > 40 ? text.slice(0, 40) + '…' : text,
        bottom: el.getBoundingClientRect().bottom,
      }
    })
    return {
      id: article.id,
      number: index + 1,
      footerTop: footer ? footer.getBoundingClientRect().top : null,
      bottom: article.getBoundingClientRect().bottom,
      blocks,
    }
  })
  // The page script turns each known data-ref into a link and throws at the first unknown one, so every data-ref
  // still in the page is unresolved: its target is checked like a link's.
  const links = [
    ...[...document.querySelectorAll('a[href^="#"]')].map(a => ({ target: a.getAttribute('href').slice(1), page: pageOf(a) })),
    ...[...document.querySelectorAll('[data-ref]')].map(el => ({ target: el.dataset.ref, page: pageOf(el) })),
  ]
  const ids = [...document.querySelectorAll('[id]')].map(el => el.id)
  return { pages, ids, links }
}

const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(new URL('manual.html', import.meta.url).href)
  await page.emulateMedia({ media: 'print' })
  const measurement = await page.evaluate(measure)
  const problems = manualProblems({ ...measurement, errors })
  const report = formatManualReport(problems, measurement.pages.length)
  if (problems.length > 0) {
    console.error(report)
    if (!args.check) console.error('No PDF written. Fix these, then build again.')
    process.exitCode = 1
  } else if (args.check) {
    console.log(report)
  } else {
    console.log(report)
    const version = await page.locator('meta[name=version]').getAttribute('content')
    if (!/^\d+\.\d+$/.test(version)) throw new Error('Set the manual edition first.')
    const dir = fileURLToPath(new URL('../../public/guides/', import.meta.url))
    await mkdir(dir, { recursive: true })
    const versioned = dir + 'venue-owner-manual-v' + version + '.pdf'
    await page.pdf({ path: versioned, printBackground: true, preferCSSPageSize: true, tagged: true, outline: true })
    if ((await stat(versioned)).size > 2_000_000) throw new Error('Compress screenshots before releasing this edition.')
    await copyFile(versioned, dir + 'venue-owner-manual.pdf')
    console.log('Built edition', version, 'with', measurement.pages.length, 'pages')
  }
} finally {
  await browser.close()
}
