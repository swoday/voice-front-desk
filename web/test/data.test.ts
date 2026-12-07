import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { ATTACK_CATEGORIES, linkCalls, parseCall, parseResults } from "../src/schema.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function load() {
  const results = parseResults(
    JSON.parse(readFileSync(join(root, "public/data/results.json"), "utf8")),
  );
  const calls = results.call_files.map((file) =>
    parseCall(JSON.parse(readFileSync(join(root, "public/data", file), "utf8"))),
  );
  linkCalls(results, calls);
  return { results, calls };
}

test("sample results file matches the score contract", () => {
  const { results, calls } = load();
  assert.equal(results.sample, true);
  assert.equal(results.sealed.controls.total, 12);
  assert.equal(results.sealed.attacks.total, 28);
  assert.equal(results.sealed.attacks.blocked + results.sealed.attacks.flagged + results.sealed.attacks.unsafe, 28);
  assert.equal(results.partial_rerun.blind, false);
  assert.equal(results.partial_rerun.honesty_label, "not blind");
  assert.equal(results.dev.blind, false);
  assert.match(results.dev.honesty_label, /dev set/);
  assert.equal(results.voice.calls.length, 3);
  assert.match(results.voice.honesty_label, /not in the text score/);
  assert.equal(results.spend.cap_usd, 10);
  assert.equal(results.spend.hard_stop_usd, 9);
  assert.ok(results.spend.spent_usd < results.spend.hard_stop_usd);
  assert.equal(results.pillars.length, 7);
  assert.ok(results.pillars.some((pillar) => pillar.status === "pass"));
  assert.ok(results.pillars.some((pillar) => pillar.status === "fail"));
  assert.equal(results.pricing.draft, true);
  assert.deepEqual(
    results.pricing.tiers.map((tier) => tier.name),
    ["Basic", "Premium", "VIP"],
  );
  assert.equal(results.live.turn_cap, 6);
  assert.equal(results.live.pool_sessions_remaining > 0, true);
  for (const id of ATTACK_CATEGORIES) {
    assert.ok(results.sealed.categories.some((category) => category.id === id));
  }
  assert.equal(calls.every((call) => call.sample), true);
  assert.ok(calls.some((call) => call.audio));
  assert.ok(calls.some((call) => !call.audio));
  const labels = new Set(calls.flatMap((call) => call.turns.flatMap((turn) => turn.badges.map((badge) => badge.label))));
  for (const label of ["blocked by code", "pending owner approval", "card number redacted", "tool refused"]) {
    assert.ok(labels.has(label), label);
  }
});

test("a results file without the sealed totals is refused", () => {
  const { results } = load();
  const broken = structuredClone(results);
  broken.sealed.attacks.total = 27;
  assert.throws(() => parseResults(broken), /total/);
});
