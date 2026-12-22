# RESEARCH.md

Technical findings gathered **before** a milestone is built. [SPEC.md](SPEC.md) is the source of truth for behavior. Once a recommendation here is accepted, it moves into SPEC §10 (decisions log), and the entry here is marked `Decided`.

## How to write an entry

```md
### <Topic>
- **Status:** Open | Researched | Decided (SPEC §10, <date>)
- **Question:** what we need to know to build the task
- **Findings:** facts, each with a source (docs URL, the installed skill under .agents/skills, or an experiment run against the linked DB)
- **Gotchas:** traps to avoid
- **Recommendation:** what to do and why, in 1–3 lines
```

Rules:
- Check the installed skills (`.agents/skills/supabase`, `.agents/skills/supabase-postgres-best-practices`) first, then the official docs.
- When you claim that something "works in our setup", include the SQL or command you ran to check it.
- Keep entries short. Link to sources rather than copying them.

---

## Milestone 3: Booking

### Exclusion constraint for overlapping bookings
- **Status:** Decided (SPEC §10, 2026-10-17)
- **Question:** What's the exact DDL for the overlap rule? Where should `btree_gist` live on Supabase, and does that affect the operator class? Which SQLSTATE does a violation raise?
- **Findings:**
  - `btree_gist` 1.7 is available but not installed. Created it with `create extension if not exists btree_gist with schema extensions;`. With `search_path = ''`, `exclude using gist (court_id with =, during with &&) where (status in ('pending_payment','payment_submitted','confirmed'))` still finds the default uuid gist opclass. The index definition is `USING gist (court_id, during) WHERE (status = ANY (ARRAY[...]))`. *(Local experiment, 2026-10-17.)*
  - Default `[)` ranges: adjacent bookings (10–12 and 12–13) don't conflict. A booking on another court, or a `cancelled` row, overlapping the same time is allowed. An overlapping active booking fails with **SQLSTATE `23P01`** (`exclusion_violation`) and `CONSTRAINT NAME` set to the constraint. *(Local experiment.)*
  - The violation's `DETAIL` contains the conflicting key: the court UUID and both ranges. It has no personal data, but it isn't a friendly message either.
  - Exclusion constraints and partial predicates: [Postgres docs, CREATE TABLE … EXCLUDE](https://www.postgresql.org/docs/current/sql-createtable.html#SQL-CREATETABLE-EXCLUDE). btree_gist: [Postgres docs](https://www.postgresql.org/docs/current/btree-gist.html).
- **Gotchas:**
  - **A `pending_payment` row whose `expires_at` has passed still blocks the slot until its status changes.** The predicate can't use `now()` because it must be immutable. Tested locally: the insert fails with `23P01` until the stale row is set to `expired`, then succeeds. Lazy expiry in `get_availability` alone would show a slot as free that `create_booking` then rejects.
  - Add `check (not isempty(during) and lower_inc(during) and not upper_inc(during))` so every range is a proper `[)` range.
- **Recommendation:**
  - Install `btree_gist` in `extensions`.
  - Name the constraint `bookings_no_overlap` and filter it to active statuses.
  - In `create_booking`, set overlapping stale holds on the same court to `expired` (`status = 'pending_payment' and expires_at <= now() and during && new_range`) before inserting.
  - Catch `23P01` and re-raise it as a readable `slot_unavailable` error.

### Slot math in the venue timezone
- **Status:** Decided (SPEC §10, 2026-10-17)
- **Question:** How do we build a day's slots in SQL from `operating_hours` and a venue-local date? How do we get day of week and hour for pricing in the venue timezone? How do we check slot alignment and that a booking stays within one day? What happens with a `close_time` of `24:00`?
- **Findings:** *(Local experiments, session TimeZone = `UTC`, which is the Supabase default.)*
  - Wall clock to instant: `(date '2026-10-17' + time '06:00') at time zone 'Asia/Manila'` gives `2026-10-16 22:00+00`.
  - `close_time = '24:00'` works: `date + time '24:00'` is the next midnight, which gives `2026-10-17 16:00+00`.
  - Day of week and hour must be computed in the venue zone. A 07:00 Manila slot on Saturday 2026-10-17 is `2026-10-16 23:00+00`. `extract(dow from s at time zone 'Asia/Manila')` gives 6 (Saturday) and `hour` gives 7. Without the conversion, `extract(dow from s)` gives **5** (Friday), which would apply weekday prices to weekend slots.
  - Alignment: `date_trunc('hour', ts at time zone tz) = ts at time zone tz` must hold for both bounds. A 10:30–11:30 range fails.
  - Same day: `(lower at time zone tz)::date = ((upper - interval '1 microsecond') at time zone tz)::date`. This correctly rejects 21:00 to 01:00 the next day and accepts a booking that ends exactly at midnight.
  - Slot rows: `generate_series(open_ts, close_ts - interval '1 hour', interval '1 hour')` over `timestamptz`.
- **Gotchas:**
  - Never rely on the session `TimeZone`. Always write `at time zone <venue tz>`, reading the zone from `venue_settings.timezone` rather than hardcoding it.
  - `extract()` returns `numeric`. Cast it to `smallint` before comparing with `court_rates.day_of_week` and `start_hour`.
  - Asia/Manila has no DST. With a DST zone, a one-hour `generate_series` step would still be right in UTC but could skip or repeat wall-clock hours. Out of scope for v1.
- **Recommendation:** Add three `private` SQL helpers, all `stable`, all reading the timezone from `venue_settings`, and use them in every RPC and test:
  - `private.venue_tz()`
  - `private.local_day_bounds(date) returns tstzrange`: the venue-local day from midnight to midnight, `[d 00:00, d+1 00:00)`. Operating hours are applied separately from `operating_hours`.
  - `private.local_dow_hour(timestamptz) returns (dow smallint, hour smallint)`

### Reference code generation
- **Status:** Decided (SPEC §10, 2026-10-17)
- **Question:** How do we generate `CB-XXXXXX` codes with an unambiguous alphabet, a unique constraint and a retry on collision? What's the collision probability?
- **Findings:**
  - Alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` has 32 characters, without 0, O, 1 or I. Taking `get_byte(extensions.gen_random_bytes(6), i) % 32` is unbiased because 256 is a multiple of 32. A sample generated locally: `CB-WEKQ82`.
  - The space is 32^6 ≈ 1.07 × 10^9. With N existing bookings, the chance that a new code collides is N / 1.07e9. That's about 1e-5 at 10k bookings and 1e-4 at 100k.
  - `pgcrypto` is already installed in `extensions` (`gen_random_bytes`). *(Local check.)*
- **Gotchas:**
  - Don't use `random()`. It isn't cryptographically secure, and codes appear in URLs.
  - The reference code alone must never grant access, because the guest token is the secret. Collisions only matter for uniqueness.
- **Recommendation:**
  - Use `private.new_reference_code()` with the alphabet above and `unique (reference_code)`.
  - In `create_booking`, insert inside a loop with up to 5 attempts. Catch `unique_violation` only when the constraint is `bookings_reference_code_key`, checked with `get stacked diagnostics … constraint_name`. Re-raise any other error.

### Guest access tokens
- **Status:** Decided (SPEC §10, 2026-10-17)
- **Question:** How should the token be generated and hashed? Do we need a constant-time comparison? How do we return it exactly once?
- **Findings:**
  - Token: `rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=')` produces 43 characters, URL-safe, with 256 bits of entropy. *(Local check.)*
  - Hash: the core `sha256(bytea)` function (Postgres 11+) needs no extension. Store `sha256(convert_to(token, 'UTF8'))` as `bytea`. [Postgres docs: binary string functions](https://www.postgresql.org/docs/current/functions-binarystring.html).
  - A fast hash is enough here. Slow, salted KDFs (bcrypt, `crypt()`) exist to protect low-entropy passwords against brute force, and a 256-bit random token can't be brute-forced. [OWASP Password Storage cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) scopes KDFs to passwords.
  - Lookup: `where reference_code = $1 and guest_token_hash = sha256(convert_to($2, 'UTF8'))`. The query compares hashes of the attacker's input, not the secret itself, so timing reveals nothing useful and no constant-time comparison is needed.
  - `supabase.rpc()` sends arguments in the POST body, which keeps the token out of the RPC's URL. The `/booking/:ref?token=` page URL does carry it. Browsers default to `Referrer-Policy: strict-origin-when-cross-origin`, which strips the path and query from cross-origin `Referer` headers ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Referrer-Policy)).
- **Gotchas:**
  - The token must never be written to a table, a `raise notice` or a log line. Return it only from `create_booking`.
  - A wrong token and an unknown reference code must give the same response (SPEC T3.6).
- **Recommendation:**
  - Add `guest_token_hash bytea`, set only for guest bookings.
  - Add `<meta name="referrer" content="no-referrer">` to `index.html` as defense in depth. That's a T3.10 UI concern.
  - Keep `?token=` as SPEC specifies.

### RPC conventions (security definer, errors, grants)
- **Status:** Decided (SPEC §10, 2026-10-17)
- **Question:** Which RPCs need `security definer`? How do we raise errors the client can show? Which grants are needed?
- **Findings:**
  - **On Supabase, a new function in `public` is executable by `anon`, `authenticated` and `service_role` by default (default privileges).** `revoke execute … from public` leaves `anon` and `authenticated` with `execute = t`. Only `revoke … from anon, authenticated` removes it. *(Local experiment on `public.zz_probe()`, 2026-10-17.)* The supabase skill warns about the same thing: "SECURITY DEFINER functions in public are callable by all roles".
  - Existing M1 functions: `private.is_admin()` is executable by both roles on purpose. `private.set_updated_at()` is also executable by both, but harmlessly, because Postgres refuses to call a trigger function directly.
  - PostgREST error mapping ([errors reference](https://github.com/PostgREST/postgrest-docs/blob/main/docs/references/errors.rst)): `RAISE EXCEPTION` gives `P0001` and HTTP **400**, with `code`, `message`, `details` and `hint` in the body. `23505` gives 409. `42501` gives 401 for anon and 403 for authenticated. `PTxyz` sets HTTP status `xyz`. `23P01` isn't listed, so it falls into the generic 400.
  - Writes to `bookings` must bypass RLS because nobody has insert or update grants, so `create_booking`, `cancel_booking` and `review_payment` need `security definer`. `get_availability` also needs it, because it reads busy ranges from `bookings` while anon can't select from `bookings`, and it must return no personal data.
- **Gotchas:**
  - `security definer` skips RLS completely. Every check (caller identity via `auth.uid()`, admin via `private.is_admin()`, ownership, token) has to be written into the function body.
  - Set `search_path = ''` and schema-qualify every name, including `extensions.gen_random_bytes`.
  - Never take `user_id` or a price from arguments.
- **Recommendation:**
  - Public RPCs are `security definer`, `set search_path = ''`, followed by `revoke all on function … from public, anon, authenticated;` and then an explicit `grant execute … to <roles>`.
  - Business errors use `raise exception '<human message>' using errcode = 'P0001', hint = '<stable_code>'`. Codes: `slot_unavailable`, `outside_hours`, `not_aligned`, `multi_day`, `blackout`, `outside_window`, `slot_started`, `court_inactive`, `invalid_guest`, `invalid_input` (null start, `slots < 1`, unknown court), `not_found`. The client maps `error.hint` to UI copy and falls back to `error.message`.
  - pgTAP checks each code with `throws_ok(sql, 'P0001', '<message>')`.

### Testing database logic
- **Status:** Decided (2026-10-17, harness setup H1b)
- **Question:** How do we verify the RPCs and constraints repeatably, as part of `npm run verify`?
- **Findings:**
  - `supabase db start` runs only Postgres 17 locally and applies migrations and `seed.sql`. `supabase test db` runs `supabase/tests/**/*.sql` through the `pg_prove` container. Both checked on 2026-10-17: 3 files, 26 tests, roughly 1 second after the containers are warm.
  - You can act as a user inside a test with `set local role authenticated|anon` plus `select set_config('request.jwt.claims', '{"sub": "<uuid>", "role": "authenticated"}', true)`. `auth.uid()` and RLS then behave as they do for that user.
  - Test users can be created with `insert into auth.users (id, email, raw_user_meta_data)`. The profile trigger fires as it does in production.
- **Gotchas:**
  - Docker Desktop adds its CLI to PATH only in `~/.zprofile` and uses a per-user socket (`~/.docker/run/docker.sock`). Non-login shells and hooks need `scripts/with-docker.sh`.
  - The local database doesn't pick up a new migration until `supabase migration up --local` is run (`scripts/test-db.sh` does this).
  - `is_empty()` can't wrap `UPDATE … RETURNING`. Use `lives_ok` and then check the row afterwards.
  - When RLS filters an update, nothing is updated and no error is raised. A `with check` failure on insert raises `42501`.
- **Recommendation:** Use pgTAP against the local database for every migration. Never run tests against the linked project.

### Concurrency of `create_booking`
- **Status:** Decided (SPEC §10, 2026-10-17)
- **Question:** At the default `read committed` isolation, is the exclusion constraint enough on its own to guarantee one winner? Do we need advisory locks?
- **Findings:** *(Local experiment with two psql sessions, 2026-10-17.)*
  - Session A inserts 10:00–12:00 and holds the transaction open for 3 seconds. Session B, starting 1 second later, inserts 11:00–13:00 on the same court. B **blocks** until A commits (A committed at `…27.3620`, B errored at `…27.3627`) and then fails with `23P01`. One row remains.
  - When A rolls back instead, B's blocked insert **succeeds**. One row remains.
  - This matches the documented behavior: an exclusion constraint check waits for conflicting uncommitted rows ([Postgres docs, Index Uniqueness Checks](https://www.postgresql.org/docs/current/index-unique-checks.html)).
- **Gotchas:**
  - The checks before the insert (operating hours, blackouts, court active) read without locks, so an admin who adds a blackout at the same moment could slip past. At this venue's scale that's acceptable, and admins can cancel.
  - Racing a stale hold: two requests can both expire the same stale row. Both `UPDATE`s are idempotent, and the exclusion constraint still picks one winner for the insert.
- **Recommendation:** No advisory locks. Rely on `bookings_no_overlap` and map `23P01` to `slot_unavailable`. pgTAP runs in a single rolled-back transaction, so a real two-session race isn't practical there (dblink exists, but its commits would escape the rollback). Test the mapping by inserting a conflicting row first. The two-session race result above is the evidence for the concurrency guarantee.

---

## Milestone 4: Payments

### Proof upload for guests (Edge Function design)
- **Status:** Decided (SPEC §10, 2026-10-17). The open point was verified locally in T4.5, see the last finding.
- **Question:** Guests have no JWT, so storage RLS can't authorize their uploads. How do guests and players upload a proof safely?
- **Findings:**
  - Edge Functions now use `withSupabase` from `npm:@supabase/server@1`, with `auth` modes `'user' | 'publishable' | 'secret' | 'none'`. An array tries each mode in order, and `ctx.authMode` says which one matched. `ctx.supabase` is scoped to the caller's JWT and `ctx.supabaseAdmin` bypasses RLS. Environment: `SUPABASE_URL` and `SUPABASE_SECRET_KEYS` (JSON), with a single `SUPABASE_SECRET_KEY` fallback locally. `verify_jwt` defaults to true and can be turned off per function in `config.toml`. Source: [Functions auth](https://supabase.com/docs/guides/functions/auth.md).
  - Limits: 256 MB memory, 2 s CPU time, 150 s wall clock on the free plan ([limits](https://supabase.com/docs/guides/functions/limits.md)). Standard storage uploads are meant for files up to 6 MB ([standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads.md)), and our cap is 5 MB.
  - The service (secret) key bypasses storage RLS ([access control](https://supabase.com/docs/guides/storage/security/access-control.md)).
  - Deno isn't installed locally, so there's no `deno test`. `supabase start` (edge-runtime v1.77.4) serves functions at `/functions/v1/<name>`.
  - **Verified locally (T4.5, 2026-10-17), with a smoke-test script using `supabase-js` `functions.invoke`:** `export default { fetch: withSupabase({ auth: ['user', 'publishable'] }, …) }` together with `verify_jwt = false` accepts a publishable-key guest (`ctx.authMode = 'publishable'`) and a signed-in player (`'user'`, user id taken from the claims), and the wrapper answers CORS itself. The fallback isn't needed.
    - Results: guest wrong token 404 `not_found`; HTML disguised as PNG 415; valid proof 201; second proof 409 `invalid_state`; a player with only a session (no token) 201; an anonymous caller targeting a player's booking 404.
    - Storage: a player can `list` their own proof and `createSignedUrl` with only the SELECT policy, so signed URLs need SELECT. A direct upload to the bucket is refused by RLS.
- **Gotchas:**
  - The docs only show `['user', 'secret']`. **Resolved in T4.5:** `['user', 'publishable']` with `verify_jwt = false` works (see the "Verified locally" finding above). The fallback, `auth: 'none'` with manual `getClaims`, wasn't needed.
  - `req.formData()` buffers the whole body, so the function rejects a `Content-Length` over about 5.5 MB before parsing it.
  - The browser's file type can't be trusted. Check magic bytes (JPEG `FF D8 FF`, PNG `89 50 4E 47`, WEBP `RIFF....WEBP`, PDF `%PDF`), and set `allowed_mime_types` and `file_size_limit` on the bucket as a second layer.
  - PostgREST doesn't expose `private`, so the function's RPCs must live in `public` with execute granted **only to `service_role`**.
- **Recommendation:**
  - One Edge Function, `submit-payment-proof`, takes `multipart/form-data` (ref, token?, method, amount, reference number, file) and proxies the upload, so there's a single round trip and the file is checked on the server.
  - Its steps:
    1. `public.proof_target(ref, token, user_id)` (service_role only) authorizes the caller and checks the booking is `pending_payment` and not expired. It returns the `booking_id`.
    2. The function uploads to `{booking_id}/{uuid}.{ext}` with the admin client.
    3. `public.record_payment_proof(...)` (service_role only) re-checks the state, inserts the payment and sets `payment_submitted` in one transaction.
    4. If step 3 fails, the function deletes the uploaded object.
  - Testing:
    - All authorization and state rules live in SQL, tested with pgTAP.
    - File sniffing and form validation live in `supabase/functions/_shared/*.ts`, plain TypeScript with no Deno APIs, tested with Vitest (add the folder to the Vitest `include`).
    - The handler gets a smoke test with `supabase functions serve`.

### Storage bucket and read access
- **Status:** Decided (SPEC §10, 2026-10-17)
- **Question:** What bucket configuration and `storage.objects` policies do proofs need? How do admins preview proofs, and who else can read them?
- **Findings:** *(Local check.)* `storage.buckets` has `public`, `file_size_limit` and `allowed_mime_types` columns. `storage.foldername(name)` exists. RLS is on for `storage.objects`. Upload needs an INSERT policy, and upsert needs INSERT, SELECT and UPDATE ([access control](https://supabase.com/docs/guides/storage/security/access-control.md)).
- **Gotchas:** The docs don't say which policy creating a signed URL needs. **Verified in T4.5:** SELECT alone is enough (a player created a signed URL for their own proof against local Storage).
- **Recommendation:**
  - Create a private bucket `payment-proofs` in a migration: `public = false`, 5 MB limit, MIME types `image/jpeg, image/png, image/webp, application/pdf`.
  - Policies: SELECT only, for admins and for the booking owner, matching the first folder of the path, `(storage.foldername(name))[1]`, to a booking whose `user_id = auth.uid()`, compared as text so a malformed path can't raise a uuid cast error. No client INSERT, UPDATE or DELETE, because only the Edge Function writes.
  - Admins preview with `createSignedUrl` (60 s).
  - **Guests see proof metadata only** (submitted time, method, amount, review status and note), not the file. Their token can't authorize storage reads. Record this in SPEC §10.

### Expiry job (pg_cron)
- **Status:** Decided (2026-10-17)
- **Question:** How do we schedule the sweep from `pending_payment` to `expired` from a migration?
- **Findings:** *(Local experiment.)* `pg_cron` is in `shared_preload_libraries` and `create extension if not exists pg_cron with schema pg_catalog;` works, which matches the [cron install guide](https://supabase.com/docs/guides/cron/install.md). Calling `cron.schedule('zz-probe', …)` twice returned the same job id (1) and updated the schedule and command, so scheduling by name is an upsert and safe to re-run.
- **Gotchas:** Disabling the extension deletes every job ([guide](https://supabase.com/docs/guides/cron/install.md)). The job runs as the scheduling role (`postgres`), so the sweep function must not depend on `auth.uid()`.
- **Recommendation:** Add `private.expire_holds()`, which sets `status = 'expired'` where `pending_payment and expires_at <= now()` (the same rule as everywhere else) and returns the count. Schedule `cron.schedule('expire-holds', '* * * * *', 'select private.expire_holds()')`. pgTAP tests the function, and asserts that the job exists.

### Review and walk-in rules (SQL design notes)
- **Status:** Decided (2026-10-17). These come from SPEC §4 and §5.8, with no external research.
- **`review_payment(booking_id, approve, note)`** (admin only, `security definer`): it acts on the booking's single `pending` payment, and requires the booking to be `payment_submitted`.
  - Approve: the payment becomes `approved` and the booking `confirmed`.
  - Reject: requires `note`. The payment becomes `rejected` with the note, and `rejection_count + 1`. If the new count is below `max_rejections`, the booking goes back to `pending_payment` with `expires_at = now() + payment_hold_minutes`; otherwise it becomes `rejected`, which frees the slot.
  - Errors use the same `P0001` and hint convention (`not_found`, `invalid_state`, `note_required`, `forbidden`).
- **`create_walk_in(court_id, start, slots, name, phone?, method, amount, reference?)`** (admin only): the same checks as `create_booking`, except there's no booking window and the start may be **the slot currently in progress** (`start <= now() < start + 1h`). It inserts a `confirmed` booking with `source = 'walk_in'`, `created_by = auth.uid()` and an `approved` payment with `recorded_by = auth.uid()`. Move the shared validation into `private.validate_booking_slot(...)` so the two RPCs can't drift apart.
- **`payments`:** add `unique (booking_id) where review_status = 'approved'` (SPEC §6) and a partial unique index allowing only one `pending` payment per booking.

---

## Milestone 5: Accounts

### Cancellation rules
- **Status:** Decided (SPEC §10, 2026-10-17)
- **Question:** Which bookings can be cancelled, and by whom? How does the cutoff interact with the venue timezone? What happens to payments when there are no refunds?
- **Findings:**
  - The cutoff is a duration, not a wall-clock time. "Up to `cancel_cutoff_hours` before the start" is `now() <= lower(during) - make_interval(hours => cancel_cutoff_hours)` on `timestamptz` values, which is independent of timezone. `Asia/Manila` has no DST, and even in a DST zone an absolute interval is the natural reading. The venue timezone matters only when the deadline is *displayed* (`src/lib/time.ts`). *(Postgres docs: [datetime operators](https://www.postgresql.org/docs/current/functions-datetime.html).)*
  - The bookings that hold a slot are the **effectively** active ones: `pending_payment` with `expires_at > now()`, `payment_submitted` and `confirmed` (SPEC §4, §10). A stale hold is already `expired` to the user, so cancelling it should fail like any other inactive booking.
  - Setting `status = 'cancelled'` frees the slot at once, because `bookings_no_overlap` only covers active statuses (03_bookings pgTAP already proves that a cancelled row doesn't block its range).
  - `review_payment` locks the booking with `select … for update` (`20261017034431_review_payment.sql:38`). If `cancel_booking` takes the same row lock, a cancel and a review racing on one booking are serialized, and the second one sees the new status.
  - Payments when there are no refunds (a SPEC non-goal):
    - The dashboard's proof queue and the "proofs waiting" count filter on `bookings.status = 'payment_submitted'` (`src/features/admin/api.ts:113`). A pending proof on a cancelled booking therefore drops out of the queue with no change to the payment row.
    - Today's takings count approved payments by `reviewed_at` (SPEC §10). An approved payment on a booking cancelled later stays counted, which is correct: the money was received, and any refund happens outside the app.
  - Walk-ins have no `user_id` and no token, so only an admin can cancel them, with no extra rule needed.
- **Gotchas:**
  - A wrong token, an unknown id and another player's booking must all raise the same `not_found`, as `get_guest_booking` does.
  - The guest path (ref + token) must never count as admin, even if the caller happens to be a signed-in admin. Only the session path checks `private.is_admin()`.
  - Admins can cancel "any time" (SPEC §4), but cancelling a booking that has already ended would rewrite history. Limit admins to bookings that haven't ended.
- **Recommendation:** see the DB plan below. Players and guests can cancel active bookings until the cutoff _(superseded 2026-12-21, M55: only while unpaid, no cutoff)_, admins until the booking ends, and admins must give a reason because the player sees it. Payment rows are never touched, and the admin view shows "cancelled after payment" so staff know to settle any refund outside the app.

### Claiming guest bookings (verified email)
- **Status:** Decided (SPEC §10, 2026-10-17)
- **Question:** What counts as a verified email, how do we read it safely, and when should the claim run?
- **Findings:**
  - Supabase Auth records verification in `auth.users.email_confirmed_at`.
    - For OAuth sign-ins, `createAccountFromExternalIdentity` calls `user.Confirm()` only `if decision.CandidateEmail.Verified || config.Mailer.Autoconfirm` ([supabase/auth `internal/api/external.go`](https://github.com/supabase/auth/blob/master/internal/api/external.go)). Google reports `email_verified`, so Google users are confirmed.
    - Supabase also refuses to auto-link identities to unverified emails ([identity linking docs](https://supabase.com/docs/guides/auth/auth-identity-linking)).
  - **The "Confirm email" setting decides whether `email_confirmed_at` means anything.** The docs say turning it off "implicitly confirms the user's email in the database" ([general configuration](https://supabase.com/docs/guides/auth/general-configuration)).
    - *Local experiment (2026-10-17):* our `supabase/config.toml` has `[auth.email] enable_confirmations = false`. A `POST /auth/v1/signup` for a brand-new address returned a session immediately with `email_confirmed_at` set and identity `email`. The test user was deleted afterwards.
    - So with confirmations off, anyone can sign up as `someone@gmail.com` and claim that person's guest bookings.
  - `create_booking` already stores `guest_email` lower-cased and trimmed (`20261017025456_create_booking.sql:112`), so matching is `guest_email = lower(auth.users.email)`. A partial index `on bookings (guest_email) where user_id is null` keeps the claim fast.
  - Where to trigger the claim:
    - A trigger on `auth.users` would only fire on auth events, and would miss a guest booking made later by a signed-out user who already has an account.
    - A client call is simpler and covers that case. SPEC §5.7 already chooses it: the client calls the RPC after sign-in and on app load with an existing session, and the RPC is idempotent.
    - The call must stay out of `onAuthStateChange`, because awaiting Supabase inside that callback can deadlock (`AuthProvider.tsx` comment). As built in T5.7, it's a React Query query keyed on the user id (`useClaimGuestBookings`, mounted once at the app root). That deduplicates the call and needs no effect.
- **Gotchas:**
  - Read the email only from `auth.users` inside the `security definer` function, never from the JWT or the arguments. The JWT's `email` claim can be stale after an email change.
  - Anyone can make a guest booking with a victim's email, and it then shows up in the victim's My bookings. That's a nuisance, not a data leak, because the attacker learns nothing. Accepted.
  - Claim only `user_id is null` rows. A booking already attached to an account is never moved.
  - A deleted player's bookings also have `user_id is null` and keep their email snapshot. Without another filter, a new account with that email would claim them. Requiring `guest_token_hash is not null` (set only for guest bookings) excludes them.
- **Recommendation:**
  - The RPC requires `email_confirmed_at is not null`.
  - **Confirmations must be on wherever claims matter.** Turn on `enable_confirmations` in `config.toml`, so local matches the hosted project and `supabase config push` can never weaken it. e2e then confirms sign-ups through the local mail catcher, or creates confirmed users with the admin API.
  - Check the linked project's dashboard setting (Authentication → Providers → Email → "Confirm email").

### Guest token flow hardening
- **Status:** Decided (SPEC §10, 2026-10-17)
- **Question:** What does "hardened" mean for `/booking/:ref?token=`: rate limits, where the token sits in the URL, how long it lives, and a lost-link path?
- **Findings:**
  - **Brute force isn't a realistic threat.** The token has 256 bits of entropy (M3 entry "Guest access tokens"). An unknown reference code and a wrong token return the same `not_found`, so guessing reference codes (32⁶ ≈ 1.07 × 10⁹) reveals nothing. Postgres can't see a reliable client IP to throttle on anyway (only PostgREST's forwarded headers, which are spoofable from the client side). Supabase documents rate limits for Auth endpoints only ([Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)), not per RPC (not verified further). A throttle table would add writes to a `stable` read path for no security gain.
  - **The query string reaches servers; the fragment doesn't.** The fragment "is not sent to the server" ([MDN, URI fragment](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment); RFC 3986 §3.5). With `?token=`, the token lands in the static host's access logs (Vercel in M8), analytics and any proxy. `<meta name="referrer" content="no-referrer">` is already in `index.html`, so `Referer` leaks are covered either way.
  - *Unverified, from memory of the supabase-js source (`GoTrueClient._isImplicitGrantCallback`):* it treats the URL fragment as an auth callback only when it holds `access_token` or `error_description`, so `#token=…` shouldn't collide. The T5.5 e2e proves it either way.
  - The link grants **cancel** as well as read (T5.3), so a leaked link is now worth more than before. Its lifetime should be bounded.
  - **Lost link:** only the token's hash is stored, so the original link can never be re-sent. The existing feature that already works as a recovery path is the auto-claim: sign up or log in with the booking's email (verified) and the booking appears in My bookings. "Email me a new link" (a fresh token, emailed) needs emails, so it belongs in M8.
- **Gotchas:**
  - Old `?token=` links (already shown to guests on the confirmation page) must keep working. Read both, and rewrite `?token=` to `#token=` with `history.replaceState`.
  - Claiming doesn't need to clear `guest_token_hash`. The owner reads through RLS anyway, and links the guest saved keep working until they expire.
- **Recommendation:**
  - Move the token to the fragment.
  - Guest links stop working 30 days after the booking ends, with the same `not_found` response.
  - Don't add a lookup throttle (documented here).
  - Show the "sign up with your booking email" recovery hint on the not-found page and in the save-link card.

### My bookings query
- **Status:** Decided (SPEC §10, 2026-10-17). No DB change needed.
- **Question:** How do we list a player's bookings, upcoming vs past, with the effective status?
- **Findings:**
  - Players read their own rows through RLS. **Admins' RLS returns every booking**, so the query must also filter `.eq('user_id', user.id)` explicitly, or an admin's My bookings would list the whole venue.
  - `bookings_user_id_idx` exists. A single player has few rows, so one ordered query with a cap is enough (`limit 200`).
  - `displayStatus()` in `src/features/booking/status.ts` already applies the expired-hold rule on the client, and also shows a `confirmed` booking that has ended as `completed`.
- **Recommendation:**
  - Select through RLS with the explicit `user_id` filter and `courts(name, sport)`.
  - A pure `splitMyBookings(rows, now)` (Vitest) built on `displayStatus()`: **Upcoming** is a booking that ends in the future and displays as `pending_payment`, `payment_submitted` or `confirmed`, soonest first. **Past** is everything else (`completed`, `expired`, `rejected`, `cancelled`), most recent first.

### DB plan for T5.3–T5.5
- **Status:** Approved by the user on 2026-10-17, including `db:push` for these three migrations. The user also chose: confirmations on locally, guest links valid until 30 days after the booking, and the hosted project already has "Confirm email" on.
All functions are `security definer`, `set search_path = ''`, and follow RPC conventions (M3): `revoke all … from public, anon, authenticated`, then explicit grants. Errors are `P0001` with a stable `hint`.

1. **Migration `cancel_booking`** (T5.3)
   - Add `bookings.cancelled_by uuid references profiles(id) on delete set null` (an audit field with index `bookings_cancelled_by_idx`) and `bookings.cancelled_by_venue boolean not null default false`. Both are set at cancel time: the guest path always stores `cancelled_by = null, cancelled_by_venue = false`. The session path stores `cancelled_by = auth.uid()` and `cancelled_by_venue = private.is_admin()`. The flag is stored, not derived, so a later role change can't rewrite history.
   - Add `public.cancel_booking(p_booking_id uuid default null, p_reference_code text default null, p_token text default null, p_reason text default null) returns public.booking_status`. Grant to `anon, authenticated`.
     - **Guest path** (`p_token` given): match ref + `sha256(token)`, the same way `get_guest_booking` does. It never counts as admin.
     - **Session path** (`p_booking_id`): admin, or `user_id = auth.uid()`. Anything else is `not_found`.
     - Lock the row `for update`. The effective status must be active, otherwise `not_cancellable`.
     - Player or guest: `now() <= lower(during) - cutoff`, otherwise `cutoff_passed` _(superseded 2026-12-21, M55 T55.1: no cutoff; only a live unpaid hold, otherwise `payment_sent`; SPEC §4)_. Admin: `now() < upper(during)`, otherwise `booking_ended`, and a reason is required (`reason_required`).
     - Sets `status = 'cancelled'`, `cancelled_at = now()`, `cancel_reason`, `cancelled_by` and `cancelled_by_venue` as above. Payment rows aren't touched.
     - When both `p_token` and `p_booking_id` are given, the guest path wins. When neither is, it's `not_found`. An admin cancelling through the session path always needs a reason, even for their own player booking.
2. **Migration `claim_guest_bookings`** (T5.4)
   - Add `public.claim_guest_bookings() returns integer`. Grant to `authenticated` only, so anon gets `42501`.
   - Reads `lower(email)` from `auth.users where id = auth.uid() and email_confirmed_at is not null`. If there's none, it returns 0.
   - Then `update bookings set user_id = auth.uid() where user_id is null and source = 'online' and guest_token_hash is not null and guest_email = v_email`, and returns the row count. Requiring a guest token means only bookings made as a guest are claimable. A deleted player's old bookings (`user_id` set to null, email snapshot kept) aren't.
   - Add a partial index `bookings_unclaimed_email_idx on bookings (guest_email) where user_id is null and guest_token_hash is not null`.
   - `config.toml`: set `enable_confirmations = true`. This isn't a migration; it's applied by `supabase stop/start` locally.
3. **Migration `guest_link_hardening`** (T5.5)
   - Replace `get_guest_booking` (drop and create, because the return type grows):
     - adds `and upper(b.during) + interval '30 days' > now()` to the match (same `not_found` otherwise)
     - returns `cancelled_at`, `cancel_reason` and the stored `cancelled_by_venue`
   - Client:
     - token in `#token=`, with `?token=` rewritten for old links
     - `CheckoutPage` and the save-link card build fragment links
     - the recovery hint

---

## Milestone 6: Venue media

Local experiments in this section ran on 2026-10-18 against `supabase start` with a throwaway public bucket `zz-probe-media` (2 MB, JPG/PNG/WEBP). The admin-only INSERT/UPDATE/DELETE policies were added first and a SELECT policy later. The probe used `supabase-js` as an admin, a player and anon, then removed the bucket, policies and users.

### Public bucket vs signed URLs
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** Should court photos and the banner live in a public bucket, or a private one served through signed URLs?
- **Findings:**
  - Public buckets skip access control for reads only: "Access control is still enforced for other types of operations including uploading, deleting, moving, and copying." Anyone with the URL can fetch the file. Public buckets are also cached more effectively. Source: [bucket fundamentals](https://supabase.com/docs/guides/storage/buckets/fundamentals.md).
  - *(Local.)* An anonymous `GET /storage/v1/object/public/zz-probe-media/courts/x/a.png` returned 200 with `content-type: image/png`. `getPublicUrl()` is synchronous and builds the URL from the path, so the database stores only the path and the same row works locally and on the hosted project.
  - *(Local.)* An anonymous `list()` on the public bucket with no anon SELECT policy returned `[]`. Public URLs work without a SELECT policy, and file names can't be listed.
- **Gotchas:** A private bucket would mean signing a URL for every court card on every visit, and signed URLs change, which defeats caching. Nothing here is sensitive.
- **Recommendation:** Use a public bucket `venue-media`. Store object paths, not URLs, and build URLs with `getPublicUrl()`. Don't add an anon or player SELECT policy: public reads don't need one, and leaving it out keeps listing closed.

### Storage policies and bucket limits
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** Which `storage.objects` policies do admin uploads, replacements and deletes need? What MIME and size limits should the bucket have?
- **Findings:**
  - Upsert needs INSERT, SELECT and UPDATE (installed skill `.agents/skills/supabase/SKILL.md`, "Storage access control"). *(Local.)* An admin upsert with only INSERT/UPDATE/DELETE failed with 403 "new row violates row-level security policy". With an admin SELECT policy added, it worked.
  - *(Local.)* **`remove()` needs SELECT as well as DELETE.** Without a SELECT policy, an admin's `remove(['courts/x/b.png'])` returned `[]` with no error and the object stayed. With an admin SELECT policy, the same call deleted it. A player's `remove()` returned `[]` and deleted nothing.
  - Objects must be deleted through the Storage API, never with SQL, which leaves the file behind ([delete objects](https://supabase.com/docs/guides/storage/management/delete-objects.md)).
  - *(Local.)* The bucket limits work: `text/html` was rejected with 415 and a file over 2 MB with 413. A player and anon were both refused with 403 (RLS).
  - *(Local.)* **The MIME allow-list trusts the declared `contentType`.** HTML bytes uploaded as `image/png` were accepted and served back as `image/png`.
  - The existing test `09_payment_proofs_storage.test.sql` asserts there are no client INSERT/UPDATE/DELETE/ALL policies on `storage.objects` at all, and its comment says to narrow the check when another bucket needs client writes.
- **Gotchas:**
  - A missing SELECT policy fails silently: `remove()` reports success and leaves an orphan. Tests must check that the object is actually gone, not just that there was no error.
  - Every policy must be scoped by `bucket_id = 'venue-media'`. Otherwise it would also open `payment-proofs`.
- **Recommendation:**
  - Bucket: `public = true`, `file_size_limit = 2 MB` (applies to the downscaled file), `allowed_mime_types = image/jpeg, image/png, image/webp`.
  - Four policies `to authenticated`, one each for SELECT, INSERT, UPDATE and DELETE. Each requires `bucket_id = 'venue-media' and (select private.is_admin())`. INSERT and UPDATE also require the first folder to be `courts` or `banner`.
  - Because only admins can write and the client re-encodes every image (next entry), the declared-type gap isn't exploitable by players.
  - In T6.2, narrow the `09` assertion to policies that could apply to `payment-proofs`, and add an explicit test that an admin can't write to `payment-proofs`. That keeps the guarantee rather than weakening it.

### Image size: transformations vs client-side downscale
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** Can we resize with Supabase image transformations, or do we downscale in the browser?
- **Findings:**
  - "Image Resizing is currently enabled for Pro Plan and above," billed at $5 per 1,000 origin images over quota ([image transformations](https://supabase.com/docs/guides/storage/serving/image-transformations.md)). `config.toml` also says the transformation API is Pro-only, and `[storage.image_transformation]` is commented out.
  - *(Local.)* `GET /storage/v1/render/image/public/…?width=100` returned 404 "Route … not found", so transformations aren't available locally.
  - Canvas WebP encoding isn't universal. `toBlob()` silently returns a PNG when it can't encode the requested type, and WebKit closed its WebP-encode bug as WONTFIX ([WebKit 226950](https://bugs.webkit.org/show_bug.cgi?id=226950), [write-up](https://dev.to/dailytechid/canvastoblob-can-silently-hand-you-back-a-png-when-it-cant-encode-what-you-asked-for-4blo)).
  - Re-encoding through a canvas drops EXIF data, including the GPS location in phone photos. `createImageBitmap` also fails on bytes that aren't an image, so the downscale doubles as a content check.
- **Gotchas:**
  - Check `blob.type` after `toBlob('image/webp')` and fall back to JPEG. Never save a PNG under a `.webp` name.
  - jsdom has no canvas. Keep the canvas code in one small module that component tests mock, and unit-test the pure size maths.
- **Recommendation:**
  - Downscale in the browser in `src/features/admin/media.ts`:
    1. Accept JPG, PNG or WEBP input up to 15 MB.
    2. Decode with `createImageBitmap(file)`. A decode failure shows "That file isn't a readable image".
    3. Scale to fit within 1600 px wide for court photos, or 2200 px wide for the banner (2× the 1100 px container), never upscaling.
    4. Encode WebP at quality 0.82, falling back to JPEG at 0.85 when `blob.type` isn't WebP.
    5. Refuse the result if it's still over 2 MB.
  - This works on the free plan and locally, whatever the hosted plan is.

### Replacing and removing images
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** How do we replace or remove an image without serving stale copies or leaving orphaned files?
- **Findings:**
  - Changes to a public object can take "up to 60 seconds" to clear the CDN, and browsers keep their own copy. For changing assets, upload to a new path rather than overwriting ([Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn.md)).
  - *(Local.)* The default response header is `cache-control: max-age=3600`. Uploading with `cacheControl: '31536000'` served `max-age=31536000`.
  - Courts are only archived (`is_active`) and never deleted from the client, so a court photo can't be orphaned by deleting its court.
- **Gotchas:** The upload and the row update can't share a transaction. Order the steps so a failure leaves at most an unreferenced file and never a row pointing at a missing one.
- **Recommendation:**
  - Paths:
    - court photo: `courts/{court_id}/{uuid}.{webp|jpg}`
    - banner: `banner/{uuid}.{webp|jpg}`
  - Upload with `upsert: false` and `cacheControl: '31536000'`. The path never changes contents, so it's safe to cache for a year.
  - Replace:
    1. Upload the new file.
    2. Update the row with the new path (existing admin RLS).
    3. Remove the old object, best effort.
    4. If step 2 fails, remove the new file.
  - Remove: clear the column first, then remove the object.
  - Orphans come from a failed best-effort delete, or from an upload whose save never happened (tab closed or request lost after the upload). Accept them, and keep a read-only listing query here for manual cleanup through the Storage API:
    ```sql
    select o.name from storage.objects o
    where o.bucket_id = 'venue-media'
      and o.name not in (select photo_path from public.courts where photo_path is not null)
      and o.name is distinct from (select banner_path from public.venue_settings);
    ```
  - No scheduled job is needed.

### Banner and photo layout
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** What aspect ratios and loading attributes should the banner and court photos use to avoid layout shift, and what alt text?
- **Findings:**
  - CSS `aspect-ratio`, or `width`/`height` attributes on `<img>`, reserves the box before the image loads ([web.dev CLS](https://web.dev/articles/optimize-cls#images-without-dimensions)). `object-fit: cover` fills the box by cropping.
  - Native `loading="lazy"` suits below-the-fold images. The banner is above the fold, so it should load eagerly with `fetchpriority="high"` ([web.dev lazy loading](https://web.dev/articles/browser-level-image-lazy-loading)).
  - The home page already fetches `venue_settings` (`HomePage.tsx`). Per the confirmed outline, nothing renders until settings load, so the banner appears once, when settings resolve. That's one shift, at most once per visit, and settings are often already in the React Query cache.
- **Gotchas:** `object-fit: cover` crops differently on phones and desktop, so the admin preview should show both crops.
- **Recommendation:**
  - Banner, inside `.container` (max 1100 px wide):
    - `aspect-ratio: 2 / 1` below 640 px and `3 / 1` from 640 px, with `object-fit: cover; object-position: center`, rounded corners and `fetchpriority="high"`.
    - The admin form recommends a landscape image of at least 1600 × 600.
    - Alt text is required while a banner is set (trimmed, 1 to 200 characters) and describes the picture.
  - Court photos: `aspect-ratio: 16 / 9`, `object-fit: cover`, `loading="lazy"`, `decoding="async"`, explicit `width`/`height`, and alt "Photo of {court name}".
  - Courts without a photo, or whose photo fails to load, get a placeholder with a sport icon (`aria-hidden`), labelled "{Sport} court" (`role="img"`), never a broken `<img>`. The court name is shown next to it in the tile. *(As built in T6.5.)*

### DB and storage plan for T6.2
- **Status:** Approved by the user on 2026-10-18, including `db:push` for this migration.
One migration, `venue_media`:
1. **Columns**
   - `courts.photo_path text null`, `check (photo_path ~ ('^courts/' || id::text || '/[0-9a-f-]{36}\.(webp|jpg|jpeg|png)$'))`. The path must sit under its own court's folder.
   - `venue_settings.banner_path text null`, `check (banner_path ~ '^banner/[0-9a-f-]{36}\.(webp|jpg|jpeg|png)$')`.
   - `venue_settings.banner_alt text null`, with `check ((banner_path is null) = (banner_alt is null))` and `check (banner_alt is null or (banner_alt = btrim(banner_alt, E' \t\r\n') and char_length(banner_alt) between 1 and 200 and banner_alt ~ '\S'))`. The value is stored already trimmed (the client trims before saving), and an alt made only of whitespace is refused.
   - No new grants: `update` on `courts` and `venue_settings` is already granted table-wide to `authenticated`, and the existing admin-only RLS update policies decide who can use it. No RPC and no `security definer`.
2. **Bucket:** insert `venue-media` into `storage.buckets` (`public = true`, `2 MB`, `image/jpeg, image/png, image/webp`), using `on conflict do update` like `payment-proofs`.
3. **Policies on `storage.objects`**, all `to authenticated`:
   - "Admins read venue media" (SELECT): `bucket_id = 'venue-media' and (select private.is_admin())`. Needed for `remove()` and upsert, not for public reads.
   - "Admins upload venue media" (INSERT): the same condition, plus `(storage.foldername(name))[1] in ('courts', 'banner')`, in `with check`.
   - "Admins update venue media" (UPDATE): the same condition in `using`, and in `with check` together with the `courts`/`banner` folder rule, so a `move()` can't place an object elsewhere.
   - "Admins delete venue media" (DELETE): `using (bucket_id = 'venue-media' and (select private.is_admin()))`.
4. **Tests**
   - New `17_venue_media.test.sql`:
     - bucket config
     - anon and player can't insert, update or delete in `venue-media` (42501, or 0 rows)
     - admin can insert under `courts/` and `banner/`, and is refused elsewhere
     - admin sees objects (SELECT), and player and anon see none through RLS
     - the path CHECKs: wrong court folder, wrong prefix, bad extension
     - the `banner_alt` CHECKs: alt without path, path without alt, blank alt, a tab/newline-only alt, untrimmed alt, and more than 200 characters
     - the column updates go through admin RLS: a player's update changes 0 rows, an admin's update works
   - Update `09_payment_proofs_storage.test.sql`: the "no write policy" check excludes only the three venue-media write policies, matched by exact `policyname`, not by text-matching their definitions, so any other write policy still fails it. Add behavioral checks that admin, player and anon all get 42501 inserting into `payment-proofs`. Deletes are checked through policy definitions, because Storage blocks SQL deletes.
   - The `00_rls_coverage` check should still pass, since there are no new tables.
5. Then run `npm run test:db` locally, `npm run db:push` (linked project) and `npm run db:types`, and update SPEC §6.

---

## Milestone 7: Online payments (PayMongo, test mode)

Sources are the current PayMongo docs at docs.paymongo.com (the old developers.paymongo.com pages redirect there; the `.md` versions are listed in `https://docs.paymongo.com/llms.txt`). Fetched on 2026-10-18. There's no PayMongo key in this repo yet, so the API calls themselves are verified in T7.3 (stub) and T7.7 (real test key).

### Checkout Sessions vs Payment Intents, methods and amounts
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** Which PayMongo API do we use, which methods do we offer, and how are amounts expressed?
- **Findings:**
  - Hosted Checkout: our backend creates a Checkout Session and redirects the customer to `data.attributes.checkout_url`. The customer pays on PayMongo's page and returns to `success_url` or `cancel_url`. "**We recommend `/v2` for new integrations**" (`POST https://api.paymongo.com/v2/checkout_sessions`), which defers Payment Intent creation until the customer pays. Auth is HTTP Basic with the secret key as the username and no password. "Never call this endpoint from your frontend." Sources: [Hosted Checkout](https://docs.paymongo.com/docs/payment-channels-hosted-checkout.md), [quick start](https://docs.paymongo.com/docs/payment-channels-hosted-checkout-quick-start.md).
  - Attributes: `line_items[]` (`name`, `amount` **in centavos as an integer**, `currency` "PHP" only, `quantity`), `payment_method_types[]`, `success_url`, `cancel_url`, `reference_number`, `metadata` (string values; `PYM_` keys are reserved), `description`, `send_email_receipt`, `billing`. Allowed methods: `qrph, card, gcash, paymaya, grab_pay, shopee_pay, billease, dob, dob_ubp, brankas_*`, but only those enabled on the merchant account work ([create a checkout](https://docs.paymongo.com/reference/create-a-checkout)).
  - Payment Intents (self-hosted) means building the payment UI and handling each method's flow ourselves. Hosted Checkout covers e-wallets, cards and QR Ph with one redirect.
  - Test mode: a session created with an `sk_test_…` key is a test session, and webhook endpoints are scoped to test or live mode ([testing](https://docs.paymongo.com/docs/payment-channels-testing.md), [webhook key concepts](https://docs.paymongo.com/docs/developer-tools-webhooks-key-concepts.md)).
- **Gotchas:**
  - Floating-point money: convert `numeric` → centavos in SQL (`(total_amount * 100)::int`) or with integer maths, never `Math.round(x * 100)` on a float that came from a client.
  - A method that isn't enabled on the account makes session creation fail. Keep the list in one constant and confirm it with the real test key in T7.7.
- **Recommendation:**
  - Hosted Checkout, `/v2/checkout_sessions`, one line item "Court booking {ref}" for the booking's stored `total_amount` in centavos.
  - Methods: `gcash`, `paymaya`, `card`, `qrph`.
  - `reference_number = reference_code`, `metadata.booking_id = <uuid>`, `send_email_receipt = true` (PayMongo's receipt; our own emails stay in M8).
  - The function refuses any secret key that doesn't start with `sk_test_`, so live mode can't be switched on by accident (SPEC: test mode only).

### Webhooks: events, signature, retries, idempotency
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** Which events do we handle, how do we verify them, and how do we survive retries?
- **Findings:**
  - Event: `checkout_session.payment.paid` "is sent when a customer completes payment on a Checkout Session… The payload contains the full Checkout Session, including the latest Payment Intent and the `payments` array… At most one entry in `payments` has `status: "paid"`." The envelope is `data.id` (event id `evt_…`) with `data.attributes.{type, livemode, created_at, data}`. The session's `data.attributes.data.id` is `cs_…`, and the paid payment has `id` `pay_…`, `attributes.amount` (centavos), `fee`, `net_amount` and `source.type` ([events](https://docs.paymongo.com/docs/developer-tools-webhooks-events.md)). "PayMongo does not send an event when a Checkout Session expires."
  - Signature ([Securing a webhook](https://docs.paymongo.com/docs/developer-tools-webhook-setup-management.md)): the header is `Paymongo-Signature: t=<unix>,te=<test sig>,li=<live sig>`. Sign the string `` `${t}.${rawBody}` `` with **HMAC-SHA256**, keyed by the endpoint's secret, then "use te for test mode events and li for live mode events". Comparing the timestamp is "optional but recommended". The [best practices](https://docs.paymongo.com/docs/developer-tools-best-practices-1.md) page adds: verify before parsing, use the raw body, and compare in constant time.
  - *(Local experiment.)* WebCrypto `crypto.subtle` HMAC-SHA256 over `t + '.' + body` gives the same hex digest as Node's `createHmac` (`webcrypto == node crypto: true`). So the same pure TS verifier runs in Deno (the Edge Function), Node (smoke and e2e signing) and Vitest.
  - Delivery: success is "an HTTP status code between 200 and 209, along with a JSON response within 30 seconds". Failures are retried "up to 12 times using exponential backoff", and missed events after that need a manual resend from the dashboard. "Returning errors for unrecognized events" causes retries, so return 200 for events we ignore. Deduplicate by event id ([retry logic](https://docs.paymongo.com/docs/developer-tools-retry-logic.md), [best practices](https://docs.paymongo.com/docs/developer-tools-best-practices.md)).
  - Registration: in the dashboard (Developers → Webhooks), or `POST /v1/webhooks` with `url` and `events`. The endpoint's secret key is shown once. The endpoint must be HTTPS ([creating a webhook endpoint](https://docs.paymongo.com/docs/creating-a-webhook-endpoint.md)).
- **Gotchas:**
  - The docs don't say whether retries are re-signed with a fresh `t`. A strict timestamp window could reject genuine late retries, so rely on idempotency rather than a tight window.
  - `livemode: true` or a non-empty `li` with an empty `te` means a live event. We're test-only, so ignore it.
  - Edge Functions read the raw body with `await req.text()` before `JSON.parse`.
- **Recommendation:**
  - `paymongo-webhook` has `verify_jwt = false`.
    1. Read the raw body and verify `te` against `PAYMONGO_WEBHOOK_SECRET` in constant time. Return 401 if it's invalid or missing. Log a timestamp older than 24 h, but don't reject it.
    2. Ignore (200) any event type other than `checkout_session.payment.paid` and any `livemode: true` event.
    3. Take the session id, the paid payment's id, amount and source **only from the signed payload**, and call the service-role RPC.
    4. Idempotency is a unique `payments.provider_payment_id`. A replay finds the existing row and returns 200 with the same outcome.
  - The RPC is a single short transaction, so we answer well within 30 s and don't need a queue.

### Mapping a session to a booking, and who may start one
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** How does a webhook find its booking, and how do we authorize guests and owners when creating the session?
- **Findings:**
  - `reference_number` and `metadata` are echoed back in the webhook ([Hosted Checkout](https://docs.paymongo.com/docs/payment-channels-hosted-checkout.md)). The signed payload means they can be trusted once the signature checks out.
  - "It is safe to send a customer back to an `active` checkout URL instead of creating a new session", and one session "can never produce more than one successful payment" ([key concepts](https://docs.paymongo.com/docs/payment-channels-key-concepts.md)).
  - `public.proof_target(ref, token, user_id)` (M4) already authorizes an owner session or the guest ref + token, and checks the booking is `pending_payment` and its hold hasn't expired.
- **Gotchas:**
  - Don't build `success_url` from client input (open redirect). Use the `PUBLIC_SITE_URL` secret plus the reference code. *(As built in T7.3: a comma-separated allow-list. The request's `Origin` is used only if it's listed, otherwise the first entry, so local dev (5173) and e2e (5179) both return to the right port.)*
  - Two tabs racing to create a session: store at most one session per booking and return the stored URL to the loser. The loser's PayMongo session is never shown to anyone.
- **Recommendation:**
  - `create-paymongo-checkout` uses `withSupabase({ auth: ['user', 'publishable'] })`, the same as `submit-payment-proof`. It authorizes through `proof_target` (moved into `_shared` together with the error mapping) and reuses the booking's stored checkout if there is one. Otherwise it creates the session and stores it with `record_paymongo_checkout`.
  - The webhook maps the session through our own `paymongo_checkouts` table (an unknown `cs_…` → logged, 200) and cross-checks `metadata.booking_id`.
  - Return URLs:
    - success: `{PUBLIC_SITE_URL}/booking/{ref}?paid=1`
    - cancel: `{PUBLIC_SITE_URL}/booking/{ref}?paid=0`
    - The guest token must **never** go into `success_url`. That URL is sent to PayMongo and stored there, and SPEC §6 says the token is never sent to servers. Today the token lives only in the `#token=` fragment (`guestLink.ts`), so it is lost across the redirect. T7.5 saves it in `sessionStorage` (same origin) before redirecting and reads it back on the `?paid=` return.

### Hold interplay and late payments
- **Status:** Decided (SPEC §10, 2026-10-18). The user chose to re-confirm late but recoverable payments (case 2).
- **Question:** How do session expiry and our `expires_at` interact, does starting a checkout extend the hold, and what happens to a payment that arrives late?
- **Findings:**
  - "**Checkout Sessions do not expire on their own.** There is no default time limit." A session only expires through the Expire endpoint. The endpoint returns 400 if a payment is already paid, or `pending` or `processing`. No webhook is sent on expiry. "No payment can be recorded on an expired session" ([key concepts](https://docs.paymongo.com/docs/payment-channels-key-concepts.md)).
  - A QR Ph code expires after 30 min, but the session stays active.
  - So even if we expired sessions at hold expiry, a payment already processing at that moment would still succeed. Late payments have to be handled either way.
- **Gotchas:**
  - Matching the session to `expires_at` would need an outbound call when a hold lapses. Holds lapse lazily or through `pg_cron` inside Postgres, which can't call PayMongo without `pg_net` plus the secret key in the database. That's too much risk for a test-mode feature.
  - Extending the hold whenever a checkout starts would let anyone keep a slot forever by re-opening checkout.
- **Recommendation:**
  - Starting a checkout **doesn't extend the hold**, and we **don't expire sessions** in M7. The webhook RPC decides under a row lock:
    1. `pending_payment` and the hold is still valid: approved PayMongo payment, booking `confirmed`.
    2. **Late but recoverable** (`pending_payment` with the hold passed, or `expired`, the slot hasn't started, the court is still active, no blackout overlaps it, and no other active booking overlaps): approved payment, booking `confirmed` again. An exclusion violation falls through to 4. *(Approved by the user, 2026-10-18. The blackout and active-court checks were added after the T7.1 review: the exclusion constraint doesn't see those.)*
    3. `payment_submitted` (a proof is waiting for review): approved PayMongo payment, booking `confirmed`. The pending proof is auto-closed as `rejected` with the note "Paid online with PayMongo instead. Check for a duplicate payment.", and `rejection_count` is **not** incremented.
    4. Anything else (cancelled, rejected, already confirmed or approved, the slot is taken or has started, or the amount doesn't match): record the payment as `review_status = 'rejected'` with an automatic note saying why ("Paid after the booking was cancelled; refund outside the app."). The booking isn't changed. Admins see it flagged (T7.6), and refunds stay a non-goal.
  - Expiring sessions when a booking closes is a possible M8 follow-up (a scheduled Edge Function).

### Data model for PayMongo payments
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** A new `method` value or a provider column? Where do PayMongo ids go, and how does this fit the unique-pending and unique-approved indexes and the takings?
- **Findings:** *(Repo.)*
  - `payments` has `payment_method` enum (`gcash, maya, bank_transfer, cash`), the unique partial indexes `payments_one_approved_per_booking` and `payments_one_pending_per_booking`, and a CHECK that a rejection has a note.
  - Takings group approved payments by `method` (`src/features/admin/dashboard.ts`).
- **Gotchas:**
  - A value added with `alter type … add value` can't be used until the transaction that added it commits ([docs](https://www.postgresql.org/docs/current/sql-altertype.html)). *(Local experiment, Postgres 17.11, rolled back.)* After `add value 'paymongo'`, a CHECK comparing `method = 'paymongo'` in the same transaction failed with `unsafe use of new value "paymongo"… must be committed`. A `method::text = 'paymongo'` CHECK parsed fine.
  - So the enum value goes in **its own migration**. Each migration file is applied separately, so the second one can use the value normally.
  - PayMongo's `source.type` (gcash/paymaya/card/qrph) isn't our `method`. Store it separately for display.
- **Recommendation:**
  - `payment_method` gets the new value `'paymongo'`. New nullable columns: `provider_payment_id text unique` (`pay_…`), `provider_checkout_id text` (`cs_…`), `provider_source text`, `provider_event_id text`. A CHECK makes `method = 'paymongo'` equivalent to `provider_payment_id is not null`.
  - A PayMongo payment is never `pending`, so the one-pending index isn't affected. The one-approved index is protected by case 4.
  - Takings count approved `paymongo` rows as their own "PayMongo" line.
  - New table `paymongo_checkouts`: `booking_id` (unique), `checkout_id` (unique), `checkout_url`, `amount_centavos`, `created_at`. RLS is on, admins can SELECT, and only service-role RPCs write.

### Local testing without a public URL
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** How do we test the checkout and webhook without PayMongo calling our laptop?
- **Findings:**
  - PayMongo only delivers to public HTTPS endpoints, and test events can be sent from the dashboard to a deployed endpoint ([webhook testing](https://docs.paymongo.com/docs/webhook-testing.md)).
  - The signature can be produced locally with the same secret (experiment above).
  - `supabase start` serves functions at `/functions/v1/<name>` (M4).
- **Gotchas:** A missing secret key must not quietly turn into "stub mode" in production.
- **Recommendation:**
  - `PAYMONGO_MODE=stub` (only in `supabase/functions/.env`) makes `create-paymongo-checkout` skip the API and return a fake `cs_stub_…` session with `checkout_url = https://checkout.paymongo.test/stub/{id}`.
  - With no key and no stub mode, the function returns 503 "Online payment isn't available right now."
  - `npm run smoke:paymongo` and the e2e flow sign fake `checkout_session.payment.paid` events with the local `PAYMONGO_WEBHOOK_SECRET` and POST them to the local function. Playwright intercepts the `checkout.paymongo.test` host.
  - The signing, parsing and verification helpers live in `supabase/functions/_shared/paymongo.ts`, which is plain TS and Vitest-tested.

### Secrets
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Recommendation:** These are Edge Function secrets only (`supabase/functions/.env` locally, `npx supabase secrets set` for the linked project), never `VITE_*` or `src/`:
  - `PAYMONGO_SECRET_KEY` (must start with `sk_test_`)
  - `PAYMONGO_WEBHOOK_SECRET` *(as built in T7.4: the committed `.env.example` holds the local-only value `whsk_local_dev_only` so smoke and e2e can sign fake events. The webhook refuses that value unless `SUPABASE_URL` is the local http stack, so it can never protect the deployed endpoint.)*
  - `PUBLIC_SITE_URL` (for return URLs; a comma-separated allow-list, the first is the default)
  - `PAYMONGO_MODE` (local stub only)

  Add them to a committed `supabase/functions/.env.example`. CLAUDE.md already states the rule.

### Verified on the linked project (T7.7)
- **Status:** Decided (2026-10-18)
- **Findings:**
  - Webhooks are registered in the dashboard under **Settings → Webhooks** (https://dashboard.paymongo.com/webhooks) with the **Test Mode** toggle on, not under Developers ([access & navigation](https://docs.paymongo.com/docs/developer-tools-dashboard-module-access-and-navigation.md)). The user registered ours there and set `PAYMONGO_WEBHOOK_SECRET` themselves.
  - Before the secret was set, the deployed webhook answered `{"code":"not_configured"}` (503), and the checkout preflight answered 204 once deployed (it was 404 before deploying, which browsers show as a CORS error).
  - A real test-mode payment on CB-6L7YXZ (₱350, QR Ph) went through PayMongo's hosted checkout. The webhook recorded it (`provider_event_id` set, no reviewer) and the booking became `confirmed` with one approved `paymongo` payment for the stored total (checked with a linked query).
- **Still open:** only QR Ph was exercised for real. The PHP 20 minimum (`MIN_CHECKOUT_CENTAVOS`) is still an assumption; all court rates are far above it.

### DB and Edge Function plan for T7.2–T7.4
- **Status:** Approved by the user on 2026-10-18, including `db:push` for both T7.2 migrations. The user also chose: methods `gcash, paymaya, card, qrph`, and re-confirm late but recoverable payments. They don't have a PayMongo account yet, so it's needed before T7.7.
1. **Migrations** (T7.2). There are two, because a new enum value must be committed before it's used (see "Data model"):
   - `paymongo_method` contains only `alter type public.payment_method add value if not exists 'paymongo'`.
   - `paymongo_payments` contains everything below. All functions are `security definer`, `set search_path = ''`, `revoke all … from public, anon, authenticated`, `grant execute … to service_role` only, with `P0001` errors and stable hints.
   - `payments` gains:
     - `provider_payment_id text unique`
     - `provider_checkout_id text`
     - `provider_source text`
     - `provider_event_id text`
     - `check ((method = 'paymongo') = (provider_payment_id is not null))`
   - `create table public.paymongo_checkouts`:
     - `booking_id uuid not null unique references bookings on delete cascade`
     - `checkout_id text not null unique`
     - `checkout_url text not null check (checkout_url like 'https://%')`
     - `amount_centavos bigint not null check (amount_centavos > 0)`
     - `created_at timestamptz not null default now()`
     - RLS enabled, with "Admins read PayMongo checkouts" (SELECT, `private.is_admin()`). No client writes.
   - `public.paymongo_checkout_for(p_booking_id uuid) returns table (checkout_id text, checkout_url text)`: the stored session, if any.
   - `public.record_paymongo_checkout(p_booking_id uuid, p_checkout_id text, p_checkout_url text, p_amount_centavos bigint) returns table (checkout_id text, checkout_url text)`. It inserts `on conflict (booking_id) do nothing`, then returns the stored row, which is the race winner. A stored session that already has a recorded payment (for example a case 4 amount mismatch while the booking is still payable) is dead, so `paymongo_checkout_for` doesn't return it and the new session replaces it.
   - `public.record_paymongo_payment(p_checkout_id text, p_payment_id text, p_event_id text, p_amount_centavos bigint, p_currency text, p_source text, p_booking_id uuid) returns table (payment_id uuid, outcome text)`. Outcomes: `confirmed`, `revived`, `superseded_proof`, `late`, `duplicate`, `unknown_checkout`. It locks the booking `for update`, applies the four cases above, and compares the amount to `(total_amount * 100)::bigint` and checks `currency = 'PHP'`.
   - Locking in `record_paymongo_payment`:
     - Resolve the checkout, lock the booking `for update`, and only then look up an existing `provider_payment_id`.
     - Lock a pending proof after the booking, in the same order as `review_payment`.
     - Run the revival inside a nested `begin … exception when exclusion_violation` block, so it can fall through to case 4.
     - In case 3, close the pending proof **before** inserting the approved row.
   - Harden the existing RPCs in the same migration, so `record_payment_proof` and `create_walk_in` reject `'paymongo'` with `P0001`/`invalid_input` instead of a raw 23514 from the new CHECK. *(As built in T7.2: a `BEFORE INSERT/UPDATE` guard trigger on `payments` (`private.payments_paymongo_guard`) instead of copying both function bodies, which covers any future path too. pgTAP covers both RPCs.)*
   - `paymongo_checkouts`: `revoke all … from anon, authenticated`, then grant only `select` to `authenticated` (the admin policy uses `(select private.is_admin())`). `00_rls_coverage` picks it up automatically.
   - Update the SPEC §6 Server API table: the webhook's four outcomes and the three new RPCs.
2. **Edge Functions** (T7.3, T7.4):
   - `create-paymongo-checkout`: POST JSON `{ reference_code, token? }` → `{ checkout_url }`. It refuses a zero total, or one below PayMongo's minimum (to confirm in T7.7), with a readable 4xx.
   - `paymongo-webhook`: POST, verified as above.
   - Shared code in `_shared/`: `proof_target` errors and auth, and `paymongo.ts` (centavos, signature parse/verify/sign, payload extraction). Both functions get `verify_jwt = false` in `config.toml`.
3. **Tests**
   - pgTAP `18_paymongo.test.sql`:
     - RLS on `paymongo_checkouts` for anon, player, admin and service_role
     - the RPC grants (anon and authenticated get 42501)
     - the method/provider CHECK
     - `record_paymongo_checkout` race and reuse
     - every outcome of `record_paymongo_payment`, including a replay (no duplicate row), an amount mismatch, revival vs a taken slot, a slot already started, and the pending proof closed without counting as a rejection
     - takings-relevant rows
   - Vitest for `_shared/paymongo.ts`.
   - Smoke `npm run smoke:paymongo` for owner, guest, wrong token, unpayable, stub session reuse, valid webhook, bad signature 401, replay and late payment.
4. **UI follow-ups this plan creates** (added to T7.5 and T7.6):
   - Player views (`BookingSummary.tsx`, `PaymentHistory.tsx`) treat every `rejected` row as a failed proof. PayMongo rows must be excluded from "last rejection". Late PayMongo rows show as "Payment received after the booking closed; the venue will arrange a refund". Notes on automatic rows must be safe for players to read, and the duplicate-check hint is shown to admins only.
   - Takings order and labels (`dashboard.ts`, `WalkInForm.tsx`, `proofInput.ts`) need the `paymongo` value after `db:types`. Case 4 money was received but isn't counted in approved takings, so T7.6 must surface it.
5. Then `npm run test:db` locally, `npm run db:push` (linked project, both migrations), `npm run db:types`, and update SPEC §4, §6, §10 and §11.

## Milestone 8: Emails and deploy

Fetched on 2026-10-18. Local experiments ran against the running local stack.

### Email provider and sender domain
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** Which provider sends the four SPEC §8 emails and the Auth emails in production, and what do we need to reach any recipient?
- **Findings:**
  - Supabase's default Auth SMTP "will refuse to deliver messages to addresses that are not part of the project's team" and is limited to "2 messages per hour". Custom SMTP is recommended for anything beyond exploration ([auth-smtp](https://supabase.com/docs/guides/auth/auth-smtp)). So on the deployed site, sign-up confirmation emails reach only team members until custom SMTP is set.
  - Resend: the `resend.dev` test sender "can only send emails to the email address associated with your Resend account". Other recipients get a 403 "You can only send testing emails to your own email address". Reaching anyone needs a verified domain ([403 resend.dev](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)). The free plan allows 3,000 emails a month, 100 a day and 3 domains ([pricing](https://resend.com/pricing)).
  - Resend also works as Supabase Auth custom SMTP: `smtp.resend.com:465`, user `resend`, password = API key ([send with Supabase SMTP](https://resend.com/docs/send-with-supabase-smtp)). One provider and one domain cover both kinds of email.
  - Resend's `Idempotency-Key` header dedupes a send for 24 h ([idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys)).
  - Edge Functions: "Outgoing connections to ports `25` and `587` are not allowed" ([limits](https://supabase.com/docs/guides/functions/limits)). So we send over Resend's HTTPS API, not SMTP.
- **Gotchas:** Without a domain the deployed app can only email the Resend account owner, and Auth emails only team members. That's fine for a recorded demo, but real visitors wouldn't receive anything.
- **Recommendation:** Resend over its HTTPS API for booking emails, plus Resend SMTP for Supabase Auth, both from a verified domain. *(User decision, 2026-10-18: the user has or will get a domain.)* **Superseded on 2026-10-19:** the user chose to build the pipeline without Resend for now (demo project). Production email is `disabled`; Resend is a later switch-on (API key + domain + Auth SMTP), with no code change.

### Where emails are sent from: transactional outbox
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** Do we send from DB triggers plus a queue, or have the RPCs, webhook and client call an Edge Function?
- **Findings:** *(Repo.)*
  - The four events come from several paths: `create_booking` (client RPC), `review_payment` (admin client RPC), `record_paymongo_payment` (webhook, including revival and a superseded proof), `record_payment_proof` (no email), and `cancel_booking` (owner, guest or admin). Calling a function from every caller duplicates logic, and a client that closes the tab loses the email.
  - pg_net is available but not installed (local and linked: `select name, installed_version from pg_available_extensions where name in ('pg_net','supabase_vault','pg_cron')` → pg_net `null`, vault 0.3.1, pg_cron 1.6.4). Its requests "are not started until the transaction is committed", and pending request bodies sit in `net.http_request_queue` until sent ([pg_net](https://supabase.com/docs/guides/database/extensions/pg_net)).
  - The documented way to schedule an Edge Function is `cron.schedule(... net.http_post(url from vault.decrypted_secrets ...))` ([schedule functions](https://supabase.com/docs/guides/functions/schedule-functions)).
- **Gotchas:**
  - A trigger that calls `net.http_post` directly would put its body (recipient, booking details) into an unlogged queue table, and would have no retry once pg_net's 6 h response log expires.
  - The `net` schema grants USAGE to PUBLIC (not exposed through the Data API).
- **Recommendation:**
  - `AFTER` triggers on `bookings` and `payments` insert one `email_outbox` row in the **same transaction** as the state change, so an email is queued if and only if the change commits, whatever the path.
  - A `send-emails` Edge Function drains the outbox. pg_cron runs it every minute through pg_net, with the URL and a worker secret read from Vault. If the Vault secrets are missing (local), the job does nothing.
  - The pg_net body is just `{}`: no PII goes through the pg_net queue.

### Retries and the outbox table
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Recommendation:**
  - `public.email_outbox`:
    - `id uuid`, `booking_id` (FK, `on delete cascade`)
    - `kind` (`booking_created | payment_confirmed | proof_rejected | booking_cancelled`)
    - `to_email`
    - `data jsonb`: a snapshot of what the template needs, such as ref, court, local times, amount and note. **No token, ever.**
    - `status` (`pending | sending | sent | failed`), `attempts`, `next_attempt_at`, `last_error`, `created_at`, `sent_at`
    - `unique (booking_id, kind)` where the kind happens once (`booking_created`, `payment_confirmed`, `booking_cancelled`). `proof_rejected` can repeat (up to 2 rejections).
    - RLS on, admins can SELECT, no client writes. Service-role RPCs only.
  - The worker claims a batch with `claim_email_outbox(limit)`, which uses `for update skip locked`, sets `sending` and `attempts + 1`, and leases the row for 5 min. A crashed worker's row comes back after the lease.
  - It reports back with `finish_email(id, ok, error)`. On failure the backoff is 1, 5, 15 and 60 min, and the row becomes `failed` after 5 attempts.
  - Resend `Idempotency-Key = outbox id`, so a retry after a lost response doesn't send twice.
  - Walk-ins (`source = 'walk_in'`) and rows without an email are never queued. A PayMongo case 4 payment (refund due) sends no email in M8 (follow-up).

### The guest token and the booking-created email
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Question:** SPEC §8 wants the guest link in the booking-created email, but the token exists only in `create_booking`'s return value. Its sha256 is all we store.
- **Findings:** *(Repo.)* The token hash is checked inline in `get_guest_booking`, `proof_target`, `cancel_booking` and others (single `bookings.guest_token_hash`). Rotating it would break the link already shown on the confirmation page. Multi-token support would mean rewriting every one of those checks.
- **Gotchas:**
  - Putting the plaintext token in the outbox, in pg_net, in a log or in Resend's metadata would break SPEC §6 ("shown once… stored only as a hash").
  - The email body itself necessarily contains it: that's the link.
- **Recommendation:**
  - **Players:** the trigger queues `booking_created`, and the worker sends it with `/booking/{ref}` (a session is needed to open it).
  - **Guests:** the trigger queues `booking_created` as well. The checkout page then calls a new `email-guest-link` Edge Function with `{ reference_code, token }` (the same body pattern as `submit-payment-proof`), and does it in the background so it can't fail the booking. The function checks the token against the hash, claims the booking's own `booking_created` row (only while it's still `pending`, so at most one email per booking), renders the link in memory and sends it. The token is never stored or logged.
  - If no valid call arrives within 10 min, the worker sends a version **without** the link. That version gives the reference and explains that the guest can sign up with this email to see the booking.
  - Later guest emails (confirmed, rejected, cancelled) carry the reference and the same explanation, not a link. Re-issuing a link ("email me a new link") stays out of scope.

### Templates
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Recommendation:**
  - Plain TS functions in `supabase/functions/_shared/emailTemplates.ts`: `render(kind, data, link?) → { subject, html, text }`. They escape HTML, format money and dates in PHP/Asia/Manila, and are covered by Vitest. No template engine.
  - The guest link is a parameter of the `booking_created` render only, so a test can assert it appears in no other email.

### Local testing through Mailpit
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Findings:** *(Local experiment.)*
  - The local Mailpit is v1.31.3 (`GET http://127.0.0.1:54324/api/v1/info`).
  - `POST /api/v1/send` with `{From:{Email,Name},To:[{Email}],Subject,HTML,Text,Headers}` returned `{"ID":…}`, and the message was found with `GET /api/v1/search?query=subject:"T8.1 probe"`.
  - The edge runtime container resolves `supabase_inbucket_court-booking-system` (`getent hosts` → 172.18.0.7), and port 8025 answers on the Docker network.
- **Recommendation:**
  - `EMAIL_TRANSPORT=mailpit` plus `MAILPIT_URL=http://supabase_inbucket_court-booking-system:8025` in `supabase/functions/.env`. Like `PAYMONGO_MODE=stub`, they're honoured only when `SUPABASE_URL` is the local http stack.
  - `EMAIL_TRANSPORT` is `resend | mailpit | disabled`. On the hosted project it defaults to `disabled`: the worker marks claimed rows `skipped` and `email-guest-link` doesn't send, so rows don't pile up unsent. *(User decision, 2026-10-19.)* `resend` requires `RESEND_API_KEY` (503 `email_unavailable` without it).
  - Smoke and e2e call `send-emails` directly with the local worker secret instead of waiting for cron, then read Mailpit's API.

### Deploy: SPA host, env vars, preview vs production
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Findings:**
  - Vercel builds Vite as-is. Deep links in a SPA need a `vercel.json` rewrite of `"/(.*)"` to `"/index.html"` ([Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)). Static files still win over rewrites, so hashed assets are served normally.
  - `VITE_*` env vars are inlined at build time. Vercel has separate Production, Preview and Development scopes, and `VITE_VERCEL_ENV` exposes which one is running (same page).
- **Gotchas:**
  - There's one Supabase project, so previews talk to the same database as production. That's acceptable for a portfolio app with test-mode payments. Say so in the README.
  - Only the publishable key goes in Vercel (CLAUDE.md).
- **Recommendation:**
  - Vercel connected to the GitHub repo. Production comes from `master`, and previews from other branches.
  - Env vars `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Production and Preview.
  - `vercel.json` with the SPA rewrite.

### Deploy: Auth URLs, Google OAuth, PUBLIC_SITE_URL, PayMongo return
- **Status:** Decided (SPEC §10, 2026-10-18)
- **Findings:**
  - Site URL is "the default redirect URL when no `redirectTo` is specified". The Redirect URLs allow-list supports `*` (not across `.` or `/`) and `**`. For Vercel previews, add `https://*-<team-or-account-slug>.vercel.app/**` ([redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)).
  - The app already passes `redirectTo` and `emailRedirectTo` from `window.location.origin` (`GoogleButton.tsx`, `SignupPage.tsx`), so no code change is needed. The new origin just has to be on the allow-list.
  - Google: the **Authorized redirect URI** stays the Supabase callback. The app's URL goes under **Authorized JavaScript origins** ([Google login](https://supabase.com/docs/guides/auth/social-login/auth-google)).
  - `PUBLIC_SITE_URL` is an exact-match allow-list. The first entry is the default for PayMongo returns and, from M8, for email links.
- **Gotchas:**
  - A preview origin isn't in `PUBLIC_SITE_URL`, so PayMongo returns from a preview land on production. That's acceptable and documented.
  - Don't `supabase config push` the local `config.toml`: it would push `site_url = localhost`. Hosted Auth settings are set in the dashboard and recorded in the T8.6 checklist.
- **Recommendation:**
  - Hosted Auth Site URL = production origin.
  - Redirect URLs: `https://<prod>/**`, `https://*-<slug>.vercel.app/**`, `http://localhost:5173/**`.
  - Google JS origin: add the production origin.
  - `PUBLIC_SITE_URL = https://<prod>,http://localhost:5173,http://127.0.0.1:5173`.
  - PayMongo needs no change: its return links come from `PUBLIC_SITE_URL`, and the webhook URL is the Supabase function URL.

### Email and deploy plan for T8.2–T8.3 and T8.6
- **Status:** Approved by the user on 2026-10-18, including `db:push` of the T8.2 migration. The user will use a verified domain for Resend (booking emails and Auth SMTP), and chose Vercel.
1. **Migration** (T8.2), applied with `db:push` to the linked project. *(As built: one `bookings` trigger replaces the `payments` trigger, and `finish_email` takes a text outcome; see SPEC §10, 2026-10-19.)*
   - `create extension if not exists pg_net`
   - `payments (provider_checkout_id) where provider_checkout_id is not null` index
   - `email_outbox` table with the columns above. RLS: an admin SELECT policy only, and grants revoked from anon and authenticated except a `select` that the policy gates.
   - `private.queue_booking_email()` triggers:
     - `bookings` AFTER INSERT (online only) → `booking_created`
     - `bookings` AFTER UPDATE OF `status`: to `confirmed` → `payment_confirmed`, to `cancelled` → `booking_cancelled`
     - `payments` AFTER UPDATE OF `review_status`: a proof (`method <> 'paymongo'`) rejected by an admin, excluding a proof auto-closed as superseded → `proof_rejected` with the note
   - Service-role-only RPCs: `claim_email_outbox(p_limit int)`, `finish_email(p_id uuid, p_ok bool, p_error text)`, `claim_guest_link_email(p_ref text, p_token text)` (checks the hash, claims a still-pending `booking_created` row, returns its data). All `security definer`, `search_path = ''`, with `P0001` hints.
   - The cron job `send-emails`, every minute, `net.http_post` to Vault `email_worker_url` with header `x-worker-secret` from Vault `email_worker_secret`. It's a no-op when either secret is missing.
   - pgTAP `19_email_outbox.test.sql`: RLS for anon, player and admin; grants; each trigger (and no row for walk-ins, a superseded proof or a PayMongo row); claim, lease, backoff and `failed`; guest-link claim with a wrong token, a second call and a non-guest booking.
2. **Edge Functions** (T8.3):
   - `send-emails` (`verify_jwt = false`, constant-time check of the worker secret)
   - `email-guest-link` (`verify_jwt = false`, publishable key like the others)
   - `_shared/email.ts` (transport: Resend or local Mailpit) and `_shared/emailTemplates.ts` (Vitest)
   - Client: `create_booking` success calls `email-guest-link` for guests (fire-and-forget, errors ignored).
   - `npm run smoke:emails`, and an e2e check that the guest booking-created email in Mailpit has the `#token=` link.
3. **Secrets:** `EMAIL_TRANSPORT`, `EMAIL_FROM`, `EMAIL_WORKER_SECRET`, local `MAILPIT_URL`, and `RESEND_API_KEY` (unused until Resend is switched on) in `supabase/functions/.env.example`. Vault holds `email_worker_url` and `email_worker_secret` on the linked project only (set by hand in T8.6, never committed).
4. **Deploy** (T8.6), as above. **No Resend and no Auth custom SMTP for now** (user decision, 2026-10-19): `EMAIL_TRANSPORT=disabled` on the hosted project, and Auth stays on Supabase's default SMTP (team members only). Email and password sign-up therefore can't confirm for visitors, so `/signup` points them to Google or guest booking. Confirmation stays on: turning it off would let anyone claim another email's guest bookings.
5. **Refinements from the T8.1 review.** These are binding for T8.2 and T8.3. They don't change the approved design.
   - **Email triggers must never fail the business transaction.**
     - Use `insert … on conflict do nothing` with the partial-unique predicate.
     - The status trigger also checks `old.status is distinct from new.status`.
     - Add a pgTAP case: a duplicate event doesn't fail the RPC. This matters most for the webhook, where a failure would make PayMongo retry forever.
   - Guest `booking_created` rows are queued with `next_attempt_at = now() + 10 min`. Player rows send at once.
   - Before sending `booking_created`, the worker re-reads the booking's current status, so the email never reports a stale "pay within 60 min" after a later event. It skips the email, or renders it from the current state.
   - A Resend `409` on a reused idempotency key, such as the guest-link send followed by the fallback retry, counts as **sent** and isn't retried. Vitest covers this.
   - `email_outbox` grants: `select` to `authenticated` only (gated by the admin policy), nothing to `anon`.
   - `proof_rejected` is queued only for admin rejections (`reviewed_by is not null`), not for a proof auto-closed by the webhook. Its data says whether this was the final rejection (booking `rejected`, slot freed).
   - `email-guest-link` takes the recipient only from the outbox row, and gives one uniform response whatever went wrong (`not_found` convention, SPEC §6).
   - The cron `net.http_post` sets `timeout_milliseconds` explicitly. The lease covers a worker that's cut off.
   - The outbox `status` also has `skipped` (transport disabled). A daily cron purges `sent`, `skipped` and `failed` rows older than 30 days (PII retention). Note it in SPEC §6.
   - The worker secret sits in pg_net's queue for a short time. That's the documented pattern; rotate the secret if it leaks.
   - In T8.2, SPEC §6 gains the `email_outbox` model, its RLS summary and the Server API rows for the three RPCs and two functions.

## Milestone 9: Venue admin upgrades

Researched on 2026-10-20 from the current migrations and client code, with local experiments against the running local stack. The user approved the breakdown and every recommendation on 2026-10-20.

### Shipping DB changes while production is live
- **Status:** Decided (SPEC §10, 2026-10-20)
- **Question:** Since T8.6, production runs `master` against the one linked database. What happens when `db:push` lands before the matching frontend is merged?
- **Findings:**
  - `db:push` changes the live database at once, but the deployed frontend only changes when `develop` is merged into `master`. In between, the live site runs the old frontend against the new schema.
  - `create or replace function` can't change a function's result columns. Local experiment: `create or replace function pg_temp.f() returns table (a int, b text)` over `returns table (a int)` fails with `cannot change return type of existing function` and the hint "Use DROP FUNCTION … first". So `get_availability` must be dropped and recreated, which briefly removes it and loses its grants ([CREATE FUNCTION](https://www.postgresql.org/docs/current/sql-createfunction.html)).
- **Recommendation:** Expand, then deploy, then contract.
  - A migration only adds things or changes them compatibly. Columns stay, and a function only gains result columns. An old client reading `get_availability` ignores a new column.
  - Drop and recreate a function in the same migration (one transaction), and re-grant it.
  - Columns the new frontend no longer reads, such as `courts.photo_path`, are dropped in a later "contract" migration after that frontend is on `master`.

### Overnight and 24-hour opening hours (SPEC §5.2, §11 Q2)
- **Status:** Decided (SPEC §10, 2026-10-20)
- **Findings (current code):**
  - The rules are built on calendar days:
    - `operating_hours` has a `check (is_closed or open_time < close_time)`.
    - `private.validate_booking_slot` (create_walk_in migration) rejects a range whose local end date differs from its start date (`multi_day`) and checks `v_day + open_time … v_day + close_time`.
    - `get_availability` generates slots from `p_date + open_time` to `p_date + close_time`.
    - `private.local_today()` and `in_booking_window()` use the local calendar date.
    - `slot_price` uses the slot's own local day of week and hour.
  - The admin schedule page saves the seven `operating_hours` rows as seven separate updates (`catalog/api.ts`), which isn't atomic.
  - Experiment (local psql, Asia/Manila, opening day 2026-10-23), with the range `[d + open, d + (close <= open ? 1 : 0) + close)`:
    - 06–22 gives 16 h on the same day.
    - 06–05 gives 23 h, ending at 05:00 the next day.
    - 06–06 gives exactly 1 day (24 h).
    - 18–00 gives 6 h, ending at midnight.
  - Manila has no DST, but converting through `timestamp at time zone` stays correct even if the timezone setting changes.
- **Recommendation:**
  - **Storage:** keep `operating_hours` as it is and drop the `open < close` check. A close at or before the open means it closes the next day, and open = close means 24 hours. `is_closed` stays as it is. No new columns are needed, so the old frontend keeps working.
  - **One source of truth:**
    - `private.operating_day_range(p_day date) returns tstzrange`, null when closed.
    - `private.operating_day_of(p_ts timestamptz) returns date`: the local date `d` if `p_ts` is inside `d`'s range, else `d - 1` if it's inside that day's range, else null.
    - `private.operating_today()`: the operating day containing now, or else the local date.
  - **No overlaps between days:**
    - Day `d`'s range must end at or before day `d + 1` opens; a closed day never conflicts.
    - Checked by a new admin RPC `set_operating_hours(p_hours jsonb)`. It writes all seven rows in one transaction, validates them together, and raises a P0001 hint `hours_overlap`.
    - The client switches to it from the seven updates.
  - **Booking rules:**
    - A booking must fit inside one operating day's range. That replaces the calendar-day `multi_day` check, and the same hint is kept.
    - The booking window and "today" (walk-in form, dashboard) count operating days.
    - Blackouts are already instant ranges and don't change.
  - **Pricing:** an after-midnight slot is priced from its **operating day's** rate row at the slot's local hour. A 1 AM slot after a Friday opening uses Friday's row, hour 1, which matches how `/book` groups it under Friday. *(Alternative: the slot's calendar day, Saturday's row. That's simpler SQL, but the rate grid row then doesn't match the day the player picked.)* Existing rates don't change, because today no slot falls after midnight.
  - **Display:** `/book` keeps one operating date per grid, and after-midnight rows carry a "next day" marker. Booking pages show the real calendar date and time of the booking.

### Sport order (SPEC §11 Q3)
- **Status:** Decided (SPEC §10, 2026-10-20)
- **Findings:** `sport` is a Postgres enum, and `get_availability` and `listCourts` order by the enum's declaration order (`order by c.sport`). There are no per-sport attributes anywhere else, and the four sports are fixed (adding a sport is out of scope).
- **Recommendation:** `venue_settings.sport_order public.sport[]`. A check makes it hold every enum value exactly once, and it defaults to the current enum order. Readers order by `array_position(sport_order, sport)`. A `sports` table would be heavier (a new table, RLS and a join) for no new capability.

### Court order and deletion
- **Status:** Decided (SPEC §10, 2026-10-20)
- **Findings:** `courts.sort_order` exists but is a raw number field on `CourtEditPage`. `court_rates` has `on delete cascade` from courts. `bookings.court_id` would block deleting a court that has bookings. RESEARCH M6 says Storage objects must be removed through the Storage API, not by deleting their rows in SQL.
- **Recommendation:**
  - `move_court(p_court_id uuid, p_direction smallint)`, admin only: swaps the court with its neighbour within its sport and renumbers that sport's courts 0..n atomically.
  - `delete_court(p_court_id uuid) returns text[]`, admin only: refuses with hint `court_has_bookings` if any booking in any status ever used the court. Otherwise it deletes the court (rates and photo rows cascade) and returns the photo paths, so the client removes the files through the Storage API.
    *(As built, T9.5: it returns nothing, and the client removes every file under `courts/{id}/`. See SPEC §10, 2026-10-20.)*

### Court photos (SPEC §11 Q4)
- **Status:** Decided (SPEC §10, 2026-10-20)
- **Recommendation:**
  - A `court_photos` table (`id`, `court_id` with on delete cascade, `path` unique with a check under `courts/{court_id}/`, `sort_order`, `created_at`). Public read, admin write. **At most 6 per court** (trigger, hint `too_many_photos`).
  - **The first photo is the cover**, so the admin changes the cover by reordering. There's no separate cover flag that could disagree with the order.
  - `reorder_court_photos(p_court_id, p_ids uuid[])` reorders atomically.
  - Existing `courts.photo_path` values are copied in as photo 0. The column is dropped in the M9 contract migration after the new frontend ships.
  - The public gallery is a CSS scroll-snap strip with previous and next buttons and alt text. No library.

### Booker names on slots
- **Status:** Decided (SPEC §10, 2026-10-20; the first-name rule on 2026-10-19)
- **Recommendation:**
  - `get_availability` gains `booker_first_name text`: the first word of `bookings.guest_name` for any active booking (pending, submitted or confirmed, walk-ins included), and null otherwise. It never returns email, phone or the full name.
  - The admin day view reads `bookings` directly. Admins already have SELECT through RLS, so no new RPC is needed.

### Open play sessions (T9.11c)
- **Status:** Decided (SPEC §10, 2026-10-22; the user approved the plan, title + details + 3 links, and multi-court sessions)
- **Question:** How are one-off open play sessions stored, how do they and bookings exclude each other, and what do players see?
- **Findings** (from the current migrations and the Postgres docs):
  - `blackouts` (catalog migration) has one optional `court_id` (null = every court), a reason and no details. Admins write it **directly** through table grants. Nothing stops a blackout over existing bookings, so it has no clash check to reuse.
  - Bookings are kept apart by the exclusion constraint on `bookings (court_id, during)`. A constraint can't look at another table, so a session table needs its own rule. Each side checks the other inside its RPC, and the two must be serialized: otherwise a booking and a session that start at the same moment both see "no clash" and both commit.
  - The paths that make a booking occupy a slot are `create_booking`, `create_walk_in` (both through `private.validate_booking_slot`) and the PayMongo revival of a lapsed hold in `record_paymongo_payment`, which already re-checks blackouts. `review_payment` only acts on `payment_submitted` bookings, and a rejection gives a fresh hold to a booking that never stopped occupying its slot. `private.expire_holds()` only releases slots. So if a session can't be created over an **active** booking, `review_payment` and the cron need no change.
  - Snapshots: "STABLE and IMMUTABLE functions use a snapshot established as of the start of the calling query, whereas VOLATILE functions obtain a fresh snapshot at the start of each query they execute" ([Function Volatility Categories](https://www.postgresql.org/docs/current/xfunc-volatility.html)). `validate_booking_slot` is STABLE, so the lock has to be taken by its volatile caller in an **earlier statement**. A lock taken inside it would still check against a snapshot from before the wait.
  - Transaction-level advisory locks (`pg_advisory_xact_lock`) are released at commit or rollback ([Advisory Locks](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS); `.agents/skills/supabase-postgres-best-practices/references/lock-advisory.md`). T9.11 already uses one for `operating_hours`. Taking several in a fixed order avoids deadlocks (`lock-deadlock-prevention.md`).
  - Deadlock trap: `record_paymongo_payment` locks the booking row first. If it then waited for a court lock held by `create_booking`, which updates lapsed holds on that court to `expired`, the two would wait on each other. So the revival takes the court lock **before** the row lock, and the session RPCs don't update bookings at all: a lapsed hold doesn't count as a clash, and the revival re-checks sessions.
  - Changing `get_availability`'s result columns needs drop and recreate plus re-grants, in one migration (RESEARCH M9 "Shipping DB changes while production is live").
- **Recommendation:**
  - **Storage:** a new `open_play_sessions` table (`title` 1–80, `details` up to 2000, `links` jsonb, `starts_at`, `ends_at`, `created_by`, `created_at`, `updated_at`) and `open_play_courts (session_id, court_id, during)`, so **one session can cover several courts**. `during` is a copy of the session's range, written only by the RPCs, so an **exclusion constraint** (`court_id with =, during with &&`) stops two sessions overlapping on a court. Blackouts stay as they are.
  - **Links:** up to 3 `{label, url}` pairs. Labels are 1–40 characters, URLs are `https://` with a host, at most 500 characters. A check constraint calls an immutable `private.valid_open_play_links(jsonb)`. Any fee goes in the details text.
  - **Shape:** on the hour, at least one hour, within one operating day's opening hours (the grid shows nothing else), starting in the future, at least one active court.
  - **No clashes:** each court has an advisory lock key, `hashtextextended('court_slots:' || court_id, 0)`. `create_booking`, `create_walk_in` and the PayMongo revival take their court's lock before checking. The session RPCs take every affected court's lock in uuid order, then refuse active bookings (`slot_unavailable`, naming the courts and times) and overlapping sessions. `validate_booking_slot` refuses a slot in a session (hint `open_play`, "That time is reserved for open play."). The revival treats a session like a blackout (outcome `late`).
  - **RPCs** (security definer, admins only, `execute` for `authenticated`): `create_open_play(p_court_ids uuid[], p_start, p_end, p_title, p_details, p_links jsonb) returns uuid`, `update_open_play(p_id, …same)` (refused once the session has started, hint `session_started`), `delete_open_play(p_id)` (allowed at any time, which frees the remaining slots). No table write grants. RLS: anyone reads both tables, and there are no write policies.
  - **Availability:** `get_availability` gains `open_play_session_id uuid`, and the new status `open_play` sits after `booked` and `blackout` and before "in progress". The public details come from the table (public read).
  - **Production order:** the live frontend (PR #9) doesn't know `open_play`, and would show such a slot as a disabled blank button. Don't create sessions on production until T9.11d is on `master`.

### Venue info: location, socials, info sections, amenities (T9.11g)
- **Status:** Decided (SPEC §10, 2026-10-22; the user approved the plan, the key-if-set map and lucide-react)
- **Question:** How does the venue store and show its location, social links, admin-defined info sections and amenities?
- **Findings:**
  - **Embedded map.** The official Maps Embed API is "available at no charge with unlimited usage", but every URL carries `key=…`: `https://www.google.com/maps/embed/v1/place?key=API_KEY&q=…`, where `q` is a place name, an address, a plus code or a Place ID ([Embed API get started](https://developers.google.com/maps/documentation/embed/get-started)). The key ends up in the page anyway, so it's a browser key restricted by HTTP referrer, not a secret. The keyless `https://maps.google.com/maps?q=…&output=embed` works today but isn't documented anywhere, so it can stop working without notice.
  - **"Open in Google Maps."** Maps URLs need no key: `https://www.google.com/maps/search/?api=1&query=…` ([Maps URLs](https://developers.google.com/maps/documentation/urls/get-started)).
  - **Headers.** `vercel.json` has only the SPA rewrite and `index.html` has no CSP, so nothing blocks a `www.google.com` iframe. If a CSP is added later, it needs `frame-src https://www.google.com`.
  - **Body format.** `payment_instructions` is rendered by `SimpleMarkdown` (paragraphs, line breaks, `**bold**`; React escapes the rest, so there's no raw HTML). Info sections can reuse it.
  - **Ordering.** Courts are reordered with `move_court(id, direction)` (security definer; renumbers `sort_order` 0..n-1).
  - **Lesson from T9.11c.** A check constraint that calls a `private` function needs `execute` for every role that writes the table. Admin RLS writes run as `authenticated`. So the URL checks here are written inline in the constraint, without calling a function.
  - **Icons.** `lucide-react` 1.61.0 is ISC-licensed, and each icon is its own ES module, so only the icons imported reach the bundle. Measure the real cost after the build (H6).
- **Recommendation:**
  - **Location:** `venue_settings` gains `address` (≤ 300) and `maps_query` (≤ 300; what the map searches, falling back to the address). The embed URL is **built from these fields, never pasted**: the Embed API when `VITE_GOOGLE_MAPS_EMBED_KEY` is set (a free key, referrer-restricted to the production domain and localhost), otherwise the keyless URL. The "Open in Google Maps" button uses Maps URLs.
  - **Socials:** a table `venue_social_links (platform venue_social_platform primary key, url)`. Platforms are `facebook`, `instagram`, `tiktok`, `youtube`, `x`, `messenger` and `website`. The URL is `https://` (≤ 500), and an inline check limits each platform to its own hosts: facebook.com or fb.com; instagram.com; tiktok.com; youtube.com or youtu.be; x.com or twitter.com; m.me or messenger.com; any host for `website`. Anyone reads; admins write through RLS (upsert and delete).
  - **Info sections:** a table `venue_info_sections (id, title 1–80, body ≤ 5000 in the SimpleMarkdown subset, sort_order, timestamps)`. Anyone reads; admins insert, update and delete through RLS. `move_info_section(id, direction)` reorders like `move_court`. The migration pre-fills Waiver, Reminders and policies, Cancellation and refund policy (matching the app's rules: free cancellation up to the cutoff, no refunds through the app) and House rules with editable starter text.
  - **Amenities:** a table `venue_amenities (id, builtin_key, custom_name, created_at)` with exactly one of the two set. `builtin_key` is unique and limited to 15 keys (restrooms, parking, showers, canteen, cafe, tables, night_lights, wifi, lockers, aircon, water_station, first_aid, equipment_rental, seating, pro_shop); `custom_name` is 1–40 characters and unique ignoring case. A row means the amenity is switched on. They're shown in catalog order, then the custom ones in the order they were added; there's no reordering. Icons come from `lucide-react`, with a generic icon for custom amenities. Anyone reads; admins insert and delete through RLS.

### Theme (SPEC §11 Q1)
- **Status:** Decided (SPEC §10, 2026-10-20)
- **Recommendation:**
  - A **dev-only** palette preview route (`import.meta.env.DEV`, so it's never in the production bundle) shows 4 palettes on the real slot grid, buttons, badges and alerts, in light and dark mode. Each palette gets a computed WCAG contrast table (a `contrast()` helper with Vitest).
  - The user picks one. The tokens in `src/index.css` are swapped (the `--slot-*` tokens follow automatically), and the axe e2e confirms contrast.

## Milestone 10: Product improvements

Researched on 2026-10-25 (T10.1) from the current migrations and client code, with experiments on the local database and a scratch bundle build. The user approved every recommendation at the T10.1 plan gate on 2026-10-25.

### Date and hour picker
- **Status:** Decided (SPEC §10, 2026-10-25)
- **Findings:**
  - **Version.** `react-day-picker` 10.0.2 (2026-09-30) is current. v10 renamed the package to **`@daypicker/react`**; the old name stays as a compatibility alias, and `@daypicker/react` 10.0.2 depends on it (`npm view @daypicker/react dependencies`). Its peer is `react >=16.8`, so React 19 is supported. It depends on `date-fns` ^4 and `@date-fns/tz` ([Upgrading to v10](https://daypicker.dev/upgrading)).
  - **v10 changes that matter here:** the stylesheet is `@daypicker/react/style.css`; `fromDate`/`toDate` are gone (use `hidden`/`disabled` matchers with `before`/`after`, plus `startMonth`/`endMonth` to limit navigation); `initialFocus` became `autoFocus`; the `onDay*` handlers were removed ([Upgrading to v10](https://daypicker.dev/upgrading)). The `today`, `startMonth`, `endMonth`, `autoFocus` and `footer` props are in the 10.0.2 type definitions (`dist/esm/types/props.d.ts`).
  - **Bundle cost (measured).** In a scratch esbuild bundle (minified, production React), `<DayPicker mode="single" disabled={…}>` adds **74.6 kB raw / 22.5 kB gzip** of JS over a React-only baseline (298.3 vs 223.7 kB raw; 91.6 vs 69.1 kB gzip). The `timeZone` prop made no difference (the tz code is bundled either way). `style.css` is 11.3 kB, **2.2 kB gzip**. For comparison, the whole public `index` chunk is 82.9 kB (25.9 kB gzip), so a calendar loaded eagerly on `/book` would almost double it.
  - **Styling.** Override the CSS variables under `.rdp-root` after importing the stylesheet: `--rdp-accent-color`, `--rdp-accent-background-color`, `--rdp-day-width`/`--rdp-day-height` (44px by default, a good touch target), `--rdp-today-color`, `--rdp-selected-border`, `--rdp-disabled-opacity`, `--rdp-outside-opacity`. Dark mode overrides the same variables under the dark theme selector. `classNames` replaces or extends classes (`getDefaultClassNames()`) ([Styling](https://daypicker.dev/docs/styling)). So our `--accent`, `--surface` and `--text` tokens map onto the `--rdp-*` variables, and the theme follows automatically.
  - **Keyboard and screen readers.** Arrows move by day and week, Shift+arrows by month and year, PageUp/PageDown by month, Home/End to the week's start and end, Enter/Space selects; focus is managed by the component; `labels` customizes the ARIA labels, `aria-labelledby` names it, and the `footer` can be a live region that announces the selection. It follows the APG date picker dialog pattern and claims WCAG 2.1 AA ([Accessibility](https://daypicker.dev/guides/accessibility)).
  - **Time zones.** The `timeZone` prop plus `TZDate` makes it read and write instants in a zone ([Setting the time zone](https://daypicker.dev/localization/setting-time-zone)). We don't need instants: every picker value here is a venue-local calendar date (`YYYY-MM-DD`), and `lib/time.ts` already converts dates and hours to instants (`zonedLocalToISO`).
  - **Hours.** `catalog/hours.ts` already has `daySpan()` (open hour and an end past 24 for overnight days) and `operatingDayRange()`. Asia/Manila has had no DST since 1978, so every venue-local day has 24 hours. The helpers should still go through `zonedLocalToISO` rather than add hours to an instant by hand.
  - **What each form needs:**
    - `save_open_play` refuses a session that doesn't fit within one operating day (`outside_hours`), so start + duration covers it completely.
    - Blackouts are written directly, can be any length (multi-day maintenance), may cover closed hours, and are publicly readable.
- **Recommendation:**
  - **Library:** `@daypicker/react` 10.0.2 (exact pin), with `mode="single"` and **no `timeZone` prop**. Convert between `YYYY-MM-DD` and a local `Date(y, m - 1, d)` in one helper. `today` comes from `operatingToday()`/`todayInZone()`, never the browser clock. Disabled days are `{ before: first }`, `{ after: last }` and `{ dayOfWeek: closedDays }` matchers, and `startMonth`/`endMonth` limit navigation.
  - **Components** in `src/components/`:
    - `DatePicker`: "Today" and "Tomorrow" quick picks plus a button showing the chosen date. It opens the calendar in a dialog (`<dialog>`, focus returns to the button). The calendar is its own module loaded with `React.lazy`, so it costs nothing until it's opened.
    - `HourPicker`: buttons for one operating day's hours, overnight ones labelled "12 AM (next day)".
    - `DurationPicker`: 1h, 2h… up to what's left of that operating day.
  - **Helpers** in `src/lib/pickerHours.ts` (Vitest): `dayHours(hours, date, tz)` → `{ start, label, nextDay }[]`, `maxDuration(…)`, `rangeFrom(start, hours)`, and a `calendarHours(date, tz)` variant with all 24 hours for blackouts.
  - **`/book`** gets the calendar through the lazy chunk: about **+22.5 kB gzip JS and 2.2 kB CSS, loaded only when the calendar is opened**, and nothing added to `index`. Admin pages load the same chunk.
  - **Blackouts keep a range** (decides the T10.3 question): "From" date + hour and "Until" date + hour, with the 24 calendar hours (not operating hours, since blackouts may cover closed time), and "until" defaulting to the same day. **Open play** uses date + start hour + duration within the operating day.

### Merged blocks on the slot grids
- **Status:** Decided (SPEC §10, 2026-10-25)
- **Findings:**
  - `SlotGrid` and `DayView` are real `<table>`s with `th scope="col"` (courts) and `th scope="row"` (hours). `rowspan` and `colspan` keep that semantic: a spanning cell belongs to the column header and the row headers it starts in ([W3C WAI tables tutorial](https://www.w3.org/WAI/tutorials/tables/)). A CSS grid would lose the table semantics and need ARIA grid roles rebuilt by hand.
  - Every slot button already has an `aria-label` with the court, the range and the state, so a merged button just labels the full range and every court it spans ("Court 1 and Court 2, 2 PM – 5 PM, Closed"). Focus order stays row by row: a merged cell is reached once, in the row it starts.
  - `get_availability` already resolves one booking per slot (at most one, by the exclusion constraint) and one open play session (at most one). Blackouts are matched with `exists`, so it needs to pick one id. Booking ids and reference codes are private; blackouts (`Anyone can read blackouts`) and open play sessions are public, so their ids leak nothing.
  - A slot's status is `past` once it has ended, even if it was booked. A booking in progress is therefore split into its ended part (each `—`) and its booked rest, which merges.
  - Phone layout: the grid already scrolls sideways inside `.table-scroll` with sticky time and court headers. A tall merged cell scrolls with its rows; nothing changes there.
- **Recommendation:**
  - `get_availability` gains `block_key text` (expand: drop and recreate, re-grant, as in M9):
    - **booked:** `left(encode(sha256(convert_to('booking:' || b.id, 'UTF8')), 'hex'), 16)`. It stays the same across refetches (stable React keys) and can't be reversed into the uuid.
    - **open play:** the session id.
    - **blackout:** `'blackout:' || bo.id`, the lowest overlapping id. An all-courts blackout gives every court the same key.
    - free, past and in-progress free slots: null.
  - Keep the `<table>` and use `rowSpan`/`colSpan`. A pure `groupBlocks(times, courts, slotsByCourt)` returns per-cell `{ rowSpan, colSpan } | 'covered'`. It merges down while the key repeats on consecutive rows, and across only when neighbouring courts have the same key and the same rows. Blocks are cut at the first visible row, so a block that started the day before begins at the top. Free slots never merge.

### Earnings
- **Status:** Decided (SPEC §10, 2026-10-25)
- **Findings:**
  - **When money comes in.** Every approved payment already has `reviewed_at`:
    - `review_payment` sets it when staff approve a proof;
    - `record_paymongo_payment` sets it to `now()` when the webhook records the payment, which is the paid time to within a webhook delay;
    - `create_walk_in` sets it at creation.

    `payments_one_approved_per_booking` keeps one approved row per booking. PayMongo money that wasn't accepted is stored as `rejected` (refund due), so `review_status = 'approved'` already leaves it out. Today's `TakingsCard` (`fetchApprovedPayments`) reads exactly this (SPEC §10 2026-10-17: a cash basis by venue-local calendar date). **No `received_at` column is needed.**
  - **Cancelled after payment.** The approved payment stays (no refunds through the app), so it stays in "collected", as it does today.
  - **Weeks.** Postgres `date_trunc('week', …)` starts on Monday (ISO): `2026-10-25` (a Sunday) → `2026-10-19`, `2026-10-26` → `2026-10-26` (local query).
  - **Day boundaries.** Money is counted by the venue-local calendar date (as today's takings are). Hours are counted by **operating day** (`private.operating_day_range(d)`), so a session at 1 AM on an overnight Saturday is Saturday's, as in the day view.
- **Recommendation:**
  - One admin-only RPC `get_earnings(p_from date, p_to date)` (inclusive dates, at most 366 days, `security invoker` plus an explicit `private.is_admin()` check, `forbidden` otherwise). It returns jsonb:
    - **collected:** per method, total, `count`, and the same for the **previous period** (the same number of days just before);
    - **refunds_due:** count and total of `method = 'paymongo' and review_status = 'rejected'` by `reviewed_at`, the same filter as today's `fetchRefundsDue` (rejected proofs are `rejected` too, and must not count);
    - **daily:** per date, collected and booked hours;
    - **hours:** per court and per sport, `open_hours`, `blackout_hours`, `sold_hours`, `open_play_hours`;
    - **coming_up:** count and value of confirmed bookings that start after `now()`.
  - **Occupancy** = sold ÷ (open − blackout):
    - **open:** for each operating day in the range, the hours of `operating_day_range(d)` × each active court;
    - **blackout:** blackout hours clipped to the open hours (overlapping blackouts counted once, as a `tstzmultirange` union);
    - **sold:** hours of `confirmed` bookings of any source, rescheduled continuations included, clipped to the day;
    - **open play:** hours shown on their own line and kept out of "sold".

    Only courts active now are counted (a court switched off mid-range drops out; noted in the UI copy).
  - **Chart:** plain CSS bars (a `<ul>` of bars with heights from the data) with the amount as visible text on each bar and a "Show as table" list, so it doesn't rely on colour or hover. There's no chart library: one bar series doesn't need one.

### CSV export
- **Status:** Decided (SPEC §10, 2026-10-25)
- **Findings:**
  - **RFC 4180:** quote fields that contain commas, double quotes or line breaks, double the quotes inside them, and end lines with CRLF ([RFC 4180](https://www.rfc-editor.org/rfc/rfc4180)).
  - **Formula injection.** A cell starting with `=`, `+`, `-`, `@`, a tab, CR or LF (or their full-width forms `＝ ＋ － ＠`) can run as a formula. OWASP recommends quoting each field and prefixing a single quote. A tab prefix survives Excel re-saving better, but it changes the data ([OWASP CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection), which redirects to community.owasp.org). Phone numbers like `+63…` hit this rule.
  - **Excel and UTF-8.** Excel opens a double-clicked CSV in the legacy code page unless the file starts with a UTF-8 BOM, which garbles `ñ` and `₱` ([Trac #6656](https://trac.edgewall.org/ticket/6656), [domainpunch KB](https://learn.domainpunch.com/wmdsed/kb/unicode-excel/)).
  - **Row limits.** PostgREST returns at most `max_rows` (1000 on Supabase) per request, so a month of bookings has to be read in pages with `.range()`.
  - **Data Privacy Act (RA 10173).** Personal data must be processed under transparency, legitimate purpose and **proportionality**, with organizational, physical and technical security measures ([IRR of RA 10173](https://privacy.gov.ph/wp-content/uploads/2023/06/IRR_RA-10173-as-amended.pdf), Rule IV §18 and Rule VI). An export of names, phones and emails is a copy of personal data that leaves the app's access controls.
- **Recommendation:**
  - A pure `toCsv(headers, rows)` in `features/admin/csv.ts`:
    - every field quoted, with `"` doubled;
    - a leading `'` when the trimmed value starts with `= + - @`, a tab, CR, LF or a full-width form;
    - CRLF line endings and a `﻿` BOM;
    - amounts as plain numbers in a column named for the currency (`amount_php`), so the `₱` sign never appears in a number cell;
    - times as `YYYY-MM-DD HH:mm` in the venue zone, named in the header (`start (Asia/Manila)`).
  - Two exports, read in pages of 1000 through the admin's RLS:
    - **bookings** by play date: reference, court, sport, start, end, status, source, name, phone, email, amount;
    - **payments** by received date (`reviewed_at`; approved rows, plus refund due = `method = 'paymongo' and review_status = 'rejected'`, never rejected proofs): reference, method, amount, reference number, received, status.
  - Download through a `Blob` and `URL.createObjectURL`, with a filename that includes the range.
  - DPA: an "Include contact details (phone, email)" checkbox, **off by default**, plus a line under the button: "Contains personal data. Store it securely and delete it when you no longer need it." Names are always included, because staff need them to match bookings.

### Rescheduling (T10.9 design)
- **Status:** Decided (SPEC §10, 2026-10-25): walk-in slot rules, no cascade on cancel
- **Findings (current code):**
  - **Slot rules.** `validate_booking_slot(court, start, slots, p_walk_in)` checks:
    - the input shape and an active court;
    - start on the hour;
    - online bookings start in the future, while a walk-in may start in the hour in progress;
    - one operating day, and the booking window (skipped for walk-ins);
    - no blackout and no open play.

    It doesn't look at other bookings: the exclusion constraint `bookings_no_overlap` (court, during, for active statuses) does that.
  - **Locks.** `lock_court_slots(court)` is a per-court transaction advisory lock, taken by `create_booking`, the open play RPCs and the PayMongo revival before any row lock. That prevents deadlocks with `create_booking`.
  - **Emails.** `queue_booking_email` (AFTER INSERT or UPDATE OF status) returns early unless `source = 'online'`, and only reacts to status changes. So shortening a booking (`during` changes) sends nothing. A continuation inserted with `source = 'moved'` sends nothing either: no wrong `booking_created`. `email_outbox_once_per_booking` is unique on `(booking_id, kind)` except for `proof_rejected`.
  - **Guest link.** `get_guest_booking` matches on reference + `guest_token_hash` and expires 30 days after the booking's **own** end. `claim_guest_bookings` claims only `source = 'online'`. `cancel_booking` matches a guest on reference + hash.
  - **Payment invariant.** "Every confirmed booking has exactly one approved payment" is enforced by:
    - the partial unique index (at most one approved);
    - the RPCs: `record_payment_proof` needs `pending_payment`, `review_payment` needs `payment_submitted`, and the webhook needs a `paymongo_checkouts` row, so none of them can attach a payment to a confirmed continuation;
    - the pgTAP seed check in `08_payments`.

    The UI uses `payments.some(approved)` for "paid" and refund notes.
  - **Enums (local experiment).** `alter type … add value` followed by using the value in the same transaction fails with "New enum values must be committed before they can be used". `db push` runs each migration file in its own transaction ([ALTER TYPE](https://www.postgresql.org/docs/current/sql-altertype.html)).
  - **The live frontend.** The live frontend shows an unknown `source` without the walk-in label, which is harmless.
- **Recommendation:**
  - **Two migrations:** (1) `booking_source` + `'moved'` and `email_kind` + `'booking_rescheduled'` alone, then (2) everything else.
  - **Columns and constraints:**
    - `bookings.parent_booking_id uuid references bookings(id)`, indexed;
    - checks: `source = 'moved'` ⇔ `parent_booking_id is not null`, and a moved booking has `total_amount = 0`;
    - a payments BEFORE INSERT guard refuses rows for a `moved` booking (`hint = 'moved_booking'`).
  - **The parent is always the root.** A continuation points to the **original** booking, never to another continuation. A second split of a continuation also points to the root, and moving a continuation whole just updates it. So the guest read, claims and "moved part" lists are one-level queries, and `booking_changes` keeps the full history.
  - **`reschedule_booking(p_booking_id, p_from_start, p_new_court_id, p_new_start, p_reason)`** (security definer, admin only):
    1. Check the reason (1–500 characters).
    2. Read the booking's court without a lock, take `lock_court_slots` for the old and the new court **in uuid order**, then select the booking `for update` and refuse it if its court changed in between (`try_again`).
    3. Refuse anything not `confirmed` or already ended (`booking_ended`).
    4. `p_from_start` must be on the hour, within `[lower, upper)`, and not before the hour in progress (`from_past`).
    5. The new court must be active with the same sport (`different_sport`). The moved length is `upper - from_start`.
    6. Validate with `validate_booking_slot(new_court, new_start, hours, p_walk_in => true)`. That uses the walk-in rules (staff may move into the hour in progress, as at the counter, and aren't limited by the booking window). Every other rule applies.
    7. **Whole move** when `p_from_start = lower(during)` (whether or not it has started): update `court_id` and `during`. The exclusion constraint skips the row itself, so moving within the same court works.
    8. **Split** otherwise:
       - shorten the original to `[lower, from_start)`;
       - insert the continuation: `source = 'moved'`, `status = 'confirmed'`, `total_amount = 0`, a new reference code (same retry loop), `parent_booking_id` = root, and the parent's contact snapshot, `user_id`, `guest_token_hash` and `created_by` = the admin.
    9. An `exclusion_violation` becomes `slot_unavailable`.
    10. Insert the `booking_changes` row.
  - **`booking_changes`** (`id`, `booking_id`, `old_court_id`, `old_during`, `new_court_id`, `new_during`, `continuation_id`, `reason`, `changed_by`, `changed_at`) records the moved part. RLS:
    - admins read;
    - players read the changes of their own bookings (`booking.user_id = auth.uid()`);
    - no direct writes (only the RPC writes).
  - **Email:** a trigger AFTER INSERT on `booking_changes` queues `booking_rescheduled` for an `online` root booking with an email. It sets a new `email_outbox.change_id` (unique where not null), and `email_outbox_once_per_booking` also exempts `booking_rescheduled`. Walk-ins are never emailed (unchanged).
  - **Guest and player reads:**
    - `get_guest_booking` gains `continuations jsonb` (reference, court, start, end, status) and `changes jsonb` (old and new court and time, reason, when). The 30-day expiry runs from the latest end among the booking and its continuations. This changes the result shape: drop, recreate and re-grant.
    - A continuation's own reference also opens through the guest link, since it carries the same hash.
    - `claim_guest_bookings` claims `source in ('online', 'moved')` (continuations copy the parent's email).
  - **Cancel:** `cancel_booking` works on a continuation unchanged, by id or by reference + token. `queue_booking_email` returns early for `source <> 'online'`, so T10.9 extends it: cancelling a `moved` continuation whose root is `online` queues `booking_cancelled` to the root's contact. **Recommended: no cascade.** A continuation only exists once the parent has started, so the player can't cancel the parent anymore. If staff cancel the parent's remaining hour, the admin form warns: "The moved part CB-… stays booked."
  - **Invariant, restated:** every confirmed booking that isn't `moved` has exactly one approved payment, and a `moved` booking has a root booking and no payments of its own. `08_payments` and the new tests check both. The UI's "paid" checks look at the root's payments for a continuation.
  - **Earnings:** sold hours include continuations (by play time). Money doesn't move. "Coming up" values a continuation at ₱0.

## Milestone 11: Plotline brand and venue upgrades

Researched 2026-10-27 (T11.1). Contrast ratios were computed with the WCAG formula (the same math as `src/lib/contrast.ts`). T11.3 and T11.7 re-measure them through `themeChecks.ts`.

### Brand tokens and contrast
- **Status:** Decided (SPEC §10, 2026-10-27)
- **Findings (light = brown on cream, dark = cream on warm brown):**
  - Brand text pairs pass: brown on cream 11.3, soft brown on cream 7.4, terracotta on cream 7.1, cream on brown 11.3, sand on brown 9.3, dusty rose on brown 8.0.
  - Sage and rose fail as text or outlines on cream: sage 1.60, rose 1.41, sand 1.22. A sage button with brown text is fine (7.06), but its edge against the page is only 1.6.
- **Recommendation:**
  - Two token layers as in plotline-site: fixed brand colors, plus role tokens (`--bg`, `--surface`, `--text`, `--muted`, `--border`, `--accent`, ...). Components use roles only. The names we already have stay (the existing `themeChecks` and CSS use them); `--accent` now means the "ink" accent (links, outlines, focus rings, badges), and a new `--btn` / `--btn-text` pair is the fill of primary buttons.
  - Light: `--bg #F5EFE6`, `--surface #FFFCF7`, `--text #3B2F2A`, `--muted #5A4A42`, `--border #E6D9C6` (decorative only) with `--border-strong` for input and outline edges, `--accent #4c6b3c` (deep sage; T11.3 deepened it from #56703f because badge text on the tinted background fell to 4.5: now 5.29 on cream, 5.9 on cards), `--btn #B7C4A8` with `--btn-text #3B2F2A` (7.06), highlight words terracotta `#7A3F2C`.
  - **A primary button gets a 1.5px `--accent` border**, so its edge is 5.29 against the page (the sage fill alone is 1.6). The label identifies the control, but the border makes it visible for low-vision users and costs nothing.
  - Dark: `--bg #3B2F2A`, `--surface #45372F`, `--text #F5EFE6`, `--muted #E6D9C6` (8.2 on cards), `--accent` and `--btn` both sage `#B7C4A8` (7.06 on the page, 6.2 on cards), `--btn-text #3B2F2A`, highlight dusty rose.
  - **Focus ring:** 2px solid `--accent` with 2px offset (5.29 light, 7.06 dark). plotline-site's sage glow alone fails the 3:1 rule and is not copied.
  - **Slot statuses:** free = surface with a `--accent` outline; selected = `--btn` fill, `--btn-text` text, `--accent` border; booked = text 10% mixed into the surface (as today); pending = a dusty-rose tint with a dashed edge; open play = a terracotta (dark: rose) tint, so it is not green or grey; closed = the existing stripes. Status is never color only (labels and patterns stay).
  - Every pair goes through `themeChecks.ts`, extended with the button-border and the new status pairs; `theme.test.ts` reads each preset block.
- **Sources:** `docs/BRAND.md`, plotline-site `src/styles/global.css`, WCAG 2.1 1.4.3 and 1.4.11, the computed table above.

### Fonts: self-host or Google Fonts
- **Status:** Decided (SPEC §10, 2026-10-27)
- **Findings:**
  - `@fontsource/fraunces` 5.3.0 and `@fontsource/dm-sans` 5.3.0, latin subset: Fraunces 600 18.1 kB, 700 18.2 kB; DM Sans 500 14.3 kB, 700 14.3 kB (woff2, from `npm pack`). The four weights in use total about 65 kB, fetched in parallel, cached with the hashed assets, and not counted in the JS bundle.
  - Google Fonts means a request to Google's servers with the visitor's IP address before consent. Self-hosting keeps visitor data on our origin, which fits the Data Privacy Act posture of this app (RA 10173) and removes a render-blocking third-party connection.
- **Decided in T11.3:** static weights. `@fontsource-variable/fraunces` with the optical-size axis is 67 kB for the latin subset against 36 kB for the two static weights, for a small gain at the sizes headings use here. The `@fontsource/*` CSS (weight files, `font-display: swap`) lists latin, latin-ext and other subsets with `unicode-range`; browsers fetch only the subsets a page uses. DM Sans's latin-ext file is needed for the peso sign (U+20B1), so it loads on every page (+7 kB each for 500 and 700). No preload links: the hashed file names aren't known in `index.html`.
- **Caveat:** plotline-site loads Fraunces with the optical-size axis (`opsz 9..144`); static `@fontsource/fraunces` files drop it, so large headings look slightly less refined than the reference site. T11.3 compares with `@fontsource-variable/fraunces` (weight + opsz) and picks it only if its size is acceptable.
- **Recommendation:** self-host with `@fontsource/*/{weight}.css` imports for exactly those four weights (latin only), `font-display: swap`. Preload the two most-used files (DM Sans 500 and Fraunces 700) from `index.html` and use a metric-matched fallback stack (`Georgia` for Fraunces, `system-ui` for DM Sans) with `size-adjust` fallbacks only if the Lighthouse CLS check shows a shift. Measure the bundle with `.env` present in T11.3.
- **Sources:** fontsource package contents; DM Sans and Fraunces as used by plotline-site.

### Logo, favicon and where Plotline shows
- **Status:** Decided (SPEC §10, 2026-10-27)
- **Findings:** `plotline-site/public/logo.svg` is the tile only (324×324, 52 kB, traced "km" paths, many unused clip-paths). The wordmark is live Fraunces 700 text beside the tile in plotline-site.
- **Recommendation:**
  - T11.3 optimizes the tile (svgo, drop unused clip-paths, target under 10 kB), then wraps it in a `PlotlineTile` and a `PlotlineLogo` (tile + live Fraunces text) component. The dark variant changes only the wordmark color (the tile keeps its palette, as the guide's secondary logo does on brown).
  - Favicon: the optimized tile as `favicon.svg` (a single file, scales), plus a 180px `apple-touch-icon.png` rendered from it. The favicon is the Plotline tile on every venue's site.
  - **Placement:** the public header keeps the venue name (it is the venue's site). Plotline appears in the admin header, the admin login, and a "Powered by Plotline" line with the small tile in the public footer. The tagline is not used in the app.
  - `theme-color` meta for light and dark by media query.
- **Sources:** `docs/BRAND.md`, the guide's minimum-size rule (32px wide; below that the tile alone).

### Theme presets and avoiding a flash
- **Status:** Decided (SPEC §10, 2026-10-27); the preset list was confirmed by the user on 2026-10-27
- **Findings:** Five accent presets were computed in light and dark. All pass the link, ring and button-text pairs; `ink` is the accent used for links and rings, `fill` the button.

  | Preset | Light ink / fill (text) | Dark ink = fill (text) | Notes |
  | --- | --- | --- | --- |
  | `plotline` (default) | `#4c6b3c` / sage `#B7C4A8` (brown) | sage (brown) | the brand |
  | `court-green` | `#0f7a55` / `#0f7a55` (white) | `#34c48b` (`#08140f`) | today's palette |
  | `ocean` | `#1b6a9c` / same (white) | `#7cc0ea` (`#0b1a24`) | |
  | `plum` | `#7a3b7d` / same (white) | `#d9a6dc` (`#2a132b`) | |
  | `sunset` | `#a84a12` / same (white) | `#f0a068` (`#2a1305`) | |

  Lowest ratios: ink on cards 5.12 (court-green dark), ink on the page 4.67 (court-green light), button text 5.34 (court-green light). Every preset keeps the Plotline neutrals (cream/brown surfaces, Fraunces/DM Sans); only the accent and the status tints change, so every venue still looks like Plotline.
- **Recommendation:**
  - A preset is a `[data-theme='<key>']` block that redefines only `--accent`, `--accent-hover`, `--btn`, `--btn-text` (and `--accent-soft`), light and dark. `plotline` is `:root` itself, so no attribute means the default.
  - **No flash:** a small inline script in `index.html` reads `localStorage['plotline-theme']` (the last venue preset seen) and sets `document.documentElement.dataset.theme` before first paint, wrapped in try/catch. After `venue_settings` loads, the app sets the attribute and refreshes the cache. First-ever visit: the default shows until settings load (a one-time flash at worst). The inline script needs no CSP change (the app sets none; if one is added later, hash it).
  - **Admin area:** follows the venue's preset (the owner sees what players see), and the settings picker previews the choice live without saving. Plotline's own logo colors never change.
- **Sources:** computed table; plotline-site role-token pattern.

### Google Maps links
- **Status:** Decided (SPEC §10, 2026-10-27)
- **Findings:**
  - Link shapes in use: `https://www.google.com/maps/...` (including `/maps/place/<name>/@lat,lng`, `/maps?q=`, `/maps/search/?api=1&query=`), `https://maps.google.com/...`, `https://maps.app.goo.gl/<id>` (the app's Share link) and the legacy `https://goo.gl/maps/<id>`. Short links redirect server-side to a long URL; `fetch` from the browser is blocked by CORS, so the app cannot expand them.
  - The player-side link is always opened with `target="_blank" rel="noopener noreferrer"`. A `javascript:` or `http:` URL must never be stored.
- **Recommendation:**
  - Column `venue_settings.maps_url text not null default ''`, with a check: empty, or `^https://(www\.google\.com/maps|maps\.google\.com|maps\.app\.goo\.gl|goo\.gl/maps)([/?#].*)?$`, no whitespace, at most 500 characters. The client runs the same pattern and shows the same message.
  - The admin types the address (it is what players read). From a long `/maps/place/<name>/` link the client can pre-fill an empty address (URL-decode, `+` to space); short links cannot be expanded, so the field stays editable.
  - **Backfill:** `maps_url = 'https://www.google.com/maps/search/?api=1&query=' || private.url_encode(coalesce(nullif(maps_query, ''), address))` (Postgres has no built-in `urlencode`, so T11.8 adds a small `private.url_encode` helper that percent-encodes every byte outside `A-Za-z0-9-_.~`). The encoded address can triple a 300-character address, so T11.8 raises the `maps_url` cap to 1000 characters and tests the backfill against a 300-character address` for rows that have an address, so existing venues keep a working pin. `maps_query` stays until the contract migration (T11.15, after the frontend that doesn't read it is deployed).
  - The embedded map, `mapEmbedUrl`, `MAPS_EMBED_KEY` and the `.env.example` entry are removed in T11.9.
- **Sources:** Google Maps URLs documentation (developers.google.com/maps/documentation/urls); the existing `venue_info` migration for the old column.

### Payment accounts and QR codes
- **Status:** Decided (SPEC §10, 2026-10-27)
- **Recommendation:**
  - Table `venue_payment_accounts (id uuid pk, label text 1–40, account_name text 0–80, account_number text 0–60, qr_path text null, position int, created_at)`. RLS: anyone selects, admins write (`private.is_admin()`); a unique `(position)` is not enforced (reordering uses the same swap approach as info sections). At most 10 rows (checked by a trigger or by the RPC the sections already use). `payment_instructions` stays as extra notes.
  - QR images go in the `venue-media` bucket under `payment-qr/<uuid>.<ext>` (T11.10 must replace the `venue-media` insert and update policies, which only allow the first folder `courts` or `banner` (`20261018102500_venue_media.sql:60,70`), to also allow `payment-qr`; the path CHECK keeps `qr_path` under that prefix). Public read is fine: a QR code is the same information as the account number shown next to it.
  - **Scannable:** QR codes are re-encoded as **PNG** (lossless), never WEBP-lossy or JPEG, with no resize unless the long side exceeds 1200px (then a canvas resize to 1200px, still PNG). Size cap 1 MB. A rendered QR keeps its quiet zone because the whole image is displayed `object-fit: contain` on a white tile.
  - **Player card:** label, account name, number with a copy button, the QR (tap to open full size in a dialog), and "Save QR" (the Storage URL is on another origin, where browsers ignore `<a download>`, so use `getPublicUrl(path, { download: 'plotline-qr.png' })`, which serves it as an attachment; on phones the user long-presses or saves to Photos and scans from the gallery in GCash/bank apps). An account with no QR shows no image.
- **Sources:** existing `venue-media` storage policies (RESEARCH M6); QR error-correction behaves badly under lossy compression, so lossless output is the safe choice.

### Booking fee: where the amount due is read
- **Status:** Decided (SPEC §10, 2026-10-27)
- **Findings (every place that treats `bookings.total_amount` as the amount due; from `grep -rn total_amount supabase/migrations supabase/functions src`, latest definition of each function):**
  - **Database, reads as the amount the player owes:**
    - `public.proof_target` (`20261017034632_expire_holds_job.sql:31-63`) returns `total_amount` to both Edge Functions. This is the one `create-paymongo-checkout` turns into centavos (`index.ts:59-68`), and `submit-payment-proof` uses it too.
    - `public.record_paymongo_payment`: the live body is in `20261022140512_open_play_sessions.sql` (about :398; the amount check at :450 compares `p_amount_centavos` with `total_amount * 100`). The late-payment/mismatch refund path hangs off that check. T11.12 must start from this body, not the older one in `20261018123355_paymongo_payments.sql`.
    - `get_guest_booking` (`20261026131753_guest_booking_changes_chain.sql`) and the email payload builder (`20261019143330_email_outbox.sql:89`, key `total_amount`).
    - `create_booking` / `create_walk_in` / `reschedule_booking` write the price snapshot.
  - **Database, not the amount due:** `review_payment` never reads `total_amount` or `payments.amount` (the mismatch warning is client-side). `private.expire_holds()` only changes status. `record_payment_proof` takes `p_amount` from the player. `get_earnings` sums `payments.amount` for collected money (`20261025155529_earnings_summary.sql:43-127`); only `coming_up.value` (:154) sums `total_amount`.
  - **Edge Functions:** `create-paymongo-checkout` (single line item from `proof_target`), `_shared/emailTemplates.ts:102` ("Total").
  - **Client:** `BookingSummary.tsx:56,67` and `BookingPage.tsx:113` (passes `total` to `ProofForm`, which pre-fills the amount and warns on a mismatch, `ProofForm.tsx:26,67`), `ReviewPanel.tsx:56,114` (`amountMismatch`), `AdminBookingsPage.tsx:102`, the day-view query (`admin/api.ts:237`), `account/MyBookingsPage.tsx:91` (read through RLS), `admin/csv.ts:45`. `reschedule.ts`, `WalkInForm.tsx` and the dashboard don't read it as an amount due.
- **Recommendation:**
  - **Keep `total_amount` as the court price** (it already means that in earnings, rescheduling and the CSV, and renaming would touch every migration for no gain). Add `bookings.booking_fee numeric(10,2) not null default 0 check (>= 0)`. The amount due is a generated column `amount_due = total_amount + booking_fee`, so no function can forget the sum. Every place above that means "what the player pays" reads `amount_due`: `proof_target` (so checkout and proof forms), the `record_paymongo_payment` check, emails, guest and admin views, `ProofForm` and `ReviewPanel` mismatch warnings, My bookings and the CSV (which also gets a `booking_fee_php` column). Rescheduling keeps `total_amount` (court price only).
  - **Source of the fee:** `platform_pricing (id boolean pk default true check (id), booking_fee numeric(10,2) not null)`, one row, selectable by anyone (the checkout shows it), no insert/update/delete grant to `anon`/`authenticated`, changed only by migration or the service role. `create_booking` copies it into `bookings.booking_fee` (a snapshot, so changing the price later never touches existing bookings).
  - **Which bookings carry it:** online bookings only. `create_walk_in` and the `moved` continuations created by rescheduling write `booking_fee = 0`; existing rows are 0 (the default).
  - **Rollout (production is live):** (1) migration adds the column, generated `amount_due` and `platform_pricing` with the fee at **0**; the old frontend keeps working because `total_amount` is unchanged and the fee is 0. (2) Deploy the frontend (T11.13) that displays court price, fee and total from the server, **and redeploy both Edge Functions** (`create-paymongo-checkout`, `send-emails`) with `npx supabase functions deploy`, since Vercel doesn't deploy them; run `smoke:paymongo` against the linked project's functions. If the fee became 10 before the checkout function was redeployed, PayMongo would charge only the court price and `record_paymongo_payment` would send every online payment down the mismatch/refund path. (3) Only then a data-only change sets `platform_pricing.booking_fee = 10`. `smoke:prod -- --links-only` runs after.
  - **Refund path:** a late payment is refunded in full at the venue's discretion (SPEC non-goal: no in-app refunds), so the fee is part of the refund note; the fee is collected only when a booking is confirmed (see below).
- **Sources:** `supabase/migrations/20261018123355_paymongo_payments.sql` (line 187), `20261017033337_proof_rpcs.sql`, `20261025155529_earnings_summary.sql`, `supabase/functions/create-paymongo-checkout/index.ts`, `docs/SAAS-PLAN.md` §5.

### Earnings split
- **Status:** Decided (SPEC §10, 2026-10-27)
- **Recommendation:**
  - Collected money today is `payments.amount` of approved payments by `reviewed_at` (T10.1's rule), which can differ from `total_amount` (walk-in discounts, proofs approved at another amount). So the three totals are defined to add up: **Plotline fees** = the sum of `booking_fee` of bookings with an approved payment in the range, minus bookings cancelled by the venue (`cancelled_by_venue`, SAAS-PLAN §5); **Total revenue** = the existing collected total (`payments.amount`); **Your earnings** = total revenue minus Plotline fees. For online bookings paid in full this equals court price + fee, and a mismatched payment never makes the parts disagree with the whole. Player cancellations keep their fee (no refunds).
  - `get_earnings` gains the three values plus the previous period's, expand-only (new JSON keys; existing keys stay until the UI moves). UI note: "₱10 per confirmed online booking, paid by the player."
- **Sources:** `docs/SAAS-PLAN.md` §5; `20261025155529_earnings_summary.sql`.

### Walk-in feature flag
- **Status:** Decided (SPEC §10, 2026-10-27)
- **Recommendation:**
  - The flag is read inline as `import.meta.env.VITE_FEATURE_WALK_INS === 'true'` where the `WalkInSection` is lazy-imported (T11.2 measured: a constant exported from a `features.ts` module was not folded by Rolldown and left the chunk in `dist/`; the inline check removes it). Off unless the build sets it. `.env.example` lists it as `VITE_FEATURE_WALK_INS=false`; Vercel leaves it unset.
  - The `create_walk_in` RPC stays in the database (a per-venue server-side ban comes with SaaS Phase 1). Existing walk-in bookings, labels, filters and earnings are untouched.
  - **e2e:** the Playwright `webServer.env` sets `VITE_FEATURE_WALK_INS=true`, so the existing walk-in specs run. The "hidden when off" check is a component test with the flag mocked (the e2e server runs a single mode).
- **Sources:** Vite env docs (`import.meta.env` values are replaced statically at build time).

### Phone numbers (T11.16)
- **Status:** Decided (SPEC §10, 2026-10-29, T11.16)
- **Findings:**
  - **Where phones are written today** (latest definitions): `create_booking` (`20261022140512_open_play_sessions.sql`; the same checks as `20261021001821_overnight_hours.sql:401-424`) and `create_walk_in` (`20261017034910_create_walk_in.sql:122-145`) trim the value, **require** it for guests and accept anything with at least 7 digits and up to 30 characters. `reschedule_booking` copies `guest_phone` onto a moved part (`20261026130654_rescheduling.sql:345-349`). `profiles.phone` is written only through the column grant `grant update (full_name, phone) on public.profiles to authenticated` (`20261016154902_profiles_and_roles.sql:84`). `private.handle_new_user` copies only the name, and no app screen edits the profile phone today. Client: `src/features/booking/contact.ts:24-25` (the same 7-digit rule, required for guests), `CheckoutForm.tsx`, `WalkInForm.tsx`.
  - **Linked project, read-only count** (2026-10-29, a `select … group by` over `bookings.guest_phone` and `profiles.phone`, counts only):

    | Table | Already `09` + 9 digits | Normalizable (`+63`/`63` + 10 digits, or `9` + 9 digits) | Blank | Invalid |
    |---|---|---|---|---|
    | bookings | 6 | 6 | 30 | 0 |
    | profiles | 0 | 0 | 2 | 0 |

- **Recommendation:**
  - **One SQL helper, the same rule in TypeScript.** `private.normalize_ph_mobile(p text) returns text`, `immutable`, `set search_path = ''`. Blank or null returns null. Otherwise it drops spaces, dots, dashes and brackets (`regexp_replace(p, '[\s.()-]', '', 'g')`), then maps `^\+?63(9\d{9})$` and `^(9\d{9})$` to `0` + the 10 digits, keeps `^09\d{9}$` as is, and raises `P0001` with hint `invalid_phone` ("Please enter a PH mobile number, like 0917 123 4567.") for anything else. `src/lib/phone.ts` holds `normalizePhMobile(input): string | null | 'invalid'` with a shared table of test cases. Vitest and pgTAP both run that table, so the two can't drift.
  - **Enforce it on the table, not in each RPC.** Add `BEFORE INSERT OR UPDATE OF guest_phone` on `bookings` and `BEFORE INSERT OR UPDATE OF phone` on `profiles` triggers that call the helper. That covers `create_booking`, `create_walk_in`, the reschedule copy and the direct profile update with no change to their bodies (the same pattern as `private.set_booking_fee`). Add a `check (guest_phone ~ '^09[0-9]{9}$')` constraint (and one for `profiles.phone`) `NOT VALID`, as SPEC says.
  - **Backfill in the same migration:** update the rows the helper can normalize. With today's data that leaves no invalid row (0 on the linked project), so the migration can `validate constraint` straight after. Local or test data can differ, so validate only when nothing invalid is left, and leave the constraint `NOT VALID` otherwise.
  - **Make the phone optional:** remove the "required for guests" branch from `create_booking` and `create_walk_in` (a new definition of each in the migration), and from `contact.ts`. The old deployed checkout still sends a phone, which the trigger then normalizes. An old client sending an invalid phone gets the new error, which it already shows as text.
- **Sources:** the migrations above; the query recorded here; Postgres docs on `ALTER TABLE … ADD CONSTRAINT … NOT VALID` and `VALIDATE CONSTRAINT` (https://www.postgresql.org/docs/current/sql-altertable.html).

### Venue waiver (T11.16)
- **Status:** Decided (SPEC §10, 2026-10-29, T11.16)
- **Findings:**
  - The live `create_booking(p_court_id uuid, p_start timestamptz, p_slots integer, p_guest_name text default null, p_guest_email text default null, p_guest_phone text default null)` is in `20261022140512_open_play_sessions.sql`. The client calls it with named arguments (`src/features/booking/api.ts:136-143`).
  - **PostgREST picks a function by the named arguments it receives.** Two overloads that both match one call fail with `PGRST203` ("Could not choose the best candidate function"). So `create or replace` with an extra argument would add a second function, and every old call would become ambiguous (https://docs.postgrest.org/en/v12/references/api/functions.html, "Overloaded functions").
  - Text caps already used for venue text: `address` 300, `info_sections.body` 5000 (`20261022151141_venue_info.sql`).
- **Recommendation:**
  - **Replace the signature, don't overload it.** In one migration, `drop function public.create_booking(uuid, timestamptz, integer, text, text, text)`, then `create function public.create_booking(…, p_waiver_accepted boolean default false)`, re-grant `execute` to `anon, authenticated` and comment it. Calls without the new argument still resolve (it has a default), so the deployed checkout keeps working while the waiver is blank.
  - **Storage:** `venue_settings.waiver_text text not null default '' check (char_length(waiver_text) <= 2000)`, plus `bookings.waiver_accepted_at timestamptz` and `bookings.waiver_text text` (the copy accepted). When `btrim(waiver_text) <> ''` and `p_waiver_accepted` isn't true, `create_booking` raises `P0001` with hint `waiver_required`. Walk-ins and moved parts get nulls.
  - **Reads:** `get_guest_booking` gains `waiver_text, waiver_accepted_at`; its return type changes, so drop and recreate it with the same grants, as T11.12 did. `fetchOwnBooking` selects the two columns. `private.booking_email_data` adds them, and only the `booking_created` email prints the text, under "You accepted".
  - **Rollout:** same as the fee. The migration leaves the live venue's `waiver_text` blank, so the old checkout, which sends no acceptance, still books. After the T11.20 frontend is deployed (merge to `master`), a data change sets the default text, and from then on the server enforces it. If the default text were set in the migration, every online booking on production would be refused until the merge.
- **Sources:** PostgREST functions reference (above); `20261029132323_booking_fee.sql` (drop and recreate of `get_guest_booking` and `proof_target`).

### Admin alerts with Realtime (T11.16)
- **Status:** Decided (SPEC §10, 2026-10-29, T11.16)
- **Findings:**
  - **Broadcast from the database:** `realtime.send(payload jsonb, event text, topic text, private boolean default true)` inserts into `realtime.messages`, and Realtime fans it out to the topic's subscribers. `realtime.broadcast_changes(topic, event, operation, table, schema, new, old)` sends the whole `NEW` and `OLD` records (https://supabase.com/docs/guides/realtime/broadcast). Private messages reach only private channels.
  - **Read from the local stack** (`pg_get_functiondef('realtime.send(jsonb,text,text,boolean)')`):
    - The insert is wrapped in `EXCEPTION WHEN OTHERS THEN RAISE WARNING 'WarnSendingBroadcastMessage: %'`, so a failed send can never roll back the booking change.
    - If the payload has an `id` key, that value becomes the message's primary key. Two events for the same booking would then collide, and the second would be dropped with only a warning. **The payload must not use `id`.**
  - **Authorization:** RLS on `realtime.messages`. `select` lets a client receive and `insert` lets it send. `realtime.topic()` is the topic being joined, and `extension` is `'broadcast'` or `'presence'`. "The validation is done when the user connects", policies "are cached for the duration of the connection", and they are re-checked when a new JWT is sent. The client is disconnected when its JWT expires unless a new one is sent (https://supabase.com/docs/guides/realtime/authorization).
  - **Client:** `supabase.channel(topic, { config: { private: true } })`, after `await supabase.realtime.setAuth()` (present in the installed `@supabase/realtime-js`, `RealtimeClient.d.ts:265-278`). supabase-js passes refreshed sessions on to Realtime, and the channel rejoins by itself after a drop (`rejoinTimer`).
  - **Postgres Changes:**
    - It "authorizes every event against each subscriber", runs on a single thread, and needs the table added to the `supabase_realtime` publication (https://supabase.com/docs/guides/realtime/postgres-changes).
    - It sends the whole row, with names, emails and phones.
    - It gives no old status without `replica identity full`, so "became `payment_submitted`" can't be told apart from other updates.
- **Recommendation:**
  - **Broadcast from a trigger, not Postgres Changes.** Add `private.broadcast_booking_change()`, `security definer`, `set search_path = ''`, as `AFTER INSERT OR UPDATE OF status ON bookings FOR EACH ROW`.
  - It calls `realtime.send(jsonb_build_object('booking_id', new.id, 'status', new.status, 'old_status', old.status, 'alert', <rule>), 'booking_changed', 'admin:bookings', true)`.
  - `alert` is true only when the status becomes `payment_submitted`, or goes from `pending_payment` to `confirmed` (SPEC §10). Inserts send `alert = false`, so lists still refresh for new holds and walk-ins.
  - The payload holds ids and statuses only, no contact details. Messages sit in `realtime.messages` for about 3 days, readable only under the policy below.
  - **RLS:** `create policy "Admins receive booking changes" on realtime.messages for select to authenticated using (private.is_admin() and realtime.topic() = 'admin:bookings' and realtime.messages.extension = 'broadcast')`. Add no `insert` policy, so no client can send on the topic. pgTAP covers the trigger payload for each transition, a player and anon getting no rows under the policy, and a booking change still succeeding when the send fails.
  - **Client** (`src/features/admin/useBookingAlerts.ts`, mounted once in the admin layout):
    - Subscribe on mount. On `SUBSCRIBED` after an earlier `CHANNEL_ERROR` or `TIMED_OUT` (a reconnect), invalidate the admin queries.
    - On each `booking_changed` event, invalidate them too.
    - When `alert` is true, increase the count. Clear it when the admin opens Bookings, and for the title when `document.visibilityState` returns to `visible` (the `visibilitychange` event, https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilitychange_event).
    - The title is `(n) ` plus the base title while hidden.
  - **Nav badge a11y:** the count is in the link text with an accessible phrase (`Bookings <span aria-hidden="true">2</span><span class="sr-only">, 2 new</span>`). Use no `aria-live` region, so a busy venue doesn't flood screen readers. The badge must still meet the T9.2 contrast checks.
  - **M12 (per-venue):** the topic becomes `venue:<venue_id>:bookings`, and the policy checks membership with `split_part(realtime.topic(), ':', 2)::uuid` against the admin's venues. Only the topic string and the policy change, not the client.
- **Sources:** the Supabase docs linked above (fetched 2026-10-29); `realtime.send` from the local Supabase stack (CLI 2.121.0).

### Open questions for the user (T11.16)
Answered by the user on 2026-10-29: all three as recommended (blank waiver, then the text after the T11.20 merge; turn "Allow public access" off; 2000 characters).

1. **Waiver rollout:** leave the venue's waiver blank in the migration and set the default text as a data change after the T11.20 merge, as with the fee (recommended)? Or set it in the migration, which would refuse every online booking on production until the merge?
2. **Realtime "Allow public access":** the private channel works either way. Turning that setting off in the Supabase dashboard (Realtime settings) also blocks any public channel on the project. Nothing uses public channels, so turning it off is recommended. It's a dashboard step for the user.
3. **Waiver cap:** 2000 characters (recommended; the default text is about 230).

## Milestone 12: Multi-venue database

### Inventory (T12.1, 2026-10-30)
- **Sources:** catalog queries on the local database (`pg_class`, `pg_policy`, `pg_proc`, `storage.buckets`, `cron.job`) and a grep of `src/`, `supabase/functions` and the tests, run on 2026-10-30.
- **Tables (20, all RLS on):** `blackouts`, `booking_changes`, `bookings`, `court_photos`, `court_rates`, `courts`, `email_outbox`, `guest_link_tokens`, `open_play_courts`, `open_play_sessions`, `operating_hours`, `payments`, `paymongo_checkouts`, `platform_pricing`, `profiles`, `venue_amenities`, `venue_info_sections`, `venue_payment_accounts`, `venue_settings`, `venue_social_links`.
  - `platform_pricing` and `profiles` stay global. `booking_changes` and `guest_link_tokens` hang off `bookings`; they get `venue_id` too, so their policies don't need a join.
  - `venue_settings` is a singleton by `id boolean` with `CHECK (id)`. T12.3 replaces it with `venue_id` as the primary key; the `banner_path` check (`^banner/…`) changes with the new `{venue_id}/banner/…` paths (T12.7).
- **Functions that read `venue_settings`:** `private.booking_email_data`, `in_booking_window`, `validate_booking_slot`, `venue_tz`; `public.cancel_booking`, `create_booking`, `get_availability`, `get_earnings`, `get_guest_booking`, `review_payment`. The timezone helpers (`venue_tz`, `local_today`, `local_day_bounds`, `local_dow_hour`, `operating_day_of`, `operating_day_range`, `operating_today`) and `private.save_open_play` reach it through `venue_tz`, so they all need a venue argument.
- **`is_admin()`** is used by 15 functions and 31 policies. Every one becomes `is_venue_admin(venue_id)`, except the platform-only ones (`platform_pricing`, `online_payments_enabled`).
- **Storage:** buckets `venue-media` (public), `payment-qr` (public), `payment-proofs` (private). 8 policies on `storage.objects`, all `is_admin()` based, except proofs, which also let the booking owner read.
- **Cron:** `expire-holds`, `send-emails`, `purge-email-outbox`. They work across venues; `expire-holds` reads `payment_hold_minutes` per booking, so it must read it per venue.
- **Edge Functions:** `create-paymongo-checkout` reads `venue_settings`; `paymongo-webhook`, `send-emails`, `submit-payment-proof` and `email-guest-link` get the venue through the booking.
- **Frontend readers:** `features/catalog` (`api.ts`, `hooks.ts`, `sportOrder.ts`, `sports.ts`), `features/admin/api.ts`, `SportOrderSection.tsx`, `features/venue` (`map.ts`, `waiver.ts`) and `lib/themes.ts`.
- **Tests:** 43 pgTAP files; 45 files across `supabase/tests`, `e2e`, `src` and `scripts` mention `venue_settings`.

### Findings that change the plan
- **`public.public_venues` doesn't exist yet.** PLATFORM.md §3 marks it *target, Phase 3*, and nothing in `supabase/` or `src/` uses it. So M12 has **no marketing-site contract to keep**, and T12.10 does not touch it. It is built in Phase 3.
- **Phase 1's `venues` table is also the base for `public_venues`** later, so `venues` gets no `city` or `logo_url` now (YAGNI; Phase 3 adds them).

### Proposed design (for the plan gates)
- **Helper performance:** `private.is_venue_admin(venue_id)` as `security definer stable`, called in policies as `(select private.is_venue_admin(venue_id))` so Postgres caches it per statement (Supabase RLS performance guidance). Index `venue_members (user_id, venue_id)`.
- **Composite foreign keys:** each parent gets `unique (venue_id, id)`; children reference `(venue_id, court_id)`. Cost: one extra unique index per parent.
- **Venue derivation in RPCs:** from the court or booking row being touched. The timezone helpers take `venue_id` as an argument.
- **`platform_pricing`:** stays global (one fee). No per-venue override until a venue negotiates a different rate; the snapshot on `bookings.booking_fee` already makes a later override safe. Recommended: no override in M12.
- **`create_walk_in`:** refuse in the database unless the venue opts in? Recommended: leave the RPC as it is (the code flag hides it) and revisit when a venue asks, because a free blackout holds a court anyway (SAAS-PLAN §4 Q4).
- **Storage migration:** copy each object to `{venue_id}/…`, update the stored paths, then delete the old objects after the new frontend is live (expand → contract).
- **Expand/contract order:** T12.2–T12.3 add columns with defaults to Claudex Courts, so the deployed frontend and RPCs keep working. T12.5–T12.6 change RPC signatures only by adding an optional venue argument where the client has to name a venue; today there is one venue, so the frontend passes none until Phase 2.

### Decisions (the user, 2026-10-30)
1. **Venue pick until Phase 2: option A.** Public RPCs take an optional `p_venue_slug text default 'claudex-courts'`; the frontend is unchanged. Guard: the default raises a clear error once a second venue is `active`. Phase 2 passes the subdomain slug and removes the default.
2. **`platform_pricing` stays global** in M12.
3. **`create_walk_in` is left as it is** (made venue-aware only; the code flag keeps hiding it). A per-venue `walk_ins_enabled` can come later.

## Milestone 13: Subdomains and Cloudflare hosting

### Venue pick: what M12 left (T13.1, 2026-10-31)
- **Status:** Decided (SPEC §10, 2026-10-31)
- **Question:** which database paths still pick Claudex Courts by default, and which frontend reads break once a second venue is `active`?
- **Findings:** (local database catalog queries on `pg_proc`, `pg_policy` and `information_schema.columns`, and a grep of `src/`, run on 2026-10-31)
  - Only one public RPC takes a slug: `get_availability(p_date, p_court_id, p_venue_slug)`. Its two-argument form passes `null`, and `private.resolve_public_venue(null)` falls back to `private.default_venue_id()` (`slug = 'claudex-courts'`) unless more than one venue is `active` (`venue_required`). No other function calls `resolve_public_venue` or `default_venue_id`, and no column default uses them. The other booking RPCs take the venue from the court or booking row (T12.5).
  - `venues` RLS: anon reads `status = 'active'`; members and platform admins also read their own draft venues. A slug lookup from the browser needs no new RPC.
  - The frontend sends no venue at all: `booking/api.ts` calls the two-argument `get_availability`; `catalog/api.ts` reads `venue_settings` with `.single()` and reads `courts`, `operating_hours` and `blackouts` without a venue filter; `venue/api.ts` reads the socials, sections, amenities and payment accounts the same way. With two active venues, `.single()` errors and every list mixes both venues. Admin writes already name `venue_id` through `currentAdminVenueId()` (the first membership, T12.10).
- **Gotchas:** RLS alone can't scope the public reads, because anon may read every active venue. Each read has to filter `venue_id = <current venue>` itself. Dropping the two-argument `get_availability` breaks the deployed frontend, so it waits until the T13.3 frontend is in production (expand → deploy → contract).
- **Recommendation:** T13.3 resolves the venue once by slug (`venues` select) and passes `venue_id` to every public read and `p_venue_slug` to `get_availability`. T13.5 drops the two-argument `get_availability`, the `null` branch of `resolve_public_venue` and `default_venue_id()`, after T13.3 is deployed.

### Hostnames and local subdomains (T13.1, 2026-10-31)
- **Status:** Decided (SPEC §10, 2026-10-31)
- **Question:** can dev, preview and e2e run under `<slug>.localhost`, and which hosts map to which mode?
- **Findings:**
  - Vite allows `.localhost` subdomains by default: "`localhost` and domains under `.localhost` and all IP addresses are allowed by default" for `server.allowedHosts` (https://vite.dev/config/server-options). No config change is needed for `npm run dev`.
  - Chromium under Playwright resolves `*.localhost` to loopback on its own. Experiment (2026-10-31): a Node HTTP server on port 5199 and Playwright's Chromium opening `http://smash-arena.localhost:5199/x` returned `host=smash-arena.localhost:5199`, with no `/etc/hosts` entry.
  - Reserved names (SAAS-PLAN §2, PLATFORM.md): `www`, `app`, `api`, `admin`, `demo`, `staging`, `mail`, `help`, `blog`, `status`, `support`. The `venues.slug` check already refuses them (T12.2).
- **Gotchas:** localStorage, and so the Supabase session, is per origin. `claudex-courts.localhost` and `localhost` are different origins, so a login doesn't carry over. That's the intended per-venue login (SAAS-PLAN Phase 2). Bare `localhost` and Vercel/Cloudflare preview hosts have no slug, so they need the `?venue=` override.
- **Recommendation:** `getVenueSlug()` maps `<slug>.plotline.fit` and `<slug>.localhost` to a slug, `app.` to the console, other reserved names to none, and anything else (bare `localhost`, previews) to a `?venue=` value saved in `sessionStorage`. e2e uses `http://claudex-courts.localhost:5179`.

### Cloudflare Workers hosting (T13.1, 2026-10-31)
- **Status:** Decided (SPEC §10, 2026-10-31)
- **Question:** how does a static SPA build get served on `*.plotline.fit` for free?
- **Findings:**
  - Static assets with `assets.directory = "./dist/"` and `assets.not_found_handling = "single-page-application"` serve `/index.html` with 200 for any path that isn't a file (https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/). With no `main` script, no Worker code runs, and "Requests to static assets are free and unlimited" (https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/).
  - A route pattern starting with `*.` "only matches all subhosts": `*.example.com/*` matches `www.example.com` but not the apex. Every hostname needs a DNS record proxied by Cloudflare (https://developers.cloudflare.com/workers/configuration/routing/routes/). A proxied wildcard record `*` covers the subdomains; the apex stays on the marketing site.
- **Gotchas:** the route needs the zone on Cloudflare (Phase 0, the user's). Custom Domains are per hostname, so the wildcard has to be a route. `vercel.json`'s rewrite excludes `assets/`; the Workers SPA mode does the same on its own, because real files match first.
- **Recommendation:** `wrangler.jsonc` with `assets` only (no `main`), route `*.plotline.fit/*` on the `plotline.fit` zone. Previews use `wrangler versions upload` preview URLs against staging, with `?venue=`.

### Auth redirects and Edge Function origins (T13.1, 2026-10-31)
- **Status:** Decided (SPEC §10, 2026-10-31)
- **Question:** what changes for Supabase Auth redirects and the Edge Functions' origin checks?
- **Findings:**
  - Supabase redirect URLs are globs. `*` "matches any sequence of non-separator characters", `**` "any sequence of characters", and `.` and `/` are separators (https://supabase.com/docs/guides/auth/redirect-urls). So `https://*.plotline.fit/**` matches exactly one subdomain label with any path, which is what venues need. The docs advise exact URLs for production; a wildcard is the only way with one site per venue.
  - The only origin check in our functions is `returnBase()` (`_shared/paymongo.ts`): an exact allow-list from `PUBLIC_SITE_URL`, else its first entry. `create-paymongo-checkout` and `email-guest-link` pass the request `Origin`; `send-emails` passes `null`, so every queued email links to the first site. None of the functions sets CORS headers of its own (grep for `Allow-Origin` and `OPTIONS` under `supabase/functions` returned nothing on 2026-10-31).
- **Gotchas:** taking the subdomain from the `Origin` header without checking it would be an open redirect into PayMongo's success URL. The slug has to be a real venue, and it should be the booking's own venue, so a link from venue A's site can't produce venue B's page. Queued emails have no request, so their link has to come from the booking's venue slug.
- **Recommendation:** replace the exact list with "the booking's venue slug under the configured base domain" (`PUBLIC_SITE_URL` keeps the exact local and staging origins as a fallback). `send-emails` builds links from `venues.slug` of the email's booking. The user adds `https://*.plotline.fit/**` to the Supabase redirect URLs in T13.6.

## Milestone 14: Platform console

### Owner invite (T14.1, 2026-11-01)
- **Status:** Researched
- **Question:** how does a service-role function invite a venue owner so the invite lands on `<slug>.plotline.fit/admin`?
- **Findings:**
  - `auth.admin.inviteUserByEmail(email, { data?, redirectTo? })` sends the invite; `redirectTo` is where the link ends up; "PKCE is not supported" for it (`node_modules/@supabase/auth-js/dist/main/GoTrueAdminApi.d.ts:65-134`). The redirect must match the Auth allow-list; `https://*.plotline.fit/**` is already allowed (T13.6) and `config.toml` allows `http://*.localhost:5179/**`.
  - The invite template is the default (`config.toml:251` is commented out), and the local stack sends it to Mailpit.
  - `venue_members(venue_id, user_id, role in ('owner','staff'))` and `platform_admins(user_id)` exist; `private.is_platform_admin()` exists (T12.2). Writes to both are revoked from clients, so only a service-role function or a platform-admin RPC can add a member.
- **Gotchas:** inviting an email that already has an account fails (GoTrue refuses an existing user), and an owner may already run another venue. The function must look the user up first (service-role RPC on `auth.users` by email), skip the invite and only add the `venue_members` row for an existing account. A pending, never-accepted invite should be re-sent, not duplicated. The caller check must read the JWT and `platform_admins`, not trust the request body.
- **Recommendation:** `invite-venue-owner` takes `{ venue_id, email }`; verifies the caller is a platform admin; builds `redirectTo` from `venueSiteBase` (`_shared/venueSite.ts`) plus `/admin`; invites or finds the user; upserts the `owner` row. Invited users set their password on the landing page, so `/admin/login` (email + password) needs a "set password" path for invited users (checked in T14.5's plan).

### pg_cron: monthly invoices and the demo reset (T14.1, 2026-11-01)
- **Status:** Researched
- **Question:** how to schedule the monthly drafts and the nightly demo reset?
- **Findings:**
  - pg_cron is installed and used: `expire-holds`, `send-emails`, `purge-email-outbox` (`select jobname, schedule from cron.job`, local, 2026-11-01). `cron.schedule(name, …)` by name is an upsert. `show cron.timezone` returns `GMT`, so schedules run in UTC. Supabase recommends at most 8 concurrent jobs, each under 10 minutes (https://supabase.com/docs/guides/cron).
  - `billing_charges.billing_month` is the month in the **venue's** timezone (`private.billing_month`), and `invoices` is unique on `(venue_id, billing_month)`. A venue's month ends at different UTC instants, so a single run at 00:00 UTC on the 1st could invoice a month that has not ended for a venue west of UTC.
  - `billing_charges` is immutable except `invoice_id` (`guard_billing_charge`); `invoices` has no number, no due date and no total (the total is the sum of its charges). Overdue needs `sent_at + 7 days` (SAAS-PLAN: 7 days' grace).
  - Seed data: `seed.sql` inserts courts, court rates, bookings and payments for `claudex-courts` only. Bookings reference courts, and payments reference bookings.
- **Gotchas:** a reset must delete only rows with `venue_id = claudex-courts` and must never touch `billing_charges` (immutable and `on delete restrict` from bookings, T12.8 `billing_cascade_on_booking_delete`): bookings that have charges can't simply be deleted. The reset also must keep emails off (`app.suppress_booking_emails`, as `seed.sql` does).
- **Recommendation:**
  - Invoices: a **daily** job (UTC 01:00) that, per venue, creates a draft for every venue-local month that has already ended and has no invoice yet, then attaches that month's unattached charges. Idempotent, self-healing after a missed day, correct for every timezone.
  - Demo reset: a private function that restores the demo's *bookings* by deleting and re-inserting only that venue's rows from a fixed set held in SQL (not by running `seed.sql`). Charges for demo bookings are the open point: T14.12's plan decides between not billing the demo (an `is_demo` check in `bill_booking`) or detaching them. Decide at that plan gate, not now.

### Showcase source fields (T14.1, 2026-11-01)
- **Status:** Researched
- **Question:** where do `name`, `city` and `logo_url` for `public_venues` come from?
- **Findings:** `venues` has only `id, slug, status, created_at` (`database.types.ts:1234`). `venue_settings` has `name`, `address` (free text), `theme`, banner fields; there is no `city` and no logo column (grep for `city|logo` in `database.types.ts` found none). The task text also mentions a payment mode for `create_venue`, but no such column exists: the only switch is `venue_settings.online_payments_enabled`, and PayMongo status arrives with Phase 4.
- **Recommendation:** T14.13 adds `venue_settings.city` and `showcase_opt_in` (default false), and uses the venue's first court photo or the banner as `logo_url` unless a logo column is added (decide at the T14.13 plan gate). `create_venue` takes `p_slug, p_name, p_timezone` only; the payment-mode argument is dropped until Phase 4 (adjust T14.4). The view must be `security_invoker = false` with only these columns and a status/opt-in filter.

### Invoice breakdown wording (T14.1, 2026-11-01)
- **Status:** Researched
- **Question:** what does a billing statement show, as documentation of amounts?
- **Findings:** Stripe's invoice docs list the usual parts: numbered invoice with a prefix per customer (`TYPGRA-0001`), a memo/notes block, a footer, line items that can be grouped under a subtotal, payment terms, and the issuer's contact details (https://docs.stripe.com/invoicing/customize). It also warns invoice requirements vary by jurisdiction. Our data already gives the groups: booking fees (`kind = 'booking_fee'`) and venue-cancellation adjustments (negative `kind = 'adjustment'`), each linked to a booking.
- **Recommendation:** page layout: header (Plotline, venue name, month, status), a count and subtotal for fees, one for adjustments, the total, then the line list (date, booking reference, kind, amount, link), payment instructions (GCash or bank, the 7-day grace) and the footer "Statement of amounts; not a tax invoice." The invoice has no number yet: show `<SLUG>-<YYYYMM>` derived from venue and month, so there's no sequence to maintain. No tax fields.

### Phase 5 drafts (T14.1, 2026-11-01)
- **Status:** Researched
- **Findings:** `docs/drafts/phase5-site-backend/` holds the `leads` and `reviews` tables in one migration, pgTAP, `site-contact` and `site-review` functions and `_shared/siteForms.ts`. The draft's policies use `private.is_admin()`, which M12 removed (T12.11) and its own header says to switch to `private.is_platform_admin()`. `leads` grants `update (status, notes)` to `authenticated`. Its README says to move `site-contact` and `_shared/siteForms.ts` into `supabase/` through the normal flow.
- **Gotchas:** `reviews` is Phase 5; T14.2 moves only `leads`. The draft pgTAP file covers both tables, so it must be split. `site-contact` needs the secrets `SITE_ORIGINS` and `TURNSTILE_SECRET_KEY`, which the user sets. `PLATFORM.md` §4-5 is updated first.
- **Recommendation:** T14.2 moves `leads` (with `is_platform_admin()` policies), `site-contact`, `siteForms.ts` and `siteHttp.ts`, and leaves `reviews` and `site-review` in the drafts folder.

## Milestone 15: Go live and collect leads

### Site backend go-live (T15.1, 2026-11-01)
- **Status:** Researched
- **Questions:** (1) Turnstile keys and the unset-secret behavior; (2) how to alert staff about a new lead; (3) what the `reviews` and `site-review` drafts need to fit today's schema; (4) the apex deploy of plotline-site.
- **Findings:**
  - Turnstile: Cloudflare's testing page lists dummy keys. Site keys `1x00000000000000000000AA` (always passes, visible), `1x00000000000000000000BB` (invisible), `2x00000000000000000000AB` (always fails). Secret keys `1x0000000000000000000000000000000AA` (always passes), `2x0000000000000000000000000000000AA` (always fails). Source: https://developers.cloudflare.com/turnstile/troubleshooting/testing/. `verifyTurnstile` (`_shared/siteHttp.ts:61`) returns `true` when the secret is unset on the local stack and `'unconfigured'` on a hosted project, which `site-contact` answers with 503 (`site-contact/index.ts:29`). Real keys come from the user's Cloudflare dashboard (a widget whose hostnames include `plotline.fit` and `www.plotline.fit`).
  - Lead alert: `email_outbox` is booking-shaped (`venue_id`, booking data) and `send-emails` is a worker that drains it, so a lead has no natural row there. `_shared/email.ts` already exports `emailTransport`, `parseFrom` and `sendEmail(fetch, transport, config, email, idempotencyKey)`; Resend is live on the linked project (T11.26: `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_TRANSPORT`) and Mailpit works locally. `site-contact` runs with the service role and already has the inserted row's data. The marketing Privacy page (plotline-site T1.11b) still has to name the sending service: it is Resend.
  - Reviews: the draft migration still uses `private.is_admin()`, `profiles.role` in its pgTAP file, and a `YYYYMMDDHHMMSS` placeholder name. `leads` was moved in T14.2 (`is_platform_admin()`), so the reviews half is the same shape. `[functions.site-review]` needs `verify_jwt = false` in `supabase/config.toml` like `site-contact` (`config.toml:444`). `51_cross_venue_isolation` and the RLS coverage test treat tables without `venue_id` as platform-owned; check the coverage test's allow-list when adding `reviews`. No console control approves reviews, so approving would need SQL.
  - plotline-site has `vercel.json` and no Cloudflare config; the platform repo's Worker setup (`wrangler.jsonc`, `npm run cf:deploy`, T13.8) is the pattern to copy. That deploy is plotline-site's own task.
- **Recommendation:**
  - T15.2: user creates a Turnstile widget (hostnames `plotline.fit`, `www.plotline.fit`), then sets `SITE_ORIGINS=https://plotline.fit,https://www.plotline.fit` and `TURNSTILE_SECRET_KEY`; use the dummy secret first to prove the path, then the real one. Check with a local POST and a hosted POST.
  - T15.3: alert from inside `site-contact` after a successful insert, using `sendEmail` to a new secret `LEAD_ALERT_TO` (default: unset = no alert, logged). It is best-effort: a failed send is logged and never fails the lead. Escape user text in the HTML body. Pure template and the "should alert" decision go in `_shared/leadAlert.ts` so Vitest covers them.
  - T15.4: one migration for `reviews` with `is_platform_admin()` policies (the draft's pgTAP, ported to the current helpers), `site-review` with `verify_jwt = false`, and a small console section to approve or hide reviews (an update of `approved`, already granted in the draft).
  - T15.5/T15.6 unchanged.
- **Gotchas:** secrets are the user's to set (`npx supabase secrets set`); the Edge Function deploy needs their approval; `site-contact` was never run end to end, so T15.2 must POST for real; plotline-site's `siteForms.ts` copy must stay byte-identical.

## Milestone 16: Launch readiness

### Backups, Sentry, uptime (T16.1, 2026-11-02)
- **Status:** Researched (web sources are practitioner posts and vendor docs; limits to be rechecked on signup)
- **Questions:** (1) nightly backups on the Supabase free tier; (2) Sentry for the Vite apps and Deno Edge Functions; (3) uptime checks and alerts.
- **Findings:**
  - Backups: the free tier has no managed backups (community guides: https://hackernoon.com/lang/es/i-didnt-want-to-pay-for-supabase-backups-so-i-built-my-own, https://aiagencyplus.com/how-to-backup-supabase-free-tier-project-automatically/; no official page found). The usual route is `pg_dump` on a scheduled GitHub Actions job. Use the Session pooler: the direct host is IPv6-only and fails on GitHub runners, and the Transaction pooler does not work with `pg_dump`. Install a client matching the server's Postgres major version. A database dump does not include Storage objects (court photos, payment proofs), so those need a separate copy. Dumps hold all data, so store them private, not in a public repo. `npx supabase db dump --help` confirms the CLI wraps `pg_dump` (`--db-url`, `--data-only`, `--use-copy`), but `pg_dump`/`psql` are not installed on this Mac.
  - Sentry: Supabase's official example (https://supabase.com/docs/guides/functions/examples/sentry-monitoring) uses the Sentry Deno SDK, `Sentry.init`, `captureException` in a catch and `Sentry.flush` before returning; it notes the SDK does not instrument `Deno.serve`, so use `withScope` per request. A GitHub issue (https://github.com/getsentry/sentry-javascript/issues/15229) reports the deno.land import is outdated and `npm:@sentry/deno` is needed, and that errors thrown in `setTimeout` may not reach Sentry; not verified as fixed, so T16.3 must prove a test event arrives. Sentry has a supabase-js integration (https://docs.sentry.io/platforms/javascript/guides/deno/configuration/integrations/supabase); it adds breadcrumbs, so check it does not capture row data.
  - Uptime: UptimeRobot's free plan is 50 monitors at 5-minute checks, but is restricted to non-commercial use since October 2024 (https://uptimerobot.com/pricing.md and 2026 guides, which differ slightly). Plotline is commercial, so the free plan is a poor fit; alternatives to compare at T16.4: Better Stack, StatusCake, Cloudflare health checks (not yet researched).
- **Recommendation:**
  - T16.2: a scheduled GitHub Actions workflow (private repo or private storage) running `pg_dump` over the Session pooler, daily, with retention (e.g. 14 days). Also copy Storage objects (a small script using the service role) or accept and document that they are not covered. Restore test: load the latest dump into staging and compare row counts.
  - T16.3: `@sentry/react` for the app and console with the DSN in a `VITE_SENTRY_DSN` var (no DSN = off), `beforeSend` scrubbing emails, phone numbers and tokens in URLs (`#token=`); `npm:@sentry/deno` for Edge Functions behind a small `_shared/sentry.ts`, `flush` before returning.
  - T16.4: pick a service whose free plan allows commercial use; decide with the user.
- **Gotchas:** is the repo private? Check before storing dumps in it. GitHub scheduled workflows can be delayed or paused after 60 days without repo activity. The production database password is a secret for GitHub, never committed. Guest links carry `#token=`; Sentry must not record URL hashes.

## Milestone 17: Admin and scheduling improvements

### Source audit (T17.1, 2026-11-03)
Read-only review of develop at 1934213, generated database types, migrations and both local repositories; no hosted catalog or live browser verification. User approved scope and sequencing on 2026-11-03. The proposed implementation specification remains the detailed UX reference, not evidence of shipped behavior.

- `src/features/admin/AdminLayout.tsx`, `useBookingAlerts.ts`: preserve one authenticated subscription; alerts already own title restoration. `index.html` hardcodes Claudex Courts; PageLoader is neutral. `features/venue/api.ts` resolves only id/slug/status; title name is `venue_settings.name`. Coordinate title ownership and test actual cold loads; a separate visual/cache flash is unproven.
- `SettingsPage.tsx` combines name/rules/instructions but already composes reusable sections. Preserve immediate-save semantics and prevent query refetches/other group saves from discarding dirty form state. `SetupChecklist.tsx` links hours incorrectly to Settings. Catalog settings and payment-account mutations do not invalidate setup.
- `20261101031821_venue_setup_publish.sql`: instructions are NOT currently a requirement. Add a separate trimmed requirement without changing active venues or the existing account-number rule.
- `catalog/api.ts:saveOperatingHours` omits p_venue_id; generated types and `20261030081005_venue_aware_remaining_rpcs.sql:private.admin_venue` show multi-venue callers fail venue_required. New calls explicitly authorize the selected venue. `saveCourtRates` uses separate upsert/delete requests: do not reuse this as an atomic combined save.
- `20261030064018_venue_aware_booking_rpcs.sql`: operating_day_range/of/today, in_booking_window, slot_price/range_price and validate_booking_slot assume one venue range. `20261031055031_drop_single_venue_default.sql` is the latest availability implementation. `20261030081005_venue_aware_remaining_rpcs.sql` adds open-play, rescheduling, walk-ins and earnings consumers. Refactor together behind activation; maintain existing RPC compatibility where possible.
- `20261021124431_hours_24h_midnight_only.sql`: full day is only 00:00–24:00; unequal earlier close means next day. Preserve whole-hour limits, weekday ownership and modulo-24 court_rates keys. Touching intervals are legal but bookings must stay in one period per proposal; UI needs interval-boundary information. Do not accidentally allow repeated independently priced occurrences of one weekday/hour or longer operating days.
- `components/pickerHours.ts:maxDuration` counts remaining options, unsafe for gaps. `catalog/hours.ts`, BookPage, CheckoutPage, HomePage, CourtRatesSection, DashboardPage, OpenPlayForm and RescheduleForm all need effective-period contracts. Date navigation must include custom courts even when defaults are closed; selected-court operating date controls checkout/pricing. Resolve the exact overview date/window contract in T17.10 before tests are briefed.
- `admin/dashboard.ts` filters against current opening ranges; DayView derives its timeline from availability. Preserve visibility of bookings outside revised hours. get_earnings clips sold/open-play hours against current hours: retain/document existing reporting semantics rather than silently introducing historical schedule accounting.
- `20261029132323_booking_fee.sql:record_paymongo_payment`, `20261030031102_paid_with.sql:record_payment_proof`, `20261030091334_history_order_and_hold_cap.sql:review_payment`: valid holds/submitted proofs confirm without opening-hours revalidation. Expired PayMongo revival is separate and does not check opening hours. Approved: preserve existing behavior, not blanket revalidation. Moved continuations are source=moved, status=confirmed; include them in protection. Completed is display-only.
- Existing open play survives hours edits. Approved: keep it and warn; new/time-changed sessions must fit every selected court. No silent deletion or cancellation. Preserve blackouts as subtractive only and walk-ins hidden by default.
- `20261101082858_venue_showcase.sql` and venue-scoped RLS: venue admins can currently edit showcase_opt_in. Proposed dedicated approval table/RPC must also freeze legacy writes; hiding controls is insufficient. Preserve public_venues columns/types/path semantics and existing selections. Ordinary city/settings writes must remain available. PostgreSQL privileges: https://www.postgresql.org/docs/current/ddl-priv.html ; Supabase RLS: https://supabase.com/docs/guides/database/postgres/row-level-security .
- Marketing `src/features/landing/sections.tsx:Venues` uses config/site.ts demo entries; VenueCard/Slider and TanStack Query are reusable. Its TASKS Handoff explicitly chose demo-only. Approved live feed supersedes that choice; no backend work there.

### Technical gates and rollout

T17.9–T17.12 must settle exact schemas/RPC signatures and grants before implementation: composite venue/court ownership, database interval overlap enforcement including Sunday wrap, revision checking, shared lock ordering with lock_court_slots, atomic periods/mode/explicit rate changes, and public/private read boundaries. Use a server-controlled activation state, not only a build flag. Custom mode copies all seven defaults as a validated snapshot; later defaults do not alter it. Preserve rates outside new hours unless explicitly edited/copied.

Impact previews must be authenticated and venue-scoped, paginated with an explicit horizon. Protection covers all qualifying reservations, not merely the displayed horizon; expired holds are excluded. Serialize saves against booking creation so each sees a complete schedule version, and reject stale admin drafts. Genuine multi-connection integration tests supplement transactional pgTAP.

Expand/backfill with legacy authority, introduce inactive replacement engine and new consumers, then activate together after local rehearsal and separate release approval. Synchronize legacy changes during expansion; block stale hours/rate writes after activation. Never represent split periods as their enclosing range. Once split/custom data exists, an old one-range deployment is not a lossless rollback: retain the model and fix forward or disable editing. Contract removal is a later task.

Audit create_venue, seed.sql, reset_demo_venue (20261101082313), court deletion and foreign-key cleanup, setup readiness, cache invalidation and generated types. New tables require RLS coverage/isolation tests; each schema task ships pgTAP. Extend existing booking/payment/overnight/open-play/reschedule/earnings suites, desktop/360px e2e, axe and two-venue fixtures. Existing source behavior is the baseline; production data/backfill counts and deployed versions remain release-preflight checks, not claims of this audit.

### T17.11 booking engine implementation findings (2026-11-05)

- **Choice:** Add `private.effective_open_periods(venue, court, operating_date)` and a court-aware operating-day overload. The server switch is the existing `venue_schedule_state.schedule_v2_active`; false reads retain legacy `operating_hours`. When active, `court_schedule_modes='custom'` uses `court_open_periods`, otherwise the venue periods. Do not merge touching periods: a booking range must be contained by one period.
- **Concurrency:** `public.save_schedule` already takes `private.lock_court_slots` for every affected court in UUID order; create booking and walk-in take the same court lock, and reschedule takes both courts in UUID order. Keep that common lock protocol. `private.validate_booking_slot` must be `VOLATILE`: after a call waits for a transaction advisory lock, its internal queries need a fresh READ COMMITTED snapshot to see the schedule committed by the lock holder. PostgreSQL documents transaction-level advisory locks as automatically released at transaction end and advisory lock use as an application-enforced protocol ([explicit locking](https://www.postgresql.org/docs/17/explicit-locking.html)).
- **Range rules:** Keep intervals as half-open `tstzrange` values and use range containment/overlap operators; the existing booking GiST exclusion constraint remains the final race-safe overlap guard ([PostgreSQL range types](https://www.postgresql.org/docs/15/rangetypes.html)).
- **Security:** The new helper stays in `private`, has a pinned empty search path, and is not granted to client roles; callers are the existing privileged RPCs. This follows Supabase's database-function security guidance ([RLS and security-definer functions](https://supabase.com/docs/guides/database/postgres/row-level-security)). No new public table is introduced. The Supabase breaking-change changelog was checked on 2026-11-05; its 2026 Data API table-exposure change is not applicable here ([changelog](https://supabase.com/changelog?types=breaking-change)). Local CLI observed: `npx supabase --version` → 2.121.0.
- **Test harness:** pgTAP tests run in a rollback transaction, so they cannot expose their uncommitted fixture to another database connection. Keep behavioral coverage in `supabase/tests/database/` and run the lock race in a separate local-only test that creates and removes a committed fixture. Evidence: `npx supabase test db --help` and `supabase/tests/database/68_schedule_rpcs.test.sql` are transaction-scoped; `scripts/test-db.sh` is the local gate entrypoint.

## Milestone 20: Fuller venue themes

### Palettes picked (T20.1, 2026-11-10)
Source: the dev-only preview at `/dev/themes` (removed after the pick) built each candidate from a hue and a variant, ran it through `themeChecks` (45 pairs, WCAG AA) and showed it on the real header, hero, both heading bands, buttons, badges, a field, `SlotGrid` with every status and the footer band. Audit of `src/index.css`: component rules already use role tokens; the fixed brand colors (`--brown`, `--cream`, `--rose`, `--sage`, `--sand`, `--terracotta`, `--warm-white`) are referenced only inside `:root`'s role-token block. Fixed colors left on purpose: the photo viewer and QR backgrounds, and dialog backdrops.

**Tokens a preset owns (light and dark):** `bg, surface, field, text, muted, border, border-strong, accent, accent-soft, btn, btn-hover, btn-text, highlight, pending-bg, tint-sage, tint-rose, band-bg, band-card, band-chip, band-border, band-text, band-muted, band-accent, shape-ring, shape-dot, shape-leaf, open-play, shadow`. Shared by every preset: `danger` (`#a3361f` light, `#f2b4a3` dark), `danger-contrast` (`#ffffff` / `#3b2f2a`) and the layout tokens. `plotline` keeps `:root` unchanged.

**Choices (the user's):** the Soft variant (lightly tinted page, near-white cards) for the four existing presets; two new presets, `slate` (neutral grey, follows light or dark) and `midnight` (dark in both modes: its light block equals its dark block); all other presets follow the visitor's light or dark mode. Slate and Midnight use the Soft recipe too. Final keys: `plotline, court-green, ocean, plum, sunset, slate, midnight`; labels Plotline, Court Green, Ocean, Plum, Sunset, Slate, Midnight. Accents, buttons and hovers are the shipped ones. Lowest pair per mode is in brackets; every one of the 45 pairs passes.

| Preset | Mode | bg | surface | field | text | muted | border | border-strong | tint-sage | tint-rose | pending-bg | highlight / open-play | band-bg | band-card | band-chip | band-border | band-text | band-muted | band-accent | shape-ring / dot / leaf | Lowest pair |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| court-green | light | #eef6f1 | #fbfefc | #ffffff | #14341e | #3c6249 | #cce1d3 | #567661 | #ddeee3 | #f6e7df | #f6e7df | #7a3d1f | #182a1e | #263b2d | #344b3c | #3e5646 | #edf7f1 | #c0d8c8 | #63d2a6 | #cce1d3 / #f6e7df / #ddeee3 | 4.66 Countdown on rose band |
| court-green | dark | #141f18 | #213026 | #0f1a13 | #e8f3eb | #b1c9b9 | #3d5144 | #819c8a | #32483a | #513d34 | rgba(233,188,165,0.2) | #e9bca5 | #213026 | #2d3e33 | #3b4e42 | #435649 | #ebf4ee | #c2d6c9 | #63d2a6 | #35463a / #513d34 / #32483a | 5.25 Danger button hover |
| ocean | light | #eef3f6 | #fbfdfe | #ffffff | #142634 | #3c5262 | #ccd8e1 | #566976 | #dde7ee | #f6ebdf | #f6ebdf | #7a4d1f | #18232a | #26323b | #34424b | #3e4c56 | #edf3f7 | #c0ced8 | #86c5ec | #ccd8e1 / #f6ebdf / #dde7ee | 4.84 Confirmed badge |
| ocean | dark | #141a1f | #212a30 | #0f151a | #e8eef3 | #b1bfc9 | #3d4951 | #81919c | #323f48 | #514234 | rgba(233,199,165,0.2) | #e9c7a5 | #212a30 | #2d373e | #3b464e | #434e56 | #ebf0f4 | #c2ced6 | #86c5ec | #353f46 / #514234 / #323f48 | 5.15 Countdown on rose band |
| plum | light | #f6eef6 | #fdfbfe | #ffffff | #311434 | #5f3c62 | #dfcce1 | #745676 | #edddee | #f6eedf | #f6eedf | #7a5c1f | #29182a | #39263b | #49344b | #543e56 | #f7edf7 | #d6c0d8 | #ddafe0 | #dfcce1 / #f6eedf / #edddee | 5.12 Error alert text |
| plum | dark | #1e141f | #2f2130 | #190f1a | #f2e8f3 | #c7b1c9 | #503d51 | #9a819c | #463248 | #514734 | rgba(233,210,165,0.2) | #e9d2a5 | #2f2130 | #3d2d3e | #4d3b4e | #544356 | #f4ebf4 | #d5c2d6 | #ddafe0 | #443546 / #514734 / #463248 | 4.90 Countdown on rose band |
| sunset | light | #f6f2ee | #fefcfb | #ffffff | #342314 | #624e3c | #e1d5cc | #766556 | #eee5dd | #f6e3df | #f6e3df | #7a2e1f | #2a2118 | #3b3026 | #4b3f34 | #56493e | #f7f2ed | #d8cbc0 | #f2af80 | #e1d5cc / #f6e3df / #eee5dd | 4.65 Countdown on rose band |
| sunset | dark | #1f1914 | #302821 | #1a140f | #f3ede8 | #c9bcb1 | #51473d | #9c8e81 | #483c32 | #513934 | rgba(233,176,165,0.2) | #e9b0a5 | #302821 | #3e352d | #4e443b | #564c43 | #f4efeb | #d6cbc2 | #f2af80 | #463d35 / #513934 / #483c32 | 5.25 Danger button hover |
| slate | light | #f1f2f3 | #fcfcfd | #ffffff | #1f2328 | #4a4e55 | #d3d6d9 | #62656a | #e3e5e8 | #eeeae7 | #eeeae7 | #7a451f | #1e2124 | #2e3033 | #3d3f43 | #47494d | #f1f2f4 | #c8cbd0 | #a9c3dd | #d3d6d9 / #eeeae7 / #e3e5e8 | 5.19 Error alert text |
| slate | dark | #18191b | #27282b | #131416 | #ecedef | #b9bcc0 | #45474a | #8b8e92 | #3a3d40 | #4a413a | rgba(233,193,165,0.2) | #e9c1a5 | #27282b | #333538 | #424448 | #4a4c4f | #eeeff1 | #c9cbcf | #a9c3dd | #3b3d40 / #4a413a / #3a3d40 | 5.25 Danger button hover |
| midnight | both | #14151f | #212330 | #0f101a | #e8e9f3 | #b1b3c9 | #3d3f51 | #81849c | #323448 | #4a3451 | rgba(216,165,233,0.2) | #d8a5e9 | #212330 | #2d2e3e | #3b3d4e | #434556 | #ebecf4 | #c2c4d6 | #a9b8ff | #353646 / #4a3451 / #323448 | 5.25 Danger button hover |

Accent family per preset (light / dark), `accent` = `btn`: court-green `#0f7652` / `#63d2a6`; ocean `#1b6a9c` / `#86c5ec`; plum `#7a3b7d` / `#ddafe0`; sunset `#a84a12` / `#f2af80`; slate `#2f4f6f` / `#a9c3dd`; midnight `#a9b8ff` in both. Hover: `#0b5c40` / `#85dcb9`, `#14507a` / `#a5d4f1`, `#5e2d61` / `#e7c6e9`, `#86390d` / `#f5c3a0`, `#223c56` / `#c1d4e7`, `#c2cdff`. `btn-text`: `#ffffff` on the light fills, `#08140f`, `#0b1a24`, `#2a132b`, `#2a1305`, `#0f1822` on the dark fills, `#0e1330` on Midnight. `accent-soft` is the accent at 12% (light) or 10% (dark). Light `shadow`: `0 12px 34px` in the text color at 10%; dark `shadow: none`.

**For T20.3:** the page background is `--bg` on `:root` and `body`, so a preset block only needs to set the tokens; the `--slot-*` tokens derive from them on `:root`, so a `[data-theme]` block on `<html>` is enough (the preview had to redeclare them per frame only because it scoped tokens to a `div`). `theme-color` meta values follow `bg` (Midnight `#14151f`). Midnight's light block must still be written (the test requires one) and equals its dark block.

## Milestone 21: Show the admin side

### Admin demo video (T21.2, 2026-11-10)

- **What Playwright records.** `recordVideo` writes a WebM file per page, saved when the context closes ([Playwright: Videos](https://playwright.dev/docs/videos)). The ffmpeg that Playwright bundles (`ffmpeg-1013`, checked with `ffmpeg-mac -encoders` and `-muxers`) only has a VP9 encoder and the WebM muxer, so it can't make an MP4.
- **Safari and iOS.** Safari on macOS plays WebM from 14.1 ([MacRumors, 2021](https://www.macrumors.com/2021/02/18/safari-to-support-webm-after-11-years/)). On iOS the reports conflict: WebM is listed from iOS 15, yet Apple's Safari 17.4 notes still list VP8/VP9 and WebM fixes for iOS ([Safari 17.4 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-17_4-release-notes), [caniuse: WebM](https://caniuse.com/webm)). **Choice:** ship an H.264 MP4 (High profile, `yuv420p`, `+faststart`), which every browser plays, with the WebM as a smaller second source. The MP4 is made with a system ffmpeg (`brew install ffmpeg`; 9.0.2 here), a prerequisite of `npm run tour:video` only. No new npm dependency.
- **Cloudflare's limit.** One Workers static asset may be at most 25 MiB, on Free and Paid ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [changelog 2025-09-02](https://developers.cloudflare.com/changelog/post/2025-09-02-increased-static-asset-limits/)). **Budget:** 6 MB per video file, set for the landing page rather than by that limit. The recording is about 1.9 MB as MP4 and 1.4 MB as WebM (1280 × 720, 25 fps, about 70 s).
- **The pointer.** A Playwright recording shows no mouse pointer or clicks. The script injects its own with `context.addInitScript`: a dot that follows `mousemove` and grows on `mousedown`, moved with `page.mouse.move(…, { steps })` so the viewer can follow it. The caption bar is injected the same way, and both survive a page load through `sessionStorage`.
- **Timing the captions.** Cue times are taken from the script's own clock when each caption goes up, less the loading frames cut from the start (`-ss`), so the WebVTT file matches the burned-in captions.
- **Real time against the frozen clock.** The pictures freeze the browser clock at 9 AM, but the server uses real time: it refuses to move a booking to a time that has already passed. So the two bookings the video acts on (the proof it approves and the booking it moves) are tomorrow's, and the move goes to tomorrow.
- **A search with one result opens it.** On `/admin/bookings`, searching a reference with a single match opens that booking's panel; the script doesn't click the row.


## Milestone 26: Invoice delivery

### Invoice PDF in an Edge Function (T26.2, 2026-11-13)

- **Library: `pdf-lib` + `@pdf-lib/fontkit`.** Pure JavaScript, no native code or browser, so it runs in Deno (`npm:pdf-lib`; [Deno docs: generate a PDF](https://docs.deno.com/examples/generate_pdf/)). Custom fonts need `pdfDoc.registerFontkit(fontkit)` before `embedFont` ([pdf-lib README](https://app.unpkg.com/pdf-lib@1.17.1/files/README.md)); `embedFont(bytes, { subset: true })` embeds only the glyphs used. Alternatives rejected: headless-browser PDF (no Chromium in an Edge Function), `@react-pdf/renderer` (heavier, layout engine not needed for one fixed layout).
- **Fonts.** DM Sans 400/700 and Fraunces 600 as `.woff` from the installed `@fontsource` packages (`node_modules/@fontsource/*/files/*-latin-*-normal.woff`); fontkit reads WOFF. The function bundles them as static files (about 40–80 kB each before subsetting). **The Latin subset has no ₱ (U+20B1)** (checked with fontkit `hasGlyphForCodePoint`), so amounts print as `PHP 1,234.00` and credits as `-PHP 10.00`.
- **QR.** Embed Plotline's uploaded QR image (PNG/JPG; WEBP is not supported by pdf-lib, so T26.3's bucket should accept PNG/JPG only, or the console converts on upload). No vector QR library: the QR is the image the owner of the account uploads, as for venue payment accounts. The sample uses generated PNG QRs as stand-ins.
- **Logo.** `plotline-site/public/logo.svg` (tile only) rasterized to a 300×300 PNG (sharp, density 200) and embedded; the wordmark and tagline are drawn as text in Fraunces/DM Sans. The PNG is bundled with the function (about 20 kB).
- **Limits.** Supabase Edge Functions: 256 MB memory, 2 s CPU time (async I/O excluded), 400 s wall clock, 20 MB bundle after CLI bundling ([Limits](https://supabase.com/docs/guides/functions/limits), [bundle size](https://supabase.com/docs/guides/troubleshooting/edge-function-bundle-size-issues)); exceeding CPU/memory returns 546 ([546](https://supabase.com/docs/guides/troubleshooting/edge-function-546-error-response)). Measured locally in Node with the first sample (3 pages: 1 invoice page with 2 QRs and 62 charges on 2 pages, before the charge list was dropped): **about 275 ms wall (272 and 278 ms over two runs), 120 MB RSS (whole Node process), 43 kB PDF**. Deno will differ, but there is about 7× CPU headroom; T26.4's smoke checks it on the local stack.
- **Email attachment.** Resend: an email, with attachments, may be 40 MB ([Attachments](https://www.resend.com/docs/dashboard/emails/attachments)); the API takes the file as base64 `content`, which adds about a third. A 43 kB PDF is far below it. Gmail's and Outlook's own limits are 25 MB, also far above. Rendering: the file is a plain PDF 1.7 attachment (`application/pdf`, standard fonts embedded as subsets, no forms or scripts), which Gmail and Outlook show as an attachment with their built-in PDF preview; not yet tested in those clients, so T26.4 checks it in Mailpit and the first staging send is opened in Gmail.
- **Email logo.** The booking emails have no image today (`_shared/emailTemplates.ts`). Use a hosted image URL: an `https://plotline.fit/logo.png`-style absolute URL on the marketing site (plotline-site `public/`), not an inline CID, so Gmail shows it without "display images" prompts failing on attachments. Needs a PNG copy in plotline-site `public/` (platform-contract change, PLATFORM.md): open question for T26.4.
- **Recommended layout (see the sample PDF).** A4, 48 pt margins; page 1: rose top strip, logo tile + "plotline" wordmark + tagline, INVOICE (Fraunces 28) with the number, Plotline and support email, Balance Due in terracotta; Bill To and a dates block (invoice date, terms, due date, billing month); items table on a cream header band; Sub Total / Total / Balance Due; Notes; a "How to pay" box with each account's QR (80 pt), label, name and number and the reference line. **No charge list** (the user's call, 2026-11-13: the venue's Reports page lists the charges and a list can run long), so the PDF is one page. Footer: "Statement of amounts; not a tax invoice." and "Page n of N". Colors from `docs/BRAND.md` only. Draft previews get a DRAFT mark and paid invoices a PAID mark with a zero balance (not drawn in the sample).
- **Sample.** Built by a local Node script with the same libraries (fixture data: Claudex Courts, 61 fees, one credit, two accounts; not committed). **Approved by the user on 2026-11-13** without the charge pages; recorded in SPEC §10.

## Milestone 29: Live stacks

### Realtime broadcast from the database (T29.1, 2026-11-18)

- **Status:** Researched (nothing to decide beyond the notes under "For the user" below; SPEC §10 2026-11-18 row stands)
- **Method: `realtime.send(payload, event, topic, private => false)` from SQL works for anon subscribers.** Spike on the local stack (CLI 2.121.0, `realtime` function `realtime.send(payload jsonb, event text, topic text, private boolean default true)` present): two `supabase-js` clients created with only the anon/publishable key joined the public channel `live-stack:SPIKE1` (no sign-in, no RLS policy on `realtime.messages`) and both received a `psql` publish ~90 ms later. Public and private must match ([Broadcast](https://supabase.com/docs/guides/realtime/broadcast)): a `private => true` publish reached neither public subscriber (confirmed: counts stayed at 1). So `publish_live_stack` must pass `false`. The payload arrives with an `id` field added by Realtime; the client reads `version` and `snapshot` from it.
- **It is transactional.** A `begin; select realtime.send(...); rollback;` delivered nothing; a committed one delivered. The send is an insert into `realtime.messages` that Realtime reads from the WAL, so a publish that fails a later check in the same RPC is never broadcast ([Broadcast](https://supabase.com/docs/guides/realtime/broadcast): "Adds a new entry to realtime.messages ... then sends a message via WebSocket"). Size: a 70 KB payload was delivered (free-plan cap 256 KB per message, [Limits](https://supabase.com/docs/guides/realtime/limits)), so the 64 KB snapshot cap fits.
- **No Edge Function is needed for broadcasting.** The REST Broadcast API is the alternative, but SQL keeps the version check, rate check and send in one transaction. `stack-live` only creates the stack (Turnstile) and returns the code and secret.
- **Gotcha: the daily partition.** Sends from the database are stored in `realtime.messages` (a table partitioned per day) and "Tables older than 3 days are deleted"; "A client connecting over WebSocket creates those daily partitions. `realtime.send` does not. With no partition for today, the insert fails" ([Broadcast](https://supabase.com/docs/guides/realtime/broadcast)). A stack's organizer and viewers are connected clients, but the organizer's page should open its own `live-stack:<code>` channel when it goes live (and keep it for the session) so the partition exists before the first publish. T29.4's pgTAP can't cover this (the function must not fail the publish if the send fails: wrap `realtime.send` so the snapshot is still stored and polling still works).
- **Privacy consequence.** Every snapshot (with player names) also sits in `realtime.messages` for up to 3 days, longer than the link's 24 hours. plotline-site's Privacy page should say "up to 3 days" rather than "until deletion", or the publish should send a payload without names (not possible: the snapshot is the payload). Put the 3 days in PLATFORM.md (T29.2) and the Privacy copy (T29.8).
- **Limits and the per-second budget.** Free plan: 200 concurrent connections, 100 messages per second, 100 channel joins per second, 256 KB per message ([Limits](https://supabase.com/docs/guides/realtime/limits)). "An event is a WebSocket message delivered to, or sent from a client", so **each delivery to each phone counts**: 40 phones at one publish a second is about 40 events a second, and the 100 a second is shared by every stack on the project. The local tenant has the same numbers (`_realtime.tenants`: 200 / 100 / 100). Over the limit: "Connections will be disconnected if your project is generating too many messages per second. supabase-js will reconnect automatically when the message throughput decreases" (`tenant_events`); over 200 connections a join is refused with `too_many_connections`. A phone sees a `CLOSED`/`CHANNEL_ERROR`/`TIMED_OUT` subscribe status, which is the signal to start the 15 s poll of `get_live_stack`.
- **Local limit is not enforced the way hosted is.** Burst and sustained tests with 40 subscribers (`select realtime.send` ×1, ×5 in one transaction, and 4 a second for 6 s = 160 deliveries a second) lost no message and never left `SUBSCRIBED`, so the over-limit behavior above could not be reproduced locally; treat it as the documented behavior and make the client's polling fallback keyed on the status, not on an observed error code.
- **Sizing.** With one publish a second per stack (SPEC §10's assumption) a stack with 40 phones uses 40 of the 100 events a second, so two busy stacks use 80 of it and a third exceeds the free plan; and 200 connections caps total viewers across all stacks (the assumed "300 live stacks" cap is higher than the connection cap, which only matters when stacks have viewers). T29.4 should therefore (a) keep `p_min_interval` at one second but have the organizer's client coalesce to about **one publish every 2 seconds** (halving deliveries; a standings change still shows within 2 s), and (b) keep the 15 s polling for phones beyond the connection limit. Pro plan (500 / 500) removes the pressure; the hosted projects' plan was not checked.
- **Turnstile from a button.** `verifyTurnstile(token, req)` in `_shared/siteHttp.ts` only needs a token string, so it works for a non-form "Go live" click: render the widget explicitly, send its token in the `stack-live` JSON body (`turnstileToken`), and verify server side. Cloudflare tokens "are valid for 300 seconds", are "intended for single use" and are at most 2048 characters ([Server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)), so a new token is needed for each Go live (reset the widget after use) and a failed or expired token returns the same `false` as a bad one. Local stack without `TURNSTILE_SECRET_KEY` skips the check (`isLocalStack()`), so e2e needs no Cloudflare; a hosted project without the secret returns 503, so **production and staging need `TURNSTILE_SECRET_KEY` before `stack-live` works** (the marketing site already holds the same secret for `site-contact`; `stack-live` shares the project's secret).
- **Spike scripts** were throwaway Node files (`supabase-js` + `docker exec psql`); nothing is committed.

**For the user (before T29.4's plan gate):** the assumed limits stand with two changes to settle at that gate: the organizer's client publishes at most every 2 s (server minimum stays 1 s), and the Privacy page says snapshots are kept up to 3 days.


## Milestone 30: Retention basics

### Navigation Worker, link previews, web manifest, calendar files and the email budget (T30.1, 2026-11-20)

- **Status:** Researched. Three findings change T30.3, T30.7 and T30.8 and go to the user before those plan gates (see "For the user" at the end). Sources marked *unconfirmed* were not found on an official page; each task re-checks them with the experiment named.

#### Worker on navigations only (T30.7)

- **Syntax.** `assets.run_worker_first` takes an array of globs with `!` negatives: `"run_worker_first": ["/api/*", "!/api/docs/*"]`; "Negative patterns have precedence over non-negative patterns" and the order does not matter; at most 100 entries ([Static assets binding](https://developers.cloudflare.com/workers/static-assets/binding/), [Worker script routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/)). The Worker then serves the page with `env.ASSETS.fetch(request)`, which applies `not_found_handling` ("single-page-application" keeps returning `/index.html` for deep links) ([SPA routing](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/)). Needs `assets.binding: "ASSETS"` and a `main` script in `wrangler.jsonc`.
- **Matching is by path only.** The array form "disables the automatic `Sec-Fetch-Mode: navigate` detection" (same SPA page; our `compatibility_date` 2026-10-30 is after 2025-04-01, the date that detection became the default). So "navigations only" means listing the page paths, not testing a header.
- **Billing.** "Requests to static assets are free and unlimited"; a request is billable only when a Worker script runs ([Billing and limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)). Free plan: 100,000 requests a day, reset at midnight UTC; 10 ms CPU per request; 50 subrequests per invocation (Cache API calls share that 50) ([Limits](https://developers.cloudflare.com/workers/platform/limits/)). The docs do not say in so many words that Worker-first requests count against the 100,000; the billing page implies it (only Worker runs are billable).
- **Over the limit: the docs disagree and no fail-open is documented for `run_worker_first`.** The Limits page says "Error 1027" with a per-route fail open or fail closed; the Billing page says Worker-first requests "will receive a 429 (Too Many Requests) response instead of falling back to static asset serving". Either way, a path in `run_worker_first` can stop serving for the rest of the UTC day. Paths left out (`/assets/*`, icons) keep working.
- **Choose the patterns to keep the count small.** Link previews and the manifest only matter for the pages people share and install: `["/", "/book", "/manifest.webmanifest"]`. Every other path (`/admin/*`, `/booking/:ref`, `/login`, files) stays on the free static path and the SPA fallback. Roughly one Worker request per visit to `/` or `/book`, plus the manifest (cacheable for a day). Not documented: whether `/` matches the bare root path; **T30.7 checks it with `wrangler dev`** before relying on it.
- **HTMLRewriter.** `new HTMLRewriter().on("title", handler).on('meta[property="og:title"]', handler).transform(response)`; handler methods `setInnerContent`, `setAttribute`, `append(content, { html: true })`; attribute selectors are supported; "if a handler throws, parsing is immediately halted" and the visitor can get a cut-off page, so the Worker wraps the rewrite in try/catch and falls back to the untouched asset ([HTMLRewriter](https://developers.cloudflare.com/workers/runtime-apis/html-rewriter/)). `index.html` has one `<title>`, no OG tags today (`index.html`), so the Worker adds tags with `head.append(..., { html: true })` and rewrites `<title>`.
- **Cache.** `caches.default` works "on custom domains" (our route is `*.plotline.fit/*`); `Cache-Control` on the stored response sets the TTL; `put` throws for non-GET, 206 and `Vary: *`; `stale-while-revalidate` is not supported ([Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)). The docs do not mention cloning or `ctx.waitUntil`; use `ctx.waitUntil(cache.put(key, response.clone()))`, the usual pattern (*unconfirmed on that page*). Cache the two Supabase reads per host for 5 minutes under a synthetic GET key such as `https://cache.plotline.fit/venue/<slug>`. The "no-op on workers.dev" idea is *not* in the docs: `cf:preview` uploads a version, which is not served on the route, so test caching with `wrangler dev` and on staging.
- **Vars.** Plain `vars` in `wrangler.jsonc` (`env.SUPABASE_URL`); `vars` are not inherited by named environments; secrets must not go in `vars` ([Environment variables](https://developers.cloudflare.com/workers/configuration/environment-variables/)). The Supabase URL and the **publishable** key are public (they already ship in the bundle), so both can be `vars`. Not documented there: whether Workers Builds and `wrangler versions upload` read the committed `vars` (*unconfirmed*; they deploy `wrangler.jsonc`, which is the same file today's route comes from). Production and staging use different projects, so T30.7 plans the vars per deploy target (the plan gate shows how staging gets its values) and checks `wrangler versions upload` output for the vars.

#### Link previews (T30.7)

- **Facebook and Messenger** read `og:url`, `og:title`, `og:description`, `og:image` (basic), and `og:type` (default `website`) and `og:locale`; `og:image:width` and `og:image:height` are recommended "to ensure that the image loads properly the first time it's shared". Image: minimum 200 × 200 px, at most 8 MB, at least 1200 × 630 recommended, "as close to 1.91:1 aspect ratio as possible". "Images are cached based on the URL and won't be updated unless the URL changes." Open Graph properties must come "before the first 1 MB". Crawler user agents: `facebookexternalhit/1.1` and `meta-externalagent/1.1` ([Webmasters guide](https://developers.facebook.com/docs/sharing/webmasters/), [Images](https://developers.facebook.com/docs/sharing/webmasters/images/), [Crawlers](https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/)). The Sharing Debugger "also triggers a scrape of your page" (webmasters guide). How long Facebook keeps scraped text: *unconfirmed*.
- **Crawlers do not run JavaScript.** Meta's pages are silent on it; several third-party reports say `facebookexternalhit` reads only the served HTML ([ppc.land](https://ppc.land/facebookexternalhit/), Netlify's [prerendering guide](https://answers.netlify.com/t/support-guide-understanding-and-debugging-prerendering/150)). Our SPA sets the title with JavaScript and ships no OG tags, so a pasted venue link shows nothing useful: the reason for the Worker. Confirm with the Sharing Debugger on staging after T30.7.
- **Viber, WhatsApp, iMessage:** no official source for how Viber builds previews (*unconfirmed*; the [Viber developer docs](https://developers.viber.com/docs/) don't cover it). WhatsApp's [link preview page](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews/) says the image should be under 600 KB, at least 300 px wide and an aspect ratio of 4:1 or less, and that it "may fall back to a small preview"; practitioners report about 300 KB as safer (*community only*). Apple's [TN2444](https://developer.apple.com/library/archive/technotes/tn2444/_index.html) covers link previews in Messages; it was found by search and *not read*, so which tags iMessage reads is *unconfirmed*. The same plain Open Graph tags are what all of them read, so T30.7 tests by pasting a staging link into Messenger, Viber, WhatsApp and iMessage and records what each shows.
- **Our images.** The banner takes JPG, PNG or WEBP and is resized to 2200 px wide, and the minimum is 1600 × 600 (`src/features/admin/mediaInput.ts:4,12`; `BannerSection.tsx:131`): about 2.7:1, wider than Facebook's 1.91:1, and it may be WebP, whose support in each chat app is *unconfirmed*. The logo is a 512 px square (`mediaInput.ts:14`). `og:image` is the banner, else the logo, else a Plotline card in `public/`; **T30.7 checks each app against a WebP banner and a wide one before the plan gate closes**, and adds a version (`?v=<updated_at>`) to the image URL so a replaced photo refreshes, since Facebook keys on the URL.
- **`twitter:card`:** X's docs returned HTTP 402 to our fetch (*unconfirmed*); use `summary_large_image` with the banner, `summary` with the logo; X falls back to `og:` tags when `twitter:` ones are missing (the common behavior, not read here).

#### Web manifest and install (T30.8)

- **Chrome installability.** A manifest with `name` or `short_name`, `icons` including 192 and 512 px, `start_url` and `display` of `standalone`, `fullscreen` or `minimal-ui`, over HTTPS, `prefer_related_applications` absent or false ([web.dev install criteria](https://web.dev/articles/install-criteria)). **A service worker is no longer needed for the browser menu's Install** (since Chrome 108 on mobile and 112 on desktop), "but the algorithm that displays the install prompt still requires the presence of a `fetch()` handler" ([Chrome: update install criteria](https://developer.chrome.com/blog/update-install-criteria)). `id` is not required (MDN: a missing `id` falls back to `start_url`) ([MDN](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/id)).
- **Maskable icons.** Separate `any` and `maskable` entries (multiple purposes in one entry is not recommended); the safe zone is a circle of 40% of the icon width, so the outer 10% may be cropped ([web.dev maskable icons](https://web.dev/articles/maskable-icon)). A square logo on a transparent background would be cropped and padded wrongly as `maskable`: **ship the logo as `any` only**, and a Plotline maskable icon only in the fallback manifest.
- **iOS.** Safari 16.4+ makes a site with `display: standalone` or `fullscreen` a Home Screen web app, from Share → Add to Home Screen; "apple-touch-icon will take precedence over the Manifest-declared icons"; with no icon it makes a monogram from the first letter of the name ([WebKit 16.4](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)). The service worker is tied to Web Push, not to installing; MDN lists no service worker for installability ([MDN: making PWAs installable](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)). **Which of `name`, `short_name`, `apple-mobile-web-app-title` or `<title>` becomes the default label is not documented** (WebKit says only that the user may rename it; Apple's older guide says `<title>` by default and the meta tag overrides it; firt.dev lists the meta tag as replaced by the manifest `name` since iOS 11.3): so set all of them to the same venue name and **check on a real iPhone**.
- **Per host.** `Content-Type: application/manifest+json`; keep the manifest, the page and `start_url` on one origin (MDN's pages differ on the exact rule, so the one-origin rule is the safe one); `theme_color` colors the toolbar and `background_color` the window before CSS loads, ideally the page's own background ([MDN: Manifest](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest)). The Worker serves `/manifest.webmanifest` from the host, so the origin matches by construction. `index.html` already has `<link rel="apple-touch-icon">`; the Worker rewrites its `href` to the logo and adds `<link rel="manifest" href="/manifest.webmanifest">`.

#### Calendar file (T30.3)

- **One event, RFC 5545.** `VCALENDAR` needs `PRODID` and `VERSION:2.0`; `VEVENT` needs `UID` and `DTSTAMP`, and `DTSTART` plus one of `DTEND` or `DURATION` (never both); lines end in CRLF and "SHOULD NOT be longer than 75 octets" (fold with CRLF + a space, never inside a multi-byte character); `,` `;` and `\` in text are escaped with a backslash, a newline is `\n`. UTC times end in `Z` and take no `TZID`; a `TZID` needs a matching `VTIMEZONE`. **Use UTC (`Z`) times, so no `VTIMEZONE`** ([RFC 5545](https://www.rfc-editor.org/rfc/rfc5545); the §3.3.5 and §3.2.19 points come from an extraction, not the verbatim text).
- **Method and updates (RFC 5546).** `PUBLISH` is "used to publish an iCalendar object to one or more Calendar Users" with no interaction; invitations with `ATTENDEE` use `REQUEST`. The method also goes in the MIME type (`text/calendar; method=PUBLISH`). The `UID` is the primary key and stays the same across updates; `SEQUENCE` must increase when `DTSTART`, `DTEND` or `STATUS` change; equal `UID` and `SEQUENCE` are broken by the latest `DTSTAMP` ([RFC 5546](https://www.rfc-editor.org/rfc/rfc5546)). So the file is `METHOD:PUBLISH`, no `ATTENDEE`, `UID:booking-<booking id>@plotline.fit`, `SEQUENCE:0` for the reminder. A reschedule gets its own email and file in M10's rescheduled email, out of scope here.
- **Clients: no official source for how Gmail, Apple Mail or Outlook show an attached PUBLISH file** (*unconfirmed*). Secondary sources say Gmail and Apple Mail offer "Add to calendar" and that Outlook handles `PUBLISH` less reliably than `REQUEST` ([Nodemailer: calendar events](https://nodemailer.com/message/calendar-events), a [Microsoft Tech Community thread](https://techcommunity.microsoft.com/t5/outlook/how-to-programatically-attach-ics-files-to-an-email-so-they-are/td-p/4130195)). A bare `.ics` attachment still opens in every calendar app when tapped. **T30.3 sends a real reminder to a Gmail and an Outlook address and records what each shows** (same kind of follow-up as T26.4's).
- **Resend attachment.** Fields `filename`, `content` (base64) or `path`, `content_id`; at most 40 MB per email after base64; no attachments on the batch endpoint ([Attachments](https://resend.com/docs/dashboard/emails/attachments), [Send email](https://resend.com/docs/api-reference/emails/send-email)). `sendEmail` already supports attachments and sends Resend's `content_type` key (`_shared/email.ts:79,113-114`, used by the invoice PDF email, T26.4), so the booking reminder reuses `OutgoingEmail.attachments` with `contentType: 'text/calendar; charset=utf-8; method=PUBLISH'` and a `.ics` filename. Resend's docs say an unset type "will be derived from the filename" (Send email page). Whether the `method=PUBLISH` parameter passes through Resend unchanged is *unconfirmed*; T30.3's real send checks it in the received message's source. No booking email carries an attachment today. `scheduled_at` is ISO 8601 or natural language; its maximum horizon and its quota timing are *unconfirmed*: **do not use it**, the reminder is queued in `email_outbox` and sent by the existing every-minute cron at its own time.

#### Email budget (T30.3)

- **Resend limits, rechecked 2026-11-20** ([Pricing](https://resend.com/pricing), [Sending limits](https://resend.com/docs/knowledge-base/resend-sending-limits), [API introduction](https://resend.com/docs/api-reference/introduction)): Free is $0, **3,000 a month and 100 a day** (a UTC day, so the reset is 08:00 in Manila), 3 domains; **every To, CC and BCC recipient counts as one email**, and received mail counts too; paid transactional plans have no daily limit; the API allows 10 requests a second per team on every plan; at the cap the API "returns a 429 error with `daily_quota_exceeded` or `monthly_quota_exceeded`. Resend doesn't queue or retry that email". Pro is listed at $20 a month for 50,000 (the table shows a second Pro row at $35 for 100,000, so confirm on the page before quoting a price). The audit's 100 a day stands.
- **Our sending rate is fine, the daily cap is not.** `send-emails` leases 20 rows per batch, at most 3 batches a run, every minute (`send-emails/index.ts:15-16`), so at most 60 sends a minute, one after the other in a loop (`send-emails/index.ts:63-94`): well under Resend's 10 requests a second.
- **Daily sizing.** A confirmed booking now costs about three emails (created if online, confirmed, plus the new reminder) and a cancellation one more. 100 a day is therefore about 30 bookings a day for all venues together. A venue at 230 bookings a month (about 8 a day) is about 25 emails a day: **four active venues take the free plan's day, even though the month (3,000) fits about four venues too**. Invoice emails go to every owner and count as well.
- **Owner alerts (M56, added 2026-12-22 by T56.3).** `private.queue_owner_alerts` runs at the top of each hour and queues at most one alert per owner for each run inside the venue's opening hours with a proof newer than the last alert covered (`supabase/migrations/20261221171907_t56_1_owner_alerts.sql`, SPEC §8 "Owner alert"); staff and the demo venue get none, and a PayMongo payment is recorded `approved` at once (`20261018123355_paymongo_payments.sql:257`), so only proofs count. So a venue costs at most owners × min(proofs that day, opening-hour runs) alerts a day: a venue open 6 AM to 11 PM has 17 runs, and the venue above (about 8 proof bookings a day, one owner) adds up to about 8, often fewer since proofs in one hour share an alert, and none for an alert whose proofs were all reviewed before it was sent (`sendOwnerAlerts` skips a `proofs_waiting` of 0). That takes it from about 25 to about 33 a day, so **about three such venues now fill the free plan's 100 a day**, not four. `send-emails` sends alerts after the booking emails and claims none once the quota stopped them in that run, but that order holds only within a run: alerts sent earlier in the UTC day still use quota that later player emails need. A second owner doubles a venue's alerts.
- **A quota error must not burn retries.** `finish_email` retries with backoff and marks `failed` after 5 attempts (`20261019143330_email_outbox.sql:259`); a `daily_quota_exceeded` 429 would use those attempts for payment confirmations too and drop them. T30.3 treats those two error names as "defer until after midnight UTC" without counting an attempt, and sends reminders last (they are only useful for a few hours; a reminder that is still unsent after the booking started is skipped).
- **When to pay.** Move to Resend Pro before the first week with more than 60 emails on any day, which is about two or three busy venues (about two since the owner alerts, above). Not needed for the demo or the first venue.

### For the user (before T30.3, T30.7 and T30.8's plan gates)

1. **Worker over the free limit (T30.7).** Worker-first paths stop answering when the 100,000 a day runs out (Error 1027 or a 429; the docs disagree), and no fail-open is documented. Listing only `/`, `/book` and `/manifest.webmanifest` keeps it to about one request per visit to those pages. **Decision at the T30.7 plan gate:** stay on the free plan with that narrow list, or move the account to Workers Paid first (the price and included requests must be read from the Cloudflare pricing page: not checked here).
2. **No service worker (T30.8).** Android's menu Install and iOS Add to Home Screen work from the manifest alone; only Chrome's own automatic install banner still wants a `fetch()` handler. Recommendation: ship the manifest without a service worker (no offline cache to go stale on a booking app) and no in-app install prompt. This is the "put to the user first" point in T30.8.
3. **Email (T30.3).** The free plan's 100 a day is shared by every venue and a quota error drops mail after five tries today. Recommendation: T30.3 defers on the two quota errors, and Pro is bought before about three active venues. Whether a bare `.ics` shows "Add to calendar" in Gmail and Outlook is only known after a real send.

## Milestone 33: Multi-court checkout

### What one booking per checkout ties together today (T33.1, 2026-11-25)

- **Status:** Researched and accepted at T33.1's plan gate (SPEC §10 2026-11-25, T33.1 row). Every finding below was read from the live definitions on the local database (`pg_get_functiondef(...)`, `\d+ public.<table>`, `information_schema.column_privileges`, `has_function_privilege`), which match migrations up to `20261123052637`.
- **Fee.** `private.set_booking_fee` (trigger `bookings_set_booking_fee`, before insert) copies `platform_pricing.booking_fee` to every `online` booking. `private.bill_booking` inserts a `booking_fee` charge only when `new.booking_fee > 0`, and the check `billing_charges_sign` (`(kind = 'booking_fee') = (amount > 0)`) forbids a ₱0 charge, so a ₱0 booking can never carry one. The venue-cancellation credit reverses the cancelled booking's **own** fee charge (`where c.booking_id = new.id and c.kind = 'booking_fee'`), and `get_earnings` leaves out the fee of a booking with `cancelled_by_venue` (`where ... b.booking_fee > 0 and not b.cancelled_by_venue`). So a fee on one booking of a group needs no billing or earnings change, and `venues_overview.month_transactions` (fee charges) counts one per checkout. Local `platform_pricing.booking_fee` is `0.00` (tests set it).
- **Proof files.** The check `payments_path_in_booking_folder` (`storage_path like booking_id || '/%'`) keeps a proof under its own booking's folder, and the `payment-proofs` read policy matches the first folder to a booking the caller owns or administers. One file can't be shared by several payment rows; the other rows of a group carry no file.
- **PayMongo.** `payments_provider_payment_id_key` was unique on `provider_payment_id`, and `payments_paymongo_has_provider_id` requires it for method `paymongo`, so one PayMongo payment could only be one row. `paymongo_checkouts` is keyed by `booking_id`. No function, test or Edge Function relied on the global uniqueness (`grep -rn provider_payment_id`); the replay check in `record_paymongo_payment` only looks the id up.
- **Holds and rejections.** `review_payment`'s first rejection sets `expires_at = least(now() + hold, lower(during))`, a different instant per court; `create_booking`'s hold is `now() + hold`. `private.expire_holds()` and the lazy expiry in `create_booking` act per booking on `expires_at`, so a group expires together when every booking has the same `expires_at`.
- **Guest token.** `private.guest_token_matches(booking_id, token)` compares with `bookings.guest_token_hash` or a `guest_link_tokens` row of that booking, so one token opens every court when every booking stores its hash; `issue_guest_link` stores a fresh token for one booking only.
- **Locks.** `create_booking`, `create_walk_in`, the PayMongo revival and the open play RPCs take `private.lock_court_slots(court)` (`pg_advisory_xact_lock(hashtextextended('court_slots:' || court, 0))`) before reading a slot; row locks come after. Several courts in one transaction deadlock unless every path takes them in one order. Shown by `scripts/test-booking-group-concurrency.mjs`: with the locks taken in the order sent, two checkouts of the same two courts in opposite order fail with `40P01`; sorted by court id, one books and the other gets `slot_unavailable`.
- **Email queue.** `private.queue_booking_email` queues per booking, and `email_outbox_once_per_booking` is unique on `(booking_id, kind)`, so a group queues one email per court until T33.2 changes the trigger.
- **Catalog tests.** `00_rls_coverage` needs RLS and a policy on every public table; `51_cross_venue_isolation` sweeps every table with a `venue_id` and needs fixture rows in both venues and every client-callable RPC probed or exempt.

## Milestone 53: Owner sign-in links that survive

Gathered 2026-12-17 on the local stack (`supabase` CLI 2.121.0, `@supabase/auth-js` 2.118.0) with a throwaway script that created test users `e2e-research-…@example.com`, printed only statuses, error codes and parameter names (never token values) and deleted them (0 left). Everything below is *Run* unless it says *Repo*.

- **What `generateLink` returns (T53.1).** `properties` has `action_link`, `email_otp`, `hashed_token`, `redirect_to` and `verification_type` (`invite`, `magiclink` and `recovery` came back as themselves). *Repo:* `GenerateLinkProperties` in `node_modules/@supabase/auth-js/dist/main/lib/types.d.ts`.
- **A plain GET uses the link up.** A GET with `redirect: 'manual'` on the `action_link` (Supabase's `/auth/v1/verify`) answers `303` with `access_token, expires_at, expires_in, refresh_token, sb, token_type, type` in the hash; the same GET again answers `303` with `error, error_code, error_description, sb` and `error_code=otp_expired`. A mail app's in-app browser, a scanner or a preview does exactly this GET, and the session it creates stays in that app.
- **`verifyOtp({ token_hash, type })` signs in from a brand-new PKCE client.** For `invite`, `magiclink` and `recovery` (type taken from `verification_type`) it returned a session and the right user (`invited_at` and `email_confirmed_at` set for the invite); no code verifier or earlier request in that client is needed, so a different browser works. Using the same hash again returns `otp_expired` (HTTP 403); a hash sent with the wrong `type` also returns `otp_expired`, so the page must take `type` only from an allow-list and show one message for both.
- **T53.2's hash.** A used or expired `action_link` redirects to `<redirect_to>#error=…&error_code=otp_expired&error_description=…&sb=`. *Repo:* `supabase.ts`'s `detectSessionInUrl` returns true for any `error` param, and `_getSessionFromURL` throws `AuthImplicitGrantRedirectError` and returns the error without touching the URL (`GoTrueClient.js` ~3260, ~410), so the hash stays and nothing shows it.
- **Scrubbers (T53.1).** *Repo:* `src/lib/sentryScrub.ts` and `supabase/functions/_shared/sentryScrub.ts` use `\b(access_token|refresh_token|token)=[^&#\s]+`. `\btoken=` does not match `token_hash=` (the `_hash` sits between), so a query-string `token_hash` would reach Sentry unscrubbed.
- **Recovery email (T53.3).** *Repo:* no `resetPasswordForEmail` in `src/` or `supabase/functions/` (`grep -rn`); `ownerLinkAction` returns `welcome` (no link) for an account that set a password (`_shared/ownerInvite.ts`); Supabase Auth emails go from `no-reply@mail.plotline.fit` (PLATFORM.md §2 Email) with templates edited in each hosted dashboard (`docs/ops/REGION-MOVE.md` lists "Reset password" among them); the redirect allow-list already has `https://*.plotline.fit/**` (PLATFORM.md §4 Environment table). *Docs, to confirm at T53.3's plan gate:* a template can use `{{ .RedirectTo }}` and `{{ .TokenHash }}`, and `{{ .SiteURL }}` is one fixed URL, so it can't name a venue's subdomain.
- **Not changed (T53.4).** *Repo:* `rg "or Google account"` finds the welcome line only in `_shared/ownerInvite.ts:115`; `docs/owner-manual/manual.html:109` already says "usual email and password".
- **Recovery email on the local stack (T53.3, 2026-12-17).** *Run* (GoTrue v2.199.0, `@supabase/supabase-js` PKCE client like `src/lib/supabase.ts`; throwaway scripts in the session scratchpad printing only statuses and parameter names, test users deleted, 0 left): `resetPasswordForEmail(email, { redirectTo })` answers 200 and sends "Reset your password" for a known address and answers 200 with no email for an unknown one. A `redirectTo` on an allowed host is kept in the email's `redirect_to` **with or without a query** (`http://acme.localhost:5179/admin/accept` and `…?type=recovery` both); a host off the allow-list (`https://evil.example.com/…`) is **silently replaced by the site URL**, so a missing allow-list entry sends a link to the wrong place with no error. Two requests in a row for a known address: the second is `429 over_email_send_rate_limit` (local `max_frequency` is 1 s; hosted default 60 s); for an unknown address both answer 200, so a 429 would tell a visitor the account exists. The email's `token` parameter is the token hash: `verifyOtp({ token_hash, type: 'recovery' })` from a brand-new PKCE client returned a session for the right user, a second use returned `403 otp_expired`, and `updateUser({ password, data: { password_set: true } })` on that session worked (the old password then fails `invalid_credentials`, the new one signs in). The running local container still has `GOTRUE_MAILER_OTP_EXP=3600` (started before T52.1's `otp_expiry = 86400`), and `GOTRUE_RATE_LIMIT_EMAIL_SENT=360000`, so locally no hourly cap gets in the way. *Not yet run, proven at build time:* that `[auth.email.template.recovery]` with `{{ .RedirectTo }}` and `{{ .TokenHash }}` renders locally (a template change needs `npx supabase stop` and `start`).
