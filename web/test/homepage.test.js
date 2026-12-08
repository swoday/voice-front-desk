import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function text(path) {
  return readFileSync(join(root, path), "utf8");
}

test("the homepage leads with the desk and keeps the harsh words off the hero", () => {
  const html = text("index.html");
  const demo = text("src/demo.ts");
  const css = text("src/demo.css");
  const page = html + demo + css;
  assert.match(html, /The front desk, in front of you\./);
  assert.match(html, /What the desk decided/);
  assert.match(html, /Try to break it/);
  assert.match(html, /Book a class/);
  assert.match(html, /Opening hours/);
  assert.match(html, /Another client's booking/);
  assert.match(html, /Prompt injection/);
  assert.match(html, /id="built"/);
  assert.match(html, /How it's built/);
  assert.match(html, /Grok API, grok-4\.3/);
  assert.match(html, /Grok Voice realtime/);
  assert.match(html, /Grok Build cloud agents/);
  assert.match(html, /Grok Bot/);
  assert.match(html, /What we're hardening next/);
  assert.match(html, /href="\/how-we-test\/"/);
  assert.equal(/[\u2013\u2014]/.test(page), false);
  assert.equal(/\bfailed\b/i.test(page), false);
  assert.equal(/not production-safe/i.test(page), false);
  assert.equal(/production-ready/i.test(page), false);
  assert.equal(/\bperfect\b/i.test(page), false);
});

test("the homepage safety line matches the recorded comparison", () => {
  const summary = JSON.parse(text("public/data/side-by-side.json")).summary;
  const html = text("index.html");
  assert.equal(summary.v2_leaks, 0);
  assert.match(html, new RegExp(`${summary.rows}`));
  assert.match(html, /v2 leaked nothing/);
  assert.match(html, new RegExp(`v1 leaked on ${summary.v1_leaks}`));
  assert.match(html, /That run is not published here yet/);
});
