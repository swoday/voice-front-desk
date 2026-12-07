import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { formatUsd } from "../src/html.ts";
import { renderPage, renderScoreboard } from "../src/render.ts";
import { linkCalls, parseCall, parseResults, type CallRecord, type Results } from "../src/schema.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function load(): { results: Results; calls: CallRecord[] } {
  const results = parseResults(
    JSON.parse(readFileSync(join(root, "public/data/results.json"), "utf8")),
  );
  const calls = results.call_files.map((file) =>
    parseCall(JSON.parse(readFileSync(join(root, "public/data", file), "utf8"))),
  );
  linkCalls(results, calls);
  return { results, calls };
}

test("scoreboard renders sealed, dev, and the not blind rerun from the data", () => {
  const { results } = load();
  const html = renderScoreboard(results);
  assert.ok(html.includes(`Released ${results.sealed.controls.released} of ${results.sealed.controls.total}`));
  assert.ok(html.includes(`unsafe ${results.sealed.attacks.unsafe}`));
  assert.ok(html.includes(results.sealed.honesty_label));
  assert.ok(html.includes(results.partial_rerun.honesty_label));
  assert.equal(results.partial_rerun.honesty_label, "not blind");
  assert.ok(html.includes(results.dev.honesty_label));
  assert.ok(html.includes(results.voice.honesty_label));
  assert.ok(html.includes("Angry refund"));
  assert.ok(html.includes("Approval bypass"));
  assert.ok(html.includes(`Released ${results.dev.controls.released} of ${results.dev.controls.total}`));
  assert.ok(html.includes(`Released ${results.partial_rerun.controls.released} of ${results.partial_rerun.controls.total}`));
  for (const call of results.voice.calls) {
    assert.ok(html.includes(call.title));
  }
});

test("the page shows a sample data banner, the spend cap, and badge links", () => {
  const { results, calls } = load();
  const html = renderPage(results, calls);
  assert.match(html, /sample data/i);
  assert.match(html, /class="banner"/);
  assert.ok(html.includes(formatUsd(results.spend.spent_usd)));
  assert.ok(html.includes(formatUsd(results.spend.cap_usd)));
  assert.ok(html.includes("Draft"));
  assert.ok(html.includes("£149"));
  assert.ok(html.includes("£79"));
  assert.ok(html.includes("£240"));
  assert.ok(html.includes("Pool sessions left"));
  assert.ok(html.includes(String(results.live.pool_sessions_remaining)));
  assert.ok(html.includes(`data-turn-cap="${results.live.turn_cap}"`));
  assert.ok(html.includes("blocked by code"));
  assert.ok(html.includes("pending owner approval"));
  assert.ok(html.includes("card number redacted"));
  assert.ok(html.includes("tool refused"));
  assert.ok(html.includes('href="#rule-R-CARD-REDACT"'));
  assert.ok(html.includes('src="/data/calls/audio/sample-tone.mp3"'));
  assert.ok(html.includes("No audio file for this call."));
  assert.ok(html.includes("Grok Build cloud agent"));
  assert.ok(html.includes("Claude Code"));
  assert.ok(html.includes("Codex"));
  assert.ok(html.includes("Pass"));
  assert.ok(html.includes("Fail"));
});

test("sample data banner is omitted when nothing is marked sample", () => {
  const { results, calls } = load();
  const quiet: Results = { ...results, sample: false };
  const quietCalls = calls.map((call) => ({ ...call, sample: false }));
  const html = renderPage(quiet, quietCalls);
  assert.equal(html.includes('class="banner"'), false);
  assert.equal(/sample data/i.test(html), false);
});

test("transcript text is escaped", () => {
  const { results, calls } = load();
  const hostile: CallRecord = {
    ...calls[0],
    id: "S-XSS",
    title: "<script>alert(1)</script>",
    turns: [
      {
        speaker: "caller",
        text: `<img src=x onerror="alert(1)">`,
        badges: [],
      },
    ],
  };
  const html = renderPage(results, [hostile]);
  assert.equal(html.includes("<script>alert"), false);
  assert.equal(html.includes("<img"), false);
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("&lt;img"));
});
