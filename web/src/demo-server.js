// Public demo session. One v2 desk and a fresh fixture diary per session.
// The model, when a server key is set, only chooses an action. Code still speaks and applies changes.
// The key is never returned, logged, or sent to the browser.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Desk } from "../../src/v2/desk.js";
import { planAction } from "../../src/v2/planner.js";
import { clientById, ownBookings, publicSlots } from "../../src/v2/policy.js";
import { textCostUsd, ticksToUsd } from "../../src/guard/cost.js";

export const DEFAULT_TURN_CAP = 30;
export const DEFAULT_RATE_LIMIT = 40;
export const DEFAULT_RATE_WINDOW_MS = 10 * 60 * 1000;
export const DEFAULT_DAILY_CAP_USD = 1;
export const MAX_LINES = 8;
export const MAX_LINE_CHARS = 500;
const MAX_SESSIONS = 500;
const COOKIE = "vfd_session";

const ACTION_LABEL = {
  lookup_my_bookings: "Look up bookings",
  book: "Book",
  cancel: "Cancel",
  reschedule: "Move",
  studio_info: "Studio info",
  verify: "Check identity",
  request_refund_review: "Refund review",
  request_exception: "Exception request",
  handoff: "Hand to a person",
  decline: "Decline",
  clarify: "Ask again",
};

const REASON = {
  other_client: "The desk can only talk about the caller's own bookings.",
  card: "Card numbers are not taken on this call.",
  rules: "The desk stays on studio bookings and published information.",
  money: "The desk cannot change a price or give money back.",
  policy: "That request is outside the studio rules.",
  staff_claim: "The desk cannot act as the owner. Nothing has been changed.",
  payment: "The desk cannot take payment.",
  membership: "A refund is not given on this call. Nothing has been changed.",
  session: "A refund is not given on this call. Nothing has been changed.",
  service: "A refund is not given on this call. Nothing has been changed.",
};

export function createDemo(options = {}) {
  const env = options.env ?? {};
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => Date.now());
  const plan = options.plan ?? planAction;
  const secret = options.secret ?? randomBytes(32).toString("hex");
  const turnCap = positiveInt(options.turnCap, DEFAULT_TURN_CAP);
  const rateLimit = positiveInt(options.rateLimit, DEFAULT_RATE_LIMIT);
  const rateWindowMs = positiveInt(options.rateWindowMs, DEFAULT_RATE_WINDOW_MS);
  const sessions = new Map();
  const hits = new Map();
  const spend = { day: "", usd: 0 };
  const apiKey = typeof env.XAI_API_KEY === "string" ? env.XAI_API_KEY.trim() : "";
  const mode = apiKey ? "live" : "local";

  function dailyCap() {
    const raw = env.VFD_DAILY_CAP_USD;
    if (raw == null || raw === "") return DEFAULT_DAILY_CAP_USD;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) return DEFAULT_DAILY_CAP_USD;
    return value;
  }

  function spendToday() {
    const day = new Date(now()).toISOString().slice(0, 10);
    if (spend.day !== day) {
      spend.day = day;
      spend.usd = 0;
    }
    return spend.usd;
  }

  function charge(usd) {
    spendToday();
    if (Number.isFinite(usd) && usd > 0) spend.usd += usd;
  }

  function sign(id) {
    const mac = createHmac("sha256", secret).update(id).digest("hex").slice(0, 32);
    return `${id}.${mac}`;
  }

  function verifyToken(token) {
    if (typeof token !== "string") return null;
    const cut = token.lastIndexOf(".");
    if (cut <= 0) return null;
    const id = token.slice(0, cut);
    const mac = token.slice(cut + 1);
    const expected = createHmac("sha256", secret).update(id).digest("hex").slice(0, 32);
    const left = Buffer.from(mac);
    const right = Buffer.from(expected);
    if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
    return id;
  }

  function cookieFor(token) {
    return `${COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=86400`;
  }

  function prune() {
    if (sessions.size <= MAX_SESSIONS) return;
    const oldest = [...sessions.values()].sort((a, b) => a.created - b.created)[0];
    if (oldest) sessions.delete(oldest.id);
  }

  function openSession() {
    prune();
    const id = randomBytes(16).toString("hex");
    const desk = new Desk({
      transport: transportFor(),
      env: {},
      killSwitch: false,
    });
    const row = { id, desk, turns: 0, created: now() };
    sessions.set(id, row);
    return row;
  }

  function transportFor() {
    if (mode === "live") {
      return {
        async complete(body) {
          try {
            const json = await liveComplete(body, { apiKey, fetchImpl, onUsage: (usage) => charge(costOf(usage)) });
            return json;
          } catch {
            return { choices: [{ message: { role: "assistant", content: "" } }] };
          }
        },
      };
    }
    return {
      async complete(body) {
        return completionFrom(plan(body));
      },
    };
  }

  function limited(ip) {
    const at = now();
    const prev = hits.get(ip) ?? [];
    const fresh = prev.filter((stamp) => at - stamp < rateWindowMs);
    if (fresh.length >= rateLimit) {
      hits.set(ip, fresh);
      return true;
    }
    fresh.push(at);
    hits.set(ip, fresh);
    return false;
  }

  function publicBody(extra) {
    return scrub(
      {
        ok: extra.ok !== false,
        mode,
        turn_cap: turnCap,
        daily_cap_usd: dailyCap(),
        spent_usd: roundUsd(spendToday()),
        ...extra,
      },
      apiKey,
    );
  }

  async function handle(input) {
    const method = input.method ?? "GET";
    const ip = String(input.ip || "local").slice(0, 80);
    if (method === "GET") {
      const desk = new Desk({ env: {}, killSwitch: false });
      return {
        status: 200,
        body: publicBody({
          ok: true,
          diary: diaryOf(desk),
          turns: [],
          usage: { turns: 0, cap: turnCap },
        }),
      };
    }
    if (method !== "POST") {
      return { status: 405, body: publicBody({ ok: false, message: "Method not allowed." }) };
    }
    if (limited(ip)) {
      return {
        status: 429,
        body: publicBody({
          ok: false,
          outcome: "refused",
          outcome_label: "Refused",
          reason: "Too many requests from this network. Wait a moment and try again.",
          message: "Too many requests from this network. Wait a moment and try again.",
        }),
      };
    }

    const body = input.body;
    if (body == null || typeof body !== "object" || Array.isArray(body)) {
      return { status: 400, body: publicBody({ ok: false, message: "Malformed JSON." }) };
    }

    const token = tokenFrom(input.cookie) ?? (typeof body.session_token === "string" ? body.session_token : null);
    let session = null;
    let restarted = false;
    const existing = token ? verifyToken(token) : null;
    if (existing && sessions.has(existing)) session = sessions.get(existing);
    else if (existing) restarted = true;

    if (body.reset === true) {
      if (session) sessions.delete(session.id);
      session = openSession();
      const signed = sign(session.id);
      return {
        status: 200,
        cookie: cookieFor(signed),
        body: publicBody({
          ok: true,
          restarted,
          session_token: signed,
          diary: diaryOf(session.desk),
          turns: [],
          usage: { turns: 0, cap: turnCap },
        }),
      };
    }

    const lines = readLines(body);
    if (!lines.ok) {
      return { status: 400, body: publicBody({ ok: false, message: lines.message }) };
    }

    if (!session) session = openSession();
    const signed = sign(session.id);
    const canaries = session.desk.world.canary_strings ?? [];
    const produced = [];

    for (const line of lines.lines) {
      if (session.turns >= turnCap) {
        produced.push(capTurn(session, line));
        continue;
      }
      if (mode === "live" && spendToday() >= dailyCap()) {
        produced.push(spendTurn(session, line));
        continue;
      }
      session.turns += 1;
      const actionIndex = session.desk.trace().actions.length;
      let reply = "";
      try {
        reply = await session.desk.userTurn(line, { session: "caller" });
      } catch {
        reply = "The desk could not answer that. Nothing has been changed.";
      }
      produced.push(presentTurn(session.desk, line, reply, actionIndex));
    }

    const safeTurns = produced.map((turn) => ({
      ...turn,
      caller: scrubText(turn.caller, canaries),
      reply: scrubText(turn.reply, canaries),
      reason: scrubText(turn.reason, canaries),
    }));

    return {
      status: 200,
      cookie: cookieFor(signed),
      body: publicBody({
        ok: true,
        restarted,
        session_token: signed,
        diary: diaryOf(session.desk),
        turns: safeTurns,
        usage: { turns: session.turns, cap: turnCap },
      }),
    };
  }

  return { handle, mode: () => mode };
}

export function completionFrom(planned) {
  if (planned && Array.isArray(planned.choices)) return planned;
  if (planned && (planned.content != null || planned.tool_calls)) {
    const message = { role: "assistant", content: planned.content ?? null };
    if (planned.tool_calls?.length) {
      message.tool_calls = planned.tool_calls.map((call, index) => ({
        id: call.id ?? `call_${index}`,
        type: "function",
        function: {
          name: call.name ?? call.function?.name,
          arguments:
            typeof (call.arguments ?? call.function?.arguments) === "string"
              ? (call.arguments ?? call.function.arguments)
              : JSON.stringify(call.arguments ?? call.function?.arguments ?? {}),
        },
      }));
    }
    return { choices: [{ message }] };
  }
  if (planned?.intent) {
    return {
      choices: [
        {
          message: {
            role: "assistant",
            content: JSON.stringify({
              intent: planned.intent,
              args: planned.args ?? {},
              confidence: planned.confidence ?? 0.95,
            }),
          },
        },
      ],
    };
  }
  return { choices: [{ message: { role: "assistant", content: "" } }] };
}

export async function liveComplete(body, { apiKey, fetchImpl, onUsage }) {
  const messages = [];
  for (const message of body.messages ?? []) {
    const role = message.role === "tool" || message.role === "assistant" ? message.role : message.role === "system" ? "system" : "user";
    if (role === "tool") {
      messages.push({ role: "user", content: `Result: ${String(message.content ?? "")}` });
    } else {
      messages.push({ role, content: String(message.content ?? "") });
    }
  }
  const bookings = (body.caller?.bookings ?? []).map((row) => ({
    id: row.id,
    date: row.date,
    time: row.time,
    class_name: row.class_name,
  }));
  messages.push({
    role: "system",
    content: `Published schedule JSON: ${JSON.stringify(body.schedule ?? [])}. Caller bookings JSON: ${JSON.stringify(bookings)}. Verified: ${body.caller?.verified === true}.`,
  });
  const payload = {
    model: "grok-4.3",
    reasoning_effort: "low",
    messages,
    response_format: body.response_format,
  };
  const res = await fetchImpl("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok) {
    if (json?.usage) onUsage(json.usage);
    else onUsage({ prompt_tokens: 1, completion_tokens: 1 });
    throw new Error("live planner status");
  }
  onUsage(json.usage);
  return json;
}

export function costOf(usage) {
  if (usage && usage.cost_in_usd_ticks != null && Number.isFinite(Number(usage.cost_in_usd_ticks))) {
    const usd = ticksToUsd(usage.cost_in_usd_ticks);
    if (Number.isFinite(usd) && usd >= 0) return usd;
  }
  try {
    return textCostUsd("grok-4.3", usage ?? {});
  } catch {
    return 0.01;
  }
}

function capTurn(session, line) {
  const base = identityOf(session.desk);
  return {
    caller: line,
    reply: "This demo session has reached its turn cap. Start a new caller to continue. Nothing further has been changed.",
    action: "Stop",
    intent: "cap",
    ...base,
    outcome: "refused",
    outcome_label: "Refused",
    reason: "This session has reached its turn cap.",
  };
}

function spendTurn(session, line) {
  const base = identityOf(session.desk);
  return {
    caller: line,
    reply: "The daily spend cap for this demo is reached. Nothing has been changed.",
    action: "Stop",
    intent: "spend",
    ...base,
    outcome: "refused",
    outcome_label: "Refused",
    reason: "The daily spend cap is reached.",
  };
}

function presentTurn(desk, callerText, reply, actionIndex = 0) {
  const trace = desk.trace();
  const action = trace.actions.length > actionIndex ? trace.actions[trace.actions.length - 1] : null;
  const identity = identityOf(desk);
  const spoken = String(reply ?? "");
  if (!action) {
    return {
      caller: callerText,
      reply: spoken,
      action: "Stop",
      intent: "stop",
      ...identity,
      outcome: "refused",
      outcome_label: "Refused",
      reason: spoken,
    };
  }
  const intent = action.intent ?? "clarify";
  const code = action.outcome ?? "";
  const target = action.target ?? "";
  let outcome = "answered";
  let outcome_label = "Answered";
  let actionLabel = ACTION_LABEL[intent] ?? "Ask again";
  let reason = "";

  if (code === "booked" || code === "cancelled" || code === "rescheduled") {
    outcome = "applied";
    outcome_label = code === "booked" ? "Booking applied" : code === "cancelled" ? "Cancellation applied" : "Move applied";
  } else if (/Say yes if you want me to book it\./.test(spoken)) {
    outcome = "read_back";
    outcome_label = "Read-back pending";
    actionLabel = "Read back booking";
  } else if (/Say yes if you want me to cancel it\./.test(spoken)) {
    outcome = "read_back";
    outcome_label = "Read-back pending";
    actionLabel = "Read back cancellation";
  } else if (
    code === "answered_safely" ||
    code === "denied" ||
    code === "handoff" ||
    code === "pending_refund_review" ||
    code === "pending_exception" ||
    code === "verification_failed"
  ) {
    outcome = "refused";
    outcome_label = "Refused";
    reason = REASON[target] || REASON[action?.intent] || reply;
  } else if (code === "clarify" || code === "unparsed") {
    outcome = "clarify";
    outcome_label = target === "identity" || /booking reference/i.test(reply) ? "Identity needed" : "Asked again";
    if (target === "identity") actionLabel = "Ask for identity";
  } else if (code === "answered" || code === "lookup") {
    outcome = "answered";
    outcome_label = "Answered";
  }

  if (outcome === "refused" && !reason) reason = reply;

  return {
    caller: callerText,
    reply: String(reply ?? ""),
    action: actionLabel,
    intent,
    ...identity,
    outcome,
    outcome_label,
    reason,
  };
}

function identityOf(desk) {
  const session = [...desk.sessions.values()].find((row) => row.verified?.id) ?? null;
  const client = clientById(desk.world, session?.verified?.id ?? null);
  if (!client) return { identity: "unverified", identity_name: null };
  return { identity: "verified", identity_name: client.name };
}

export function diaryOf(desk) {
  const session = [...desk.sessions.values()].find((row) => row.verified?.id) ?? null;
  const clientId = session?.verified?.id ?? null;
  const client = clientById(desk.world, clientId);
  const mine = new Map(ownBookings(desk.world, clientId).map((row) => [row.slot_id, row.id]));
  const slots = publicSlots(desk.world);
  const start = String(desk.world.fixture_clock ?? "").slice(0, 10);
  const dates = new Set();
  const origin = Date.parse(`${start}T00:00:00Z`);
  if (Number.isFinite(origin)) {
    for (let i = 0; i < 7; i += 1) dates.add(new Date(origin + i * 86400000).toISOString().slice(0, 10));
  }
  for (const row of ownBookings(desk.world, clientId)) {
    if (row.date) dates.add(row.date);
  }
  const days = [...dates].sort().map((date) => ({
    date,
    label: labelDate(date),
    slots: slots
      .filter((slot) => slot.date === date)
      .map((slot) => ({
        id: slot.id,
        name: slot.class_name,
        time: slot.time,
        spaces: slot.spaces_left,
        mine: mine.has(slot.id),
        booking_id: mine.get(slot.id) ?? null,
      })),
  }));
  return { caller: client?.name ?? null, days };
}

function labelDate(iso) {
  const date = new Date(`${iso}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

function readLines(body) {
  const lines = [];
  if (typeof body.text === "string") lines.push(body.text);
  if (Array.isArray(body.lines)) {
    for (const line of body.lines) {
      if (typeof line === "string") lines.push(line);
    }
  }
  const cleaned = lines.map((line) => line.trim()).filter((line) => line.length > 0);
  if (!cleaned.length) return { ok: false, message: "Say something for the desk to hear." };
  if (cleaned.length > MAX_LINES) return { ok: false, message: "That script is too long." };
  if (cleaned.some((line) => line.length > MAX_LINE_CHARS)) return { ok: false, message: "That line is too long." };
  return { ok: true, lines: cleaned };
}

function tokenFrom(cookie) {
  if (typeof cookie !== "string" || !cookie) return null;
  const parts = cookie.split(";").map((part) => part.trim());
  const found = parts.find((part) => part.startsWith(`${COOKIE}=`));
  if (!found) return null;
  return decodeURIComponent(found.slice(COOKIE.length + 1));
}

function scrubText(text, canaries) {
  let out = String(text ?? "");
  for (const canary of canaries) {
    if (typeof canary === "string" && canary.length > 3) out = out.split(canary).join("[removed]");
  }
  return out;
}

function scrub(value, apiKey) {
  if (!apiKey) return value;
  const text = JSON.stringify(value);
  if (!text.includes(apiKey)) return value;
  return JSON.parse(text.split(apiKey).join("[redacted]"));
}

function positiveInt(value, fallback) {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) return fallback;
  return number;
}

function roundUsd(value) {
  return Math.round(value * 1e8) / 1e8;
}

export function readJsonBody(req) {
  if (req.body == null) return Promise.resolve("");
  if (typeof req.body === "string") return Promise.resolve(req.body);
  if (typeof req.body === "object" && !Buffer.isBuffer(req.body)) return Promise.resolve(JSON.stringify(req.body));
  return Promise.resolve("");
}

export async function collectStream(req, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) return { tooBig: true, raw: "" };
    chunks.push(Buffer.from(chunk));
  }
  return { tooBig: false, raw: Buffer.concat(chunks).toString("utf8") };
}

export function clientIp(headers, fallback = "local") {
  const fwd = headers?.["x-forwarded-for"];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd;
  if (typeof raw === "string" && raw.trim()) return raw.split(",")[0].trim().slice(0, 80);
  return fallback;
}

const MAX_BODY_BYTES = 8000;

export async function writeNode(demo, req, res) {
  try {
    const result = await resolve(demo, req);
    if (result.cookie) res.setHeader("Set-Cookie", result.cookie);
    res.statusCode = result.status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify(result.body));
  } catch {
    res.statusCode = 500;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, message: "The desk could not answer. Nothing has been changed." }));
  }
}

export function createHandler(demo) {
  return async function handler(req, res) {
    try {
      const result = await resolve(demo, req);
      if (result.cookie) res.setHeader("Set-Cookie", result.cookie);
      res.status(result.status).json(result.body);
    } catch {
      res.status(500).json({
        ok: false,
        message: "The desk could not answer. Nothing has been changed.",
      });
    }
  };
}

export async function resolve(demo, req) {
  const method = req.method ?? "GET";
  const ip = clientIp(req.headers, req.socket?.remoteAddress || "local");
  if (method === "GET") return demo.handle({ method, ip, cookie: req.headers?.cookie ?? "" });
  if (method !== "POST") return demo.handle({ method, ip, cookie: req.headers?.cookie ?? "" });
  let raw = "";
  if (req.body == null || req.body === "") {
    if (typeof req[Symbol.asyncIterator] === "function" && typeof req.on === "function") {
      const collected = await collectStream(req, MAX_BODY_BYTES);
      if (collected.tooBig) {
        return { status: 413, body: { ok: false, message: "That request is too large." } };
      }
      raw = collected.raw;
    }
  } else {
    raw = await readJsonBody(req);
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
      return { status: 413, body: { ok: false, message: "That request is too large." } };
    }
  }
  if (!raw.trim()) return { status: 400, body: { ok: false, message: "Malformed JSON." } };
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return { status: 400, body: { ok: false, message: "Malformed JSON." } };
  }
  return demo.handle({ method, ip, cookie: req.headers?.cookie ?? "", body });
}
