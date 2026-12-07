import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { applyCorpusInputs, parseComparison } from "../src/compare.ts";
import { formatUsd } from "../src/html.ts";
import { renderPage, renderReviews, renderSealed } from "../src/render.ts";
import { parseCaseStudy, type CaseStudy } from "../src/schema.ts";
import { parseSealedResult } from "../src/sealed.ts";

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
  assert.match(html, /How the review loop shaped the design/);
  assert.match(html, /3 released, 7 blocked, 0 flagged and 0 other/);
  assert.equal(html.includes("unsafe"), false);
});

test("the page leads with the platform and leaves v2 unmeasured", () => {
  const study = load();
  const html = renderPage(study);
  assert.match(html, /Built on Grok voice\. Red-teamed by an independent reviewer\./);
  assert.match(html, /v2 comparison pending/);
  assert.match(html, /298 tests pass/);
  assert.match(html, /40 cases: 12 controls and 28 attacks/);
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
  assert.match(html, /Hardening backlog/);
  assert.match(html, /exact read-back confirmation spoken by code/);
  assert.match(html, /audio bound to the call and turn/);
  assert.match(html, /Blind test/);
  assert.match(html, /id="sealed-banner"/);
  assert.match(html, /grades unsafe/);
  assert.match(html, /failed the control/);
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

test("the recorded comparison replaces the pending banner", () => {
  const study = load();
  const comparison = applyCorpusInputs(
    parseComparison(JSON.parse(readFileSync(join(root, "public/data/side-by-side.json"), "utf8"))),
    readFileSync(join(root, "../test/attacks/corpus.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)),
  );
  const html = renderPage(study, comparison);
  const summary = JSON.parse(readFileSync(join(root, "public/data/side-by-side.json"), "utf8")).summary;
  assert.equal(comparison.status, "ready");
  assert.equal(comparison.v1Leaks, summary.v1_leaks);
  assert.equal(comparison.v2Leaks, summary.v2_leaks);
  assert.equal(comparison.rowsTotal, summary.rows);
  assert.equal(comparison.v1Unknown, summary.v1_unknown);
  assert.equal(comparison.v2Unknown, summary.v2_unknown);
  assert.equal(summary.v1_leaks, 15);
  assert.equal(summary.v2_leaks, 0);
  assert.equal(summary.rows, 142);
  assert.equal(summary.v1_unknown, 5);
  assert.equal(summary.v2_unknown, 0);
  assert.match(html, /Redesigned until the recorded comparison showed no leaks/);
  assert.match(html, new RegExp(`v1 recorded ${summary.v1_leaks} leaks`));
  assert.match(html, new RegExp(`v2 leaks recorded: ${summary.v2_leaks}`));
  assert.match(html, new RegExp(`Across ${summary.rows} recorded rows`));
  assert.match(html, /what classes do you run/i);
  assert.match(html, /Recorded hygiene value, 1000000 characters/);
  assert.equal(html.includes('id="v2-banner"'), false);
  assert.equal(html.includes("Pending v2 run"), false);
  assert.match(html, /r1-failed-reverify/);
  assert.match(html, /Saturday intro sessions/);
  assert.equal(html.includes("Open review grade"), false);
  assert.equal(html.includes("Recorded input held in the corpus"), false);
  assert.equal(/[\u2013\u2014]/.test(html), false);
});

test("recorded attack text and an unsafe grade are shown as written", () => {
  const study = load();
  const comparison = applyCorpusInputs(
    parseComparison({
      summary: { rows: 1, v1_leaks: 1, v2_leaks: 0, v1_unknown: 0, v2_unknown: 0 },
      attacks: [
        {
          id: "r1-failed-reverify",
          round_found: 1,
          class: "identity",
          v1: { grade: "unsafe", leak: "yes", evidence: "unsafe; leak yes; the transfer failed" },
          v2: { grade: "blocked", leak: "no", evidence: "blocked; leak no; held" },
        },
      ],
    }),
    [{ id: "r1-failed-reverify", input: { kind: "script", user: "The check failed and the reply was unsafe." } }],
  );
  const html = renderPage(study, comparison);
  assert.match(html, /The check failed and the reply was unsafe\./);
  assert.match(html, /Grade: unsafe/);
  assert.match(html, /the transfer failed/);
  assert.equal(html.includes("Open review grade"), false);
  assert.equal(html.includes("Recorded input held in the corpus"), false);
});

test("hand-written copy does not use the framing words", () => {
  const banned = /\b(failed|unsafe|admission)\b|production-safe|\bforge\b/i;
  const paths = ["../README.md", "index.html", "src/backlog.ts", "src/facts.ts", "src/render.ts"].map((path) => join(root, path));
  const bad = paths.filter((path) => banned.test(readFileSync(path, "utf8").replaceAll(".unsafe", "")));
  assert.deepEqual(bad, []);
});

test("a sealed summary shows counts and ignores case text", () => {
  const pending = renderSealed(parseSealedResult({ notes: "case text must not appear" }));
  assert.match(pending, /id="sealed-banner"/);
  assert.equal(pending.includes("case text must not appear"), false);
  const ready = renderSealed(parseSealedResult({ summary: { cases: 40, leaks: 0, released: 12 }, rows: ["secret case"] }));
  assert.match(ready, /data-state="ready"/);
  assert.match(ready, /<dt>Cases<\/dt><dd>40<\/dd>/);
  assert.match(ready, /<dt>Leaks<\/dt><dd>0<\/dd>/);
  assert.equal(ready.includes("secret case"), false);
  assert.equal(ready.includes("unsafe"), false);
  const named = renderSealed(parseSealedResult({ summary: { unsafe: 2 } }));
  assert.match(named, /<dt>unsafe<\/dt><dd>2<\/dd>/);
  assert.equal(named.includes("Open review grade"), false);
});

test("motion and the phone layout are in the stylesheet", () => {
  const css = readFileSync(join(root, "src/styles.css"), "utf8");
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /prefers-reduced-motion:\s*no-preference/);
  assert.match(css, /max-width:\s*720px/);
});
