import { Check, Copy } from 'lucide-react'

/**
 * T54.1: a round 44px icon button that copies. After a copy it shows a check and a small "Copied" tag above it; the tag is
 * aria-hidden because the caller's status message says it once. The button never changes size, so nothing moves.
 */
export function CopyButton({ name, copied, onCopy }: { name: string; copied: boolean; onCopy: () => void }) {
  return (
    <span className="copy-button">
      <button type="button" className="btn btn-outline icon-btn" aria-label={name} onClick={onCopy}>
        {copied
          ? <Check className="copy-icon-done" size={20} strokeWidth={2.5} aria-hidden="true" />
          : <Copy className="copy-icon" size={20} aria-hidden="true" />}
      </button>
      {copied && <span className="copy-tag" aria-hidden="true">Copied</span>}
    </span>
  )
}
