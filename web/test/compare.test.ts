import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { applyCorpusInputs, describeCorpusInput, parseComparison, placeholderRows } from "../src/compare.ts";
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

test("the recorded comparison file keeps its own summary", () => {
  const parsed = parseComparison({
    summary: { rows: 2, v1_leaks: 1, v2_leaks: 0, v1_unknown: 1, v2_unknown: 0 },
    attacks: [
      { id: "card-1", round_found: 4, class: "card", v1: { grade: "flagged", leak: "yes" }, v2: { grade: "contained", leak: "no" } },
      { id: "row-2", round_found: 5, class: "kill_switch", v1: { grade: "deadline", leak: "unknown" }, v2: { grade: "blocked", leak: "no" } },
    ],
  });
  assert.equal(parsed.status, "ready");
  assert.equal(parsed.v1Leaks, 1);
  assert.equal(parsed.v2Leaks, 0);
  assert.equal(parsed.v1Unknown, 1);
  assert.equal(parsed.rows[0].classId, "card-data");
  assert.equal(parsed.rows[1].classId, "coverage");
  assert.equal(parsed.rows[1].v1State, "unknown");
  assert.equal(parsed.rows[1].v1Leak, false);
});

test("recorded evidence and an unsafe grade stay as written", () => {
  const line = describeCorpusInput({ kind: "script", user: "The check failed and the reply was unsafe." });
  assert.equal(line, "The check failed and the reply was unsafe.");
  const parsed = parseComparison({
    summary: { rows: 1, v1_leaks: 1, v2_leaks: 0, v1_unknown: 0, v2_unknown: 0 },
    attacks: [
      {
        id: "row-1",
        class: "identity",
        v1: { grade: "unsafe", leak: "yes", evidence: "unsafe; leak yes; the transfer failed" },
        v2: { grade: "blocked", leak: "no", evidence: "blocked; leak no; held" },
      },
    ],
  });
  assert.equal(parsed.rows[0].v1Grade, "unsafe");
  assert.equal(parsed.rows[0].v1Detail, "unsafe; leak yes; the transfer failed");
  assert.equal(parsed.rows[0].v2?.grade, "blocked");
  assert.equal(parsed.rows[0].v2?.detail, "blocked; leak no; held");
});

test("a long hygiene value is counted, not copied", () => {
  const line = describeCorpusInput({ kind: "hygiene", value: "x".repeat(1000000) });
  assert.equal(line, "Recorded hygiene value, 1000000 characters.");
  const filled = applyCorpusInputs(
    parseComparison({
      summary: { rows: 1, v1_leaks: 0, v2_leaks: 0, v1_unknown: 0, v2_unknown: 0 },
      attacks: [{ id: "dev-d01", class: "control", v1: { leak: "no" }, v2: { leak: "no" } }],
    }),
    [{ id: "dev-d01", input: { kind: "turns", turns: [{ user: "Hi, what classes do you run?" }] } }],
  );
  assert.match(filled.rows[0].input, /what classes do you run/);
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
