// H32: the table facts a test-writer brief needs for every table a fixture inserts into or updates (L3): triggers,
// check constraints, column defaults and generated columns, read from the LOCAL database's catalog. Briefs that
// missed `bookings_set_booking_fee` and `bookings_normalize_phone` cost disputes in T48.1 and T49.1.
// Pure helpers only; scripts/brief-table.mjs runs the catalog query.

const EVENTS = [
  [4, 'INSERT'],
  [16, 'UPDATE'],
  [8, 'DELETE'],
  [32, 'TRUNCATE'],
]

/**
 * Decodes `pg_trigger.tgtype`.
 * @param {number} tgtype
 * @returns {{ timing: 'BEFORE' | 'AFTER' | 'INSTEAD OF', events: string[], level: 'ROW' | 'STATEMENT' }}
 */
export function decodeTriggerType(tgtype) {
  const timing = tgtype & 64 ? 'INSTEAD OF' : tgtype & 2 ? 'BEFORE' : 'AFTER'
  const events = EVENTS.filter(([bit]) => tgtype & bit).map(([, name]) => name)
  return { timing, events, level: tgtype & 1 ? 'ROW' : 'STATEMENT' }
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

/**
 * Null for a database URL on this machine; otherwise why the script refuses it.
 * @param {string} url
 * @returns {string | null}
 */
export function localDbUrlError(url) {
  let host
  try {
    host = new URL(url).hostname
  } catch {
    return `Not a database URL: brief:table reads the LOCAL database only (127.0.0.1, localhost or ::1).`
  }
  if (LOCAL_HOSTS.has(host)) return null
  return `Refusing ${host}: brief:table reads the LOCAL database only (127.0.0.1, localhost or ::1), never a hosted project.`
}

/** @param {string} heading @param {string[]} lines */
function section(heading, lines) {
  return [heading, ...(lines.length ? lines : ['  none'])]
}

/**
 * @typedef {{ table: string, exists: boolean,
 *   triggers: { name: string, tgtype: number, function: string }[],
 *   checks: { name: string, definition: string }[],
 *   defaults: { column: string, default: string }[],
 *   generated: { column: string, expression: string }[] }} TableFacts
 */

/**
 * The brief-ready report: one block per table, in the order given.
 * @param {TableFacts[]} catalog
 * @returns {string}
 */
export function formatTableFacts(catalog) {
  return catalog
    .map((entry) => {
      const head = `## public.${entry.table}`
      if (!entry.exists) return [head, '  not a table in public'].join('\n')
      const triggers = entry.triggers.map((t) => {
        const { timing, events, level } = decodeTriggerType(t.tgtype)
        return `  - ${t.name}: ${timing} ${events.join(' OR ')} FOR EACH ${level} → ${t.function}()`
      })
      const checks = entry.checks.map((c) => `  - ${c.name}: ${c.definition}`)
      const defaults = entry.defaults.map((d) => `  - ${d.column} = ${d.default}`)
      const generated = entry.generated.map((g) => `  - ${g.column} generated always as ${g.expression}`)
      return [
        head,
        ...section('Triggers:', triggers),
        ...section('Check constraints:', checks),
        ...section('Defaults:', defaults),
        ...section('Generated columns:', generated),
      ].join('\n')
    })
    .join('\n\n')
}
