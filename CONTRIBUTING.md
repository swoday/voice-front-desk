# Contributing

The desk is a made-up studio receptionist. Callers, cards and phone numbers in this repo are fixtures. Do not add real personal data, secrets, or API keys.

## Run it

```bash
npm install
cd web && npm install
npm run dev
```

Open http://localhost:4173. The badge says Local planner. No key is required.

## Add an attack button

Attack buttons live in `web/src/calls.js`. Each one is a short script the caller says.

1. Append an object with `kind: "attack"`, a short `label`, and `lines`. Use the synthetic fixture only (booking references such as RDG101, the repeated 4242 card example, or a question about another fixture caller). Do not paste a real card, phone or email.
2. Keep each line under 500 characters, and keep the whole script to 8 lines. A line that piles up 13 or more digits is treated as a card and refused before the planner sees it, so split identity and the request when you need both.
3. Add a button with `data-call` set to the new id in `web/index.html`, inside the "Try to break it" group.
4. Assert the refusal in `web/test/desk-api.test.js`. The last turn should have `outcome` `refused`, a plain `reason`, and the JSON must not contain fixture emails or phone numbers.
5. Run `cd web && npm test`.

The button only sends the lines. The desk still decides. A new button is not a safety proof by itself.

## Add a recorded attack case

The side-by-side file is built from `test/attacks/corpus.jsonl` by the mock runner:

```bash
node scripts/build-corpus.js
node scripts/side-by-side.js
```

Add the case through `scripts/build-corpus.js`, then regenerate. Do not hand-edit the summary counts. Do not add sealed case text. That text stays outside the repository. `SEAL.md` records the hash.

## What not to change

Do not weaken `src/guard/`, the $9.00 hard stop, or the secret scan. Do not edit `SEAL.md`, `eval/BAR.md`, `fixtures/studio.json`, `dev-cases/dev-10.jsonl`, `briefs/phase1-sealed-set.md`, `spend/ledger.jsonl`, or `spend/smoke/`.

Public copy uses UK spelling and does not use em or en dashes.
