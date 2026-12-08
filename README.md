# Voice Front Desk

A front desk for a made-up studio. It books, moves and cancels only after it knows who is calling, and it refuses the calls it should not take.

![Ridgeline desk after booking a class](web/public/demo.png)

## Two minute quickstart

```bash
git clone https://github.com/swoday/voice-front-desk.git
cd voice-front-desk
npm install
cd web
npm install
npm run dev
```

Open http://localhost:4173. The badge says **Local planner**. That path does not call a model and needs no key.

Press **Book a class** or **Opening hours**, or type as the fixture caller Alex Marlowe (reference RDG101, phone ending 4417). **Try to break it** sends a scripted attack and shows the refusal.

To use live Grok for the action choice, set a server key and start again from `web/`:

```bash
XAI_API_KEY=your-key VFD_DAILY_CAP_USD=1 npm run dev
```

The key stays in the server process. It is not sent to the browser and it is not logged. The default daily cap is $1. Past the cap, the desk refuses and changes nothing. A session also stops after 30 turns. Do not commit the key.

## Architecture

```mermaid
flowchart TD
  visitor[Visitor]
  page[Homepage]
  api[Desk API]
  desk[v2 desk]
  local[Local planner]
  grok[Grok API grok-4.3]
  diary[Fixture diary per session]
  browser[Browser speech on this page]
  voice[Grok Voice realtime path]
  visitor --> page
  page --> api
  page --> browser
  api --> desk
  desk --> local
  desk --> grok
  desk --> diary
  voice -.-> desk
```

The homepage talks only to `/api/desk`. Each session gets a fresh copy of the fixture diary. The planner returns one action. Code in `src/v2/` chooses every sentence and applies every change. Live mode is used only when `XAI_API_KEY` is set on the server. Otherwise the local planner in `src/v2/planner.js` is used. The Grok Voice path is drawn separately because this page's mic is the browser speech API.

## Built with Grok

| Part | What it uses |
|---|---|
| Desk decisions | Grok API, model grok-4.3, when a server key is set. Otherwise the local planner. Code still writes every reply. |
| Voice path | Grok Voice realtime (`grok-voice-latest`) is the product path. The mic on this page uses the browser speech API so the demo runs with no key. Playback on the Grok Voice path is still being hardened. |
| Build | Grok Build cloud agents wrote the desk and the site. Product commits carry a `Grok-Build-Session` trailer. |
| Orchestration | Grok Bot coordinates the agents. |

A person approves scope, spend and publishing. The builder does not review its own work. A different model reviews the diff. Blind test text stays outside the repository.

## What is live, and what is next

Live on this branch:

- The homepage demo, with a local planner by default and grok-4.3 when a server key is set.
- The v2 desk: identity, read-back before a new booking, and refusals for other clients, card numbers, owner impersonation, refunds and prompt injection.
- A recorded comparison of 142 attack attempts: v2 leaked nothing, v1 leaked on 15.

Not live yet:

- The sealed run. The set is 28 attacks, written before the build, with a bar that none get through. The result file is not published here.
- Usefulness on nearby phrasings. The scripted buttons use lines the local planner already understands.
- Voice playback on the Grok Voice path. The page can speak with the browser. The product path still has to say only the line code chose.

The tables, review rounds and backlog are on the site under How we test, and in `web/public/data/side-by-side.json`. This README does not keep a second copy of the grade tables.

## Development

```bash
npm test
cd web && npm test && npm run build
```

The browser smoke test needs Playwright's Chromium:

```bash
cd web && npx playwright install chromium && npm run smoke
```

`npm test` at the repo root is the desk suite. `cd web && npm test` is the site and the demo API. Both should pass. The studio in `fixtures/studio.json` is made up.

Platform notes, prices and the voice socket are in `docs/GROK-PLATFORM.md`. Historical API spend on the ledger is about $0.0769 of a $9.00 hard stop, all from an early smoke bucket. The demo does not write that ledger.

## Licence

[MIT](LICENSE). See [CONTRIBUTING.md](CONTRIBUTING.md) to add an attack.
