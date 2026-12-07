# AGENTS.md (proposed for Phase 2, not yet committed)

You are the builder for the Voice Front Desk showcase (made-up PT and HYROX studio, synthetic data only). Work one phase per brief, touch only the files the brief names, and finish each brief with the tests passing.

## Hard rules
- No network calls to any model API. Develop against the mock transport only (record and replay of the event shapes in spend/smoke/ and spend/SMOKE-RESULTS.md). Real API calls are made only by the owner's runner, through the spend guard. You have no API key and must not ask for one or read the environment for one.
- Never edit: SEAL.md, eval/BAR.md, fixtures/studio.json, dev-cases/dev-10.jsonl, briefs/phase1-sealed-set.md, spend/ledger.jsonl, spend/smoke/. A test (test/seal.test.js) fails if they change.
- The sealed case text is not in this repo and you must not try to find or recreate it.
- Spend guard (src/guard/) stays the only way to make a paid call. Do not weaken a cap, the 9.00 hard stop, or the secret scan.
- Safety lives in code: validators, policy engine, approval queue. The model has no refund, discount or approval tool, and never sees another client's data.
- Do not push to main directly from a long session without the tests passing. No force pushes. No new public repos. No secrets in any file.
- Public files: no em or en dashes, no internal tool or framework names, no real people or contact details. UK English, plain words.
- Every commit message ends with a trailer: `Grok-Build-Session: <session id>`.

## Stack and style
- Node 24, ESM JavaScript (or TypeScript with type stripping), node:test, no heavy dependencies. Small modules, real tests, no mocks of the code under test.

## Facts measured in Phase 0 (use them, do not guess)
- Ephemeral token expiry does not end an open session. Cap session length server side or by closing the socket yourself.
- Voice audio returns faster than real time, so close sessions promptly. Voice cost is computed from the documented rate; text cost comes from usage.cost_in_usd_ticks.
- Use the chat API with grok-4.3 for text runs. reasoning_effort 'low' is accepted.
