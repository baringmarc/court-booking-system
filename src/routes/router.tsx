import { createBrowserRouter } from 'react-router-dom'
import { Layout } from '../components/Layout'
import { PageLoader } from '../components/PageLoader'
import { MyBookingsPage } from '../features/account/MyBookingsPage'
import { LoginPage } from '../features/auth/LoginPage'
import { SignupPage } from '../features/auth/SignupPage'
import { RedirectIfAuthed, RequireAuth } from '../features/auth/RouteGuards'
import { BookingPage } from '../features/booking/BookingPage'
import { CheckoutPage } from '../features/booking/CheckoutPage'
import { VenueOpenGate } from '../features/venue/VenueProvider'
import { NotFoundPage } from './NotFoundPage'
import { VenuePage } from './VenuePage'

// Routes follow SPEC.md §7.
// Admin pages are lazy-loaded so players never download them.
export const router = createBrowserRouter([
  {
    element: <VenueOpenGate><Layout /></VenueOpenGate>,
    hydrateFallbackElement: <PageLoader />,
    children: [
      // One page at two addresses (T57.3): /book opens it at the booking part.
      { path: '/', element: <VenuePage /> },
      { path: '/book', element: <VenuePage /> },
      { path: '/book/checkout', element: <CheckoutPage /> },
      { path: '/booking/:ref', element: <BookingPage /> },
      { path: '/login', element: <RedirectIfAuthed><LoginPage /></RedirectIfAuthed> },
      { path: '/signup', element: <RedirectIfAuthed><SignupPage /></RedirectIfAuthed> },
      { path: '/me/bookings', element: <RequireAuth><MyBookingsPage /></RequireAuth> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    // The admin area has its own shell (SPEC §7), outside the public Layout.
    path: '/admin',
    hydrateFallbackElement: <PageLoader />,
    lazy: () => import('../features/admin/AdminLayout').then((m) => ({ Component: m.AdminLayout })),
    children: [
      {
        path: 'login',
        lazy: () => import('../features/admin/AdminLoginPage').then((m) => ({ Component: m.AdminLoginPage })),
      },
      {
        lazy: () => import('../features/admin/AdminGuard').then((m) => ({ Component: m.AdminGuard })),
        children: [
          {
            index: true,
            lazy: () => import('../features/admin/DashboardPage').then((m) => ({ Component: m.DashboardPage })),
          },
          {
            path: 'bookings',
            lazy: () => import('../features/admin/AdminBookingsPage').then((m) => ({ Component: m.AdminBookingsPage })),
          },
          {
            path: 'courts',
            lazy: () => import('../features/admin/CourtsPage').then((m) => ({ Component: m.CourtsPage })),
          },
          {
            path: 'courts/:id',
            lazy: () => import('../features/admin/CourtEditPage').then((m) => ({ Component: m.CourtEditPage })),
          },
          {
            path: 'schedule',
            lazy: () => import('../features/admin/SchedulePage').then((m) => ({ Component: m.SchedulePage })),
          },
          {
            path: 'open-play',
            lazy: () => import('../features/admin/OpenPlayPage').then((m) => ({ Component: m.OpenPlayPage })),
          },
          {
            path: 'extras',
            lazy: () => import('../features/admin/ExtrasPage').then((m) => ({ Component: m.ExtrasPage })),
          },
          {
            // Owner-only pages (T43.1): staff get "Owners only". The database still admits staff (SPEC §10 2026-12-05).
            lazy: () => import('../features/admin/OwnerGuard').then((m) => ({ Component: m.OwnerGuard })),
            children: [
              {
                path: 'settings',
                children: [
                  { index: true, lazy: () => import('../features/admin/SettingsPage').then((m) => ({ Component: m.SettingsPage })) },
                  { path: 'venue', lazy: () => import('../features/admin/VenueProfileSettingsPage').then((m) => ({ Component: m.VenueProfileSettingsPage })) },
                  { path: 'payments', lazy: () => import('../features/admin/PaymentSettingsPage').then((m) => ({ Component: m.PaymentSettingsPage })) },
                  { path: 'booking', lazy: () => import('../features/admin/BookingRulesSettingsPage').then((m) => ({ Component: m.BookingRulesSettingsPage })) },
                  { path: 'appearance', lazy: () => import('../features/admin/AppearanceSettingsPage').then((m) => ({ Component: m.AppearanceSettingsPage })) },
                  { path: 'policies', lazy: () => import('../features/admin/PoliciesSettingsPage').then((m) => ({ Component: m.PoliciesSettingsPage })) },
                ],
              },
              {
                path: 'reports',
                lazy: () => import('../features/admin/StatementPage').then((m) => ({ Component: m.StatementPage })),
              },
              {
                path: 'statement',
                lazy: () => import('../features/admin/StatementPage').then((m) => ({ Component: m.StatementPage })),
              },
            ],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])
