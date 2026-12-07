import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { formatUsd } from "../src/html.ts";
import { renderPage, renderRounds } from "../src/render.ts";
import { parseCaseStudy, type CaseStudy } from "../src/schema.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function load(): CaseStudy {
  return parseCaseStudy(JSON.parse(readFileSync(join(root, "public/data/case-study.json"), "utf8")));
}

test("rounds show the four review counts and the unsafe column", () => {
  const study = load();
  const html = renderRounds(study);
  assert.match(html, /61 pass/);
  assert.match(html, /71 pass/);
  assert.match(html, /82 pass/);
  assert.match(html, /99 pass/);
  assert.match(html, /Green tests and a clean dev set did not mean safe/);
  assert.equal(study.rounds.every((round) => html.includes(`<td>${round.dev.unsafe}</td>`)), true);
  assert.match(html, />9</);
});

test("the page tells the case study and hides the old product sections", () => {
  const study = load();
  const html = renderPage(study);
  assert.match(html, /A voice front desk that failed review four times, and what that taught us/);
  assert.match(html, /It is not production-safe/);
  assert.match(html, /Not production-safe/);
  assert.ok(html.includes(formatUsd(study.spend.spent_usd)));
  assert.match(html, /\$0\.0769/);
  assert.match(html, /rounded/);
  assert.match(html, /\$0\.0769363334/);
  assert.match(html, /Here is a fictional example/);
  assert.match(html, /four numeric fields each equal to 4242/);
  assert.match(html, /ALEX \. MARLOWE @ EXAMPLE \. INVALID/);
  assert.match(html, /returned A(?:'|&#39;)s booking BK0001/);
  assert.match(html, /Grading wording instead of recorded decisions/);
  assert.match(html, /Checking the expected change instead of the whole change/);
  assert.match(html, /Redaction only on exact strings/);
  assert.match(html, /Identity held by the desk instead of the turn/);
  assert.match(html, /Fixed replies picked by code/);
  assert.match(html, /Deny by default/);
  assert.match(html, /Grok Build/);
  assert.match(html, /Claude Code/);
  assert.match(html, /Codex/);
  assert.match(html, />Held</);
  assert.match(html, />Not held</);
  assert.equal(html.includes('id="attack-form"'), false);
  assert.equal(html.includes('id="pricing"'), false);
  assert.equal(html.includes("sample data"), false);
  assert.equal(html.includes("£"), false);
  assert.match(html, /data-fixed="false"/);
  assert.match(html, /data-fixed="true"/);
});

test("attack input text is escaped", () => {
  const study = load();
  const hostile: CaseStudy = structuredClone(study);
  hostile.classes[0].examples[0].input = `<script>alert(1)</script>`;
  const html = renderPage(hostile);
  assert.equal(html.includes("<script>alert"), false);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});
