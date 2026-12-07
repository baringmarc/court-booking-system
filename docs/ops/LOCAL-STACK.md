# Local stack and Docker memory (H16, 2026-11-12)

Full-gate e2e runs failed twice with the local edge runtime container (`supabase_edge_runtime_court-booking-system`) exiting 137. Exit 137 is a SIGKILL, which Docker sends when the VM runs out of memory.

## What was measured (2026-11-12, idle, after a day of runs)

Docker Desktop's VM had 7.75 GiB. Largest containers:

| Container | Memory |
| --- | --- |
| `supabase_edge_runtime_court-booking-system` | 1.82 GiB (grows with every Edge Function call; no limit set) |
| `supabase_inbucket_court-booking-system` | 0.88 GiB (holds every email e2e and smoke runs sent) |
| `supabase_analytics_court-booking-system` | 0.68 GiB |
| the whole `plotline-site` stack | about 1.2 GiB, idle |

The edge runtime has no memory limit, so a long e2e run on top of the other containers and the second stack can push the VM over its ceiling.

## Before a full gate

1. Stop the other project's stack unless the run needs it: `cd ../plotline-site && npx supabase stop`.
2. Restart the edge runtime and clear the mailbox if they are large (`docker stats --no-stream`): `docker restart supabase_edge_runtime_court-booking-system`, and `curl -X DELETE http://127.0.0.1:54324/api/v1/messages` (Mailpit).
3. If it still dies, raise Docker Desktop's memory (Settings, Resources) to 10 GiB or more.

## Several worktrees, one stack (H21, 2026-12-04)

Every worktree of this repo has the same `project_id` in `supabase/config.toml` (`court-booking-system`), so they all talk to **one** local Supabase stack: the same database, ports, Mailpit and edge runtime. Two things keep them from breaking each other:

- **One lock per machine.** `scripts/with-lock.mjs` (used by `test:db`, `test:db:check`, `test:e2e` and the capture scripts) keeps its lock at `<os.tmpdir()>/plotline-local-stack-<project_id>.lock`, not inside the worktree, so a run in one worktree waits for a run in any other. The waiting message names the holder's command, pid, start time and worktree. A lock whose process is gone is taken over. A worktree still on an older `with-lock.mjs` (lock under its own `.claude/state/`) doesn't see this lock until it has this change.
- **A migrations check before the tests.** `test:e2e` and `test:db` first run `scripts/local-migrations-check.mjs`, which compares `supabase/migrations` in this worktree with `supabase_migrations.schema_migrations` on the local database:
  - *Missing* versions (on this branch, not applied): `test:e2e` stops with `Fix: npx supabase migration up --local`; `test:db` lets them through (`--pending-ok`), because it applies pending migrations itself.
  - *Extra* versions (applied locally, not on this branch, so another worktree's branch put them there): both stop. Wait for that worktree's runs to end, then `npm run db:reset:local` here; the other worktree re-applies its own with `npx supabase migration up --local` (or a reset from its branch) before its next run.
  - Run it by hand: `sh scripts/with-docker.sh node scripts/local-migrations-check.mjs`.

**Giving a worktree its own stack** instead: change `project_id` in that worktree's `supabase/config.toml` (never commit it) and every port in it (`[api]`, `[db]`, `[db.pooler]`, `[studio]`, `[inbucket]`, `[analytics]`, the edge runtime inspector), then `npx supabase start` there. Its lock key changes with the `project_id`, so the two stacks run in parallel. Also give its Playwright run its own dev-server ports (`E2E_PORT`, `E2E_SITE_PORT`; defaults 5179 and 5180), or the second run stops with "port is already used". The app's `.env` must point at the new API port (`e2e/support/local.ts` reads the stack from `supabase status`, so e2e follows it). Three settings name port 5179 and need the new `E2E_PORT` in that worktree's copies: `additional_redirect_urls` in `supabase/config.toml` (email confirmation links back to the app), and `PUBLIC_SITE_URL` (PayMongo's return address; an unknown origin falls back to the first entry) and `OWNER_GUIDE_URL` (the owner manual PDF the invite email attaches) in `supabase/functions/.env`. On a shared stack the lock already runs e2e one at a time, so `E2E_PORT` is only for a dev server another worktree left on 5179. Docker memory (above) is the other limit: two stacks need roughly twice the RAM.

## Facts that cost a run (from /retro M29, 2026-11-19)

- `npm run test:db` applies only **pending** migrations. After editing a migration that is already applied locally (and not pushed anywhere), run `npm run db:reset:local` before `test:db`, or the run tests the old version (T29.4).
- The local edge runtime serves the function list fixed at `npx supabase start`. A **new** Edge Function needs `npx supabase stop` and `npx supabase start`; restarting only the edge runtime container still gives 404 (T29.5).
- Staging's `TURNSTILE_SECRET_KEY` is Cloudflare's always-pass dummy secret, so a release probe of `stack-live` (or any Turnstile-gated function) on staging with a fake token **succeeds and creates real data**: probe with an invalid body there, or delete what the probe created (T29.8 release).
- Realtime e2e: check the installed protocol before parsing websocket frames (`node_modules/@supabase/realtime-js`, `DEFAULT_VSN`; 2.0.0 sends arrays, not objects) (H18).

## Reading a failed gate

A failed e2e run now logs `first failing: [project] › file:line:col › test title` to `.claude/retro/failures.jsonl`. If the summary instead shows a container exit or a connection error, check `docker ps -a --filter status=exited` for a 137 first.
