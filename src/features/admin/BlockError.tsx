import { ErrorMessage } from '../../components/ErrorMessage'

/**
 * A Today block's read failure (T42.8, F19). On its own it shows its message and Try again; while the dashboard's one
 * banner speaks for two or more failed blocks (`quiet`), only a short muted note, with no alert and no retry of its own.
 */
export function BlockError({ error, onRetry, quiet = false }: { error: unknown; onRetry: () => void; quiet?: boolean }) {
  if (quiet) return <p className="muted small">Couldn't load</p>
  return <ErrorMessage error={error} onRetry={onRetry} />
}
