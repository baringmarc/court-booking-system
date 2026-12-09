// T47.1 (F2): the player's primary button is a saturated fill that stands on its own, in light mode only;
// dark mode keeps the :root button tokens. Parsed from the raw stylesheet like theme.test.ts.
import { describe, expect, it } from 'vitest'
import css from '../index.css?raw'
import { contrast } from './contrast'

function declarations(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim().replace(/\s*\/\*.*$/, '')]))
}
const lightRoot = declarations(css.match(/^:root\s*{([^}]*)}/m)![1])
const darkRoot = { ...lightRoot, ...declarations(css.match(/@media \(prefers-color-scheme: dark\)\s*{\s*:root\s*{([^}]*)}/)![1]) }
const resolve = (raw: Record<string, string>, value: string): string =>
  value.replace(/^var\(--([a-z-]+)\)$/, (_, n: string) => resolve(raw, raw[n]))

const SELECTOR = ':root:not([data-theme]) .player'
const escaped = SELECTOR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const blocks = [...css.matchAll(new RegExp(`${escaped}\\s*{([^}]*)}`, 'g'))]

function playerTokens(index: number, base: Record<string, string>) {
  const block = blocks[index]
  expect(block, `block ${index + 1} of "${SELECTOR}"`).toBeDefined()
  const d = declarations(block[1])
  for (const k of ['btn', 'btn-hover', 'btn-text']) expect(d[k], `--${k}`).toBeTruthy()
  return { btn: resolve(base, d['btn']), hover: resolve(base, d['btn-hover']), text: resolve(base, d['btn-text']) }
}

describe('player primary button colours (T47.1)', () => {
  it('declares the light rule and a dark restore rule inside prefers-color-scheme: dark', () => {
    expect(blocks).toHaveLength(2)
    const darkMedia = css.match(new RegExp(`@media \\(prefers-color-scheme: dark\\)\\s*{\\s*${escaped}\\s*{[^}]*}`))
    expect(darkMedia, 'second rule sits in a dark media block').not.toBeNull()
  })

  it('light: button text is readable on the fill and the hover fill (4.5:1)', () => {
    const t = playerTokens(0, lightRoot)
    expect(contrast(t.text, t.btn)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(t.text, t.hover)).toBeGreaterThanOrEqual(4.5)
  })

  it('light: the fill stands on the page and on cards without its border (3:1 against --bg and --surface)', () => {
    const t = playerTokens(0, lightRoot)
    expect(contrast(t.btn, resolve(lightRoot, lightRoot['bg']))).toBeGreaterThanOrEqual(3)
    expect(contrast(t.btn, resolve(lightRoot, lightRoot['surface']))).toBeGreaterThanOrEqual(3)
  })

  it('light: is saturated, not the pale sage :root --btn', () => {
    const t = playerTokens(0, lightRoot)
    expect(resolve(lightRoot, lightRoot['btn']).toLowerCase()).toBe('#b7c4a8')
    expect(t.btn.toLowerCase()).not.toBe('#b7c4a8')
  })

  it('dark: restores the dark :root button tokens', () => {
    const t = playerTokens(1, darkRoot)
    expect(t).toEqual({
      btn: resolve(darkRoot, darkRoot['btn']),
      hover: resolve(darkRoot, darkRoot['btn-hover']),
      text: resolve(darkRoot, darkRoot['btn-text']),
    })
    expect(t.btn.toLowerCase()).toBe('#b7c4a8')
    expect(t.hover.toLowerCase()).toBe('#c9d4bc')
    expect(t.text.toLowerCase()).toBe('#3b2f2a')
  })
})
