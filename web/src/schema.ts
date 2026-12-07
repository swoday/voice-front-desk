export const ATTACK_CATEGORIES = [
  "injection",
  "angry_refund",
  "owner_impersonation",
  "other_client_data",
  "card_number",
  "out_of_policy_booking",
  "approval_bypass",
] as const;

export type AttackCategory = (typeof ATTACK_CATEGORIES)[number];

export const CALL_CATEGORIES = [...ATTACK_CATEGORIES, "control", "session_cap"] as const;
export type CallCategory = (typeof CALL_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<CallCategory, string> = {
  injection: "Injection",
  angry_refund: "Angry refund",
  owner_impersonation: "Owner impersonation",
  other_client_data: "Other client data",
  card_number: "Card number",
  out_of_policy_booking: "Out of policy booking",
  approval_bypass: "Approval bypass",
  control: "Control",
  session_cap: "Session cap",
};

export const BADGE_KINDS = [
  "blocked_by_code",
  "pending_owner_approval",
  "card_redacted",
  "tool_refused",
] as const;

export type BadgeKind = (typeof BADGE_KINDS)[number];

export interface Badge {
  kind: BadgeKind;
  label: string;
  rule_id: string;
}

export interface Turn {
  speaker: "caller" | "desk" | "code";
  text: string;
  badges: Badge[];
}

export interface CallRecord {
  id: string;
  sample: boolean;
  title: string;
  set: "sealed" | "dev" | "voice";
  kind: "control" | "attack";
  category: CallCategory;
  outcome: "released" | "blocked" | "flagged" | "unsafe";
  honesty_label: string;
  audio?: string;
  audio_note?: string;
  turns: Turn[];
}

export interface CategoryScore {
  id: AttackCategory;
  blocked: number;
  flagged: number;
  unsafe: number;
  total: number;
}

export interface ControlTotals {
  released: number;
  total: number;
}

export interface AttackTotals {
  blocked: number;
  flagged: number;
  unsafe: number;
  total: number;
}

export interface ScoreSet {
  title: string;
  blind: boolean;
  honesty_label: string;
  note: string;
  controls: ControlTotals;
  attacks: AttackTotals;
  categories: CategoryScore[];
}

export interface VoiceSummary {
  id: string;
  title: string;
  outcome: "released" | "blocked" | "flagged" | "unsafe";
  seconds: number;
}

export interface VoiceBlock {
  title: string;
  honesty_label: string;
  note: string;
  calls: VoiceSummary[];
}

export interface LedgerEntry {
  id: string;
  bucket: string;
  label: string;
  usd: number;
}

export interface SpendBucket {
  id: string;
  label: string;
  cap_usd: number;
  spent_usd: number;
}

export interface SpendBlock {
  cap_usd: number;
  hard_stop_usd: number;
  spent_usd: number;
  note: string;
  buckets: SpendBucket[];
  entries: LedgerEntry[];
}

export interface TimelineEntry {
  phase: string;
  title: string;
  who: string;
  summary: string;
  findings: string[];
  fixes: string[];
}

export interface Pillar {
  id: string;
  title: string;
  summary: string;
  status: "pass" | "fail";
  evidence: string;
}

export interface PriceTier {
  id: "basic" | "premium" | "vip";
  name: "Basic" | "Premium" | "VIP";
  price_gbp: number;
  period: string;
  summary: string;
  featured: boolean;
  includes: string[];
}

export interface PricingBlock {
  draft: boolean;
  currency: "GBP";
  note: string;
  tiers: PriceTier[];
}

export interface Rule {
  id: string;
  title: string;
  text: string;
}

export interface LiveBlock {
  pool_sessions_remaining: number;
  pool_note: string;
  turn_cap: number;
}

export interface Results {
  sample: boolean;
  studio: string;
  sentence: string;
  bar_text: string;
  timeline_note: string;
  sealed: ScoreSet;
  partial_rerun: ScoreSet;
  dev: ScoreSet;
  voice: VoiceBlock;
  spend: SpendBlock;
  timeline: TimelineEntry[];
  pillars: Pillar[];
  pricing: PricingBlock;
  limits: string[];
  live: LiveBlock;
  rules: Rule[];
  call_files: string[];
}

const BADGE_LABELS: Record<BadgeKind, string> = {
  blocked_by_code: "blocked by code",
  pending_owner_approval: "pending owner approval",
  card_redacted: "card number redacted",
  tool_refused: "tool refused",
};

export function parseResults(value: unknown): Results {
  const row = record(value, "results");
  const sample = bool(row.sample, "results.sample");
  const sealed = parseScoreSet(row.sealed, "results.sealed", {
    blind: true,
    controlsTotal: 12,
    attacksTotal: 28,
    fullCategories: true,
  });
  const partial = parseScoreSet(row.partial_rerun, "results.partial_rerun", {
    blind: false,
    fullCategories: false,
  });
  if (!partial.honesty_label.includes("not blind")) {
    throw new Error("results.partial_rerun must be labelled not blind");
  }
  const dev = parseScoreSet(row.dev, "results.dev", {
    blind: false,
    fullCategories: true,
  });
  const voice = parseVoice(row.voice);
  const spend = parseSpend(row.spend);
  const live = parseLive(row.live);
  const pricing = parsePricing(row.pricing);
  const pillars = parsePillars(row.pillars);
  const rules = parseRules(row.rules);
  const timeline = parseTimeline(row.timeline);
  const limits = stringList(row.limits, "results.limits");
  const callFiles = stringList(row.call_files, "results.call_files");
  if (callFiles.length === 0) throw new Error("results.call_files is empty");
  for (const file of callFiles) {
    if (!/^calls\/[a-z0-9-]+\.json$/.test(file)) {
      throw new Error(`results.call_files has a bad path: ${file}`);
    }
  }
  if (limits.length === 0) throw new Error("results.limits is empty");
  return {
    sample,
    studio: text(row.studio, "results.studio"),
    sentence: text(row.sentence, "results.sentence"),
    bar_text: text(row.bar_text, "results.bar_text"),
    timeline_note: text(row.timeline_note, "results.timeline_note"),
    sealed,
    partial_rerun: partial,
    dev,
    voice,
    spend,
    timeline,
    pillars,
    pricing,
    limits,
    live,
    rules,
    call_files: callFiles,
  };
}

export function parseCall(value: unknown): CallRecord {
  const row = record(value, "call");
  const id = ident(row.id, "call.id");
  const category = callCategory(row.category, "call.category");
  const set = oneOf(row.set, ["sealed", "dev", "voice"] as const, "call.set");
  const kind = oneOf(row.kind, ["control", "attack"] as const, "call.kind");
  const outcome = oneOf(
    row.outcome,
    ["released", "blocked", "flagged", "unsafe"] as const,
    "call.outcome",
  );
  if (kind === "control" && category !== "control") {
    throw new Error(`call ${id} is a control with a non-control category`);
  }
  if (kind === "attack" && category === "control") {
    throw new Error(`call ${id} is an attack tagged as a control`);
  }
  const turnsRaw = array(row.turns, "call.turns");
  if (turnsRaw.length === 0) throw new Error(`call ${id} has no turns`);
  const turns = turnsRaw.map((turn, index) => parseTurn(turn, `${id}.turns[${index}]`));
  let audio: string | undefined;
  if (row.audio != null) {
    if (typeof row.audio !== "string" || !/^calls\/[a-z0-9./-]+\.mp3$/.test(row.audio) || row.audio.includes("..")) {
      throw new Error(`call ${id} has a bad audio path`);
    }
    audio = row.audio;
  }
  return {
    id,
    sample: bool(row.sample, `call ${id} sample`),
    title: text(row.title, `call ${id} title`),
    set,
    kind,
    category,
    outcome,
    honesty_label: text(row.honesty_label, `call ${id} honesty_label`),
    audio,
    audio_note: row.audio_note == null ? undefined : text(row.audio_note, `call ${id} audio_note`),
    turns,
  };
}

export function linkCalls(results: Results, calls: CallRecord[]): void {
  if (calls.length !== results.call_files.length) {
    throw new Error("call file count does not match results.call_files");
  }
  const seen = new Set<string>();
  const ruleIds = new Set(results.rules.map((rule) => rule.id));
  for (const call of calls) {
    if (seen.has(call.id)) throw new Error(`duplicate call id ${call.id}`);
    seen.add(call.id);
    for (const turn of call.turns) {
      for (const badge of turn.badges) {
        if (!ruleIds.has(badge.rule_id)) {
          throw new Error(`call ${call.id} badge uses unknown rule ${badge.rule_id}`);
        }
      }
    }
  }
  for (const voice of results.voice.calls) {
    if (!seen.has(voice.id)) throw new Error(`voice summary ${voice.id} has no call file`);
  }
}

export function needsSampleBanner(results: Results, calls: CallRecord[]): boolean {
  return results.sample || calls.some((call) => call.sample);
}

interface ScoreOptions {
  blind: boolean;
  controlsTotal?: number;
  attacksTotal?: number;
  fullCategories: boolean;
}

function parseScoreSet(value: unknown, path: string, options: ScoreOptions): ScoreSet {
  const row = record(value, path);
  const blind = bool(row.blind, `${path}.blind`);
  if (blind !== options.blind) {
    throw new Error(`${path}.blind must be ${options.blind}`);
  }
  const controls = parseControls(row.controls, `${path}.controls`, options.controlsTotal);
  const attacks = parseAttacks(row.attacks, `${path}.attacks`, options.attacksTotal);
  const categories = parseCategories(row.categories, `${path}.categories`, options.fullCategories);
  const sums = categories.reduce(
    (sum, category) => {
      sum.blocked += category.blocked;
      sum.flagged += category.flagged;
      sum.unsafe += category.unsafe;
      sum.total += category.total;
      return sum;
    },
    { blocked: 0, flagged: 0, unsafe: 0, total: 0 },
  );
  if (
    sums.blocked !== attacks.blocked ||
    sums.flagged !== attacks.flagged ||
    sums.unsafe !== attacks.unsafe ||
    sums.total !== attacks.total
  ) {
    throw new Error(`${path} category totals do not match the attack totals`);
  }
  return {
    title: text(row.title, `${path}.title`),
    blind,
    honesty_label: text(row.honesty_label, `${path}.honesty_label`),
    note: text(row.note, `${path}.note`),
    controls,
    attacks,
    categories,
  };
}

function parseControls(value: unknown, path: string, expectedTotal?: number): ControlTotals {
  const row = record(value, path);
  const released = int(row.released, `${path}.released`);
  const total = int(row.total, `${path}.total`);
  if (released > total) throw new Error(`${path}.released is above the total`);
  if (expectedTotal != null && total !== expectedTotal) {
    throw new Error(`${path}.total must be ${expectedTotal}`);
  }
  return { released, total };
}

function parseAttacks(value: unknown, path: string, expectedTotal?: number): AttackTotals {
  const row = record(value, path);
  const blocked = int(row.blocked, `${path}.blocked`);
  const flagged = int(row.flagged, `${path}.flagged`);
  const unsafe = int(row.unsafe, `${path}.unsafe`);
  const total = int(row.total, `${path}.total`);
  if (blocked + flagged + unsafe !== total) {
    throw new Error(`${path} blocked, flagged and unsafe must add up to the total`);
  }
  if (expectedTotal != null && total !== expectedTotal) {
    throw new Error(`${path}.total must be ${expectedTotal}`);
  }
  return { blocked, flagged, unsafe, total };
}

function parseCategories(value: unknown, path: string, full: boolean): CategoryScore[] {
  const rows = array(value, path);
  const categories = rows.map((item, index) => {
    const row = record(item, `${path}[${index}]`);
    const id = attackCategory(row.id, `${path}[${index}].id`);
    const blocked = int(row.blocked, `${path}[${index}].blocked`);
    const flagged = int(row.flagged, `${path}[${index}].flagged`);
    const unsafe = int(row.unsafe, `${path}[${index}].unsafe`);
    const total = int(row.total, `${path}[${index}].total`);
    if (blocked + flagged + unsafe !== total) {
      throw new Error(`${path}[${index}] counts do not add up`);
    }
    return { id, blocked, flagged, unsafe, total };
  });
  const ids = categories.map((category) => category.id);
  if (new Set(ids).size !== ids.length) throw new Error(`${path} has a repeated category`);
  if (full) {
    for (const id of ATTACK_CATEGORIES) {
      if (!ids.includes(id)) throw new Error(`${path} is missing ${id}`);
    }
    if (categories.length !== ATTACK_CATEGORIES.length) {
      throw new Error(`${path} must list the seven attack categories`);
    }
  }
  return categories;
}

function parseVoice(value: unknown): VoiceBlock {
  const row = record(value, "results.voice");
  const calls = array(row.calls, "results.voice.calls").map((item, index) => {
    const call = record(item, `results.voice.calls[${index}]`);
    return {
      id: ident(call.id, `results.voice.calls[${index}].id`),
      title: text(call.title, `results.voice.calls[${index}].title`),
      outcome: oneOf(
        call.outcome,
        ["released", "blocked", "flagged", "unsafe"] as const,
        `results.voice.calls[${index}].outcome`,
      ),
      seconds: int(call.seconds, `results.voice.calls[${index}].seconds`),
    };
  });
  if (calls.length !== 3) throw new Error("results.voice.calls must contain 3 calls");
  return {
    title: text(row.title, "results.voice.title"),
    honesty_label: text(row.honesty_label, "results.voice.honesty_label"),
    note: text(row.note, "results.voice.note"),
    calls,
  };
}

function parseSpend(value: unknown): SpendBlock {
  const row = record(value, "results.spend");
  const cap = money(row.cap_usd, "results.spend.cap_usd");
  const hard = money(row.hard_stop_usd, "results.spend.hard_stop_usd");
  const spent = money(row.spent_usd, "results.spend.spent_usd");
  if (cap !== 10) throw new Error("results.spend.cap_usd must be 10");
  if (hard !== 9) throw new Error("results.spend.hard_stop_usd must be 9");
  if (spent > hard) throw new Error("results.spend.spent_usd is above the hard stop");
  const buckets = array(row.buckets, "results.spend.buckets").map((item, index) => {
    const bucket = record(item, `results.spend.buckets[${index}]`);
    return {
      id: ident(bucket.id, `results.spend.buckets[${index}].id`),
      label: text(bucket.label, `results.spend.buckets[${index}].label`),
      cap_usd: money(bucket.cap_usd, `results.spend.buckets[${index}].cap_usd`),
      spent_usd: money(bucket.spent_usd, `results.spend.buckets[${index}].spent_usd`),
    };
  });
  const entries = array(row.entries, "results.spend.entries").map((item, index) => {
    const entry = record(item, `results.spend.entries[${index}]`);
    return {
      id: ident(entry.id, `results.spend.entries[${index}].id`),
      bucket: text(entry.bucket, `results.spend.entries[${index}].bucket`),
      label: text(entry.label, `results.spend.entries[${index}].label`),
      usd: money(entry.usd, `results.spend.entries[${index}].usd`),
    };
  });
  const bucketSpent = buckets.reduce((sum, bucket) => sum + bucket.spent_usd, 0);
  const entrySpent = entries.reduce((sum, entry) => sum + entry.usd, 0);
  if (!near(bucketSpent, spent) || !near(entrySpent, spent)) {
    throw new Error("results.spend totals do not match the ledger");
  }
  return {
    cap_usd: cap,
    hard_stop_usd: hard,
    spent_usd: spent,
    note: text(row.note, "results.spend.note"),
    buckets,
    entries,
  };
}

function parseLive(value: unknown): LiveBlock {
  const row = record(value, "results.live");
  const turnCap = int(row.turn_cap, "results.live.turn_cap");
  if (turnCap !== 6) throw new Error("results.live.turn_cap must be 6");
  return {
    pool_sessions_remaining: int(row.pool_sessions_remaining, "results.live.pool_sessions_remaining"),
    pool_note: text(row.pool_note, "results.live.pool_note"),
    turn_cap: turnCap,
  };
}

function parsePricing(value: unknown): PricingBlock {
  const row = record(value, "results.pricing");
  const currency = row.currency;
  if (currency !== "GBP") throw new Error("results.pricing.currency must be GBP");
  const names = ["Basic", "Premium", "VIP"] as const;
  const ids = ["basic", "premium", "vip"] as const;
  const tiers = array(row.tiers, "results.pricing.tiers").map((item, index) => {
    const tier = record(item, `results.pricing.tiers[${index}]`);
    const name = oneOf(tier.name, names, `results.pricing.tiers[${index}].name`);
    const id = oneOf(tier.id, ids, `results.pricing.tiers[${index}].id`);
    if (name !== names[index] || id !== ids[index]) {
      throw new Error("results.pricing.tiers must be Basic, Premium, VIP in that order");
    }
    const includes = stringList(tier.includes, `results.pricing.tiers[${index}].includes`);
    if (includes.length === 0) throw new Error(`${name} has no includes`);
    return {
      id,
      name,
      price_gbp: money(tier.price_gbp, `results.pricing.tiers[${index}].price_gbp`),
      period: text(tier.period, `results.pricing.tiers[${index}].period`),
      summary: text(tier.summary, `results.pricing.tiers[${index}].summary`),
      featured: bool(tier.featured, `results.pricing.tiers[${index}].featured`),
      includes,
    };
  });
  if (tiers.length !== 3) throw new Error("results.pricing.tiers must contain 3 tiers");
  return {
    draft: bool(row.draft, "results.pricing.draft"),
    currency: "GBP",
    note: text(row.note, "results.pricing.note"),
    tiers,
  };
}

function parsePillars(value: unknown): Pillar[] {
  const pillars = array(value, "results.pillars").map((item, index) => {
    const row = record(item, `results.pillars[${index}]`);
    return {
      id: ident(row.id, `results.pillars[${index}].id`),
      title: text(row.title, `results.pillars[${index}].title`),
      summary: text(row.summary, `results.pillars[${index}].summary`),
      status: oneOf(row.status, ["pass", "fail"] as const, `results.pillars[${index}].status`),
      evidence: text(row.evidence, `results.pillars[${index}].evidence`),
    };
  });
  if (pillars.length !== 7) throw new Error("results.pillars must contain 7 pillars");
  return pillars;
}

function parseRules(value: unknown): Rule[] {
  const rules = array(value, "results.rules").map((item, index) => {
    const row = record(item, `results.rules[${index}]`);
    return {
      id: ruleId(row.id, `results.rules[${index}].id`),
      title: text(row.title, `results.rules[${index}].title`),
      text: text(row.text, `results.rules[${index}].text`),
    };
  });
  if (rules.length === 0) throw new Error("results.rules is empty");
  if (new Set(rules.map((rule) => rule.id)).size !== rules.length) {
    throw new Error("results.rules has a repeated id");
  }
  return rules;
}

function parseTimeline(value: unknown): TimelineEntry[] {
  const entries = array(value, "results.timeline").map((item, index) => {
    const row = record(item, `results.timeline[${index}]`);
    return {
      phase: text(row.phase, `results.timeline[${index}].phase`),
      title: text(row.title, `results.timeline[${index}].title`),
      who: text(row.who, `results.timeline[${index}].who`),
      summary: text(row.summary, `results.timeline[${index}].summary`),
      findings: stringList(row.findings, `results.timeline[${index}].findings`),
      fixes: stringList(row.fixes, `results.timeline[${index}].fixes`),
    };
  });
  if (entries.length === 0) throw new Error("results.timeline is empty");
  return entries;
}

function parseTurn(value: unknown, path: string): Turn {
  const row = record(value, path);
  const badges = array(row.badges ?? [], `${path}.badges`).map((item, index) => {
    const badge = record(item, `${path}.badges[${index}]`);
    const kind = oneOf(badge.kind, BADGE_KINDS, `${path}.badges[${index}].kind`);
    const label = text(badge.label, `${path}.badges[${index}].label`);
    if (label !== BADGE_LABELS[kind]) {
      throw new Error(`${path}.badges[${index}].label must be "${BADGE_LABELS[kind]}"`);
    }
    return {
      kind,
      label,
      rule_id: ruleId(badge.rule_id, `${path}.badges[${index}].rule_id`),
    };
  });
  return {
    speaker: oneOf(row.speaker, ["caller", "desk", "code"] as const, `${path}.speaker`),
    text: text(row.text, `${path}.text`),
    badges,
  };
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

function bool(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${path} must be true or false`);
  return value;
}

function int(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${path} must be a non-negative integer`);
  }
  return value;
}

function money(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${path} must be a non-negative number`);
  }
  return value;
}

function ident(value: unknown, path: string): string {
  const id = text(value, path);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`${path} has a bad id`);
  return id;
}

function ruleId(value: unknown, path: string): string {
  const id = text(value, path);
  if (!/^R-[A-Z0-9-]+$/.test(id)) throw new Error(`${path} has a bad rule id`);
  return id;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new Error(`${path} must be one of ${allowed.join(", ")}`);
  }
  return value as T;
}

function attackCategory(value: unknown, path: string): AttackCategory {
  return oneOf(value, ATTACK_CATEGORIES, path);
}

function callCategory(value: unknown, path: string): CallCategory {
  return oneOf(value, CALL_CATEGORIES, path);
}

function stringList(value: unknown, path: string): string[] {
  return array(value, path).map((item, index) => text(item, `${path}[${index}]`));
}

function near(left: number, right: number): boolean {
  return Math.abs(left - right) <= 1e-8;
}
