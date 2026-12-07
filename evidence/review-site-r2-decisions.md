# Decisions on the Codex site recheck (PR 2)

Date: 7 Dec 2026, Europe/London.
Review: Codex read-only recheck of pull request 2 at 9b22c08, saved locally as a notes file, review-site-r2-codex.md.

## High 2: tool names on the public page

Decision: keep the credits.

The page names Grok Build as the builder of the core and the site, Codex as the independent reviewer, and Claude Code as the author of the sealed set and of later read-only design advice. That wording is required by the case-study plan Duy approved, and it is the point of the public submission.

Codex rated this as high because it read the public-content rule as a ban on all internal tool names. That reading is wrong. The public wording rule bans a short, named list of internal names and filenames set out in the project rules, typographic dashes, secrets, and personal data. It does not ban honest credit to the tools that built, reviewed, and advised on this work.

No change was made to those credits.

## High 1: fail-before wording

Decision: fix the site copy.

The fail-before paragraph in `web/public/data/case-study.json` overstated the one passing test on the old tip. The narrower verification record (evidence/2026-12-07-phase2-verify-r4.md) is: the overlap test in `review-r3.test.js` passed on the old tip because it probes a different ordering, so it does not count as a fail-before for the r3 leak; the overlap test in `test/r4-siblings.test.js` did fail on the old tip. The site must not say the r3 leak was already fixed.

## Medium and low

An empty POST must return 400. When a host has already parsed the body, the 8,000-byte limit is enforced on the JSON-serialised length. The headline spend figure stays $0.0769, marked as rounded, with the full ledger total shown in the spend detail.

## Focused recheck

A focused Codex recheck of the items above, at d970121, reported no high findings and a PASS verdict. `npm test` in `web/` was 13/13. `npm run build` succeeded.
