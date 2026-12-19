import { CopyButton } from './CopyButton'
import { useCopy } from './useCopy'

/**
 * T46.5, T54.1: a value the player types into a payment app (the amount) with a one-tap copy icon. A failed copy says
 * nothing: the value stays on screen to copy by hand.
 */
export function CopyChip({ label, value, text }: { label: string; value: string; text: string }) {
  const { state, copy } = useCopy(value)
  return (
    <span className="copy-chip">
      <span className="copy-chip-text">{text}</span>
      <CopyButton name={`Copy ${label}`} copied={state === 'copied'} onCopy={copy} />
      <span role="status" className="sr-only">{state === 'copied' ? 'Copied' : ''}</span>
    </span>
  )
}
