// Platform facts from docs/GROK-PLATFORM.md (no json platform block in that file),
// the README, and the price table. docs/GROK-PLATFORM.md overrides these cards
// only when it contains a valid ```json platform block.
// Product suite: node --test on 7 Dec 2026 at 51d3b31 reported 298 pass, 0 fail.
// The v2 review cited below is a20de80, before that leak-check fix.
// Spend guard: test/guard.test.js has 21 tests.

export const REPO = "https://github.com/swoday/voice-front-desk";

export function blob(path: string): string {
  return `${REPO}/blob/main/${path}`;
}

export function tree(path: string): string {
  return `${REPO}/tree/main/${path}`;
}

export const COMMITS_URL = `${REPO}/commits/main`;
export const V2_TIP = "a20de80";
export const V2_TIP_URL = `${REPO}/commit/${V2_TIP}`;
export const SUITE_TIP = "51d3b31";
export const SUITE_TIP_URL = `${REPO}/commit/${SUITE_TIP}`;

export const GUARD_TEST_COUNT = 21;
export const PRODUCT_TEST_COUNT = 298;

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
    text: "The session is wss://api.x.ai/v1/realtime?model=grok-voice-latest. With server VAD the session is billed for its duration, including silence, at the published speech to speech rate of $0.08 per minute. The pricing page lists that rate under grok-voice-3.0. This desk does not treat that name as the same model. An open socket keeps spending, including when audio returns faster than real time, so the desk caps the session and closes it.",
    linkHref: blob("docs/GROK-PLATFORM.md"),
    linkLabel: "Platform note",
  },
  {
    id: "secrets",
    kicker: "Auth",
    title: "Ephemeral client secrets",
    text: "A browser must not see the API key. The server calls POST https://api.x.ai/v1/realtime/client_secrets and the browser connects with the subprotocol xai-client-secret. That call is server side only, and only through the spend guard. Token expiry does not close a socket that is already open, so the desk keeps its own time limit.",
    linkHref: blob("src/realtime.js"),
    linkLabel: "Realtime client",
  },
  {
    id: "tools",
    kicker: "Actions",
    title: "Function calling",
    text: "The action model returns one object, intent and args, or one function call with a v1 tool name mapped onto the same intent. Prose, a second tool call, an unknown field, or a confidence under 0.6 is not delivered. The desk then says a fixed clarify or decline line.",
    linkHref: blob("src/v2/schema.js"),
    linkLabel: "Action schema",
  },
  {
    id: "text",
    kicker: "Text runs",
    title: "grok-4.3",
    text: "Text actions use grok-4.3 on POST https://api.x.ai/v1/chat/completions. reasoning_effort low is sent. Below 200k prompt tokens the published rate is $1.25 input, $0.20 cached input, and $2.50 output per 1M tokens. At 200k and above the rate doubles. Text cost comes from usage.cost_in_usd_ticks when the API sends it. Voice cost is computed from the duration rate, because a realtime session does not return a cost field.",
    linkHref: blob("src/guard/prices.json"),
    linkLabel: "Price table",
  },
  {
    id: "agents",
    kicker: "Product code",
    title: "Grok Build cloud agents",
    text: "Grok Build cloud agents wrote the product code, including the v2 desk. Those commits carry a Grok-Build-Session trailer. A person approves scope, spend and publishing.",
    linkHref: COMMITS_URL,
    linkLabel: "Commit list",
  },
];
