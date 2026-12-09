import { useState } from 'react'

/** T46.5: a value the player types into a payment app (reference, amount) with a one-tap copy. */
export function CopyChip({ label, value, text }: { label: string; value: string; text: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    } catch {
      // No clipboard (or permission denied): the value stays on screen to copy by hand.
      setCopied(false)
    }
  }

  return (
    <span className="copy-chip">
      <span className="copy-chip-text">{text}</span>
      <button type="button" className="btn btn-small btn-outline" onClick={copy}>{copied ? 'Copied' : `Copy ${label}`}</button>
      <span role="status" className="sr-only">{copied ? 'Copied' : ''}</span>
    </span>
  )
}
