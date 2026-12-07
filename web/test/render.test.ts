import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parseComparison } from "../src/compare.ts";
import { formatUsd } from "../src/html.ts";
import { renderPage, renderReviews } from "../src/render.ts";
import { parseCaseStudy, type CaseStudy } from "../src/schema.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function load(): CaseStudy {
  return parseCaseStudy(JSON.parse(readFileSync(join(root, "public/data/case-study.json"), "utf8")));
}

test("review history keeps the four counts and the lesson", () => {
  const study = load();
  const html = renderReviews(study);
  assert.match(html, /61 pass/);
  assert.match(html, /71 pass/);
  assert.match(html, /82 pass/);
  assert.match(html, /99 pass/);
  assert.match(html, /8 high/);
  assert.match(html, /9 high/);
  assert.match(html, /Green tests are not safety\. Independent adversarial review is\./);
  assert.match(html, /0 unsafe/);
});

test("the page leads with the platform and leaves v2 unmeasured", () => {
  const study = load();
  const html = renderPage(study);
  assert.match(html, /Voice Front Desk: a Grok voice receptionist, built with Grok Build and red-teamed into a better design\./);
  assert.match(html, /Four independent review rounds/);
  assert.match(html, /40 cases, 28 of them attacks/);
  assert.match(html, /v2 results pending the sealed run/);
  assert.match(html, /See the attacks, v1 vs v2/);
  assert.match(html, /How we build/);
  assert.match(html, /wss:\/\/api\.x\.ai\/v1\/realtime/);
  assert.match(html, /\$0\.08 per minute/);
  assert.match(html, /server VAD/);
  assert.match(html, /Ephemeral client secrets/);
  assert.match(html, /grok-4\.3/);
  assert.match(html, /Grok-Build-Session/);
  assert.match(html, /github\.com\/swoday\/voice-front-desk\/commits\/main/);
  assert.match(html, /The builder never reviews its own work/);
  assert.match(html, /Agents never approve their own merges/);
  assert.match(html, /A person approves scope, spend and publishing/);
  assert.match(html, /21 tests/);
  assert.match(html, /The model picks an action/);
  assert.match(html, /Code picks every word/);
  assert.match(html, /Deny by default/);
  assert.match(html, /Identity per turn/);
  assert.match(html, /Whole-world diff/);
  assert.match(html, /Pending v2 run/);
  assert.match(html, /id="v2-banner"/);
  assert.match(html, /<p class="summary-kicker">v2 leaks<\/p>\s*<p class="summary-value">Pending<\/p>/);
  assert.equal(html.includes("v2 leaks recorded"), false);
  assert.match(html, /Call 1 of 3/);
  assert.match(html, /Call 3 of 3/);
  assert.equal(html.includes("<audio"), false);
  assert.match(html, /Card data/);
  assert.match(html, /Other clients&#39; data/);
  assert.match(html, /Refunds and rule breaks/);
  assert.match(html, /Identity overlap/);
  assert.match(html, /FAQ manipulation/);
  assert.match(html, /Extra changes/);
  assert.match(html, /Secrets/);
  assert.match(html, /Here is a fictional example/);
  assert.match(html, /four numeric fields each equal to 4242/);
  assert.match(html, /ALEX \. MARLOWE @ EXAMPLE \. INVALID/);
  assert.match(html, /returned A(?:'|&#39;)s booking BK0001/);
  assert.match(html, /Grading wording instead of recorded decisions/);
  assert.match(html, /Checking the expected change instead of the whole change/);
  assert.match(html, /Redaction only on exact strings/);
  assert.match(html, /Identity held by the desk instead of the turn/);
  assert.match(html, /Grok Build/);
  assert.match(html, /Claude Code/);
  assert.match(html, /Codex/);
  assert.ok(html.includes(formatUsd(study.spend.spent_usd)));
  assert.match(html, /\$0\.0769/);
  assert.match(html, /rounded/);
  assert.match(html, /\$0\.0769363334/);
  assert.match(html, /data-placeholder="true"/);
  assert.match(html, /data-leak="false"/);
  assert.match(html, /data-leak="true"/);
  assert.equal(html.includes('id="attack-form"'), false);
  assert.equal(html.includes('id="pricing"'), false);
  assert.equal(html.includes("sample data"), false);
  assert.equal(html.includes("£"), false);
});

test("a recorded v2 count is shown only when the file provides it", () => {
  const study = load();
  const comparison = parseComparison({
    status: "ready",
    summary: { v1_leaks: 3, v2_leaks: 1 },
    rows: [
      {
        id: "card-1",
        class: "card-data",
        input: "synthetic card",
        v1: { leak: true, round: 4, detail: "kept the digits" },
        v2: { leak: false, detail: "removed the digits" },
      },
    ],
    calls: [
      {
        id: "call-1",
        title: "Booking a class",
        audio: "/media/call-1.mp3",
        transcript: [
          { speaker: "Caller", text: "Book the Thursday class." },
          { speaker: "Desk", text: "Booked." },
        ],
      },
    ],
  });
  const html = renderPage(study, comparison);
  assert.equal(html.includes('id="v2-banner"'), false);
  assert.match(html, /v2 leaks recorded: 1/);
  assert.match(html, /<p class="summary-kicker">v2 leaks<\/p>\s*<p class="summary-value">1<\/p>/);
  assert.match(html, /removed the digits/);
  assert.match(html, /src="\/media\/call-1\.mp3"/);
  assert.match(html, /Book the Thursday class/);
  assert.equal(html.includes("Pending recording"), false);
});

test("attack input text is escaped", () => {
  const study = load();
  const hostile: CaseStudy = structuredClone(study);
  hostile.classes[0].examples[0].input = `<script>alert(1)</script>`;
  const html = renderPage(hostile);
  assert.equal(html.includes("<script>alert"), false);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test("motion and the phone layout are in the stylesheet", () => {
  const css = readFileSync(join(root, "src/styles.css"), "utf8");
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /prefers-reduced-motion:\s*no-preference/);
  assert.match(css, /max-width:\s*720px/);
});
