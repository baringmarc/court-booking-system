# Plotline platform map

> The single source of truth for how Plotline's two repositories fit together. **This file lives only in `court-booking-system`.** `plotline-site` links here instead of keeping its own copy. Update this file first whenever something shared changes (§7).
>
> Status: written 2026-10-27. Some of this is the **target** (marked *target*), reached in the SaaS phases of [SAAS-PLAN.md](SAAS-PLAN.md). The rest is how things are today.

## 1. The two repositories

| Repo | What it is | Owns | Deploys to (*target*) |
| --- | --- | --- | --- |
| [`court-booking-system`](https://github.com/baringmarc/court-booking-system) (this repo) | **The platform and product.** The booking app every venue runs on, the venue admin area, our platform console, the database and all Edge Functions. | All Supabase schema and migrations, RLS, Edge Functions, the SaaS plan, the decisions log, the brand guide. | `*.plotline.fit` (one wildcard deployment): each venue at `<slug>.plotline.fit`, our console at `app.plotline.fit`. |
| [`plotline-site`](https://github.com/baringmarc/plotline-site) | **The marketing site.** Where venue owners learn about Plotline, see the demo and reviews, and send the contact form. | Its own frontend only: pages, copy (`src/config/site.ts`), styles. | `plotline.fit` and `www.plotline.fit`. |

Locally both repos sit side by side: `~/Documents/Projects/court-booking-system` and `~/Documents/Projects/plotline-site`. Code in one never imports files from the other; they meet only through the contract in §4.

## 2. Domains and hosts (*target*)

| Host | Served by | Notes |
| --- | --- | --- |
| `plotline.fit`, `www.plotline.fit` | plotline-site | Marketing. `www` redirects to the apex. |
| `<slug>.plotline.fit` | court-booking-system | One venue's booking site; `/admin` is its staff area. The app reads the subdomain to pick the venue. |
| `app.plotline.fit` | court-booking-system | Our platform console (leads, venues, invoices). Same build; the hostname selects console mode. |
| `claudex-courts.plotline.fit` | court-booking-system | Venue #1, Claudex Courts: the demo venue, reset nightly. The marketing site's "See a live demo" links here. |

- **Reserved subdomains** (never a venue slug): `www`, `app`, `api`, `admin`, `demo`, `staging`, `mail`, `help`, `blog`, `status`, `support`, `plotline`.
- **DNS and TLS:** one Cloudflare zone for `plotline.fit`. The apex points at plotline-site; a proxied wildcard record `*.plotline.fit` routes to court-booking-system. Cloudflare's free certificate covers the apex and `*.plotline.fit`.
- **Email:** `mail.plotline.fit` is in use (since 2026-10-30, T11.26): the verified Resend sending domain (SPF, DKIM and the bounce MX in the Cloudflare zone). Booking emails go from `bookings@mail.plotline.fit` with the venue's name, Supabase Auth emails from `no-reply@mail.plotline.fit` (T11.26).
- **Hosting:** Cloudflare (Workers static assets, free plan, commercial use allowed). Both repos deploy automatically on every push to `master` through Cloudflare Workers Builds (each Worker → Settings → Builds is connected to its GitHub repo; build `npm run build`, deploy `npx wrangler deploy`). Workers Builds doesn't run `npm run verify`, so it must pass before merging. The old Vercel URL (`court-booking-system-ashen.vercel.app`) only redirects (step 5 below), and staging still deploys to Vercel.
- **Deploying court-booking-system to Cloudflare (T13.8):** `wrangler.jsonc` serves `dist/` as static assets with SPA fallback on the route `*.plotline.fit/*`. Since T30.7 a Worker script (`worker/index.ts`, link previews per venue; the web manifest per venue since T30.8) runs in front of the assets **only for `/`, `/book` and `/manifest.webmanifest`** (`assets.run_worker_first`); everything else, `/assets/*` and `/icons/*` included, is served without it. It reads production's Supabase with the publishable key from `vars` in `wrangler.jsonc` (preview versions read staging's from `previews.vars`, below) and fails open on any error (the page unchanged; the static Plotline `public/manifest.webmanifest`). `public/_headers` marks `/booking/*` and `/admin*` `noindex` and gives the static manifest `application/manifest+json`. No service worker (the user's call, T30.8).
- **Worker budget (free plan, RESEARCH "Milestone 30"):** 100,000 Worker requests a day (reset at midnight UTC), 10 ms CPU each. Only Worker runs count, so roughly one per visit to `/` or `/book`, plus one per manifest read (browsers keep it for an hour, `max-age=3600`; T30.8). Past the cap a Worker-first path stops serving for the rest of the UTC day (Error 1027 or a 429; no fail-open is documented), so keep `run_worker_first` narrow, and move the account to Workers Paid before traffic nears it. Paths left out keep working.
  1. Once: `npx wrangler login`; in the Cloudflare dashboard add a **proxied** DNS record `*` (type `AAAA`, `100::`) in the `plotline.fit` zone. The apex and `www` keep pointing at plotline-site.
  2. Build with the production `.env` values (`npm run build`), then `npm run cf:deploy`. The Worker is named `court-booking-system` (it already held the route); the route is created from `wrangler.jsonc`.
  3. Check `https://claudex-courts.plotline.fit/` and a deep link (`/book`, `/admin/login`).
  4. Then set the secret `PUBLIC_ROOT_DOMAIN=plotline.fit` (`npx supabase secrets set`) and deploy the three functions (T13.6).
  5. Last, the old Vercel URL redirects to `claudex-courts.plotline.fit` (`vercel.json`, temporary 307, path kept, `assets/` excluded so already-open or cached old pages still load their scripts instead of failing on CORS; browsers keep `#token=` fragments). It takes effect when `develop` is merged into `master`, so do steps 3–4 first: until `PUBLIC_ROOT_DOMAIN` is set, emails and PayMongo returns still point at the Vercel URL.
  - Previews: `npm run cf:preview` uploads a version with its own preview URL. It has no venue subdomain, so open it with `?venue=<slug>`, and build it against staging. Workers Builds also makes a preview version for every push to a branch other than `master` (`develop` included). Wrangler refuses to build one unless `wrangler.jsonc` has a `previews` block, so `previews.vars` gives preview versions staging's `SUPABASE_URL` and publishable key (`avhxinkecylhptysgbjx`, public values), while `master` deploys keep the top-level production `vars` (2026-12-11). That block covers the Worker only: the frontend's Supabase URL comes from the build variables in Workers Builds settings.
  - Local check: `npm run build && npm run cf:dev` serves deep links on http://localhost:8788. `wrangler dev` hands the Worker the route's zone (`plotline.fit`) as the host, so it passes pages through; to see a venue's card against the local stack add `-- --local-upstream claudex-courts.plotline.fit --var SUPABASE_URL:http://127.0.0.1:54321 --var SUPABASE_PUBLISHABLE_KEY:<local publishable key>` (T30.7).

## 3. Supabase projects

| Project | Region | Used by | Status |
| --- | --- | --- | --- |
| **Production** | Singapore (`ap-southeast-1`) | Both repos | `jmichyttnqygwdcksbpg`, since the region move on 2026-11-17 (`docs/ops/REGION-MOVE.md`). The first production project, `sfssolhsthteonzgzfos` (created 2026-11-01), was in Ireland (`eu-west-1`); it's frozen as a safety net, paused at day 14 and deleted at day 30. The CLI stays linked to staging; deploy here deliberately with `--project-ref jmichyttnqygwdcksbpg` where the command takes it, otherwise `npx supabase link --project-ref jmichyttnqygwdcksbpg`, then link back. Free until the first paying venue, then Pro. |
| **Staging** | Singapore | Both repos, for previews and testing | Today's linked `court-booking-system` project. It also runs the current Vercel demo. |
| plotline-site's own local project | (local only, ports 553xx) | plotline-site | **Transitional.** Never deployed. Retired when its tables and functions move here (§5). |

**Rules:**
- **This repo owns the schema of every project.** Migrations, RLS, triggers, cron jobs, storage buckets and Edge Functions are created and changed **only here**. Two repos pushing migrations to one database break each other's migration history (`supabase db push` tracks applied versions), so plotline-site never runs `db push` or deploys functions to a shared project.
- plotline-site uses only the **publishable key** (in `VITE_*` vars), calls the Edge Functions in §4, and reads the public tables in §4. It generates its `database.types.ts` from the shared project (`supabase gen types --project-id <ref>`).
- Service-role keys and other secrets live only in Edge Function secrets of this repo.

## 4. The contract plotline-site depends on

Anything here is a **public API**: changing it can break the live marketing site. Follow §7.

### Edge Functions (live on the linked project since 2026-11-01: `site-contact` (T15.2) and `site-review` (T15.4))

Both are `POST`, called with `supabase.functions.invoke(name, { body })` and the publishable key (`verify_jwt = false`). Both answer `{ ok: true, … }` on success, and `{ ok: false, error }` with a readable message on 4xx/5xx. Bots (the honeypot filled, or the form sent within 3 seconds of first touch) get a fake success.

**`site-contact`**: a venue owner's contact form. Stores a lead and emails `LEAD_ALERT_TO` (best-effort: a failed alert never fails the save); no account is created. Only platform admins read leads (RLS); nothing in the marketing site reads them. Platform admins may delete a lead (`delete_lead`, T17.26); that never affects a venue or account and the same person can submit again.

| Field | Type | Rule |
| --- | --- | --- |
| `firstName`, `lastName` | string | 1–60 characters |
| `email` | string | valid email, ≤ 254; stored lowercase |
| `phone` | string | PH mobile (`09XXXXXXXXX` or `+639XXXXXXXXX`; spaces and dashes allowed) |
| `venueName` | string | 2–80 |
| `location` | string | city or town, 2–120 |
| `courts` | integer | 1–50 |
| `facebook` | string | optional, ≤ 200 |
| `message` | string | optional, ≤ 1000 |
| `consent` | boolean | must be `true` (agrees to be contacted and to the privacy notice) |
| `website` | string | honeypot: must be empty |
| `started` | number | ms timestamp of the first touch on the form |
| `turnstileToken` | string | Cloudflare Turnstile token (required in production) |

Replies: `200 { ok: true }`, `400 { ok: false, error }` for a validation error, `403` when Turnstile fails, `503` when the project has no `TURNSTILE_SECRET_KEY` (the form is unavailable; show "message us instead"), `500` on a server error. `SITE_ORIGINS` is enforced by CORS: a browser on another origin gets no `Access-Control-Allow-Origin` header and cannot read the reply (a non-browser client can still post; Turnstile is what stops it).

**`site-review`**: a review from a player or owner. Stored hidden (`approved = false`); shown once a platform admin approves it in the console's Reviews section. Only the honeypot and the 3-second timing check guard it (no Turnstile).

| Field | Type | Rule |
| --- | --- | --- |
| `name` | string | 1–60 |
| `venue` | string | optional, ≤ 80 |
| `quote` | string | 10–400 |
| `role` | `'player'` \| `'owner'` | |
| `rating` | integer | 1–5 |
| `consent` | boolean | must be `true` (allows us to show it) |
| `website`, `started` | | as above |

Reply: `200 { ok: true, message }`.

**Validation lives in `supabase/functions/_shared/siteForms.ts`** in this repo; the server's check is the one that counts. plotline-site keeps an **identical copy** at `src/lib/siteForms.ts` for instant form feedback. When the rules change, change them here first, then copy the file over unchanged.

### Live stacks (M29: contract written 2026-11-19, built here in T29.3–T29.7 and in plotline-site's Milestone 6 (T29.8); on staging and production since 2026-11-19)

Players open an organizer's stack on **PaddleLine**, plotline-site's free open-play queue, on their own phones from a link or QR and see it update live. PaddleLine is the new name of Paddle Stack (the user's call, 2026-12-24); only the shown name changes: the address stays `plotline.fit/paddle-stack`, so every link, name and field below is as before. **Players are view-only, with no player accounts; only the organizer, and the co-hosts they share the co-host link with (below), change anything.** Nothing here changes `public_venues`. Rationale and the user's calls: SPEC §10 2026-11-18, and 2026-12-30 for co-hosts; the spike and limits: RESEARCH "Milestone 29". Every name below is final once deployed; changes follow §7.

**`stack-live`** (Edge Function, `POST`, `verify_jwt = false`, CORS from `SITE_ORIGINS` exactly like `site-contact`): an organizer at plotline.fit goes live without signing in. It checks the body, verifies Turnstile, then creates a stack with no venue (through the service-role-only RPC `create_site_live_stack`, which plotline-site never calls).

| Field | Type | Rule |
| --- | --- | --- |
| `turnstileToken` | string | Cloudflare Turnstile token, a fresh one for every "Go live" (a token is single use and valid for 300 s; reset the widget after use). Required in production. |
| `courts` | integer | 1–12 |
| `title` | string | optional, ≤ 60 characters (trimmed; empty means no title) |

Replies: `200 { ok: true, code, secret }`; `400 { ok: false, error: 'invalid_input' }`; `403 { ok: false, error: 'bot_check_failed' }`; `409 { ok: false, error: 'busy' }` (300 live stacks already; "try again later"); `503 { ok: false, error: 'unavailable' }` when a hosted project has no `TURNSTILE_SECRET_KEY` (Go live is unavailable; the organizer can still run the board without sharing it; on a local stack the check is skipped when the secret is unset, as for `site-contact`, so e2e and smoke tests need no Cloudflare); `500 { ok: false, error: 'server_error' }`. Errors carry a stable `error` code, not prose; plotline-site words them. Logs hold no titles, names or snapshots.

- **`code`** identifies the stack and is public (it is in the link): 128 random bits, URL-safe. Stacks can't be listed or enumerated; only a known code reads.
- **`secret`** lets every device that holds it publish, End session included: the organizer's and each co-host's (together, the **hosts**). It is returned once, **only its hash is stored**, and it stays in each host's `localStorage`. It never goes in a query string or to any server call except `publish_live_stack`.

**RPCs** (called with the publishable key through `supabase.rpc`; the table `live_stacks` has no grants, so reads and writes happen only through these):

| RPC | Who | Returns / does |
| --- | --- | --- |
| `get_live_stack(p_code text)` | anyone | `{ title, courts, snapshot, version, ended, expires_at, venue }` where `venue` is `{ name, slug, logo_path }` for a venue's stack and `null` for a plotline.fit stack. `snapshot` is `null` until the first publish. `title` is `null` for an untitled stack (a blank title is stored as null). Hint `not_found` for an unknown or expired code (viewers show "This stack has ended"). `logo_path` is a path in the public `venue-media` bucket (`<supabase url>/storage/v1/object/public/venue-media/<logo_path>`); null when the venue has none. |
| `publish_live_stack(p_code text, p_secret text, p_version integer, p_snapshot jsonb, p_end boolean default false)` | anyone holding the secret | Stores the snapshot and broadcasts it. Returns `{ version, expires_at }`. |
| `create_venue_live_stack(p_open_play_session_id uuid)` | admins of the session's venue (signed in) | Returns `{ code, secret }`. Title and courts come from the session. Running it again for the same session returns the same `code` with a **new** secret: the newest device takes over and **every other host is cut off**, the organizer and all co-hosts: their publishes get `forbidden`, and co-host links made before stop working. Hints `forbidden`, `not_found`, `session_ended`, `busy`. Used only by this repo's `/admin/open-play`, not by plotline-site. |

`publish_live_stack` checks in this order and answers with the first failing **hint** (the error's `hint`, as the booking RPCs do): `not_found`, `forbidden` (wrong secret), `ended`, `stale_version` (`p_version` not above the stored one, usually because another host published first: take the newest board with `get_live_stack`, apply this host's own change on top and continue from its `version`), `too_fast` (under the minimum gap since the stack's last publish, whichever host made it: wait and retry with the latest snapshot), `too_large` (`p_snapshot` over 64 KB as text), `invalid_snapshot` (not a JSON object with an integer `v`), `limit_reached` (5,000 publishes for the stack). With `p_end = true` the stack is marked ended: it stays readable (final standings) and later publishes, from any host, get `ended`.

**Snapshot.** A JSON object with an integer `v` (the snapshot format version), at most 64 KB. **Its other fields belong to plotline-site**, which documents them in its SPEC; the database checks only size, object-ness and `v`. `p_version` is the publish counter, not `v`: it starts at 1 and must rise on every publish.

**Realtime.** A successful publish broadcasts `{ version, snapshot, ended }` with event name `snapshot` on the **public** channel `live-stack:<code>`, from the database, inside the publishing transaction (a failed publish sends nothing). Viewers subscribe with the publishable key and no sign-in (`supabase.channel('live-stack:' + code)`, default public channel, `.on('broadcast', { event: 'snapshot' }, …)`); the payload arrives with an extra `id` field, which clients ignore. If the broadcast itself fails, the snapshot is still stored and `publish_live_stack` still succeeds.
- **Hosts** (the organizer and every co-host): join the stack's channel as soon as the stack exists, or the co-host link is opened, and keep it for the session (it makes today's `realtime.messages` partition exist before the first publish). **Follow it:** a newer board from another host replaces the one shown. Each host publishes at most **one snapshot every 2 seconds** (coalesce changes) because each delivery to each phone counts toward the plan's 100 events a second. The server's 1 s minimum is shared by the whole stack, so a host can get `too_fast` because of another host's publish.
- **Fallback, for viewers and hosts:** if the channel status is `CLOSED`, `CHANNEL_ERROR` or `TIMED_OUT` (also when the project is over its Realtime limits), call `get_live_stack` every **15 seconds** until it reconnects; ignore any snapshot whose `version` is not above the one shown. Viewers show the time of the last update.

**Hand-off from a venue's `/admin/open-play`:** the page opens `https://plotline.fit/paddle-stack?live=<code>#key=<secret>` in a new tab. The secret is in the URL **fragment**, which browsers never send to a server; plotline-site reads it, moves it to `localStorage` and removes the fragment from the address bar. The player link is `https://plotline.fit/paddle-stack/live/<code>`.

**Co-host link** (plotline-site's T12.5 and T12.6; live since 2026-12-31): `https://plotline.fit/paddle-stack?host=<code>#key=<secret>`. The fragment is read, stored in `localStorage` and removed from the address bar, as in the venue hand-off. Anyone who has the link can run the session until it ends or expires. Before it replaces anything on the device, the page checks the key with `publish_live_stack` and `p_version: 0`, which stores nothing: a good key gets `stale_version`, a wrong one `forbidden`. **So `not_found`, `forbidden` and `ended` must keep being answered before `stale_version`**; changing that order breaks co-host links. **A co-host can't be cut off alone:** a stack has one secret. For a venue's stack, running `create_venue_live_stack` again replaces it, for every host at once; a plotline.fit stack's secret can't be replaced.

**Life and limits** (assumed in SPEC §10 2026-11-18; confirmed at T29.4's plan gate): a stack lives until **24 hours after its last publish** (`expires_at`); an hourly job deletes expired stacks. At most 300 live stacks at once, 64 KB a snapshot, 5,000 publishes a stack. **Privacy:** player names in a snapshot are stored on Plotline's servers in Singapore until the stack is deleted, and each broadcast also stays in Supabase Realtime's message table for **up to 3 days**, so plotline-site's Privacy page says "up to 3 days after its last change". A venue stack disappears with its venue; ending the session does not delete it early.

**Environment:** `stack-live` shares the project's `TURNSTILE_SECRET_KEY` and `SITE_ORIGINS` (§4 Environment). Staging and production need the secret before `stack-live` works. plotline-site adds no new variables.

### Tables and views plotline-site reads

| Object | Access | Columns plotline-site uses |
| --- | --- | --- |
| `public.reviews` | anon `select`; RLS returns approved rows only | `id, name, venue, quote, role, rating, created_at` |
| `public.public_venues` (T14.13, T17.7) | anon `select`: active venues approved by a platform admin (`venues.showcase_approved`). Existing `venue_settings.showcase_opt_in` values are retained unchanged for review and do not publish a venue; platform admins change approval through `set_venue_showcase_approval`. | `slug, name, city, logo_url` (link: `https://<slug>.plotline.fit`). The columns and types remain unchanged. `logo_url` is a path inside the public `venue-media` bucket (the venue's banner, else its first court photo, else null): prefix it with `<supabase url>/storage/v1/object/public/venue-media/`. `city` may be empty. |

plotline-site never writes to tables directly and never reads `leads` or `live_stacks` (live stacks go through the RPCs above).

M12 (done 2026-10-31) made the schema multi-venue (`venues`, `venue_members`, `platform_admins`, `venue_id` everywhere) and dropped `profiles.role` and `venue_settings.id`. None of that is part of this contract, so plotline-site needed no change; its generated types lose only those columns.

### Environment

| Repo | Variable | Value |
| --- | --- | --- |
| plotline-site | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | The shared project's URL and publishable key (staging or production) |
| plotline-site | `VITE_TURNSTILE_SITE_KEY` | Cloudflare Turnstile site key (public) |
| this repo, Edge Function secrets | `SITE_ORIGINS` | Allowed origins for the site functions, comma-separated: `https://plotline.fit,https://www.plotline.fit` (plus `http://localhost:5173` on staging) |
| this repo, Edge Function secrets | `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile secret. Required on hosted projects; skipped locally when unset. |
| this repo, Edge Function secrets | `LEAD_ALERT_TO` | Addresses (comma-separated) emailed when `site-contact` stores a lead. Unset: no alert. Uses the booking-email transport (`EMAIL_TRANSPORT`, `RESEND_API_KEY`, `EMAIL_FROM`). |
| this repo, Edge Function secrets | `SENTRY_DSN` | Sentry DSN for every Edge Function, including `site-contact` and `site-review` (T16.3). Unset: no error reporting. Events are scrubbed (SPEC §10 2026-11-08). |
| this repo, Edge Function secrets | `PUBLIC_ROOT_DOMAIN` | `plotline.fit` (T13.6). Booking return and email links go to `https://<venue slug>.plotline.fit`, built from the booking's own venue, never from a request value. Unset until the wildcard DNS is live (T13.8); `PUBLIC_SITE_URL` stays as the exact allow-list for localhost and the old Vercel URL. |
| Supabase Auth, URL configuration | Redirect URLs | Add `https://*.plotline.fit/**` (done by hand in the dashboard; T13.6). Keep the existing entries until T13.8. A password-reset email (T53.3) sends the venue's own origin as `redirectTo`, so the venue host must match this list: a host that doesn't is silently replaced by the Site URL, and the emailed link goes there with no error. |
| Supabase Auth, Email Templates | Reset password (T53.3) | Pasted by hand into each hosted project's dashboard (Authentication → Email Templates → Reset password; staging `avhxinkecylhptysgbjx` and production `jmichyttnqygwdcksbpg`): subject `Reset your Plotline password` and the body of `supabase/templates/recovery.html`, the repo copy that local Supabase loads through `[auth.email.template.recovery]` in `supabase/config.toml`. Its button links `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`: the venue's own `/admin/accept` page (the forgot-password page sends `redirectTo = <venue origin>/admin/accept`), never Supabase's verify endpoint, which any GET uses up. **Paste it before or with the frontend release:** until then Supabase's default email (a verify link) is sent and lands on `/admin/accept` with no `token_hash`, which says the link isn't valid. Only the Forgot password page sends a recovery email, so the template is inert until that frontend ships. The only throttles are Supabase's: `max_frequency` per address (60 seconds by default; it answers 429 for an address with an account and nothing for one without) and the project's Auth email rate limit. |

## 5. Moving plotline-site's backend here (Phase 5) ✅ built here (M14–M15)

Today plotline-site has its own migration (`venue_signups`, `reviews`) and Edge Functions (`register`, `feedback`), and its sign-up creates auth accounts with a 7-day trial. Under the plan, owners don't sign up and there's no trial, so:

| Today (plotline-site) | Target (this repo) |
| --- | --- |
| `venue_signups` (auth user + trial) | `leads` (no account; status `new` → `talking` → `won` / `lost`, with notes) |
| `reviews` | `reviews` (same shape; admins can approve in-app) |
| `register` function | `site-contact` |
| `feedback` function | `site-review` |
| `_shared/validate.ts` | `_shared/siteForms.ts` (+ the copy in plotline-site) |

The backend side is done and live on the linked project (`leads` T14.2, `reviews` T15.4, `site-contact` T15.2, `site-review` T15.4, the lead alert T15.3); the drafts folder is deleted. **What plotline-site does next** (its own tasks, in its repo):
1. **T1.8:** switch its forms to `site-contact` and `site-review` (already done in T1.7), then delete `features/signup`, `/welcome`, its `supabase/migrations`, `functions` and `tests`, and the old `db:*` scripts. Generate types from the shared project.
2. **T1.11b:** set `VITE_TURNSTILE_SITE_KEY` (production widget), `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the Cloudflare Workers deploy, then deploy the apex and `www`.
3. Keep `src/lib/siteForms.ts` byte-identical to `supabase/functions/_shared/siteForms.ts` (checked on 2026-11-01).

## 6. Shared values

- **Brand:** [`docs/BRAND.md`](BRAND.md) in this repo is the brand guide for both sites (palette, Fraunces and DM Sans, the logo). The logo files originally came from plotline-site; both repos keep their own copies of the assets.
- **Product name:** Plotline. Venues' public pages show the venue's name, with "Powered by Plotline" linking to `https://plotline.fit`.
- **Pricing (not final):** free for venues; a ₱10 booking fee per confirmed online booking, paid by the player. See SAAS-PLAN §1 and §5. The marketing copy must match.
- **Support contacts** (email, Messenger): set once in plotline-site's `src/config/site.ts`; this repo's emails and footer use the same values.

- **Admin tour assets (M21):** the pictures and demo video on plotline-site's landing page are made here and only displayed there. Source: `docs/admin-tour/` (ten PNGs, `admin-demo.mp4`, `admin-demo.webm`, `admin-demo-poster.jpg`, `admin-demo.vtt`; stable names, listed in its README). Commands: `npm run tour:shots` and `npm run tour:video` (local stack; the video needs ffmpeg). Each copies its files to `../plotline-site/public/admin-tour/` when that repo is checked out, and the two copies must stay byte-identical. This repo re-captures whenever an admin page in the tour changes, and before a plotline-site release that changes the tour; plotline-site never edits the files.

## 7. Changing something shared

1. **Update this file first:** the contract, the domains, or the shared values.
2. Record the decision in SPEC.md §10 (and SAAS-PLAN.md if it's a plan change).
3. **Build it here** with tests, and deploy it to staging, then production. Keep it backward compatible (expand → deploy → contract): the live marketing site must keep working until it's updated.
4. **Update plotline-site:** copy `siteForms.ts` if the rules changed, regenerate types, adjust the forms.
5. Remove anything old only after both are live.

**Release notes**

- **2026-12-22, M56 Owner email when payments wait (T56.1–T56.3; the user's approval after the close-out commit `75ca3dc`):** once an hour, inside a venue's opening hours, its owners get one email when a new payment proof is waiting ("You have N payments waiting for confirmation at <venue>", a **Review payments** button to the venue's `/admin/bookings`). Backend only, the migration first: `npx supabase db push --linked --project-ref jmichyttnqygwdcksbpg`, after a dry run that listed only `20261221171907_t56_1_owner_alerts.sql`, applied it (the CLI stayed linked to staging `avhxinkecylhptysgbjx`, which had it since earlier that day); `npm run preflight:release -- --project-ref jmichyttnqygwdcksbpg` then passed at `75ca3dc` (115 migrations, 12 functions, 12 of 12 venues on schedule v2). Only then `send-emails` (v12 → v13, bundle `c6e0bae1b5f0…`, ACTIVE, `verify_jwt` false), the same bundle as staging's v31; the reverse order would make every worker run answer 500 after the booking emails. `email-guest-link` stays v11: it also imports `_shared/emailTemplates.ts`, whose shared `layout()` leaves its emails unchanged. A read-only query on production afterwards: the `owner-alerts` cron job at `0 * * * *`, the migration recorded, 0 alerts queued (no venue had a proof waiting). No frontend, secrets or contract change (`site-contact`, `site-review`, `reviews` and `public_venues` are untouched); the marketing site is unaffected. The commits are on branch `feature-email-reminder`, not yet on `develop` or `master`. Not checked from here: a real owner alert on production, or the deployed worker's next run.
- **2026-12-21, M55 No player cancellation after payment (T55.1–T55.3; the user's approval after merging PR #79):** players and guests cancel online only while a booking is unpaid; once payment is sent, the booking page sends them to the venue. The frontend went first: PR #79 merged `develop` at `ceff4e3` into `master` as `338bc6c`, Workers Builds deployed it (success, 09:47:23 UTC), and the live bundle on `claudex-courts.plotline.fit` had the new copy ("You can cancel online until you send payment", "Need to change your time?", the `payment_sent` message). Only then did migration `20261220190309_t55_1_cancel_unpaid_only` go to production `jmichyttnqygwdcksbpg` (the CLI linked there, a dry run listing only it, `db push`, `migration list` showing it remote, then linked back to staging `avhxinkecylhptysgbjx`, which had it since earlier that day). `send-emails` (v11 → v12, bundle `91d89bf26c08…`) and `email-guest-link` (v10 → v11, `a790b3b1a44c…`) followed on production, the same bundles as staging's v30 and v25 (the guest-link footer now says "see and manage the booking"). `npm run preflight:release -- --project-ref jmichyttnqygwdcksbpg` passed after the push: 114 migrations, 12 functions, 12 of 12 venues on schedule v2. No secrets changed and no contract change (`site-contact`, `site-review`, `reviews` and `public_venues` are untouched), but plotline-site's copy described the old rule, so it was changed the same day: the FAQ "What if a player cancels?" (`src/config/site.ts:567`), the Settings tour callout "cancellation rules" (`site.ts:376`), the venue terms' fee line (`src/config/legal.ts:35`, now saying a venue cancel credits the fee even at the player's request, the user's call, SPEC §10) and the ten admin tour pictures, re-captured with `npm run tour:shots` (plotline-site's SPEC §6 row 2026-12-21; its TASKS Handoff records the commit and deploy). The demo venue's "Cancellation and refund policy" was updated on staging and production the same day (the last block of `seed.sql`). Not checked from here: a booking page on production in a browser, a real cancel, or a real email.
- **2026-12-18, M53 Owner sign-in links that survive (T53.1–T53.4; each step the user's):** invite and fresh access emails now link the venue's own `/admin/accept?token_hash=…` page, whose button signs the owner in, and the admin login has **Forgot your password?** through Supabase's recovery email. Links sent before keep working (`consumeInviteLink`). No migration and no contract change; the marketing site is unaffected. **Staging** `avhxinkecylhptysgbjx`: the Reset password template is in (the user tested Forgot password; staging's frontend is `develop` on the old Vercel URL), then `invite-venue-owner` at `29ce1d4` was deployed (v21 → v22, bundle `5ae65bca79f2…` → `c33c6c686dfb…`; `204` to a CORS preflight, `401` without auth); `functions list` later the same day showed v24 with the same bundle. **Production** `jmichyttnqygwdcksbpg`: PR #74 (`028cbc5`) merged `develop` at `29ce1d4` into `master`; after the Cloudflare build, `claudex-courts.plotline.fit/admin/accept` served the accept page and the Forgot password page (07:55 UTC), and only then was `invite-venue-owner` deployed (v12 → v13 at 07:56 UTC, bundle `5ae65bca79f2…` → `c33c6c686dfb…`, the same as staging; `verify_jwt` on, `204` to a CORS preflight, `401` without auth; no real invite was sent). The user confirmed afterwards that the production Reset password template is pasted (not checked from here). `npm run preflight:release -- --project-ref jmichyttnqygwdcksbpg --commit origin/master` passed at `028cbc5`: 113 migrations, 12 functions, 12 of 12 venues on schedule v2. Not checked from here: that the `https://*.plotline.fit/**` redirect entry is still on both projects (a reset email for a host it doesn't cover goes to the Site URL instead), and a real invite or reset email on production. Testing on staging: its `PUBLIC_ROOT_DOMAIN` is `plotline.fit` (the digest matches production's), so staging invite and access emails link the production site; swap the host for `court-booking-system-ashen.vercel.app` and keep the query.

- **2026-12-17, M52 Owner invite email (T52.1, the user's request):** `invite-venue-owner` at `f2d2e36` deployed to staging `avhxinkecylhptysgbjx` (v20 → v21), then production `jmichyttnqygwdcksbpg` (v11 → v12), the same bundle `5ae65bca79f2…` on both. Before this, staging ran the 2026-11-26 build (`ec3f984`, without T41.3) and production ran T41.3's (2026-12-04). Each answered `204` to a CORS preflight and `401` without auth (no real invite was sent). `npm run preflight:release -- --project-ref jmichyttnqygwdcksbpg` passed afterwards: 113 migrations, 12 functions, 12 of 12 venues on schedule v2. Not checked from here: each project's Email OTP Expiration, which the email now states as 24 hours (production's was set to 24 hours by the user; staging's is unknown). No contract change.
- **2026-12-01, M36 Payment proof retention (T36.4, the user's approval at each step):** the backend went first. `preflight:release` on `jmichyttnqygwdcksbpg` showed only migration `20261130144202_t36_1_proof_retention` and `purge-payment-proofs` missing; both went to production, with `PROOF_PURGE_SECRET`, the vault secrets `proof_purge_url` and `proof_purge_secret` (cron `purge-payment-proofs`, 02:15 UTC) and a dry run (0 expired, 21 orphans) before `PROOF_PURGE_MODE=delete` (21 orphans removed, then 0). Only then did plotline-site's Terms line go live (`11881a9`, `npm run cf:deploy`, Worker version `821533f9`); plotline-site `master` still lags its `develop`. No contract change: the marketing site reads nothing new. Staging `avhxinkecylhptysgbjx` followed the same day: `PROOF_PURGE_SECRET` rotated, vault secrets created, `PROOF_PURGE_MODE=delete` (29 orphans removed, then 0).
- **2026-11-24, owner manual edition 1.2 (T31.3, the user's approval):** the frontend went first. PR #53 (`027d015`) merged `develop` (T31.3 `3ff482c`, plus docs) into `master`. After the Cloudflare build, `claudex-courts.plotline.fit/guides/venue-owner-manual-v1.2.pdf` returned `application/pdf` and matched the build byte for byte, and so did the stable `venue-owner-manual.pdf`. Only then was `invite-venue-owner` deployed: to staging `avhxinkecylhptysgbjx` (v17), then production `jmichyttnqygwdcksbpg` (v7), the same bundle `1cb75a62291a…` on both. Each answered `204` to a CORS preflight and `401` without auth (no real invite was sent). Neither project sets `OWNER_GUIDE_URL`, so both fetch the PDF from the venue site. `npm run preflight:release -- --project-ref jmichyttnqygwdcksbpg` passed afterwards: 105 migrations, 11 functions, 7 of 7 venues on schedule v2. No contract change.
- **2026-11-22, M30 close-out (T30.9):** the backend release order did not hold for PR #50's frontend (see the entry below: the frontend reached `master` first and the backend followed the same day), and no change was needed afterwards. Re-checked from the close-out session (L6, project ref confirmed in each output): `npm run preflight:release -- --project-ref jmichyttnqygwdcksbpg` passed at `776c771` (104 migrations, 11 functions on the target); `migration list` there shows `20261120080041`, `20261120080043`, `20261120181841` and `20261121043050` remote; `functions list` shows `send-emails` v7, bundle `844210d1aec0…`. The Worker: T30.7's (link previews, `b9a7d55`) is on `origin/master` through PR #50 (as of the local `origin/master` ref, not freshly fetched); T30.8's manifest route and the third `run_worker_first` path (`/manifest.webmanifest`, `776c771`) looked like they were on `develop` only, but that ref was stale: after a fetch, PR #51 (`b247c51`) has them on `origin/master`, and production's `claudex-courts.plotline.fit/manifest.webmanifest` returns the venue manifest (200, `application/manifest+json`), so the merge needed no backend change. By-eye checks, the user on 2026-11-22: link previews, a real reminder in Gmail and Outlook, and Add to Home Screen on an iPhone (demo venue, no logo, label "Claudex Courts") all passed; Android and the logo case are still open. Free-plan Worker budget: 100,000 runs a day, see §2 (hosting).
- **2026-11-21, M30 backend (after the frontend):** PR #50 (`a4a70ee`) merged `develop` with T30.4, T30.6 and T30.7 into `master` before the backend, so the live frontend hit missing objects. The user then approved the release: migrations `20261120080041_t30_2_reminder_kind`, `20261120080043_t30_2_reminders_rebooks`, `20261120181841_t30_3_finish_email_deferred` and `20261121043050_t30_5_refunds` pushed to staging, then production (each dry run listed only those four), with `send-emails` deployed right after each push (staging v23, production v7, same bundle `844210d1aec0…`). Checked (L6): `npm run preflight:release` passed on both (104 migrations, 11 functions), and `migration list` on `jmichyttnqygwdcksbpg` shows all four remote. `npm run db:types` reproduced `src/lib/database.types.ts` with no diff (H15). CLI linked back to staging.
- **2026-11-19, M29 Live stacks:** migrations `20261119044143_t29_3_venue_logo`, `20261119051606_t29_4_live_stacks` and `20261119055437_t29_5_site_live_stack` reached staging, then production (`jmichyttnqygwdcksbpg`); `stack-live` v1 was then deployed to both (same bundle, `verify_jwt` false); both frontends followed the backend: plotline-site's Milestone 6 (Worker `1292fe10`, then `abb3134b`) and this repo's T29.6–T29.7 through `master` (PR #49). Checked at T29.9 (L6): `npm run preflight:release -- --project-ref jmichyttnqygwdcksbpg` passed (100 migrations, 11 functions) and `functions list` there shows `stack-live` v1 active.

For Claude Code: start in one repo and add the other with `claude --add-dir ../plotline-site` (or `../court-booking-system`), or `/add-dir` during a session.

## Approved M17 transition (2026-11-03; released 2026-11-06)

The user approved platform-admin-only Showcase control and a live marketing feed, superseding venue-editable opt-in and plotline-site’s demo-only list decision. T17.7 introduces `venues.showcase_approved` (default false) and the authorized `set_venue_showcase_approval` RPC; the previous `venue_settings.showcase_opt_in` selections remain unchanged for review before activation, and direct writes to that legacy column are blocked. The public view keeps exactly `slug, name, city, logo_url` and their existing types; `logo_url` remains a path in `venue-media`. Only active approved venues appear. City stays venue-editable, and ordinary settings updates continue to work. Released to staging and production on 2026-11-06 with the user's approval; until a platform admin approves venues, production `public_venues` returns no rows.

Both projects now run the T17.7 implementation (the T14.13 opt-in no longer publishes a venue). Platform implementation precedes the marketing consumer. Marketing uses its existing public client/query cache, bounded refetch and loading/empty/error states. The separate demo CTA remains; the featured feed must not fall back to unapproved or unpublished venues. No siteForms or Edge Function contract change is planned.

plotline-site T3.1 (2026-11-07, commit `9f7f2cc` there, not deployed): the Venues section reads `public_venues` live (5-minute stale time, refetch on focus, at most 24 by name), filters out `claudex-courts` (the demo keeps its own link) and shows the demo card when the feed is empty or fails. No contract change. T17.30's `e2e/showcase-feed.spec.ts` runs that site against the local stack and proves the console approval → marketing page journey.

T17.17 (schedule cutover; migration released 2026-11-06, no venue activated): no contract change for plotline-site. `public_venues`, `site-contact` and `site-review` are untouched. Release and rollback: `docs/SCHEDULE-CUTOVER.md`.
