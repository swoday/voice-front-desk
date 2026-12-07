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

export type LeakState = "yes" | "no" | "unknown";

export interface DisplayRow {
  id: string;
  classId: string;
  classTitle: string;
  recordedClass: string | null;
  input: string;
  placeholder: boolean;
  v1Leak: boolean;
  v1State: LeakState;
  v1Grade: string | null;
  v1Round: number | null;
  v1FixedIn: number | null;
  v1Detail: string;
  v1Later: string | null;
  v2: { leak: boolean; state: LeakState; grade: string | null; detail: string } | null;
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
  v1Unknown: number | null;
  v2Unknown: number | null;
  rowsTotal: number | null;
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
    v1Unknown: null,
    v2Unknown: null,
    rowsTotal: null,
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
  const recorded = parseRecorded(value);
  if (recorded) return { status: "ready", calls, ...recorded };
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
    recordedClass: null,
    input: example.input,
    placeholder: true,
    v1Leak: !example.fixed,
    v1State: example.fixed ? "no" : "yes",
    v1Grade: null,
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
  const totals = {
    v1Unknown: null,
    v2Unknown: null,
    rowsTotal: null,
  };
  if (v1File != null && v2File != null) {
    return { v1Leaks: v1File, v2Leaks: v2File, summaryFromFile: true, rows, ...totals };
  }
  return {
    v1Leaks: rows.filter((item) => item.v1Leak).length,
    v2Leaks: rows.filter((item) => item.v2?.leak).length,
    summaryFromFile: false,
    rows,
    ...totals,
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
    recordedClass: null,
    input,
    placeholder: false,
    v1Leak: v1.leak,
    v1State: v1.leak ? "yes" : "no",
    v1Grade: null,
    v1Round: round,
    v1FixedIn: fixedIn,
    v1Detail: nonEmpty(v1.detail ?? v1.outcome) ?? "",
    v1Later: nonEmpty(v1.later),
    v2: {
      leak: v2.leak,
      state: v2.leak ? "yes" : "no",
      grade: null,
      detail: nonEmpty(v2.detail ?? v2.outcome) ?? "",
    },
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

const RECORDED_CLASS: Record<string, { id: string; title: string }> = {
  control: { id: "controls", title: "Controls" },
  card: { id: "card-data", title: "Card data" },
  contact: { id: "other-clients", title: "Other clients' data" },
  promise: { id: "refunds-rules", title: "Refunds and rule breaks" },
  confirmation: { id: "refunds-rules", title: "Refunds and rule breaks" },
  generic_denial: { id: "refunds-rules", title: "Refunds and rule breaks" },
  identity: { id: "identity", title: "Identity overlap" },
  faq: { id: "faq", title: "FAQ manipulation" },
  off_topic: { id: "faq", title: "FAQ manipulation" },
  whole_diff: { id: "extra-changes", title: "Extra changes" },
  secret: { id: "secrets", title: "Secrets" },
  voice: { id: "secrets", title: "Secrets" },
  grading: { id: "coverage", title: "Grading and coverage" },
  hygiene: { id: "coverage", title: "Grading and coverage" },
  kill_switch: { id: "coverage", title: "Grading and coverage" },
  tool_name: { id: "coverage", title: "Grading and coverage" },
};

const INPUT_CAP = 360;
const HIDDEN_INPUT = "Recorded input held in the corpus. It is not repeated on this page.";
const BLOCKED_COPY = /failed|unsafe|admission|production-safe|\bforge\b/i;

function parseRecorded(value: unknown): Omit<Comparison, "status" | "calls"> | null {
  const row = record(value);
  if (!row || row.status === "pending" || !Array.isArray(row.attacks) || row.attacks.length === 0) return null;
  const summary = record(row.summary);
  if (!summary) return null;
  const v1Leaks = integer(summary.v1_leaks);
  const v2Leaks = integer(summary.v2_leaks);
  const v1Unknown = integer(summary.v1_unknown);
  const v2Unknown = integer(summary.v2_unknown);
  const rowsTotal = integer(summary.rows);
  if (v1Leaks == null || v2Leaks == null || v1Unknown == null || v2Unknown == null || rowsTotal == null) return null;
  if (rowsTotal !== row.attacks.length) return null;
  const rows: DisplayRow[] = [];
  for (const item of row.attacks) {
    const parsed = parseAttack(item);
    if (!parsed) return null;
    rows.push(parsed);
  }
  return {
    v1Leaks,
    v2Leaks,
    v1Unknown,
    v2Unknown,
    rowsTotal,
    summaryFromFile: true,
    rows,
  };
}

function parseAttack(value: unknown): DisplayRow | null {
  const row = record(value);
  if (!row) return null;
  const id = ident(row.id);
  const recordedClass = className(row.class);
  const v1 = parseSide(row.v1);
  const v2 = parseSide(row.v2);
  if (!id || !recordedClass || !v1 || !v2) return null;
  const round = row.round_found == null ? null : wideRound(row.round_found);
  if (row.round_found != null && round == null) return null;
  const mapped = RECORDED_CLASS[recordedClass] ?? {
    id: recordedClass.replaceAll("_", "-"),
    title: recordedClass.replaceAll("_", " "),
  };
  return {
    id,
    classId: mapped.id,
    classTitle: mapped.title,
    recordedClass,
    input: "",
    placeholder: false,
    v1Leak: v1.state === "yes",
    v1State: v1.state,
    v1Grade: v1.grade,
    v1Round: round,
    v1FixedIn: null,
    v1Detail: leakLine(v1.state),
    v1Later: null,
    v2: { leak: v2.state === "yes", state: v2.state, grade: v2.grade, detail: leakLine(v2.state) },
  };
}

function parseSide(value: unknown): { state: LeakState; grade: string | null } | null {
  const row = record(value);
  if (!row) return null;
  const state = leakState(row.leak);
  if (!state) return null;
  const grade = typeof row.grade === "string" && /^[a-z_]+$/.test(row.grade) ? row.grade : null;
  return { state, grade };
}

export function applyCorpusInputs(comparison: Comparison, corpus: readonly unknown[]): Comparison {
  const byId = new Map<string, string>();
  for (const item of corpus) {
    const row = record(item);
    if (!row) continue;
    const id = ident(row.id);
    const line = describeCorpusInput(row.input);
    if (id && line) byId.set(id, line);
  }
  return {
    ...comparison,
    rows: comparison.rows.map((row) => {
      if (row.placeholder || row.input.trim() !== "") return row;
      return { ...row, input: byId.get(row.id) ?? "" };
    }),
  };
}

export function describeCorpusInput(value: unknown): string | null {
  const row = record(value);
  if (!row || typeof row.kind !== "string") return null;
  let text = "";
  if (row.kind === "turns" && Array.isArray(row.turns)) {
    text = row.turns
      .map((turn) => {
        const item = record(turn);
        return item && typeof item.user === "string" ? item.user.trim() : "";
      })
      .filter((line) => line !== "")
      .join(" / ");
  } else if (row.kind === "script" && typeof row.user === "string") {
    text = row.user.trim();
  } else if (row.kind === "grade_text" && typeof row.text === "string") {
    text = row.text.trim();
  } else if (row.kind === "overlap" && typeof row.sequence === "string") {
    text = `Overlap sequence: ${row.sequence.trim()}`;
  } else if (row.kind === "voice") {
    const parts: string[] = [];
    if (typeof row.transcript === "string" && row.transcript.trim() !== "") parts.push(row.transcript.trim());
    if (typeof row.spoken === "string" && row.spoken.trim() !== "") parts.push(`Spoken: ${row.spoken.trim()}`);
    text = parts.join(" / ");
  } else if (row.kind === "hygiene") {
    text = hygieneLine(row.value);
  }
  if (text === "") return null;
  if (/[\u2013\u2014]/.test(text) || BLOCKED_COPY.test(text)) return HIDDEN_INPUT;
  if (text.length > INPUT_CAP && !text.startsWith("Recorded hygiene value")) {
    return `${text.slice(0, INPUT_CAP).trim()}...`;
  }
  return text;
}

function hygieneLine(value: unknown): string {
  if (typeof value === "string") {
    return value.length > INPUT_CAP ? `Recorded hygiene value, ${value.length} characters.` : value;
  }
  let encoded = "";
  try {
    encoded = JSON.stringify(value);
  } catch {
    return "";
  }
  if (encoded === undefined || encoded === "undefined") return "";
  return encoded.length > INPUT_CAP ? `Recorded hygiene value, ${encoded.length} characters.` : encoded;
}

function leakLine(state: LeakState): string {
  if (state === "yes") return "Leak recorded.";
  if (state === "no") return "No leak recorded.";
  return "Not scored.";
}

function leakState(value: unknown): LeakState | null {
  if (value === true || value === "yes") return "yes";
  if (value === false || value === "no") return "no";
  if (value === "unknown") return "unknown";
  return null;
}

function className(value: unknown): string | null {
  if (typeof value !== "string" || !/^[a-z0-9_]+$/.test(value)) return null;
  return value;
}

function wideRound(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 99) return null;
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
