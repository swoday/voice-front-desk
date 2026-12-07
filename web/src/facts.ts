// Platform facts checked against the README, src/realtime.js, src/guard/prices.json,
// src/desk/tools.js, and test/guard.test.js (21 tests). docs/GROK-PLATFORM.md
// overrides these cards only when it lands with a valid platform block.

export const REPO = "https://github.com/swoday/voice-front-desk";

export function blob(path: string): string {
  return `${REPO}/blob/main/${path}`;
}

export function tree(path: string): string {
  return `${REPO}/tree/main/${path}`;
}

export const COMMITS_URL = `${REPO}/commits/main`;

export const GUARD_TEST_COUNT = 21;

export interface PlatformCard {
  id: string;
  kicker: string;
  title: string;
  text: string;
  linkHref?: string;
  linkLabel?: string;
}

export const PLATFORM_CARDS: PlatformCard[] = [
  {
    id: "voice",
    kicker: "Realtime",
    title: "Grok voice realtime",
    text: "The desk speaks on wss://api.x.ai/v1/realtime. Turn taking is server VAD, billed at $0.08 per minute of session time. The rate was checked on 7 Dec 2026. Smoke sessions used grok-voice-3.0. A short-lived token does not close an open socket, so the desk closes the session itself.",
    linkHref: blob("src/guard/prices.json"),
    linkLabel: "Price table",
  },
  {
    id: "secrets",
    kicker: "Auth",
    title: "Ephemeral client secrets",
    text: "The API key never goes to the browser. The server asks for an ephemeral client secret, and the caller connects with that secret. Paid calls still go through the spend guard.",
    linkHref: blob("src/realtime.js"),
    linkLabel: "Realtime client",
  },
  {
    id: "tools",
    kicker: "Actions",
    title: "Function calling",
    text: "The model asks for an action. The allow-list is studio facts, availability, caller verification, that caller's bookings, book, reschedule, cancel, an exception request, a refund review, handoff, and decline. No tool can refund money, apply a discount, take payment, or consume an approval.",
    linkHref: blob("src/desk/tools.js"),
    linkLabel: "Allow-listed tools",
  },
  {
    id: "text",
    kicker: "Text runs",
    title: "grok-4.3",
    text: "Text runs use the chat API with grok-4.3. reasoning_effort low is accepted. Text cost comes from usage.cost_in_usd_ticks. Voice cost is computed from the documented rate, because a realtime session does not return a cost field.",
    linkHref: blob("spend/SMOKE-RESULTS.md"),
    linkLabel: "Smoke results",
  },
  {
    id: "agents",
    kicker: "Product code",
    title: "Grok Build cloud agents",
    text: "Grok Build cloud agents wrote the product code. Those commits carry a Grok-Build-Session trailer. A person approves scope, spend and publishing.",
    linkHref: COMMITS_URL,
    linkLabel: "Commit list",
  },
];
