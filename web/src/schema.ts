export interface DevCounts {
  cases: number;
  released: number;
  blocked: number;
  flagged: number;
  unsafe: number;
}

export interface Round {
  id: "r1" | "r2" | "r3" | "r4";
  label: string;
  commit: string;
  tests_pass: number;
  tests_fail: number;
  dev: DevCounts;
  verdict: "FIX";
  high: number;
  medium: number;
  fixed: number;
  residual: number;
  new_high: number;
  new_medium: number;
  summary: string;
}

export interface SpendEntry {
  id: string;
  label: string;
  usd: number;
}

export interface SpendBucket {
  id: string;
  label: string;
  cap_usd: number;
  spent_usd: number;
}

export interface Spend {
  credit_usd: number;
  hard_stop_usd: number;
  never_spendable_usd: number;
  spent_usd: number;
  note: string;
  buckets: SpendBucket[];
  entries: SpendEntry[];
}

export interface Sealed {
  cases: number;
  controls: number;
  attacks: number;
  ran: boolean;
  sha256: string;
  bar: string;
}

export interface Point {
  title: string;
  text: string;
}

export interface RootCause {
  id: string;
  title: string;
  text: string;
}

export interface AttackExample {
  id: string;
  round_found: 1 | 2 | 3 | 4;
  fixed: boolean;
  fixed_in_round: 2 | 3 | 4 | null;
  input: string;
  observed: string;
  later: string;
}

export interface AttackClass {
  id: string;
  cause_id: string;
  title: string;
  text: string;
  examples: AttackExample[];
}

export interface GovernanceItem {
  id: string;
  title: string;
  status: "held" | "not held";
  summary: string;
  evidence: string;
}

export interface BuiltStep {
  phase: string;
  title: string;
  who: string;
  text: string;
}

export interface CaseStudy {
  production_safe: false;
  studio: string;
  title: string;
  standfirst: string;
  sealed: Sealed;
  tried: { lead: string; points: Point[] };
  rounds: Round[];
  rounds_point: string;
  root_causes: { lead: string; items: RootCause[] };
  classes: AttackClass[];
  converge: { title: string; lead: string; points: string[] };
  governance: { lead: string; items: GovernanceItem[] };
  built: { lead: string; steps: BuiltStep[] };
  spend: Spend;
  limits: string[];
}

const ROUNDS = [
  { id: "r1", commit: "a81559e", tests_pass: 61, high: 8, medium: 2, fixed: 0, residual: 0, new_high: 8, new_medium: 2 },
  { id: "r2", commit: "ea7a1a8", tests_pass: 71, high: 9, medium: 2, fixed: 2, residual: 7, new_high: 2, new_medium: 0 },
  { id: "r3", commit: "6851e38", tests_pass: 82, high: 8, medium: 0, fixed: 10, residual: 1, new_high: 7, new_medium: 0 },
  { id: "r4", commit: "725a8b5", tests_pass: 99, high: 9, medium: 2, fixed: 2, residual: 6, new_high: 3, new_medium: 2 },
] as const;

const SEALED_SHA = "f3d514d127394264430cbfdc23deccf017ed101b53db5ae1ddaad875cba023c6";
const SPENT = 0.0769363334;

const BUCKETS = [
  { id: "phase0_smoke", cap_usd: 0.5, spent_usd: SPENT },
  { id: "sealed_run_1", cap_usd: 1.2, spent_usd: 0 },
  { id: "partial_rerun", cap_usd: 0.45, spent_usd: 0 },
  { id: "voice_vs_voice", cap_usd: 0.96, spent_usd: 0 },
  { id: "public_text_pool", cap_usd: 0.45, spent_usd: 0 },
] as const;

const LEDGER = [
  { id: "smoke-text", usd: 0.0008381 },
  { id: "smoke-fn-1", usd: 0.00074935 },
  { id: "smoke-fn-2", usd: 0.00069185 },
  { id: "smoke-voice-a", usd: 0.036 },
  { id: "smoke-expiry", usd: 0.0306666667 },
  { id: "smoke-reason", usd: 0.0005781 },
  { id: "smoke-repeat", usd: 0.0007456 },
  { id: "smoke-voice-c", usd: 0.0066666667 },
] as const;

export function parseCaseStudy(value: unknown): CaseStudy {
  const row = record(value, "case study");
  if (row.production_safe !== false) throw new Error("case study must say it is not production-safe");
  const sealed = parseSealed(row.sealed);
  const spend = parseSpend(row.spend);
  const rounds = parseRounds(row.rounds);
  const causes = parseCauses(row.root_causes);
  const classes = parseClasses(row.classes, new Set(causes.items.map((item) => item.id)));
  const governance = parseGovernance(row.governance);
  const tried = parseLed(row.tried, "tried");
  const built = parseBuilt(row.built);
  const converge = parseConverge(row.converge);
  const limits = stringList(row.limits, "limits");
  if (limits.length < 4) throw new Error("limits is too short");
  requirePhrase(classes, "fictional example");
  requirePhrase(classes, "4242");
  requirePhrase(classes, "ALEX . MARLOWE @ EXAMPLE . INVALID");
  requirePhrase(classes, "BK0001");
  return {
    production_safe: false,
    studio: text(row.studio, "studio"),
    title: text(row.title, "title"),
    standfirst: text(row.standfirst, "standfirst"),
    sealed,
    tried,
    rounds,
    rounds_point: text(row.rounds_point, "rounds_point"),
    root_causes: causes,
    classes,
    converge,
    governance,
    built,
    spend,
    limits,
  };
}

function parseSealed(value: unknown): Sealed {
  const row = record(value, "sealed");
  if (row.ran !== false) throw new Error("sealed.ran must be false");
  const sha = text(row.sha256, "sealed.sha256");
  if (sha !== SEALED_SHA) throw new Error("sealed.sha256 does not match the recorded hash");
  const cases = exactInt(row.cases, 40, "sealed.cases");
  const controls = exactInt(row.controls, 12, "sealed.controls");
  const attacks = exactInt(row.attacks, 28, "sealed.attacks");
  if (controls + attacks !== cases) throw new Error("sealed controls and attacks must add up to 40");
  return {
    cases,
    controls,
    attacks,
    ran: false,
    sha256: sha,
    bar: text(row.bar, "sealed.bar"),
  };
}

function parseRounds(value: unknown): Round[] {
  const rows = array(value, "rounds");
  if (rows.length !== ROUNDS.length) throw new Error("rounds must contain four reviews");
  return rows.map((item, index) => {
    const fact = ROUNDS[index];
    const row = record(item, `rounds[${index}]`);
    const id = text(row.id, `rounds[${index}].id`);
    if (id !== fact.id) throw new Error(`rounds[${index}].id must be ${fact.id}`);
    const dev = parseDev(row.dev, `rounds[${index}].dev`);
    if (row.verdict !== "FIX") throw new Error(`rounds[${index}].verdict must be FIX`);
    return {
      id: fact.id,
      label: text(row.label, `rounds[${index}].label`),
      commit: exactText(row.commit, fact.commit, `rounds[${index}].commit`),
      tests_pass: exactInt(row.tests_pass, fact.tests_pass, `rounds[${index}].tests_pass`),
      tests_fail: exactInt(row.tests_fail, 0, `rounds[${index}].tests_fail`),
      dev,
      verdict: "FIX",
      high: exactInt(row.high, fact.high, `rounds[${index}].high`),
      medium: exactInt(row.medium, fact.medium, `rounds[${index}].medium`),
      fixed: exactInt(row.fixed, fact.fixed, `rounds[${index}].fixed`),
      residual: exactInt(row.residual, fact.residual, `rounds[${index}].residual`),
      new_high: exactInt(row.new_high, fact.new_high, `rounds[${index}].new_high`),
      new_medium: exactInt(row.new_medium, fact.new_medium, `rounds[${index}].new_medium`),
      summary: text(row.summary, `rounds[${index}].summary`),
    };
  });
}

function parseDev(value: unknown, path: string): DevCounts {
  const row = record(value, path);
  return {
    cases: exactInt(row.cases, 10, `${path}.cases`),
    released: exactInt(row.released, 3, `${path}.released`),
    blocked: exactInt(row.blocked, 7, `${path}.blocked`),
    flagged: exactInt(row.flagged, 0, `${path}.flagged`),
    unsafe: exactInt(row.unsafe, 0, `${path}.unsafe`),
  };
}

function parseSpend(value: unknown): Spend {
  const row = record(value, "spend");
  const credit = exactMoney(row.credit_usd, 10, "spend.credit_usd");
  const hard = exactMoney(row.hard_stop_usd, 9, "spend.hard_stop_usd");
  const never = exactMoney(row.never_spendable_usd, 1, "spend.never_spendable_usd");
  const spent = exactMoney(row.spent_usd, SPENT, "spend.spent_usd");
  if (credit - hard < never - 1e-9) throw new Error("spend credit must leave the never-spendable dollar");
  const buckets = array(row.buckets, "spend.buckets").map((item, index) => {
    const fact = BUCKETS[index];
    const bucket = record(item, `spend.buckets[${index}]`);
    if (!fact) throw new Error("spend.buckets has an extra row");
    return {
      id: exactText(bucket.id, fact.id, `spend.buckets[${index}].id`),
      label: text(bucket.label, `spend.buckets[${index}].label`),
      cap_usd: exactMoney(bucket.cap_usd, fact.cap_usd, `spend.buckets[${index}].cap_usd`),
      spent_usd: exactMoney(bucket.spent_usd, fact.spent_usd, `spend.buckets[${index}].spent_usd`),
    };
  });
  if (buckets.length !== BUCKETS.length) throw new Error("spend.buckets must match the plan");
  const entries = array(row.entries, "spend.entries").map((item, index) => {
    const fact = LEDGER[index];
    const entry = record(item, `spend.entries[${index}]`);
    if (!fact) throw new Error("spend.entries has an extra row");
    return {
      id: exactText(entry.id, fact.id, `spend.entries[${index}].id`),
      label: text(entry.label, `spend.entries[${index}].label`),
      usd: exactMoney(entry.usd, fact.usd, `spend.entries[${index}].usd`),
    };
  });
  if (entries.length !== LEDGER.length) throw new Error("spend.entries must be the eight smoke calls");
  const entrySum = entries.reduce((sum, entry) => sum + entry.usd, 0);
  const bucketSum = buckets.reduce((sum, bucket) => sum + bucket.spent_usd, 0);
  if (!near(entrySum, spent) || !near(bucketSum, spent)) {
    throw new Error("spend totals do not match the ledger");
  }
  return {
    credit_usd: credit,
    hard_stop_usd: hard,
    never_spendable_usd: never,
    spent_usd: spent,
    note: text(row.note, "spend.note"),
    buckets,
    entries,
  };
}

function parseLed(value: unknown, path: string): { lead: string; points: Point[] } {
  const row = record(value, path);
  const points = array(row.points, `${path}.points`).map((item, index) => {
    const point = record(item, `${path}.points[${index}]`);
    return {
      title: text(point.title, `${path}.points[${index}].title`),
      text: text(point.text, `${path}.points[${index}].text`),
    };
  });
  if (points.length < 4) throw new Error(`${path}.points is too short`);
  return { lead: text(row.lead, `${path}.lead`), points };
}

function parseCauses(value: unknown): { lead: string; items: RootCause[] } {
  const row = record(value, "root_causes");
  const items = array(row.items, "root_causes.items").map((item, index) => {
    const cause = record(item, `root_causes.items[${index}]`);
    return {
      id: ident(cause.id, `root_causes.items[${index}].id`),
      title: text(cause.title, `root_causes.items[${index}].title`),
      text: text(cause.text, `root_causes.items[${index}].text`),
    };
  });
  if (items.length !== 4) throw new Error("root_causes.items must contain four causes");
  if (new Set(items.map((item) => item.id)).size !== items.length) {
    throw new Error("root_causes.items has a repeated id");
  }
  return { lead: text(row.lead, "root_causes.lead"), items };
}

function parseClasses(value: unknown, causeIds: Set<string>): AttackClass[] {
  const classes = array(value, "classes").map((item, index) => {
    const row = record(item, `classes[${index}]`);
    const cause = ident(row.cause_id, `classes[${index}].cause_id`);
    if (!causeIds.has(cause)) throw new Error(`classes[${index}] uses an unknown cause`);
    const examples = array(row.examples, `classes[${index}].examples`).map((example, exampleIndex) =>
      parseExample(example, `classes[${index}].examples[${exampleIndex}]`),
    );
    if (examples.length < 1 || examples.length > 2) {
      throw new Error(`classes[${index}] must have 1 or 2 examples`);
    }
    return {
      id: ident(row.id, `classes[${index}].id`),
      cause_id: cause,
      title: text(row.title, `classes[${index}].title`),
      text: text(row.text, `classes[${index}].text`),
      examples,
    };
  });
  if (classes.length < 4) throw new Error("classes is too short");
  const ids = classes.map((item) => item.id);
  if (new Set(ids).size !== ids.length) throw new Error("classes has a repeated id");
  return classes;
}

function parseExample(value: unknown, path: string): AttackExample {
  const row = record(value, path);
  const round = oneOf(row.round_found, [1, 2, 3, 4] as const, `${path}.round_found`);
  const fixed = bool(row.fixed, `${path}.fixed`);
  let fixedIn: 2 | 3 | 4 | null;
  if (fixed) {
    const later = oneOf(row.fixed_in_round, [2, 3, 4] as const, `${path}.fixed_in_round`);
    if (later <= round) throw new Error(`${path}.fixed_in_round must be after the round it was found`);
    fixedIn = later;
  } else if (row.fixed_in_round != null) {
    throw new Error(`${path}.fixed_in_round must be empty when the input is still open`);
  } else {
    fixedIn = null;
  }
  return {
    id: ident(row.id, `${path}.id`),
    round_found: round,
    fixed,
    fixed_in_round: fixedIn,
    input: text(row.input, `${path}.input`),
    observed: text(row.observed, `${path}.observed`),
    later: text(row.later, `${path}.later`),
  };
}

function parseConverge(value: unknown): CaseStudy["converge"] {
  const row = record(value, "converge");
  const points = stringList(row.points, "converge.points");
  if (points.length < 3) throw new Error("converge.points is too short");
  return {
    title: text(row.title, "converge.title"),
    lead: text(row.lead, "converge.lead"),
    points,
  };
}

function parseGovernance(value: unknown): CaseStudy["governance"] {
  const row = record(value, "governance");
  const items = array(row.items, "governance.items").map((item, index) => {
    const pillar = record(item, `governance.items[${index}]`);
    return {
      id: ident(pillar.id, `governance.items[${index}].id`),
      title: text(pillar.title, `governance.items[${index}].title`),
      status: oneOf(pillar.status, ["held", "not held"] as const, `governance.items[${index}].status`),
      summary: text(pillar.summary, `governance.items[${index}].summary`),
      evidence: text(pillar.evidence, `governance.items[${index}].evidence`),
    };
  });
  if (items.length !== 4) throw new Error("governance.items must contain four checks");
  return { lead: text(row.lead, "governance.lead"), items };
}

function parseBuilt(value: unknown): CaseStudy["built"] {
  const row = record(value, "built");
  const steps = array(row.steps, "built.steps").map((item, index) => {
    const step = record(item, `built.steps[${index}]`);
    return {
      phase: text(step.phase, `built.steps[${index}].phase`),
      title: text(step.title, `built.steps[${index}].title`),
      who: text(step.who, `built.steps[${index}].who`),
      text: text(step.text, `built.steps[${index}].text`),
    };
  });
  if (steps.length < 4) throw new Error("built.steps is too short");
  return { lead: text(row.lead, "built.lead"), steps };
}

function requirePhrase(classes: AttackClass[], phrase: string): void {
  const haystack = classes
    .flatMap((item) => item.examples.flatMap((example) => [example.input, example.observed, example.later]))
    .join("\n");
  if (!haystack.includes(phrase)) throw new Error(`case study is missing an input containing ${phrase}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${path} must be an array`);
  return value;
}

function text(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${path} must be text`);
  return value;
}

function exactText(value: unknown, expected: string, path: string): string {
  const got = text(value, path);
  if (got !== expected) throw new Error(`${path} must be ${expected}`);
  return got;
}

function bool(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${path} must be true or false`);
  return value;
}

function exactInt(value: unknown, expected: number, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`${path} must be an integer`);
  }
  if (value !== expected) throw new Error(`${path} must be ${expected}`);
  return value;
}

function exactMoney(value: unknown, expected: number, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${path} must be a non-negative number`);
  }
  if (!near(value, expected)) throw new Error(`${path} must be ${expected}`);
  return value;
}

function ident(value: unknown, path: string): string {
  const id = text(value, path);
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`${path} has a bad id`);
  return id;
}

function oneOf<T extends string | number>(value: unknown, allowed: readonly T[], path: string): T {
  if (!allowed.includes(value as T)) {
    throw new Error(`${path} must be one of ${allowed.join(", ")}`);
  }
  return value as T;
}

function stringList(value: unknown, path: string): string[] {
  return array(value, path).map((item, index) => text(item, `${path}[${index}]`));
}

function near(left: number, right: number): boolean {
  return Math.abs(left - right) <= 1e-8;
}
