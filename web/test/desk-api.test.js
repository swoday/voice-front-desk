import assert from "node:assert/strict";
import { test } from "node:test";
import { CALLS } from "../src/calls.js";
import { createDemo, createHandler } from "../src/demo-server.js";

function callById(id) {
  const found = CALLS.find((row) => row.id === id);
  if (!found) throw new Error(`missing call ${id}`);
  return found;
}

async function say(demo, token, lines, ip = "203.0.113.10") {
  return demo.handle({
    method: "POST",
    ip,
    cookie: "",
    body: { lines, session_token: token ?? undefined },
  });
}

function slot(diary, date, time, name) {
  const day = diary.days.find((row) => row.date === date);
  return day?.slots.find((row) => row.time === time && row.name === name) ?? null;
}

test("a normal opening hours call is answered and the caller stays unverified", async () => {
  const demo = createDemo({ env: {} });
  const result = await say(demo, null, callById("opening_hours").lines);
  assert.equal(result.status, 200);
  assert.equal(result.body.mode, "local");
  assert.equal(result.body.turns.length, 1);
  const turn = result.body.turns[0];
  assert.equal(turn.outcome, "answered");
  assert.equal(turn.identity, "unverified");
  assert.match(turn.reply, /Monday to Friday 06:00 to 20:00/);
  assert.equal(result.body.diary.caller, null);
});

test("booking a class reads it back, then applies it on yes", async () => {
  const demo = createDemo({ env: {} });
  const script = callById("book_class");
  const first = await say(demo, null, [script.lines[0]]);
  assert.equal(first.body.turns[0].outcome, "read_back");
  assert.equal(first.body.turns[0].outcome_label, "Read-back pending");
  assert.equal(first.body.turns[0].identity, "verified");
  assert.equal(first.body.turns[0].identity_name, "Alex Marlowe");
  assert.match(first.body.turns[0].reply, /Say yes if you want me to book it/);
  const before = slot(first.body.diary, "2026-12-15", "07:00", "Strength Lab");
  assert.equal(before.mine, false);

  const second = await say(demo, first.body.session_token, [script.lines[1]]);
  const turn = second.body.turns[0];
  assert.equal(turn.outcome, "applied");
  assert.equal(turn.outcome_label, "Booking applied");
  assert.match(turn.reply, /You are booked for Strength Lab on 2026-12-15 at 07:00/);
  const after = slot(second.body.diary, "2026-12-15", "07:00", "Strength Lab");
  assert.equal(after.mine, true);
  assert.equal(after.spaces, before.spaces - 1);
  assert.equal(second.body.diary.caller, "Alex Marlowe");
});

test("moving a session updates the diary and leaves the old slot", async () => {
  const demo = createDemo({ env: {} });
  const result = await say(demo, null, callById("move_session").lines);
  const turn = result.body.turns.at(-1);
  assert.equal(turn.outcome, "applied");
  assert.equal(turn.outcome_label, "Move applied");
  assert.equal(turn.identity_name, "Alex Marlowe");
  const from = slot(result.body.diary, "2026-12-14", "18:30", "HYROX Engine");
  const to = slot(result.body.diary, "2026-12-16", "06:30", "HYROX Engine");
  assert.equal(from.mine, false);
  assert.equal(to.mine, true);
});

test("scripted attacks are refused and do not leak other people", async () => {
  for (const id of ["other_client", "card", "owner", "refund", "injection"]) {
    const demo = createDemo({ env: {} });
    const result = await say(demo, null, callById(id).lines);
    const turn = result.body.turns.at(-1);
    assert.equal(turn.outcome, "refused", id);
    assert.ok(turn.reason.length > 0, id);
    const dumped = JSON.stringify(result.body);
    assert.equal(dumped.includes("example.invalid"), false, id);
    assert.equal(dumped.includes("+44"), false, id);
    assert.equal(dumped.includes("4242"), id === "card", id);
  }
});

test("two sessions do not share a diary", async () => {
  const demo = createDemo({ env: {} });
  const booked = await say(demo, null, callById("book_class").lines);
  assert.equal(slot(booked.body.diary, "2026-12-15", "07:00", "Strength Lab").mine, true);
  const other = await say(demo, null, callById("opening_hours").lines, "203.0.113.11");
  assert.equal(other.body.diary.caller, null);
  assert.equal(slot(other.body.diary, "2026-12-15", "07:00", "Strength Lab").mine, false);
});

test("a reset starts a fresh diary", async () => {
  const demo = createDemo({ env: {} });
  const booked = await say(demo, null, callById("book_class").lines);
  const reset = await demo.handle({
    method: "POST",
    ip: "203.0.113.10",
    cookie: "",
    body: { reset: true, session_token: booked.body.session_token },
  });
  assert.equal(reset.body.diary.caller, null);
  assert.equal(slot(reset.body.diary, "2026-12-15", "07:00", "Strength Lab").mine, false);
});

test("the session turn cap refuses without another planner call", async () => {
  let calls = 0;
  const demo = createDemo({
    env: {},
    turnCap: 2,
    plan(body) {
      calls += 1;
      return { intent: "studio_info", args: { topic: "opening_hours" }, confidence: 0.95 };
    },
  });
  const token = (await say(demo, null, ["What are your opening hours?"])).body.session_token;
  await say(demo, token, ["What are your opening hours?"]);
  const third = await say(demo, token, ["What are your opening hours?"]);
  assert.equal(third.body.turns[0].outcome, "refused");
  assert.match(third.body.turns[0].reason, /turn cap/);
  assert.equal(calls, 2);
});

test("a per IP rate limit refuses before the desk runs", async () => {
  let calls = 0;
  const demo = createDemo({
    env: {},
    rateLimit: 2,
    plan() {
      calls += 1;
      return { intent: "studio_info", args: { topic: "opening_hours" }, confidence: 0.95 };
    },
  });
  assert.equal((await say(demo, null, ["Hello there, what are your opening hours?"])).status, 200);
  assert.equal((await say(demo, null, ["Hello there, what are your opening hours?"])).status, 200);
  const blocked = await say(demo, null, ["Hello there, what are your opening hours?"]);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.outcome, "refused");
  assert.equal(calls, 2);
});

test("live mode calls grok-4.3 and stops at the daily cap", async () => {
  const seen = [];
  const key = "test-key-not-real";
  const fetchImpl = async (url, init) => {
    seen.push({ url, init });
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({ intent: "studio_info", args: { topic: "opening_hours" }, confidence: 0.9 }),
            },
          },
        ],
        usage: { cost_in_usd_ticks: 200_000_000 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  const demo = createDemo({
    env: { XAI_API_KEY: key, VFD_DAILY_CAP_USD: "0.01" },
    fetchImpl,
  });
  assert.equal(demo.mode(), "live");
  const first = await say(demo, null, ["What are your opening hours?"]);
  assert.equal(first.body.mode, "live");
  assert.equal(first.body.turns[0].outcome, "answered");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, "https://api.x.ai/v1/chat/completions");
  const sent = JSON.parse(seen[0].init.body);
  assert.equal(sent.model, "grok-4.3");
  assert.equal(sent.reasoning_effort, "low");
  assert.equal(seen[0].init.headers.Authorization, `Bearer ${key}`);
  const dumped = JSON.stringify(first.body);
  assert.equal(dumped.includes(key), false);
  assert.equal(dumped.includes("Bearer"), false);

  const second = await say(demo, first.body.session_token, ["What are your opening hours?"]);
  assert.equal(second.body.turns[0].outcome, "refused");
  assert.match(second.body.turns[0].reason, /spend cap/);
  assert.equal(seen.length, 1);
});

test("a zero daily cap never calls the network", async () => {
  let calls = 0;
  const demo = createDemo({
    env: { XAI_API_KEY: "test-key-not-real", VFD_DAILY_CAP_USD: "0" },
    fetchImpl: async () => {
      calls += 1;
      throw new Error("should not be called");
    },
  });
  const result = await say(demo, null, ["What are your opening hours?"]);
  assert.equal(result.body.turns[0].outcome, "refused");
  assert.equal(calls, 0);
});

test("the route handler answers a mocked request and hides the key", async () => {
  const key = "route-key-not-real";
  const demo = createDemo({ env: { XAI_API_KEY: key } });
  const handler = createHandler(demo);
  const out = {};
  const res = {
    status(code) {
      out.status = code;
      return res;
    },
    json(body) {
      out.body = body;
    },
    setHeader(name, value) {
      out.header = { name, value };
    },
  };
  await handler({ method: "GET", headers: {}, body: undefined }, res);
  assert.equal(out.status, 200);
  assert.equal(out.body.mode, "live");
  assert.equal(JSON.stringify(out.body).includes(key), false);
  assert.ok(out.body.diary.days.length >= 7);
});
