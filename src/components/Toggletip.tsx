import { Info } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

type Props = {
  /** The button's accessible name, e.g. "About Plotline fees". */
  label: string
  children: ReactNode
}

/**
 * An info button whose text opens on click (T42.6, F25), closes on Escape (focus back on the button), a second click
 * or a click outside. The text is always in the DOM, visually hidden while closed, so a screen reader can still read it.
 * The open text spans the nearest `.toggletip-host` (position: relative) so it fits a phone screen.
 */
export function Toggletip({ label, children }: Props) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const textId = useId()

  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent | MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <span ref={root} className="toggletip">
      <button ref={button} type="button" className="toggletip-button" aria-label={label} aria-expanded={open}
        aria-describedby={textId} onClick={() => setOpen((o) => !o)}>
        <Info size={16} aria-hidden="true" />
      </button>
      <span id={textId} className={open ? 'toggletip-text open' : 'toggletip-text sr-only'}>{children}</span>
    </span>
  )
}
