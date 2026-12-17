// T53.3: the password-reset email. Its button must open Plotline's own /admin/accept page with the token in the address
// (`{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`), never Supabase's verify endpoint
// (`{{ .ConfirmationURL }}`), because any GET on that endpoint (a mail scanner, a preview) uses the one-time token up.
// `{{ .RedirectTo }}` is the `redirectTo` the forgot-password page sent: `<this venue's origin>/admin/accept`.
//
// The files are read as source text with Vite's `?raw` (as theme.test.ts does): tsconfig.app.json has no Node types, so
// `node:fs` would not typecheck here. `import.meta.glob` returns nothing for a file that does not exist yet, so a missing
// template fails an assertion instead of the whole file failing to load.
import { describe, expect, it } from 'vitest'

// Each glob is a literal (Vite reads it at build time) and matches one file, or nothing while the file is missing.
const configFiles = import.meta.glob('../../supabase/config.toml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const templateFiles = import.meta.glob('../../supabase/templates/recovery.html', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

function source(files: Record<string, string>): string | undefined {
  return Object.values(files)[0]
}

const EXPECTED_HREF = '{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery'

/** The lines of the `[auth.email.template.recovery]` table (up to the next table header), or null when it is not there. */
function recoveryTable(config: string): string[] | null {
  const lines = config.split('\n')
  const start = lines.findIndex((line) => /^\[auth\.email\.template\.recovery\]\s*(#.*)?$/.test(line))
  if (start === -1) return null
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => /^\[/.test(line))
  return end === -1 ? rest : rest.slice(0, end)
}

/** The value of an uncommented `key = "value"` line in a table. */
function tomlString(table: string[], key: string): string | undefined {
  for (const line of table) {
    const match = line.match(new RegExp(`^${key}\\s*=\\s*"([^"]*)"\\s*(#.*)?$`))
    if (match) return match[1]
  }
  return undefined
}

describe('supabase/config.toml recovery template (T53.3)', () => {
  it('has an [auth.email.template.recovery] table (not a comment) with the subject "Reset your Plotline password"', () => {
    const config = source(configFiles)
    expect(config, 'supabase/config.toml').toBeTruthy()
    const table = recoveryTable(config!)
    expect(table, '[auth.email.template.recovery] table').not.toBeNull()
    expect(tomlString(table!, 'subject')).toBe('Reset your Plotline password')
  })

  it('points content_path at ./supabase/templates/recovery.html', () => {
    const table = recoveryTable(source(configFiles) ?? '')
    expect(table, '[auth.email.template.recovery] table').not.toBeNull()
    expect(tomlString(table!, 'content_path')).toBe('./supabase/templates/recovery.html')
  })

  it('declares the recovery table once', () => {
    const config = source(configFiles) ?? ''
    expect(config.match(/^\[auth\.email\.template\.recovery\]/gm) ?? []).toHaveLength(1)
  })
})

describe('supabase/templates/recovery.html (T53.3)', () => {
  it('exists and is not empty', () => {
    const template = source(templateFiles)
    expect(template, 'supabase/templates/recovery.html').toBeTruthy()
    expect(template!.trim().length).toBeGreaterThan(0)
  })

  it('links {{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery, once, and no other link', () => {
    const template = source(templateFiles) ?? ''
    const hrefs = [...template.matchAll(/href\s*=\s*["']([^"']*)["']/gi)].map((m) => m[1].replaceAll('&amp;', '&').trim())
    expect(hrefs).toEqual([EXPECTED_HREF])
  })

  it("never goes through Supabase's verify endpoint: no {{ .ConfirmationURL }} and no {{ .Token }}", () => {
    const template = source(templateFiles) ?? ''
    expect(template, 'supabase/templates/recovery.html').not.toBe('')
    expect(template).not.toMatch(/\{\{\s*\.ConfirmationURL\s*\}\}/)
    expect(template).not.toMatch(/\{\{\s*\.Token\s*\}\}/)
    expect(template).not.toContain('/auth/v1/verify')
  })
})
