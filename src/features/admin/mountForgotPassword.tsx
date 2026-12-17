import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ForgotPasswordPage } from './ForgotPasswordPage'

/**
 * The venue's `/admin/forgot-password` page on its own (T53.3), mounted like `/admin/accept`: no venue lookup, router or
 * auth state. A draft venue is invisible to a signed-out visitor, so the app's `VenueProvider` would show its staff
 * sign-in form instead.
 */
export function mountForgotPassword(root: HTMLElement): void {
  createRoot(root).render(
    <StrictMode>
      <ForgotPasswordPage />
    </StrictMode>,
  )
}
