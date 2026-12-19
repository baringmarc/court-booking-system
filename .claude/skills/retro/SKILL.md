---
name: retro
description: Learn from the mistakes logged during a milestone. Reads .claude/retro/failures.jsonl (gate failures, guard blocks, reviewer findings, escalations, test disputes), finds repeating patterns, and proposes Learned rules for CLAUDE.md, promotions of rules that didn't work into hard checks, and pruning. Changes nothing until the user approves. Runs automatically at the end of /implement milestone mode; the user can also run /retro by hand.
argument-hint: "[M11 | since 2026-10-20]"
---

# /retro

Arguments: `$ARGUMENTS`: a milestone (`M11`), a date (`since 2026-10-20`), or empty for everything since the last retro.

The goal is a harness that gets stronger from its own mistakes, without bloating CLAUDE.md. A one-off is noise; a pattern is a lesson. Every mistake can be handled at one of three levels, and a lesson that keeps failing moves down the list:

1. **Learned rule** in CLAUDE.md: cheap, but can be ignored.
2. **Check** (a test, the drift check, a reviewer checklist line): catches it after the fact.
3. **Block** (a guard rule): makes it impossible.

**Propose, don't apply.** Nothing changes until the user approves it.

## 1. Gather

- Read `.claude/retro/failures.jsonl`. Each line is one event: `ts`, `task`, `source` (`gate`, `guard`, `reviewer`, `escalation`, `dispute`, `mistake`, `retro`), `category`, and details (`summary`, `file`/`path`, `severity`, `tier`). To count events with a script, pipe the log in (`grep … .claude/retro/failures.jsonl | node -e …`). Don't read the file inside `node -e` or redirect output in the same command: the guard reads both as a write to it (blocked in the M53 and M54 retros).
- The window: events after the last `"source":"retro"` line, or what the argument says. If the file is missing or the window is empty, say "nothing logged since the last retro", log the retro marker (step 6) and stop.
- Read the **Learned rules** section of CLAUDE.md. Each rule lists the categories it covers and the date it was added; `.claude/retro/rules-history.md` says why, and when each part was added or promoted.
- Skim the TASKS.md Handoff and the milestone's task notes for context (escalations, follow-ups). Don't go further than that.

## 2. Find patterns

Group the window's events by `source` + `category`, and count **distinct tasks** (the same failure retried within one task counts once).

- **Pattern:** the same category in **2 or more tasks**, or any `escalation`, or any `dispute` with `"outcome":"test fixed"` (the test-writer misread SPEC).
- **Noise:** a single occurrence of anything else. Mention it in one line at most.
- How to read each source:
  - `reviewer` blockers and majors are the best signal: a mistake that got past the builder and the gate.
  - `gate` failures (`typecheck`, `lint`, `test`, `test:db`, `build`, `check:drift`, `test:e2e`) are mistakes the builder made and then fixed. Repeats mean it keeps making them; look at the `summary` lines for the common cause (a recurring type error, the same lint rule, the same flaky test).
  - `guard` blocks mean the mistake was **prevented**, so no rule is needed for the mistake itself. A repeat means some instruction keeps leading the builder into it: propose clearer wording where that instruction lives (a skill, CLAUDE.md), not another rule.
  - `mistake` events are errors the builder reported about itself that no hook caught (a bug it introduced and fixed, a wrong assumption, a needless action), with `cause`, `fix` and `impact`. Treat a repeated `cause` like a repeated gate failure; a single one with a large `impact` (stray data, a broken spec, a wrong commit) is worth a rule or a hard check on its own.
  - A flaky test (it fails then passes with no code change, or the Handoff calls it flaky) is a bug to fix, not a rule: propose a task.

## 3. Draft proposals

For each pattern, draft **one** proposal of one of these kinds:

- **New learned rule:** for a pattern with no matching rule yet. One or two lines, concrete and checkable (for example: "'Today' and day-of-week logic go through `src/lib/time.ts` in the venue timezone, never the UTC date"), not vague ("be careful with timezones"). Prefer adding to an existing rule over a new one.
- **Promote:** the category **recurred after a learned rule for it was added**, so the rule isn't working. Propose the stronger level: a test, a drift-check pattern, a reviewer checklist line, or a guard rule. Promotions change protected files or need real code, so the proposal is a **new task** in TASKS.md (Depends / Do / Acceptance, the usual format) placed before the next milestone's tasks, not a direct edit.
- **Prune:** a rule now enforced by a guard rule or a test (the text is redundant), or a rule whose categories haven't appeared in the last two retros. Propose removing it.
- **Fix:** a flaky test or a recurring tool problem. Propose a task.

Keep it to **at most 5 proposals**, most valuable first. CLAUDE.md is read every session, so every line has a cost: if the Learned rules section would pass about 15 rules, propose pruning or promoting before adding.

## 4. Ask

Send one short message:
- The window (dates, tasks) and the counts: events by source, top categories.
- Each proposal, numbered: kind, the exact text to add or remove (or the task to create), and the evidence (tasks and one example `summary` each).

Then ask with **one** AskUserQuestion call, `multiSelect: true`, one option per proposal (up to 4 per question; a second question for the 5th), labeled by kind and topic, for example "Rule: venue-day boundaries". The user can also type changes. **Wait for the answer.** If the session is unattended (no answer possible), apply nothing: write the proposals under **Blockers / notes** in the Handoff as "Retro proposals awaiting approval" and stop.

## 5. Apply what was approved

- **Rules** go in the `## Learned rules` section at the end of CLAUDE.md, in this format:
  `- **L<n>** <the rule>. _(categories: timezone; added <date>)_`
  and the reason goes in `.claude/retro/rules-history.md` under `## L<n>`, not in CLAUDE.md (every session loads CLAUDE.md; H38):
  `_Why:_ <the mistake, briefly, with task IDs>. _(added <date> from /retro <milestone>)_`
  Number rules in order and never reuse a number. Edit an existing rule in place when extending it, and append what was added, when and after which tasks to its history entry.
- **Prunes:** delete the rule line, and add a line to its history entry saying when and why it was pruned.
- **Promotions and fixes:** add the task(s) to TASKS.md and mention them in the Handoff. A promotion whose edit is small and already approved (for example a line in `eslint.config.js`) can be applied in this step under the harness-edit rule below, instead of waiting for a task.
- **Harness edits** (any protected file in `harness.json`, such as `eslint.config.js`, `.claude/hooks/verify-gate.mjs` or the agent files' checks): grant only the files the approved changes name, make the edits, then revoke:
  `node .claude/hooks/grant-harness.mjs '{"files":["eslint.config.js"],"minutes":15,"approved":"retro M14: H10 lint rule"}'`, then the edits, then `node .claude/hooks/grant-harness.mjs --revoke`. A grant lasts at most 30 minutes and is logged. Never grant `.claude/hooks/guard.mjs`, `.claude/hooks/grant-harness.mjs`, `.claude/hooks/lib/`, `.claude/settings.json`, `.claude/harness.json`, `.claude/state/` or `.claude/retro/`: those are user-only, so propose them as a note for the user to make. Only grant for a change the user approved in step 4. (`.claude/retro/rules-history.md` isn't protected: write its entries from step 5 directly, with no grant. Only `failures.jsonl` there is guarded, and only through `log-event.mjs`.)
- Change nothing that wasn't approved. Commit the CLAUDE.md, TASKS.md and `.claude/retro/rules-history.md` edits on their own, with a message like `chore(harness): retro M11 lessons` plus the attribution line. Never push.

## 6. Log and report

- Log the retro marker, so the next retro starts after it:
  `node .claude/hooks/log-event.mjs retro '{"milestone":"<M11>","summary":"<n> proposals, <k> approved: L7, L8; T12.0 promotion"}'`
- Report in two or three lines: what was added, removed or scheduled, and the commit hash.
