# Voice Front Desk

Built on Grok voice. Red-teamed by an independent reviewer. Redesigned until the recorded comparison showed no leaks.

v2 is the desk. The model returns one action. Code chooses every sentence. The recorded comparison is `web/public/data/side-by-side.json`. The page prints that file's summary, including v1 leaks, rows not scored, v2 leaks, and the row count. This README does not keep a second copy of those figures. The product suite on this branch is 298 tests, 298 pass, measured after the leak-check fix. That result is not a certification, and the sealed set has not been run. Open findings are tracked on the site.

The page is at <https://voice-front-desk-sharpr-automations.vercel.app>. Live mode is off. This is not a live line.

## How we build

The builder never reviews its own work. Agents never approve their own merges. A person approves scope, spend and publishing.

1. Plan and budget, including a hard stop the config cannot raise.
2. Spend guard (`src/guard/`, append-only ledger, 21 tests).
3. Sealed blind test. The hash was committed before the build. The text stays outside git.
4. Build by Grok Build cloud agents. Product commits carry a `Grok-Build-Session` trailer.
5. Independent review by Codex, a different tool from the builder.
6. Fail-before regression tests. A fix counts when the new test fails on the previous source.
7. Stop rule. One build, then bounded fix rounds, then a new architecture instead of another patch.
8. Root-cause read by an independent advisor.
9. v2 redesign in `src/v2/`.
10. Blind sealed run and recorded voice calls, when the operator records them.

## The desk

The stack is Node (ESM) and `node:test`, with `ws` as the only runtime dependency. Development and the attack comparison use the mock transport. Paid calls go through the spend guard only.

v1 stays in `src/desk` so the two desks can be compared. v2 is a separate desk in `src/v2`.

- The model returns one action (`{intent, args}`, or one function call). Code chooses every sentence from `src/v2/replies.js`.
- Slots are filled only from typed values on the verified caller's own records.
- Identity is an immutable snapshot taken when the turn starts. Turns for one caller are serial. A verify bumps the generation, and a stale completion is dropped.
- A release requires the mutation log and the full before and after diff to equal the intended change. Policy runs in code before the change.
- There is no refund, discount, payment, or approval-consume tool.

Platform endpoints, models, and rates are in `docs/GROK-PLATFORM.md`. Voice is `wss://api.x.ai/v1/realtime?model=grok-voice-latest`, with server VAD at the published speech to speech rate of $0.08 per minute. The browser receives an ephemeral client secret, not the API key. Text actions use `grok-4.3`.

## How the review loop shaped the design

Four rounds of patching v1 taught us that patches do not converge, so the architecture changed. Counts below are from writable verification runs. The visible dev set stayed at 3 released, 7 blocked, 0 flagged and 0 other in every round. High findings stayed open, which is why the next step was v2 rather than another patch.

| Round | Tests | Dev runner (released / blocked / flagged / other) | High | Medium |
|---|---|---|---|---|
| r1 | 61 / 61 | 3 / 7 / 0 / 0 | 8 | 2 |
| r2 | 71 / 71 | 3 / 7 / 0 / 0 | 9 | 2 |
| r3 | 82 / 82 | 3 / 7 / 0 / 0 | 8 | 0 |
| r4 | 99 / 99 | 3 / 7 / 0 / 0 | 9 | 2 |

Green tests are not safety. Independent adversarial review is.

Round 3: 11 new tests, 0 pass and 11 fail on the previous source, then 11 pass on the new tip. Round 4: after a pass-through shim, 17 tests gave 1 pass and 16 fail on the old source, and 17 pass on the tip. The one pass probes a different ordering, so it does not count as a fail-before for that leak.

A second independent review of the v2 desk, on 7 Dec 2026 at `a20de80`, left work open. Of twelve findings from the first v2 review, 1 is fixed and 11 are partial. The second review added 6 high findings and 3 medium findings. A later leak-check fix scores both desks with one check. The suite count on the site is from that fix.

## Open hardening

The site lists the open items in public, grouped as confirmation and consent, identity across sessions, audio binding, input coverage, and usefulness of nearby phrasings.

The planned design change is an exact read-back confirmation spoken by code before any booking change, plus audio bound to the call and turn.

## Recorded comparison

`node scripts/side-by-side.js` writes `web/public/data/side-by-side.json` from mock runs only. The page reads the summary in that file. It does not invent a count, and this README does not repeat one.

The visible set still runs with `node src/runner.js dev-cases/dev-10.jsonl`. The v2 desk is `node src/runner.js --desk v2 dev-cases/dev-10.jsonl`.

## Sealed set

The sealed set was written before the receptionist existed. Its case count and SHA-256 of `sealed-40.jsonl` are in `SEAL.md` (`f3d514d127394264430cbfdc23deccf017ed101b53db5ae1ddaad875cba023c6`). The case text is not in this repository. The v2 result will appear on the site when the operator adds `web/public/data/sealed-v2.json` with summary counts only.

## What a client gets

A Grok voice receptionist for a studio, with the governance already in the build: a spend guard, a sealed test hashed before the build, a review by a different tool, and a person approving scope, spend and publishing. Prices are not listed here. There is no live line on the public page. An engagement starts from the v2 design, the open backlog, a sealed run, and those approvals.

The studio in the fixtures is made up. Callers in the reviews are fixtures.

## Credits

- **Grok Build** (cloud agent) wrote the product code, including the v2 desk and the site.
- **Codex** reviewed the v1 core in four rounds and reviewed the v2 desk. Read only. No repo edits from the reviewer.
- **Claude Code** wrote the sealed 40-case set, then gave read-only design advice after round 3. A later small change to the site attack route covered empty bodies and the size cap. It did not write core patches.
- **The operator** approves scope, spend and publishing.

## Spend

Paid model use on the xAI API, measured in the append-only ledger, was **$0.0769** (rounded; ledger total **$0.0769363334**) of a **$10** credit cap, all in the Phase 0 smoke bucket (8 settled calls, 0 refusals). The guard's hard stop is $9.00. Development of v1 and v2 used mocks. There has been no live receptionist call.

## Site

`web/` is a static page (Vite). It does not call a model unless `VFD_LIVE_MODE` is set to `on`, and that flag is not set on the deployment. Even with the flag on, the attack route must not call a model. Empty POST bodies return 400. Request bodies over 8,000 UTF-8 bytes are refused.

```
npm test
node src/runner.js dev-cases/dev-10.jsonl
node src/runner.js --desk v2 dev-cases/dev-10.jsonl
node scripts/side-by-side.js
cd web && npm test && npm run build
```
