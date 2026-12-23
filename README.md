# Claudex Courts

A court booking web app for a single multi-sport venue in the Philippines: badminton, pickleball, basketball and tennis. Players book an hour or more on a court, then pay online through PayMongo (test mode) or pay by GCash, Maya or bank transfer and upload a proof. Staff confirm payments, record walk-ins, run open play sessions and manage the venue from a separate admin area.

**Live demo:** https://court-booking-system-ashen.vercel.app (PayMongo test mode only; no real money moves).

This is a portfolio project. The product spec is [SPEC.md](SPEC.md), the work plan is [TASKS.md](TASKS.md), and the research behind each decision (with sources) is in [RESEARCH.md](RESEARCH.md).

| Venue page | Booking on a phone | Earnings |
| --- | --- | --- |
| ![The venue page at 360px: photos, name, address, opening line and amenities](docs/screenshots/home-phone.png) | ![The /book slot grid at 360px, with one merged open play block](docs/screenshots/book-phone.png) | ![The admin earnings at 360px](docs/screenshots/admin-earnings-phone.png) |

More screenshots, at phone and desktop sizes, are in [docs/screenshots](docs/screenshots). The demo video script is [docs/demo-script.md](docs/demo-script.md).

## What it does

**Players** (guests or signed-in):
- See the venue and book on one page: photos, address (a pin that opens Google Maps), whether it's open now, amenities, opening hours and policies, in the Plotline look (Fraunces and DM Sans, light and dark) and the venue's own color preset.
- See how many slots are free each day and when each sport is next free today. Pick a date from the date strip or a calendar, then one-hour slots on a live grid, up to 6 separate times on any courts. It shows each slot's time range and price, marks booked, closed, open play and past slots, and merges the hours of one booking, session or closure into a single block. It also handles opening hours that run past midnight.
- Check out as a guest (name, email, mobile number) or with an account, accepting the venue's waiver if it has one. The slot is held while the player pays. The ₱10 booking fee is shown on top of the court price.
- Pay online with PayMongo (GCash, Maya, card, QR Ph; test mode, when Plotline has switched it on for the venue), confirmed automatically by a signed webhook. Or pay manually: scan the venue's payment QR codes (GCash, InstaPay, Maya, banks), upload a receipt and say which account was used. Staff review it, and a rejection email carries a fresh link to upload again.
- Manage the booking from a private link (guests) or from My bookings (accounts). Cancel online while the booking is unpaid; once payment is sent, the venue moves or cancels it. If staff move a booking, the page shows the new time and the reason, and the player gets an email.

**Staff** (the `/admin` area, lazy-loaded so players never download it):
- See today's courts with each booker's name and review payment proofs. A new booking or proof shows live in the browser tab's title. Search and sort bookings. Walk-ins appear only at venues where Plotline has turned them on (a console switch).
- Follow the money on the dashboard: total revenue, the owner's earnings and Plotline's booking fees, what was collected per payment method for a day, week, month or custom range (with the change from the period before), booked hours and occupancy per court and sport, a daily chart, and what's coming up. Export bookings and payments to CSV (contact details only when ticked).
- Reschedule a confirmed booking to another court of the same sport or another time, with a reason the player sees. Once a booking has started, the rest of it moves as a booking of its own, so nothing already played is rewritten.
- Edit courts, rates by day and hour, opening hours (including overnight and 24 hours), blackouts and photos. Drag courts and info sections into order.
- Create one-off open play sessions that block courts and show their details and RSVP links to players.
- Set the venue's Google Maps link, social links, the waiver, info sections (policies, house rules), amenities, payment accounts with QR codes, and the website color preset.

## Stack

- **Frontend:** Vite, React 19, TypeScript (strict), React Router 7, TanStack Query; lucide-react for the amenity icons. Plain CSS with light and dark themes, mobile-first.
- **Backend:** Supabase. That's Postgres with Row Level Security, Auth (email and Google), Storage, Edge Functions (Deno), and pg_cron with pg_net for background jobs.
- **Payments:** PayMongo Checkout Sessions in test mode, through two Edge Functions.
- **Email:** a transactional outbox drained by an Edge Function (booking created, payment confirmed, proof rejected, cancelled and rescheduled). In production it sends through Resend from `mail.plotline.fit`; locally it delivers to Mailpit.
- **Hosting:** Vercel for the SPA. One hosted Supabase project.
- **Tests:** Vitest with Testing Library (about 630 tests), pgTAP (about 800 database tests), and Playwright end to end on desktop and a 360px phone, with axe accessibility checks.

## Architecture

```
Browser (React SPA on Vercel)
  ├─ reads:  supabase-js → PostgREST → tables and views, filtered by RLS
  ├─ writes: supabase-js → Postgres RPCs (security definer, every rule checked in SQL)
  └─ files and payments → Edge Functions (submit-payment-proof, create-paymongo-checkout, …)

PayMongo ── signed webhook ──> paymongo-webhook (Edge Function) ──> record_paymongo_payment (RPC)
pg_cron ──> expire_holds() every minute; kicks send-emails when the outbox has work
```

The rules live in the database, not just in the UI:
- **No double booking.** An exclusion constraint on `bookings (court_id, during tstzrange)` makes overlaps impossible.
- **One write path.** Bookings are written only through RPCs (`create_booking`, `create_walk_in`, `cancel_booking`, `review_payment`, `reschedule_booking`), and prices are computed on the server.
- **Rescheduling keeps the history.** A move writes a `booking_changes` row, and a split during play creates a continuation booking (₱0, no payment of its own, the same private link), so the original is only shortened.
- **Open play.** Sessions and bookings can't overlap. Because that rule spans two tables, each side checks the other under a per-court advisory lock.
- **RLS on every table**, with admin checks through `private.is_admin()`. Guests reach their booking with a random token that's stored only as a hash and kept in the URL fragment, which browsers never send to servers.
- **Timezone.** Times are `timestamptz` and shown in Asia/Manila. An "operating day" can run past midnight, and a 1 AM slot belongs to the day before.

```
src/
  features/<area>/   booking, admin, auth, account, catalog, openPlay, venue
                     (api.ts: plain async Supabase calls; hooks.ts: React Query hooks; components and tests)
  components/        shared UI (photo viewer, error and loading states, …)
  lib/               the Supabase client, generated database types, time and format helpers
  routes/            the router (admin routes lazy-loaded)
supabase/
  migrations/        every schema change, timestamped SQL
  tests/database/    pgTAP, one file per area
  functions/         Edge Functions (Deno)
e2e/                 Playwright flows against the full local stack
```

## Run it locally

You need Node 22.12 or newer (Vite 8) and Docker Desktop (for the local Supabase stack).

```bash
npm install
npx supabase start                 # local Postgres, Auth, Storage, Edge Functions and Mailpit (migrations and seed applied)
cp .env.example .env               # then set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY
                                   # to the API URL and publishable key printed by `npx supabase status`
cp supabase/functions/.env.example supabase/functions/.env   # PayMongo in stub mode, emails to Mailpit
npm run dev                        # http://localhost:5173
```

Only publishable keys go in the frontend. PayMongo and email secrets are Edge Function secrets. Sign-up emails arrive in Mailpit at http://127.0.0.1:54324. To make yourself an admin, set your profile's `role` to `admin` in Supabase Studio (http://127.0.0.1:54323).

## Tests

```bash
npm run verify      # typecheck, lint, Vitest, pgTAP (local database), production build: the gate for "done"
npm run test:e2e    # Playwright on desktop and 360px against the local stack (needs `npx supabase start`)
npm run screenshots # regenerates docs/screenshots with temporary demo data, then removes it
npm run tour:shots  # the admin tour pictures in docs/admin-tour (local stack; also copied to ../plotline-site)
npm run tour:video  # the admin demo video, poster and captions in docs/admin-tour (needs ffmpeg)
```

The admin tour pictures and video are what plotline-site shows; see [docs/admin-tour/README.md](docs/admin-tour/README.md).

pgTAP tests run in a transaction that's rolled back, acting as anon, a player and an admin through `set local role` and JWT claims. The e2e flows tag their data (`E2E…`, `e2e-…@example.com`) so global teardown removes it.

## Deployment

- Vercel builds `master` as production and other branches as previews.
- **Previews share the production database**: there's one hosted Supabase project (RESEARCH.md, M8). Treat preview testing as production data.
- Schema changes are migrations applied with `npm run db:push`, expand-then-contract, so the live frontend keeps working while the database changes ahead of it.
- PayMongo runs in test mode. Email goes through Resend in production.

## How it was built

Every task in [TASKS.md](TASKS.md) went through the same loop: research (recorded in RESEARCH.md), a plan gate for database or security work, then building with tests. `npm run verify` and the e2e suite had to pass, and a reviewer agent checked the work against the spec before each commit. The decisions log in SPEC.md §10 records why things are the way they are.
