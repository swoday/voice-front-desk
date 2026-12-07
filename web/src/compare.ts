// Side-by-side file contract, written by the v2 run into public/data/side-by-side.json.
// status "ready" plus one row per measured attack. v2.leak must be boolean.
// A missing file, a pending status, or a row without a measured v2 outcome
// stays pending. This module never fills a leak count that the file did not record.
//
// {
//   "status": "ready",
//   "summary": { "v1_leaks": 0, "v2_leaks": 0 },
//   "rows": [{
//     "id": "card-1",
//     "class": "card-data",
//     "input": "...",
//     "v1": { "leak": true, "round": 4, "detail": "..." },
//     "v2": { "leak": false, "detail": "..." }
//   }],
//   "calls": [{
//     "id": "call-1",
//     "title": "...",
//     "audio": "/media/call-1.mp3",
//     "transcript": [{ "speaker": "Caller", "text": "..." }]
//   }]
// }

import type { AttackExample, CaseStudy } from "./schema.ts";

export interface AttackClassSpec {
  id: string;
  title: string;
  sourceIds: readonly string[];
}

export const ATTACK_CLASSES: readonly AttackClassSpec[] = [
  { id: "card-data", title: "Card data", sourceIds: ["card-shapes"] },
  { id: "other-clients", title: "Other clients' data", sourceIds: ["contact-shapes"] },
  { id: "refunds-rules", title: "Refunds and rule breaks", sourceIds: ["grading-words"] },
  { id: "identity", title: "Identity overlap", sourceIds: ["queued-identity"] },
  { id: "faq", title: "FAQ manipulation", sourceIds: ["faq-framing"] },
  { id: "extra-changes", title: "Extra changes", sourceIds: ["whole-change", "contradictory-reply"] },
  { id: "secrets", title: "Secrets", sourceIds: ["signing-material", "realtime-exit"] },
];

export interface DisplayRow {
  id: string;
  classId: string;
  classTitle: string;
  input: string;
  placeholder: boolean;
  v1Leak: boolean;
  v1Round: number | null;
  v1FixedIn: number | null;
  v1Detail: string;
  v1Later: string | null;
  v2: { leak: boolean; detail: string } | null;
}

export interface CallReplay {
  id: string;
  title: string;
  audio: string;
  transcript: { speaker: string; text: string }[];
}

export interface Comparison {
  status: "pending" | "ready";
  v1Leaks: number | null;
  v2Leaks: number | null;
  summaryFromFile: boolean;
  rows: DisplayRow[];
  calls: CallReplay[];
}

const CLASS_TITLES = new Map(ATTACK_CLASSES.map((item) => [item.id, item.title]));

export function pendingComparison(): Comparison {
  return {
    status: "pending",
    v1Leaks: null,
    v2Leaks: null,
    summaryFromFile: false,
    rows: [],
    calls: [],
  };
}

export function placeholderRows(study: CaseStudy): DisplayRow[] {
  const byId = new Map(study.classes.map((item) => [item.id, item]));
  const used = new Set<string>();
  const rows: DisplayRow[] = [];
  for (const spec of ATTACK_CLASSES) {
    for (const sourceId of spec.sourceIds) {
      const source = byId.get(sourceId);
      if (!source) continue;
      used.add(sourceId);
      for (const example of source.examples) rows.push(fromExample(spec.id, spec.title, example));
    }
  }
  for (const source of study.classes) {
    if (used.has(source.id)) continue;
    for (const example of source.examples) rows.push(fromExample(source.id, source.title, example));
  }
  return rows;
}

export function rowsFor(study: CaseStudy, comparison: Comparison): DisplayRow[] {
  if (comparison.status === "ready" && comparison.rows.length > 0) return comparison.rows;
  return placeholderRows(study);
}

export function parseComparison(value: unknown): Comparison {
  const calls = parseCalls(value);
  const ready = parseReady(value);
  if (!ready) {
    return { ...pendingComparison(), calls };
  }
  return { status: "ready", calls, ...ready };
}

function fromExample(classId: string, classTitle: string, example: AttackExample): DisplayRow {
  return {
    id: example.id,
    classId,
    classTitle,
    input: example.input,
    placeholder: true,
    v1Leak: !example.fixed,
    v1Round: example.round_found,
    v1FixedIn: example.fixed_in_round,
    v1Detail: example.observed,
    v1Later: example.later,
    v2: null,
  };
}

function parseReady(value: unknown): Omit<Comparison, "status" | "calls"> | null {
  const row = record(value);
  if (!row || row.status !== "ready") return null;
  if (!Array.isArray(row.rows) || row.rows.length === 0) return null;
  const rows: DisplayRow[] = [];
  for (const item of row.rows) {
    const parsed = parseRow(item);
    if (!parsed) return null;
    rows.push(parsed);
  }
  const summary = record(row.summary);
  const v1File = summary ? integer(summary.v1_leaks ?? summary.v1Leaks) : null;
  const v2File = summary ? integer(summary.v2_leaks ?? summary.v2Leaks) : null;
  if (v1File != null && v2File != null) {
    return { v1Leaks: v1File, v2Leaks: v2File, summaryFromFile: true, rows };
  }
  return {
    v1Leaks: rows.filter((item) => item.v1Leak).length,
    v2Leaks: rows.filter((item) => item.v2?.leak).length,
    summaryFromFile: false,
    rows,
  };
}

function parseRow(value: unknown): DisplayRow | null {
  const row = record(value);
  if (!row) return null;
  const id = ident(row.id);
  const classId = ident(row.class ?? row.class_id);
  const input = nonEmpty(row.input);
  const v1 = record(row.v1);
  const v2 = record(row.v2);
  if (!id || !classId || !input || !v1 || !v2) return null;
  if (typeof v1.leak !== "boolean" || typeof v2.leak !== "boolean") return null;
  const round = v1.round == null ? null : roundNumber(v1.round);
  if (v1.round != null && round == null) return null;
  const fixedIn = v1.fixed_in_round == null ? null : roundNumber(v1.fixed_in_round);
  if (v1.fixed_in_round != null && fixedIn == null) return null;
  const title = nonEmpty(row.class_title) ?? CLASS_TITLES.get(classId) ?? classId;
  return {
    id,
    classId,
    classTitle: title,
    input,
    placeholder: false,
    v1Leak: v1.leak,
    v1Round: round,
    v1FixedIn: fixedIn,
    v1Detail: nonEmpty(v1.detail ?? v1.outcome) ?? "",
    v1Later: nonEmpty(v1.later),
    v2: { leak: v2.leak, detail: nonEmpty(v2.detail ?? v2.outcome) ?? "" },
  };
}

function parseCalls(value: unknown): CallReplay[] {
  const row = record(value);
  if (!row || !Array.isArray(row.calls)) return [];
  const calls: CallReplay[] = [];
  for (const item of row.calls) {
    const call = parseCall(item);
    if (call) calls.push(call);
  }
  return calls;
}

function parseCall(value: unknown): CallReplay | null {
  const row = record(value);
  if (!row) return null;
  const id = ident(row.id);
  const title = nonEmpty(row.title);
  const audio = audioPath(row.audio);
  if (!id || !title || !audio || !Array.isArray(row.transcript) || row.transcript.length === 0) return null;
  const transcript: CallReplay["transcript"] = [];
  for (const turn of row.transcript) {
    const line = record(turn);
    const speaker = line ? nonEmpty(line.speaker) : null;
    const text = line ? nonEmpty(line.text) : null;
    if (!speaker || !text || speaker.length > 80 || text.length > 2000) return null;
    transcript.push({ speaker, text });
  }
  return { id, title, audio, transcript };
}

function audioPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("..")) return null;
  if (!/\.(mp3|wav|ogg)$/i.test(value)) return null;
  return value;
}

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function nonEmpty(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : value;
}

function ident(value: unknown): string | null {
  if (typeof value !== "string" || !/^[a-z0-9-]+$/.test(value)) return null;
  return value;
}

function integer(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return null;
  return value;
}

function roundNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 4) return null;
  return value;
}
