import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { PLATFORM_CARDS } from "../src/facts.ts";
import { parsePlatformDoc, resolvePlatformCards } from "../src/platform.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const dash = "\u2014";

function fence(cards: unknown): string {
  return "```json platform\n" + JSON.stringify({ cards }) + "\n```";
}

const sample = [
  { id: "voice", kicker: "Realtime", title: "Voice", text: "Socket and rate." },
  { id: "secrets", kicker: "Auth", title: "Secrets", text: "No key in the browser." },
  { id: "tools", kicker: "Actions", title: "Tools", text: "Allow-listed actions." },
  { id: "text", kicker: "Text", title: "Text model", text: "Chat runs." },
];

test("a platform block replaces the default cards", () => {
  const cards = parsePlatformDoc(fence(sample));
  assert.equal(cards?.length, 4);
  assert.equal(cards?.[0].title, "Voice");
});

test("a dashed or unnamed platform block is ignored", () => {
  const broken = sample.map((card, index) => (index === 0 ? { ...card, text: `A line ${dash} here` } : card));
  assert.equal(parsePlatformDoc(fence(broken)), null);
  const banned = ["fo", "rge"].join("");
  const named = sample.map((card, index) => (index === 1 ? { ...card, text: `Use the ${banned} today` } : card));
  assert.equal(parsePlatformDoc(fence(named)), null);
  assert.equal(parsePlatformDoc("No block here."), null);
  assert.equal(resolvePlatformCards(null), PLATFORM_CARDS);
  assert.equal(resolvePlatformCards(fence(broken)), PLATFORM_CARDS);
});

test("the platform note has no card block, so the page uses its facts", () => {
  const doc = readFileSync(join(root, "../docs/GROK-PLATFORM.md"), "utf8");
  assert.equal(parsePlatformDoc(doc), null);
  assert.equal(resolvePlatformCards(doc), PLATFORM_CARDS);
  const cards = PLATFORM_CARDS.map((card) => card.text).join("\n");
  for (const fact of [
    "wss://api.x.ai/v1/realtime",
    "grok-voice-latest",
    "$0.08 per minute",
    "client_secrets",
    "grok-4.3",
    "reasoning_effort",
  ]) {
    assert.ok(doc.includes(fact), fact);
    assert.ok(cards.includes(fact), fact);
  }
});
