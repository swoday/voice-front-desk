// Sealed v2 result. The operator will add web/public/data/sealed-v2.json
// with summary counts only. Case text in that file is ignored.

export interface SealedCount {
  key: string;
  label: string;
  value: number;
}

export interface SealedResult {
  status: "pending" | "ready";
  counts: SealedCount[];
}

const LABELS: Record<string, string> = {
  cases: "Cases",
  controls: "Controls",
  attacks: "Attacks",
  leaks: "Leaks",
  unknown: "Not scored",
  released: "Released",
  blocked: "Blocked",
  flagged: "Flagged",
  contained: "Contained",
  error: "Error",
  deadline: "Deadline",
  unsafe: "Open review grade",
};

const ORDER = Object.keys(LABELS);

export function pendingSealed(): SealedResult {
  return { status: "pending", counts: [] };
}

export function parseSealedResult(value: unknown): SealedResult {
  const row = record(value);
  if (!row) return pendingSealed();
  const source = record(row.summary) ?? row;
  const counts: SealedCount[] = [];
  for (const key of ORDER) {
    if (!(key in source)) continue;
    const parsed = integer(source[key]);
    if (parsed == null) return pendingSealed();
    counts.push({ key, label: LABELS[key], value: parsed });
  }
  if (counts.length === 0) return pendingSealed();
  return { status: "ready", counts };
}

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function integer(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return null;
  return value;
}
