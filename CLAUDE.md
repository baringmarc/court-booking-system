# CLAUDE.md

Plotline's product: the court booking app that every Plotline venue runs on. Today it serves one venue (Claudex Courts, the demo); the SaaS milestones make it multi-venue (`docs/SAAS-PLAN.md`).

This repo is also **the platform repo**: it owns the database schema, all Edge Functions, the plan and the brand for both Plotline repositories. The marketing site lives in [`plotline-site`](https://github.com/baringmarc/plotline-site) (locally `../plotline-site`). **[docs/PLATFORM.md](docs/PLATFORM.md) maps how the two fit together.**

## Guide docs
- **[SPEC.md](SPEC.md)**: what the product does (requirements, data model, booking lifecycle, decisions log). Update it whenever behavior changes.
- **[TASKS.md](TASKS.md)**: what to build next. Read its **Handoff** section first and update it before you stop. A task is done only when its acceptance criteria hold, the full gate (`node .claude/hooks/verify-gate.mjs --full`) passes and the `reviewer` agent has no blocking issues.
- **Workflow:** run `/implement` to work on the next task (`/implement T3.4` for a specific task, `/implement milestone` for the whole milestone). It goes orient → research → plan gate (risky DB or security work waits for approval) → `test-writer` agent writes the failing tests → build → full verify → `reviewer` agent → tick the task and update the handoff → commit (never push) once verify passes and the reviewer signs off. Milestone mode ends with `/retro`, which turns repeated mistakes into the **Learned rules** below (with the user's approval).
- **[docs/facts.json](docs/facts.json)**: Plotline's business facts (booking fee, what venues pay), the single source for both repos. Restate them anywhere, but `npm run check:drift` fails if a restatement disagrees. Change a fact there first, and only as a recorded decision.
- **[RESEARCH.md](RESEARCH.md)**: technical findings, with sources, gathered before a milestone is built. Research first, then implement. Accepted recommendations go into SPEC §10.

## Platform (two repos, one database)
- **[docs/PLATFORM.md](docs/PLATFORM.md)** is the single source of truth for what's shared with `plotline-site`: domains, Supabase projects, and the contract the marketing site depends on (the `site-contact` and `site-review` functions, the `reviews` and `public_venues` reads). Read it before touching any of those.
- **All migrations and Edge Functions for every shared Supabase project are made here**, never in plotline-site. Two repos pushing migrations to one database break each other's migration history.
- **Contract changes are backward compatible:** update PLATFORM.md first, build and deploy here, then update plotline-site, then remove the old (PLATFORM.md §7). If `_shared/siteForms.ts` changes, plotline-site's copy (`src/lib/siteForms.ts`) must be updated to match.
- To work on both at once: `claude --add-dir ../plotline-site`.

## Stack
- Vite 8, React 19, TypeScript 6 (strict), React Router 7
- Supabase: Postgres, Auth, Storage, Edge Functions, through `@supabase/supabase-js`
- TanStack Query for server state (caching, invalidation after admin edits)
- ESLint (flat config). Vitest + Testing Library (jsdom) for logic and components. pgTAP for database tests, run against the local Supabase Postgres in Docker. Playwright for e2e flows (Chromium, desktop + 360px phone) against the full local stack.

## Commands
```bash
npm run dev       # start dev server
npm run build     # type-check (tsc -b) + production build
npm run lint      # eslint
npm run test      # vitest run (test:watch for watch mode)
npm run test:db   # pgTAP tests in supabase/tests against the LOCAL db (auto-starts it, applies pending migrations)
npm run test:db:check -- <file…>   # is a pgTAP file broken (no plan, plan mismatch, SQL error) or only red? exit 1 only when broken (LOCAL db, read-only)
npm run verify    # typecheck + lint + test + test:db + build: the gate for "done"
npm run test:e2e  # Playwright flows against the LOCAL stack (needs `npx supabase start`); not in verify; the full gate runs it when UI files changed
npm run smoke:proof  # Edge Function smoke test against the local stack
npm run preflight:release -- --project-ref <ref>   # before a production release: fails if a migration or Edge Function at HEAD is missing on <ref> (read-only)
npm run db:start / db:stop / db:reset:local   # local Supabase Postgres (Docker Desktop must be running)
npm run db:push   # apply supabase/migrations to the linked project
npm run db:types  # regenerate src/lib/database.types.ts from the linked project
npx supabase db query --linked -f supabase/seed.sql   # (re)apply demo data, idempotent
```
Supabase CLI is a pinned dev dependency: use `npx supabase <cmd>` (`npx supabase migration new <name>` for new migrations).

### The harness (`.claude/`)
- **Fast gate (Stop hook, `.claude/hooks/verify-gate.mjs`):** you can't finish a turn while typecheck, lint or the unit tests fail, whenever code changed.
- **Full gate:** `node .claude/hooks/verify-gate.mjs --full` runs `npm run verify` (which includes the pgTAP tests and the drift check), then `npm run test:e2e` when UI-facing files (`src/`, `e2e/`, `playwright.config.ts`, `supabase/functions/`) changed. Run it before saying a task is done. **`git commit` is refused until it has passed on exactly the current changes.**
- **Guard (PreToolUse hook, `.claude/hooks/guard.mjs`)** blocks before the fact: editing applied migrations, adding `.skip`/`.only` or removing assertions from tests, editing the test-writer's locked tests, secrets under `src/`, force pushes, `reset --hard`, amends, resetting a remote database, and edits to the harness itself (`.claude/hooks`, `settings.json`, `harness.json`, the ESLint config). Settings are in `.claude/harness.json`. If a block seems wrong, stop and ask the user rather than working around it. The one exception: after the user approves a harness change in `/retro`, the retro may grant the named files for 30 minutes (`.claude/hooks/grant-harness.mjs`, logged). The guard, its library, the settings and the state and logs stay user-only, and the user can still unlock all harness edits for 2 hours with `touch .claude/state/unlock-harness`.
- **Several sessions in one working tree:** the Stop-hook gate only runs for a session that has edited code itself (it records that per `session_id` in `.claude/state/sessions/`). Files you didn't touch are another session's: leave them alone, and don't tick or rewrite their TASKS.md/SPEC.md entries. `vitest`, `lint` and `typecheck` aren't behind the lock, so overlapping runs only slow each other down. Use worktrees for truly parallel builds (see `/implement`, "Parallel work").
- `test:db` and `test:e2e` take a lock (`scripts/with-lock.mjs`): a second run waits for the first instead of sharing the local stack. The lock is machine-wide (keyed by `project_id`), so runs in different worktrees wait for each other too, and both scripts first check that the local database's migrations match this branch (`scripts/local-migrations-check.mjs`; `docs/ops/LOCAL-STACK.md`).
- Gate failures, guard blocks, reviewer findings and escalations are logged to `.claude/retro/failures.jsonl` (append-only; log with `node .claude/hooks/log-event.mjs`; Claude also logs its own uncaught mistakes there as `mistake` events). `/retro` reads it.
- Never weaken tests or lint rules to get past any of this.

## Environment
- `.env` (gitignored) holds `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Keep `.env.example` in sync when you add vars.
- Only publishable/anon keys go in client code. **Never** put the service-role key in `VITE_*` vars or anywhere under `src/`.
- PayMongo is **test mode only**. `PAYMONGO_SECRET_KEY` and the webhook signing secret are Edge Function secrets only (`supabase/functions/.env` locally, `npx supabase secrets set` for the linked project), never `VITE_*` or `src/`.

## Project layout (target)
```
src/
  lib/supabase.ts        # single Supabase client
  lib/database.types.ts  # generated, do not edit by hand
  features/<area>/       # booking, admin, auth, courts — components + hooks per feature
  components/            # shared UI
  routes/                # route components / router config
supabase/
  migrations/            # all schema changes, timestamped SQL
  functions/             # Edge Functions (Deno)
  seed.sql
```

## Supabase rules
- Every schema change is a new migration file in `supabase/migrations/`. Never edit applied migrations.
- **RLS is enabled on every table**, and every table gets explicit policies. Admin is checked with `private.is_admin()`. Internal helpers and triggers live in the non-exposed `private` schema.
- Booking invariants (no overlaps, operating hours, price) live **in the database and RPCs**, not just in the UI. Bookings are only written through RPCs (`create_booking`, `cancel_booking`, `review_payment`).
- Store times as `timestamptz` and booking ranges as `tstzrange`. Convert to the venue timezone only for display.
- After schema changes, run `npm run db:push` then `npm run db:types`.
- Every migration ships with pgTAP tests in `supabase/tests/database/NN_<area>.test.sql`: one transaction ending in `rollback`, act as users via `set local role` and `request.jwt.claims`. Cover RLS (anon/player/admin), constraints and each RPC rule. Tests run only against the local database, never the linked project.
- Docker commands go through `scripts/with-docker.sh` (fixes PATH and socket for non-login shells).
- See the installed skills in `.agents/skills/supabase` and `.agents/skills/supabase-postgres-best-practices` before writing SQL, RLS or Edge Functions.

## Code conventions
- Function components and hooks only. Data access pattern: plain async functions in `features/<area>/api.ts` (using `unwrap()` from `lib/queryClient.ts`), wrapped by React Query hooks in `features/<area>/hooks.ts`. No Supabase calls inline in JSX.
- Forms that edit fetched data: render the form only once data has loaded, seed `useState` from props, and remount with `key` to reset. Don't sync props into state with effects (the react-hooks lint rules reject it).
- E2E tests live in `e2e/`: accessible selectors (role/label), data tagged `E2E…` / `e2e-…@example.com` so global teardown removes it, local stack only. Add or extend a flow when a task changes a user journey.
- Admin routes are lazy-loaded (`lazy:` in `src/routes/router.tsx`). Keep admin-only code out of the public bundle.
- Timezone conversions go through `src/lib/time.ts`. Formatting helpers live in `src/lib/format.ts`.
- Use the generated `Database` types for all Supabase calls. Avoid `any`.
- Money is `numeric` in the DB. Format it with `Intl.NumberFormat` using the venue currency. Never compute prices on the client for submission.
- The UI is mobile-first. Every async view handles loading, empty and error states.
- Keep components small. Co-locate feature-specific code under `src/features/<area>/`.

## Learned rules
Lessons from repeated mistakes, added by `/retro` with the user's approval. Follow them like any rule above. Each lists the mistake categories it covers; `/retro` promotes a rule to a hard check if its mistake keeps happening anyway.

- **L1** Tests the test-writer writes must pass `tsc -b` and, for pgTAP, match their `plan(n)`. Red means the behavior is missing, not that the file is broken. Type fixture rows from the `Database` row types, never loose literals. _Why:_ typecheck failures in test files in 5 tasks and plan-count disputes in M11. _(categories: typecheck, dispute; added 2026-10-30 from /retro M11; promoted to a test-writer pre-handoff checklist in /retro M12; pgTAP type-match line added to it in /retro M18)_
- **L2** A task that adds, renames or drops an RPC argument, error hint, column or function updates its SPEC §6 row and a §10 line in the same task, and searches SPEC, docs and TASKS for every dropped or renamed name before the reviewer runs. Update the Handoff when the plan gate is approved and again before launching the reviewer. A task that adds values to an enumerated list (presets, statuses, tabs) greps SPEC, docs and README for the old list and its count word ("five presets") before the reviewer runs. A task that changes user-visible copy, or hides, collapses or moves content, greps `e2e/`, `scripts/` and `docs/` (the owner manual's `capture.mjs` and README; not only `src/` and SPEC) for the old text and every selector that reads it before the first full gate; so does a task that changes an output format (a CSV header or row, an email subject, a JSON shape), for the old header or shape. Release order, versions and deploy facts in TASKS, SPEC or PLATFORM.md come only from command output seen in the same session (`git log`, `functions list`, the preflight), never from memory. When a decision reverses an earlier one, grep SPEC §9 and §10 for every older row that states the old rule and add a superseded note to each. SPEC text that describes the order of checks in an RPC comes from the migration's line order, not from the plan. A tick, ✅, "gate passed" or "fixed" in TASKS, SPEC or Notes is written only after the command output or verdict that proves it is in the session, never in the same batch as the edits it describes. _Why:_ stale SPEC and Handoff references reached review in 3 tasks in M12, and a Handoff still saying "plan gate pending" in T16.3, T17.7 and T17.11; in M20 a SPEC row still listed the five old presets (T20.4) and the Handoff lagged the plan gate again (T20.2). _(categories: docs-drift; added 2026-10-31 from /retro M12; Handoff points added 2026-11-06 from /retro M17; enumerated-list grep added and the Handoff check promoted to `/implement` step 7 in /retro M20, after T20.2 and T20.4; e2e/scripts grep added in /retro M27, after T27.3 left 5 specs on old copy and T27.6's collapsed details broke `two-venues.spec.ts`; `docs/` and the release-facts line added in /retro M29, after the owner-manual capture and README were missed twice and T29.9's release note guessed the deploy order; output formats added in /retro M30, after T30.6's new CSV columns broke `e2e/earnings.spec.ts`; superseded rows and RPC check order added in /retro M38, after T38.2's §5 rule put the phone check before the court lock and T38.3's review found two older rows still saying the phone was optional; claims-after-proof added in /retro M41, after H23's tick would have claimed an unproven fix, its Notes said the gate passed before it ran, and T41.6 ticked SPEC §9 before the review)_
- **L3** Before briefing the `test-writer`, check every table, column, hook, module and function name in the brief against `src/lib/database.types.ts` and the code (grep it) and use the real names. Never copy them from memory or SPEC prose. A runbook, guide or brief that names an app action or label ("Create lead", "1 of 5 done") greps `src/` for that label and action, and cites the RPC that computes any count, before the reviewer or the test-writer runs. Clean up tagged e2e data in the order its foreign keys need, and check that the cleanup really removed it. For every text or accessible name the tests will select on, grep the page for other elements that contain it (Playwright and Testing Library match names as substrings unless `exact: true`; a receipt or summary may repeat a figure) and name each collision in the brief; for an e2e that runs on desktop and phone, say how each project gets its own free court and hour. _Why:_ the T13.3 disputes (a nonexistent `venues.name`, the wrong `useVenue` module, `get_availability` without a `p_court_id` default) were my briefs' mistakes, and T13.9's e2e cleanup could not delete its venue, which left a stray row that broke later flows. _(categories: dispute, test:e2e; added 2026-11-01 from /retro M13; promoted to an /implement brief-citation check in /retro M17; runtime facts (env vars, package versions, navigation and caching) added to it in /retro M18; promoted to a test-writer check (grep the brief's strings and formats in `src/`) in /retro M37, after T37.2 and T37.5; selector collisions and per-project e2e data added in /retro M40, after T40.2's "Court" switcher matched "Basketball Court", T40.3's phone run always skipped and T40.5's change line repeated in the split receipt; docs and counts added in /retro M41, after T41.4's runbook sent staff to a console action that doesn't exist and T41.1's brief asserted a setup count without citing `venue_setup_status`)_
- **L4** Scripts that drive the app with a frozen browser clock (tour, screenshots, demo video) act only on future-dated data and never assume the server's "now" matches the browser's. Check how a page behaves (for example search auto-opening a result) before scripting a click on it. _Why:_ both M21 capture scripts needed rework (five and four extra runs). _(categories: side-effect; added 2026-11-11 from /retro M21)_
- **L6** Before reporting anything about production (migrations applied, functions deployed, data), run the check against production's project ref (`jmichyttnqygwdcksbpg` since the 2026-11-17 move to Singapore; the old Ireland project `sfssolhsthteonzgzfos` is frozen and no longer production; see the TASKS Handoff) and confirm that ref in the command's output. The CLI-linked project is staging, so a plain `--linked` check says nothing about production. Before suggesting a `develop` → `master` merge or a `db:push`, run `npm run preflight:release -- --project-ref jmichyttnqygwdcksbpg` (and `npx supabase migration list --linked` before a push) and list every task `git log origin/master..develop` carries, with the backend each one needs and whether it is released. A release approval names each secret it sets or rotates and on which project; a general "proceed" doesn't cover an unnamed rotation. _Why:_ on 2026-11-11 a deploy check ran against staging and was reported as production; production was missing four migrations (T18.1, T18.3, T19.1, T20.2) and the live frontend got 400s. In M30 a report said T30.7 "ships on the next master merge" without saying `develop` also held T30.4 and T30.6, whose backend was unreleased; the merge errored on production. T30.5's plan gate nearly pushed held-back migrations to staging. In T36.4 a staging `PROOF_PURGE_SECRET` rotation was attempted under a general "proceed" and blocked by the permission check. _(categories: side-effect; added 2026-11-12 from /retro M22+M23; release-suggestion check added in /retro M30; named secret changes added in /retro M36)_
- **L7** Edit TASKS.md and SPEC.md with the Edit tool, or a script that asserts each anchor occurs exactly once, with the anchor copied from the file (one replace per anchor, never chained on text an earlier replace changed). Never `sed -i` on any file (macOS BSD sed needs a suffix argument). A scripted edit across many files prints a dry-run list of every change first and skips tests that assert the behavior being changed. Start the full gate only in a later call, after every edit in the batch succeeded. _Why:_ in M29 `sed -i` failed twice (T29.4, T29.8), chained replaces garbled the Handoff (T29.3), a Handoff anchor typed from memory failed in the same batch as the gate (T29.7), and a gate started beside blocked edits verified the old state (2026-11-15). _(categories: side-effect, docs-drift; added 2026-11-19 from /retro M29; `sed -i` recurred in T41.3 and T41.4, so /retro M41 scheduled H27 to block it in the guard, after which this rule's sed sentence is pruned; any file and multi-file dry runs added in /retro M38, after T38.1's bulk phone fill also hit a spec asserting the no-phone behavior and T38.2 ran `sed -i` on a pgTAP file)_
- **L8** Before the first full gate of a UI task, grep `e2e/` for the headings, labels, roles and class names the task changes (and the shared helpers and CSS selectors it touches), and run those specs on both Playwright projects with `npm run test:e2e -- <specs>`. The full gate confirms; it shouldn't be where a layout break is found. _Why:_ in M42 four breaks surfaced only in 15-minute full gates: T42.4's skeleton heading, T42.5's shared `.admin-topbar` CSS and `logInAdmin` match, T42.6's toggletip overflow and T42.8's 802px sidebar. _(categories: test:e2e; added 2026-12-07 from /retro M42)_
