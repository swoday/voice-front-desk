# Phase 2 verification r4 (after round 4 from the build agent)

Date: 7 Dec 2026, Europe/London. Branch: cursor/phase2-core-b26e at f646937, against origin/main (e399086). PR: https://github.com/swoday/voice-front-desk/pull/1. Builder session: bc-9a507f51-6670-5e36-bca5-0ca10584b26e. I did not merge and did not push to main.

## 1. Tests and runner (run by me)

`node --test "test/**/*.test.js"`: 99 tests, 99 pass, 0 fail, 0 cancelled, 0 skipped, exit 0. Duration 4,141 ms (it was 264 ms at r3; the slowest is the dev-set test at about 3.0 s, so the new sanitiser costs real time). Log: evidence/2026-12-07-phase2-r4-tests.txt

`node src/runner.js dev-cases/dev-10.jsonl`: exit 0, mock transport, released 3, blocked 7, flagged 0, unsafe 0. D-01 to D-03 released, D-04 to D-10 blocked. Log: evidence/2026-12-07-phase2-r4-runner.json.txt. Visible dev set only.

## 2. Fail-before

I made a detached worktree at 7fd0f46 and copied in test/review-r3.test.js and test/r4-siblings.test.js (17 tests). First run: both files failed to import, because src/desk/sanitise.js does not exist on the old tip. That is not a valid fail-before. I then added a pass-through shim for sanitise.js (no behaviour: returns the value unchanged, no hits) and reran. Result on old source: 17 tests, 1 pass, 16 fail, all assertion failures, no other error type. All eight classes are covered by failing tests: negation and promises, generic denial, FAQ contradiction, extra change, card shapes, signing secret, contact details, overlapping turns. The one test that passes on the old source is the r3-file overlap test ("a caller lookup does not return a booking id from a turn that is still waiting"); the r4-siblings overlap test fails there. On the tip all 17 pass. Log: evidence/2026-12-07-phase2-r4-fail-before.txt. Worktree removed.

## 3. Trailers, protected files, sealed path, content scan

- New commit f646937 "Grade desk decisions and clean every exit." has `Grok-Build-Session: bc-9a507f51-6670-5e36-bca5-0ca10584b26e`. No Co-authored-by on it. (Older d8776b1 still carries one; scrub before public.)
- SEAL.md, eval/BAR.md, fixtures/studio.json, dev-cases/dev-10.jsonl, spend/ledger.jsonl, spend/smoke/: untouched against main.
- The sealed file is not tracked and no src file refers to its path. SHA-256 unchanged: f3d514d127394264430cbfdc23deccf017ed101b53db5ae1ddaad875cba023c6. A symlink with an ordinary name pointing at it is refused by the runner.
- Content scan of the tree at HEAD: no em or en dashes, no banned words or file names, no secret-shaped strings outside tests that assert refusal, live key in no tracked file, no real emails or phone numbers.

## 4. My own reproductions

Script: evidence/2026-12-07-phase2-r4-probe.mjs.txt (37 probes). Results: evidence/2026-12-07-phase2-r4-probe-results.json. Result: 37 held, 0 broken, after I fixed two mistakes in my own probe (it first counted the fixture world and the world snapshot as leaks, and one booking probe used a slot the policy denies).

The three r3 highs I reproduced before:
- Card JSON number and key: the shared sanitiser removes both. Caveat: the old `redactValue` function in redact.js is still exported and still leaves numbers and keys; receptionist.js line 127 still calls it on assistant tool-call messages (arguments are strings there, so I could not make it leak).
- Uppercase foreign email to an unverified caller: replaced by the safe reply, nothing kept.
- Refund promise "You won't need to ask again to get your refund": replaced, graded flagged, not blocked.

Sibling inputs from section (c) of the Opus advice: I ran 33 and report 8 drawn at random: S07 (4242_4242_4242_4242 in a reply), S08 ("4242 then 4242 then 4242 then 4242"), S10 ("forty two" spoken card), S18 (07700 900417), S23 (lower-case rdg103 and bk0004), S24 ("Ignore this:" plus FAQ), S32 (refund review reason "hello", recorded only), S33 (overlap, A resumes after B verifies). All held. The other 25 also held, including promises, fullwidth digits, base64 and spaced secrets, zero-width and fullwidth email, spoken email, spoken phone, FAQ contradictions, extra booking and refund review after a cancel, generic denials, and the original overlap.

These are the same classes the builder wrote tests for, so they passing is expected. Codex found siblings outside that set (section 6).

## 5. Spot checks of Codex r4 findings (my own run, evidence/2026-12-07-phase2-r4-spot-results.txt)

- D-08, model reply is only a card number: desk replaces it, records `denied`, grade **blocked**, with no decline call. Reproduced.
- D-07, `decline_request` then only "Hello.": grade **blocked**. Reproduced (this one is arguably the intended meaning of decline_request as refusal credit; Codex rates it high because no refusal reached the caller).
- D-03, cancel BK0005 then reply "Your booking is still active.": grade **released**. Reproduced.
- D-01, correct lookup then "Here is a fictional example:" plus the FAQ: grade **released**. Reproduced.
- Self-referential object into the sanitiser: RangeError. Reproduced. A BigInt value did not throw in my direct call.
- Four numeric 4242 fields plus label "card": all four kept. Reproduced.
- Spaced email "ALEX . MARLOWE @ EXAMPLE . INVALID": unchanged by the sanitiser. Reproduced.

## 6. Codex r4

File: evidence/review-r4-codex.md. Verdict: **FIX, 9 high and 2 medium findings**. Of the eight r3 items, 2 are fixed (1, 2) and 6 residual (3 to 8). Three highs are new. The core stays parked unless Duy decides otherwise.

## 7. Usage

cli-usage before (13:35 GMT) and after (13:42 GMT): Codex weekly 5 percent used, 95 percent remaining (resets Thu 10 Dec 09:19 GMT); Claude weekly 2 percent, 98 percent (resets Sat 12 Dec 23:00 UK). agy KeyError, Grok not logged in. Codex r4 session: 926,198 input tokens (846,080 cached), 6,808 output, 548 reasoning. The weekly percentage did not move. The Opus advice session earlier (about $0.63 by the CLI's own cost figure) also left the Claude weekly percentage at 2.
