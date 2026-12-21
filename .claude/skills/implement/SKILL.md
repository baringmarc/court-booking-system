---
name: implement
description: Implement the next task from TASKS.md (or a given task, or the whole current milestone) end to end. Orient, research, plan (pausing for approval on risky DB/security work), write the failing tests first (test-writer), build, verify, get a reviewer verdict, then tick the task and update the handoff. In milestone mode, finish with /retro.
argument-hint: "[T3.4 | milestone]"
disable-model-invocation: true
---

# /implement

Arguments: `$ARGUMENTS`

- empty: the **Next task** from the TASKS.md Handoff section
- a task ID such as `T3.4`: that task
- `milestone`: do the next task, then keep going task by task until the current milestone is done or a stop condition below is hit

Follow these steps in order for each task. Don't skip any of them.

Before you start, read the **Learned rules** section of CLAUDE.md: they come from mistakes made in earlier milestones.

## Parallel work (read before starting a second thing at the same time)

- **Own e2e port:** two worktrees can't both use Vite's port 5179. Set `E2E_PORT` (and `E2E_SITE_PORT`) for the second one (CLAUDE.md, "Several sessions"); the shared lock still serializes the database.
- **Another session may be active in this working tree.** `git status --short` can show files you didn't touch. They belong to that session: don't edit, stage, revert or "fix" them, and don't treat their red tests as yours. The Stop hook only runs for a session that edited code itself, but a failure it reports can still come from the other session's half-finished work: check `git status` before changing anything.
- **Pre-drafting the next task while this one is in review** is allowed only as read-only research: facts from docs or the code, and a list of open questions. Don't write signatures or a plan that rest on this task's unfinished design. When the review passes, re-check the draft against the final code (L3: grep the names) before the plan gate. If this task's review is likely to change names or behavior the next one depends on, don't pre-draft.
- **Never** run the test-writer and the builder at the same time, and never run two `/implement` runs on tasks in one dependency chain.
- Two sessions that must edit at once should use separate worktrees, since TASKS.md, SPEC.md and the local database are shared otherwise.

## 1. Orient

- Read the TASKS.md Handoff section and the target task (its Do, Depends, Files and Acceptance).
- Read the SPEC.md sections the task touches and any related RESEARCH.md entries.
- Run `git status --short` and note which files were already changed before you start. They're out of scope for this task's review.
- **Stop and tell the user** if any of these is true:
  - a dependency isn't `[x]`
  - the task is already `[x]`
  - the Handoff section lists a blocker that affects this task
  - the current milestone has no task breakdown yet. In that case, propose one in the TASKS.md format, researching first, and wait for approval. When it's approved, first archive the finished milestones and Handoff entries (TASKS.md "How tasks work", H38), then add the breakdown.
    Every claim in the breakdown about where a page mounts, what wraps it (`src/main.tsx`, `VenueProvider`, the router) or how an installed library behaves cites the file:line that shows it (the library's code under `node_modules`, at the version in `package-lock.json`) (/retro M53: T53.1 drafted `/admin/accept` as a router route without reading `VenueProvider`).
- Mark the task `[~]` and set **Next task** in the Handoff section to this task.

## 2. Research

- If the task depends on RESEARCH.md entries that are still `Open`, fill them in first:
  - Check `.agents/skills/supabase` and `.agents/skills/supabase-postgres-best-practices` first, then the official docs.
  - Every finding needs a source, or the SQL or command you ran.
- Record choices that change behavior in SPEC §10.
- If research shows the task is wrong or too big, update or split it in TASKS.md (T3.4a, T3.4b, …), say so, and continue with the first part.

## 3. Plan gate

A task is **risky** if it does any of these:

- adds or changes a migration, RPC, RLS policy, grant, trigger, storage policy, Edge Function or auth flow
- runs `npm run db:push`
- deviates from SPEC

For a risky task, pause and show the user a short plan:

- the files you'll touch
- the approach, with a sketch of the key SQL (table/constraint/function signatures, `security definer` or not, grants)
- how you'll prove each acceptance criterion
- for every claim about where a page mounts, what wraps it, what happens on reload or a second visit, or how an installed library behaves, the file:line that shows it; drop or mark as unverified any claim you can't cite (/retro M53: T53.1's strip-on-load plan, T53.2's auth-js claim from memory, T51.1's missing list copied from an old fixture)
- that `npm run db:push` will apply it to the **linked remote project**

Then ask for approval with AskUserQuestion and wait for the answer. Approving the plan also approves running `db:push` for that migration.

For a task that isn't risky, state your plan in two or three lines, naming what the tests will need (functions, components, files), and continue.

## 4. Tests first (test-writer)

- Launch the `test-writer` agent in the foreground. Give it **only**:
  - the task ID
  - the approved plan's names and signatures: tables and columns, RPCs with their arguments and error messages, components, routes, file paths
- Before sending, check the brief (L3, promoted in /retro 2026-11-06): grep every name, and for each **behavior** it promises (what a URL parameter opens, what a query or test library can find, what a component shows by default) cite the file:line or library doc that shows it. Drop or correct any claim you can't cite. Also cite the markup and labels the tests will select on when another component, an RPC or the other repository owns them, and say how each spec cleans up the tagged data it creates (/retro M17: T17.30, T17.34).
- Cite the **runtime facts** the tests depend on, too (/retro M18: T16.3, T16.6, T18.2): which env vars the local stack actually sets (`playwright.config.ts`, `supabase/functions/.env`), the installed package's version and API (`package.json`, its types), and navigation and caching (URL fragments such as `#token`, `src/lib/queryClient.ts` staleTime). When a test checks that a page reflects data changed elsewhere, say how it makes the page re-read it (`page.reload()`, not `page.goto(page.url())`).
- Cite the **constraints and grants** the fixtures meet (H19, /retro M29: T29.3, T29.4, T29.6, T29.7): for every table a test inserts into or updates, paste the output of `npm run brief:table -- <table…>` (H32, /retro M49: T48.1 and T49.1 missed `bookings_set_booking_fee` and `bookings_normalize_phone`), which lists its triggers, check constraints, defaults and generated columns from the LOCAL database (run it after `npm run test:db` has applied this task's migration); for every function a fixture calls, which roles may execute it (the migration's `grant execute`, or `\df+`). For every e2e wait on a `role=status` or alert text, list every status and alert text the page can show at that moment, including text owned by a shared component (`SettingsCategoryPage`'s "You have unsaved changes." contains "Saved").
- Don't send it code or describe how you'll implement anything beyond those names. It works from the task and SPEC, which is the point.
- Read its report. Use the names it lists. Its tests are now **locked for this task**: the guard won't let you edit them.
- **Don't start the build until every new or changed pgTAP file shows exit 0** in the report's `npm run test:db:check -- <file>` output (H20, /retro M30: T30.2, T30.5). Run it yourself if the output is missing. A `BROKEN` file goes back to the test-writer before step 5; that's a broken test, not a dispute.
- **Don't start the build until `npm run check:tests -- <file…>` exits 0** on every new or changed test file (H39). Run it yourself even when the report pastes it. It fails on a test file path the guard won't accept, an import that isn't a direct dependency, `import.meta.url` in a Vitest file that runs in jsdom (L1, T52.1), a jest-dom matcher given `expect.…`, and ESLint errors; it also lists the type errors in those files (where a repo-file read that breaks `tsc -b` shows up) and the loose e2e names that other app text contains, for you to read. An error goes back to the test-writer before step 5.
- **Test check (H37).** Then launch the `reviewer` in **tests mode**, in the foreground. Give it only: `tests <task id>`, the test files, and from the test-writer's report the names the task adds and any "not automatable" lines. Don't send the brief or the plan's approach. Log each blocker it reports, one call each:
  `node .claude/hooks/log-event.mjs reviewer '{"severity":"blocker","category":"<its category>","file":"<file:line>","summary":"<one line>","stage":"tests"}'`
  - **OK:** go to step 5.
  - **FIX:** re-launch the `test-writer` in dispute mode with the findings verbatim, saying they come from the test check. It fixes each test, writes each missing one, or says why it stands. Re-run `test:db:check` and `check:tests` on the files it changed or added, then go to step 5. There is no second test check: anything left is settled at review (step 7), where a finding the test-writer said stands goes in as a `Test dispute:` line.
- Skip this step only when the task has no behavior to test (pure copy, styling or docs). Say so in the plan.

## 5. Build

- Follow every rule in CLAUDE.md. Write the code the task needs and nothing from later tasks.
- Make the test-writer's tests pass. You may **add** tests for edge cases you find while building (those are yours to edit), following the same conventions: Vitest next to the module, Testing Library mocking `features/<area>/api.ts`, pgTAP in `supabase/tests/database/`.
- **If a locked test looks wrong** (it contradicts SPEC or the task, not merely your approach): don't work around it. Add a line under the task in TASKS.md:
  `Test dispute: <file> "<test name>": <what it asserts> vs <what SPEC §x / the criterion says>`
  Carry on with the rest. The reviewer rules on it in step 7; if it agrees, re-launch the `test-writer` in dispute mode with that line, and it fixes the test.
- Database changes:
  1. Create a new migration with `npx supabase migration new <name>`. Never edit a migration that already exists in `HEAD` (the guard blocks it).
  2. Run `npm run test:db`, which applies the migration to the local database first, until the pgTAP tests are green locally.
  3. Only then run `npm run db:push` against the linked project, then `npm run db:types`.
- If behavior changed, update SPEC.md. If a business fact changed (pricing, fees, plans), update `docs/facts.json` first; that's a decision, so it needs the user.

## 6. Verify

- **Before the first full gate of a task that changed `src/`** (H30, /retro M46; L8), run `npm run check:e2e-collisions`. It lists every `e2e/` selector without `exact: true` (a `getByRole` name, `getByText`, a `hasText`, or a `getByRole(role).filter({ hasText })`) that the strings and elements your diff adds under `src/` could now also match. Check each line: make the selector exact or scope it when it can now match two elements, then run the specs you touched on both Playwright projects (L8). It's a list to read, not a gate (it exits 0); a task already committed in parts can pass a base ref (`-- develop`).
- **Before the first full gate of a task that changed `src/`, `supabase/` or `scripts/`** (H34, /retro M53; L2), run `npm run check:removed-names`. It lists every line of SPEC.md, TASKS.md, `docs/` (not `docs/archive/`), `e2e/` and `scripts/` that still names a constant, env var, exported function or component, or RPC your diff removed and no code still defines (an added `drop function` in a migration counts as removing that RPC). Lines that already say "superseded" or "dropped" are skipped and named at the end. Fix each listed line that describes the present: update it, or add a superseded note to a SPEC §10 row; a line that only records the removal, or dated history, can stay. It's a list to read (it exits 0); a task already committed in parts can pass a base ref (`-- develop`) or a range (`-- A..B`).
- Run `node .claude/hooks/verify-gate.mjs --full` and fix failures until it passes. It runs the full checks (`npm run verify`, including the drift check) and then `npm run test:e2e` if UI-facing files changed. The full local stack must be up for e2e (`npx supabase start`).
- Start it with the Bash tool's `run_in_background: true`: `node .claude/hooks/verify-gate.mjs --full 2>&1 | tail -n 60` (with e2e it takes longer than the 600 s Bash limit). You are notified when it exits; read its output file then. While it runs it holds `.claude/state/full-gate.lock`, and the Stop hook skips its fast checks (H13), so ending the turn is safe. Don't edit files, start another test run or a second full run meanwhile (a second `--full` refuses to start).
- Never redirect it with `>` (the guard reads that as writing a harness file), and don't stop it (stopping skips e2e teardown). A piped run's exit code is `tail`'s, so judge it by the `FULL VERIFY PASSED`/`FAILED` line.
- It records which changes passed. **The guard refuses `git commit` until a full run passed on exactly the current changes**, so re-run it after any later code edit.
- **A small fix after a failed full run (the user's call, 2026-12-03; ratified in /retro M40):** when a full run fails only on a few tests and the fix is small and local, don't start another full run straight away. Re-run the failing specs on every Playwright project they run on, plus the specs that exercise anything the fix shares (a shared CSS rule, component or helper: grep its users), and `npm run test` if `src/` changed. If they pass, go on to review (step 7) with the failed full run's output and the targeted run's output as evidence, and log the targeted command in the task Notes. The one full run that must pass comes at close-out (step 8, after the tick and Handoff edits), and the commit waits for it. Run the full gate again before review only if the fix is broad (a migration, an RPC, many files) or the targeted run turns up something new.
- If the task changes a user journey (pages, forms, flows), the test-writer's e2e spec covers it; extend `e2e/` if you changed more.
- Test runs that share the local stack go through a lock (`scripts/with-lock.mjs`), so a second run waits for the first instead of colliding. You no longer need to check `pgrep` first.
- Never weaken, skip or delete tests or lint rules to get it passing. The guard blocks most of it, and the reviewer checks the rest.

## 7. Review

- Before launching it, grep the TASKS.md Handoff for the task ID and confirm it states the task's current step (built, verified, awaiting review), not "plan gate pending" or an earlier state (L2, promoted in /retro M20: T20.2).
- Launch the `reviewer` agent in the foreground, because you need its verdict before continuing. Give it **only**:
  - the task ID
  - the list of files this task created or changed, and the files that were already dirty before you started (from step 1), so it can tell them apart
  - the test files that prove the acceptance criteria (the test-writer's and yours)
  - any `Test dispute:` lines, for it to rule on
- Tell it to judge from the files and the diff, and to check the gate itself with `node .claude/hooks/verify-gate.mjs --status` (H40); don't paste or summarize the full run's result. It can't run project scripts (`--check` modes), media tools such as `ffprobe`, or `git -C` on another repository, and the guard blocks them (/retro M21: 4 blocks). Name any such evidence in the task Notes for it to read instead. When you go to review on step 6's targeted-run exception, the task Notes must name the exception and hold both the failed full run's output and the targeted command and its output: `--status` will say NOT PASSED, and without both the reviewer blocks.
- **Don't** summarize what you built, explain your reasoning, or say it's correct. The reviewer judges the code against SPEC with fresh eyes; your account of it would only bias that.
- After every verdict, log each **blocker** and **major** finding, one call each, using the category the reviewer gave it:
  `node .claude/hooks/log-event.mjs reviewer '{"severity":"blocker","category":"rls","file":"<file:line>","summary":"<one line>","round":1}'`
- On **BLOCK**: fix every blocker, re-run step 6, then review again (round 2, 3). For rounds 2 and 3, give the reviewer the task ID, the previous round's blocker lines verbatim, and only the files changed since that round. It re-checks those blockers and the new changes, not the whole task.
- On **PASS**: fix majors that are cheap to fix now. Put the rest in a `Follow-ups` line under the task.
- **Still BLOCK after 3 rounds: escalate.** Don't commit. Write this under **Blockers / notes** in the Handoff section, then stop and report it:
  ```
  - **Escalation <task id> (<date>):**
    - Still failing: <each unresolved blocker, file:line, in the reviewer's words>
    - Tried: round 1 <what you changed>; round 2 <…>; round 3 <…>
    - Blocked on: <the one decision or fact you need from the user, e.g. "SPEC §5 says X but the schema forces Y: which wins?">
  ```
  And log it: `node .claude/hooks/log-event.mjs escalation '{"summary":"<blocked on…>"}'`

## 8. Close

- **Log your own mistakes.** For every error you made that no hook caught (a bug you introduced and then fixed, a wrong assumption in a brief, stray data you left behind, a needless action), log it, one call each:
  `node .claude/hooks/log-event.mjs mistake '{"category":"side-effect","summary":"<what went wrong>","cause":"<why>","fix":"<what fixed it>","impact":"<what it broke or wasted>"}'`
  Do this when you notice it, not only at the end. The gate, the guard and the reviewer log their own findings; this is for what only you know. Report them honestly in step 9 too.

- **Order (/retro M27: M26 close-out, T27.7, T27.10):** only after the reviewer's PASS, make the tick, Notes, Handoff and SPEC §9 edits; then re-run the full gate (step 6), because the commit guard checks exactly the current changes; then commit. Don't tick or mark the Handoff done before the review, and don't edit after the last passing run.
- Anchor TASKS.md edits on the task's own heading (`### [~] T27.10 …`) and edit inside that block. Never match on a line other tasks share word for word, such as an Acceptance line (T27.10's Notes landed under T22.2).
- Tick the task `[x]` and add a short `Notes:` line under it with the key evidence (test files) and any follow-ups.
- In a close-out task, SPEC §9's ✅ and the milestone's "done" line in the Handoff are step-8 edits too: make them after the reviewer's PASS, never with the doc checks before the gate (/retro M43: T43.2).
- Update the Handoff section:
  - **Next task**
  - **State** (one line)
  - **Blockers / notes**: anything the next session needs to know
- If this was the last task of the milestone, mark the milestone ✅ in SPEC §9. Breaking down the next milestone is its own step and needs approval (see step 1).
- **Commit, never push** (authorized by the user on 2026-10-18). Once the full verify (step 6) passes and the reviewer has signed off:
  - Check `git status` and stage only the files this run created or changed, including its TASKS/SPEC/RESEARCH updates. Leave unrelated dirty files out.
  - Never stage `.env`, `supabase/functions/.env` or other secrets.
  - Commit on the current branch (never `master`) with a message like `feat(booking): T3.5 create_booking RPC` plus the attribution line.
  - Don't push, amend or rewrite history.
  - If verify fails or the reviewer still says BLOCK, don't commit; report instead.

## 9. Report

Send a short message:

- task ID and title, with the result
- what changed: files grouped by area
- how it was proven: the test-writer's tests and any you added, and the full verify result
- any test disputes and how they were settled
- the reviewer verdict, plus any follow-ups left
- the commit hash and message (or why nothing was committed)
- what's next

## Milestone mode

After step 9, continue with the next task. Stop when any of these happens:

- a risky task reaches its plan gate (wait for approval)
- the reviewer still says BLOCK after 3 rounds (escalate, step 7)
- verify can't be made to pass
- research changes the plan in a way that needs a decision from the user
- the milestone is complete

Whenever you stop, the Handoff section must say exactly where things stand.

**When the milestone is complete** (its close-out task is committed), run the retro before you stop: follow `.claude/skills/retro/SKILL.md` for that milestone. It proposes lessons and waits for the user's approval, so this is where milestone mode ends.
