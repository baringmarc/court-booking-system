#!/usr/bin/env node
// H32: prints the facts a test-writer brief must cite for each named `public` table (/implement step 4, L3):
// triggers (BEFORE/AFTER, events, the function each calls), check constraints, column defaults, generated columns.
//
//   npm run brief:table -- bookings payments [more tables…]
//
// Reads the LOCAL Supabase database only, through `docker exec` on its container, with one read-only catalog
// query. A `--db-url` naming any other host is refused (exit 2). Exit 2 also on a usage error or when the local
// database can't be reached; a name that is not a public table prints "not a table in public" (exit 1).

import { spawnSync } from 'node:child_process'
import { formatTableFacts, localDbUrlError } from './lib/brief-table.mjs'

const CONTAINER = 'supabase_db_court-booking-system'
const args = process.argv.slice(2)
const tables = []
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--db-url' || args[i].startsWith('--db-url=')) {
    const url = args[i].includes('=') ? args[i].slice('--db-url='.length) : args[++i] ?? ''
    const error = localDbUrlError(url)
    if (error) {
      console.error(error)
      process.exit(2)
    }
    // The URL is only checked: the query always runs on the local container, so say so rather than ignore it silently.
    console.error(`Note: --db-url is only checked; brief:table reads the local container ${CONTAINER}.`)
    continue
  }
  tables.push(args[i].replace(/^public\./, ''))
}

if (tables.length === 0) {
  console.error('Usage: npm run brief:table -- <table…>   (public tables of the LOCAL database)')
  process.exit(2)
}
const bad = tables.filter((t) => !/^[a-z_][a-z0-9_]*$/.test(t))
if (bad.length) {
  console.error(`Not a table name: ${bad.join(', ')}`)
  process.exit(2)
}

const list = tables.map((t) => `'${t}'`).join(', ')
const sql = `
select coalesce(json_agg(entry order by ord), '[]'::json) from (
  select n.ord, json_build_object(
    'table', n.name,
    'exists', c.oid is not null,
    'triggers', coalesce((
      select json_agg(json_build_object('name', t.tgname, 'tgtype', t.tgtype, 'function', pn.nspname || '.' || p.proname) order by t.tgname)
      from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
      where t.tgrelid = c.oid and not t.tgisinternal), '[]'::json),
    'checks', coalesce((
      select json_agg(json_build_object('name', k.conname, 'definition', pg_get_constraintdef(k.oid)) order by k.conname)
      from pg_constraint k where k.conrelid = c.oid and k.contype = 'c'), '[]'::json),
    'defaults', coalesce((
      select json_agg(json_build_object('column', a.attname, 'default', pg_get_expr(d.adbin, d.adrelid)) order by a.attnum)
      from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
      where d.adrelid = c.oid and a.attgenerated = '' and not a.attisdropped), '[]'::json),
    'generated', coalesce((
      select json_agg(json_build_object('column', a.attname, 'expression', pg_get_expr(d.adbin, d.adrelid)) order by a.attnum)
      from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
      where d.adrelid = c.oid and a.attgenerated <> '' and not a.attisdropped), '[]'::json)
  ) as entry
  from unnest(array[${list}]) with ordinality as n(name, ord)
  left join pg_class c on c.relname = n.name and c.relkind in ('r', 'p')
    and c.relnamespace = 'public'::regnamespace
) s;`

const run = spawnSync(
  'docker',
  ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'],
  { input: `begin read only;\n${sql}\nrollback;\n`, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
)
if (run.error || run.status !== 0) {
  console.error(`Could not read the local database (${CONTAINER}). Is it up? npx supabase start`)
  console.error((run.error?.message ?? run.stderr ?? '').trim())
  process.exit(2)
}
const json = run.stdout.split(/\r?\n/).find((line) => line.trim().startsWith('['))
if (!json) {
  console.error(`Unexpected output from the catalog query:\n${run.stdout}`)
  process.exit(2)
}
const catalog = JSON.parse(json)
console.log(formatTableFacts(catalog))
process.exit(catalog.some((entry) => !entry.exists) ? 1 : 0)
