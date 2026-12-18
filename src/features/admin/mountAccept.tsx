import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AcceptLinkPage } from './AcceptLinkPage'

/**
 * The venue's `/admin/accept` page on its own (T53.1): no venue lookup, router or auth state. A draft venue is
 * invisible to a signed-out visitor, so the app's `VenueProvider` would show its staff sign-in form instead.
 */
export function mountAccept(root: HTMLElement): void {
  createRoot(root).render(
    <StrictMode>
      <AcceptLinkPage />
    </StrictMode>,
  )
}
