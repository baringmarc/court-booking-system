import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { GuestBookingClaimer } from './features/account/GuestBookingClaimer'
import { AuthProvider } from './features/auth/AuthProvider'
import { ThemeSync } from './features/catalog/ThemeSync'
import { VenueProvider } from './features/venue/VenueProvider'
import { VenueTitleSync } from './features/venue/VenueTitleSync'
import { bootMode } from './bootMode'
import { isAcceptPath, isForgotPasswordPath } from './lib/acceptLink'
import { consumeExpiredLink, consumeInviteLink } from './lib/inviteLink'
import { queryClient } from './lib/queryClient'
import { supabase } from './lib/supabase'
import { router } from './routes/router'
import './index.css'

const root = document.getElementById('root')!
const isConsole = bootMode(window.location.hostname, window.location.search, window.sessionStorage) === 'console'

// Error reporting is its own chunk, loaded only when a DSN is configured (T16.3).
if (import.meta.env.VITE_SENTRY_DSN?.trim()) {
  void import('./lib/sentry').then((m) => m.initSentry(isConsole ? 'console' : 'app'))
}

if (isConsole) {
  document.title = 'Plotline Admin'
  // The platform console (app. host) is its own lazy chunk: no venue is resolved for it.
  void import('./features/console/mountConsole').then((m) => m.mountConsole(root))
} else if (isAcceptPath(window.location.pathname)) {
  // An emailed invite or access link (T53.1): its own small page, before the venue lookup and the router, because a
  // draft venue is invisible to a signed-out visitor and VenueProvider would show its staff sign-in form instead.
  void import('./features/admin/mountAccept').then((m) => m.mountAccept(root))
} else if (isForgotPasswordPath(window.location.pathname)) {
  // Where a forgotten password is reset (T53.3): standalone for the same reason, since a draft venue shows a signed-out
  // visitor only its staff sign-in form.
  void import('./features/admin/mountForgotPassword').then((m) => m.mountForgotPassword(root))
} else {
  // A used or expired link sent before T53.1 lands on /admin with Supabase's otp_expired error in the hash: say so on the
  // sign-in form instead (T53.2). The router was built on import with the old address, so it is moved there too.
  const expiredLink = consumeExpiredLink()
  if (expiredLink) void router.navigate(expiredLink, { replace: true })
  // An invited owner arrives with a session in the URL hash: sign them in before anything reads the session (T14.5c).
  void consumeInviteLink(supabase).then(() =>
    createRoot(root).render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <VenueProvider>
              <VenueTitleSync />
              <ThemeSync />
              <GuestBookingClaimer />
              <RouterProvider router={router} />
            </VenueProvider>
          </AuthProvider>
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
}
