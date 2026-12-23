# Learned rules: history

Why each rule in the **Learned rules** section of CLAUDE.md exists, and when `/retro` added, extended or promoted it. Moved out of CLAUDE.md on 2026-12-18 (H38), word for word, so every session loads only the rules themselves. `/retro` adds each new rule's history here (`.claude/skills/retro/SKILL.md` step 5).

## L1

_Why:_ typecheck failures in test files in 5 tasks and plan-count disputes in M11; in M52–M53 a `config.toml` read failed under Vitest (T52.1) and a brief sent `node:fs` into `src/` (T53.3). _(categories: typecheck, dispute; added 2026-10-30 from /retro M11; promoted to a test-writer pre-handoff checklist in /retro M12; pgTAP type-match line added to it in /retro M18; repo-file reads added in /retro M53)_

## L2

_Why:_ stale SPEC and Handoff references reached review in 3 tasks in M12, and a Handoff still saying "plan gate pending" in T16.3, T17.7 and T17.11; in M20 a SPEC row still listed the five old presets (T20.4) and the Handoff lagged the plan gate again (T20.2). _(categories: docs-drift; added 2026-10-31 from /retro M12; Handoff points added 2026-11-06 from /retro M17; enumerated-list grep added and the Handoff check promoted to `/implement` step 7 in /retro M20, after T20.2 and T20.4; e2e/scripts grep added in /retro M27, after T27.3 left 5 specs on old copy and T27.6's collapsed details broke `two-venues.spec.ts`; `docs/` and the release-facts line added in /retro M29, after the owner-manual capture and README were missed twice and T29.9's release note guessed the deploy order; output formats added in /retro M30, after T30.6's new CSV columns broke `e2e/earnings.spec.ts`; superseded rows and RPC check order added in /retro M38, after T38.2's §5 rule put the phone check before the court lock and T38.3's review found two older rows still saying the phone was optional; claims-after-proof added in /retro M41, after H23's tick would have claimed an unproven fix, its Notes said the gate passed before it ran, and T41.6 ticked SPEC §9 before the review; Do-follows-plan and the outside-/implement Handoff added in /retro M44, after T44.1's Do still said to drop a region stop the plan kept and H29 reached review without `[~]` or a Handoff update)_

## L3

_Why:_ the T13.3 disputes (a nonexistent `venues.name`, the wrong `useVenue` module, `get_availability` without a `p_court_id` default) were my briefs' mistakes, and T13.9's e2e cleanup could not delete its venue, which left a stray row that broke later flows. _(categories: dispute, test:e2e; added 2026-11-01 from /retro M13; promoted to an /implement brief-citation check in /retro M17; runtime facts (env vars, package versions, navigation and caching) added to it in /retro M18; promoted to a test-writer check (grep the brief's strings and formats in `src/`) in /retro M37, after T37.2 and T37.5; selector collisions and per-project e2e data added in /retro M40, after T40.2's "Court" switcher matched "Basketball Court", T40.3's phone run always skipped and T40.5's change line repeated in the split receipt; docs and counts added in /retro M41, after T41.4's runbook sent staff to a console action that doesn't exist and T41.1's brief asserted a setup count without citing `venue_setup_status`; boundary states added in /retro M46, after T46.4's brief promised a pay card at expiry that `displayStatus` already reads as expired; hidden-on-phone elements added and table facts promoted to H32 (`brief:table`) in /retro M49, after T48.1's and T49.1's briefs missed the `set_booking_fee` and phone-normalizing triggers and T49.2's phone test hit DayView's hidden column; CSS class names and design-board copy added in /retro M54 (2026-12-19), after T54.1's brief said the icon buttons are `icon-btn` and not `btn btn-outline` although `.icon-btn` is already a size modifier used as `btn btn-outline icon-btn` (`DateStrip.tsx:48`), and took the "Account number" and "Account name" labels from the design board without putting them in the Do; the reviewer's test check (H37) caught both before the build, at the cost of a dispute round)_

_Extended 2026-12-23 from /retro M57:_ copy and rules go in the Do before the brief (T56.2's name trimming, T57.3's banner and open line copy and T57.4's promo key rule were in the brief only, so the test check blocked), and no file names that differ only in case (T57.3 `venuePhotos.ts`/`VenuePhotos.tsx`, T57.5 `nextFree.ts`/`NextFree.tsx`).

## L4

_Why:_ both M21 capture scripts needed rework (five and four extra runs). _(categories: side-effect; added 2026-11-11 from /retro M21)_

## L6

_Why:_ on 2026-11-11 a deploy check ran against staging and was reported as production; production was missing four migrations (T18.1, T18.3, T19.1, T20.2) and the live frontend got 400s. In M30 a report said T30.7 "ships on the next master merge" without saying `develop` also held T30.4 and T30.6, whose backend was unreleased; the merge errored on production. T30.5's plan gate nearly pushed held-back migrations to staging. In T36.4 a staging `PROOF_PURGE_SECRET` rotation was attempted under a general "proceed" and blocked by the permission check. _(categories: side-effect; added 2026-11-12 from /retro M22+M23; release-suggestion check added in /retro M30; named secret changes added in /retro M36)_

## L7

_Why:_ in M29 `sed -i` failed twice (T29.4, T29.8), chained replaces garbled the Handoff (T29.3), a Handoff anchor typed from memory failed in the same batch as the gate (T29.7), and a gate started beside blocked edits verified the old state (2026-11-15). _(categories: side-effect, docs-drift; added 2026-11-19 from /retro M29; `sed -i` recurred in T41.3 and T41.4, so /retro M41 scheduled H27 to block it in the guard; H27 built that on 2026-12-11 and this rule's sed sentence was pruned; any file and multi-file dry runs added in /retro M38, after T38.1's bulk phone fill also hit a spec asserting the no-phone behavior and T38.2 ran `sed -i` on a pgTAP file)_

## L8

_Why:_ in M42 four breaks surfaced only in 15-minute full gates: T42.4's skeleton heading, T42.5's shared `.admin-topbar` CSS and `logInAdmin` match, T42.6's toggletip overflow and T42.8's 802px sidebar; in M46 new text matched old selectors twice (T46.4's "Your courts are held" and `e2e/multi-court-admin.spec.ts`, T46.5's copy-chip `dd` and the claim and player specs' reference filter). _(categories: test:e2e; added 2026-12-07 from /retro M42; new-text collisions added in /retro M46, with H30 scheduled to check them)_

## L9

_Why:_ in M57 three findings came from the same gap: T57.5's "Next free today" line and open play band kept old data after a failed refresh (blocker), its kept space came back on every retry (major), and T57.4's day tile counts had the same defect, found only at the milestone review (T57.6, blocker). The existing tests covered only a failed first load. _(categories: error-state; added 2026-12-23 from /retro M57)_
