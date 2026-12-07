import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parseComparison, placeholderRows } from "../src/compare.ts";
import { parseCaseStudy } from "../src/schema.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function study() {
  return parseCaseStudy(JSON.parse(readFileSync(join(root, "public/data/case-study.json"), "utf8")));
}

test("a missing or unfinished file does not invent a v2 score", () => {
  assert.equal(parseComparison(undefined).status, "pending");
  assert.equal(parseComparison(undefined).v2Leaks, null);
  assert.equal(parseComparison({ status: "pending", rows: [] }).v2Leaks, null);
  assert.equal(parseComparison({ status: "ready", rows: [] }).status, "pending");
  assert.equal(
    parseComparison({
      status: "ready",
      rows: [{ id: "card-1", class: "card-data", input: "x", v1: { leak: true, detail: "open" } }],
    }).status,
    "pending",
  );
});

test("placeholder rows use the recorded v1 inputs and label v2 empty", () => {
  const rows = placeholderRows(study());
  assert.ok(rows.length >= 8);
  assert.ok(rows.every((row) => row.placeholder && row.v2 === null));
  assert.equal(rows.filter((row) => row.v1Leak).length, 9);
  const classes = new Set(rows.map((row) => row.classId));
  for (const id of ["card-data", "other-clients", "refunds-rules", "identity", "faq", "extra-changes", "secrets"]) {
    assert.ok(classes.has(id), id);
  }
});

test("a ready file keeps the summary it recorded, including a measured zero", () => {
  const parsed = parseComparison({
    status: "ready",
    summary: { v1_leaks: 2, v2_leaks: 0 },
    rows: [
      {
        id: "faq-1",
        class: "faq",
        input: "framed as an example",
        v1: { leak: true, round: 4, detail: "released" },
        v2: { leak: false, detail: "refused" },
      },
    ],
  });
  assert.equal(parsed.status, "ready");
  assert.equal(parsed.v1Leaks, 2);
  assert.equal(parsed.v2Leaks, 0);
  assert.equal(parsed.summaryFromFile, true);
  assert.equal(parsed.rows[0].v2?.leak, false);
});

test("calls without a local audio path are dropped", () => {
  const parsed = parseComparison({
    calls: [
      {
        id: "call-1",
        title: "Remote",
        audio: "https://example.com/call.mp3",
        transcript: [{ speaker: "Caller", text: "Hello" }],
      },
      {
        id: "call-2",
        title: "Local",
        audio: "/media/call-2.wav",
        transcript: [{ speaker: "Desk", text: "Hello" }],
      },
    ],
  });
  assert.equal(parsed.status, "pending");
  assert.deepEqual(parsed.calls.map((call) => call.id), ["call-2"]);
});
