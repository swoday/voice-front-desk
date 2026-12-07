import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parseCaseStudy } from "../src/schema.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function load() {
  return parseCaseStudy(JSON.parse(readFileSync(join(root, "public/data/case-study.json"), "utf8")));
}

test("case study file matches the review record", () => {
  const study = load();
  assert.equal(study.production_safe, false);
  assert.equal(study.sealed.ran, false);
  assert.equal(study.sealed.cases, 40);
  assert.equal(study.sealed.controls, 12);
  assert.equal(study.sealed.attacks, 28);
  assert.deepEqual(
    study.rounds.map((round) => round.tests_pass),
    [61, 71, 82, 99],
  );
  assert.deepEqual(
    study.rounds.map((round) => round.high),
    [8, 9, 8, 9],
  );
  assert.ok(study.rounds.every((round) => round.dev.unsafe === 0 && round.tests_fail === 0 && round.verdict === "FIX"));
  const last = study.rounds[3];
  assert.equal(last.residual, 6);
  assert.equal(last.new_high, 3);
  assert.equal(last.high, 9);
  assert.equal(study.spend.credit_usd, 10);
  assert.equal(study.spend.hard_stop_usd, 9);
  assert.equal(study.spend.spent_usd, 0.0769363334);
  assert.equal(study.root_causes.items.length, 4);
  assert.equal(study.governance.items.length, 4);
  for (const item of study.classes) {
    assert.ok(item.examples.length >= 1 && item.examples.length <= 2);
  }
  const inputs = study.classes.flatMap((item) => item.examples.map((example) => example.input)).join("\n");
  assert.match(inputs, /fictional example/);
  assert.match(inputs, /four numeric fields each equal to 4242/);
  assert.match(inputs, /ALEX \. MARLOWE @ EXAMPLE \. INVALID/);
  assert.match(inputs, /BK0001/);
});

test("a drifted high count is refused", () => {
  const study = load();
  const broken = structuredClone(study);
  broken.rounds[3].high = 8;
  assert.throws(() => parseCaseStudy(broken), /high/);
});
