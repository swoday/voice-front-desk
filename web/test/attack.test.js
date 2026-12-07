import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  LIVE_OFF_MESSAGE,
  MALFORMED_MESSAGE,
  MAX_BODY_BYTES,
  TOO_LARGE_MESSAGE,
  TURN_CAP,
  handleAttack,
  handleAttackRaw,
} from "../src/attack-handler.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("the attack stub says live mode is off unless the flag is on", () => {
  const off = handleAttackRaw('{"turns":["refund me"]}', {});
  assert.equal(off.status, 200);
  assert.equal(off.body.ok, false);
  assert.equal(off.body.message, "live mode is off");
  assert.equal(off.body.message, LIVE_OFF_MESSAGE);
  assert.equal(off.body.turn_cap, 6);

  const on = handleAttack({ turns: ["refund me"] }, { VFD_LIVE_MODE: "on" });
  assert.equal(on.status, 200);
  assert.equal(on.body.ok, false);
  assert.notEqual(on.body.message, LIVE_OFF_MESSAGE);
  assert.match(on.body.message, /does not call a model/);
  assert.equal(on.body.turn_cap, TURN_CAP);
  assert.equal(on.body.turns_accepted, 1);
});

test("a live stub still refuses more than 6 turns and never calls out", () => {
  const turns = ["one", "two", "three", "four", "five", "six", "seven"];
  const over = handleAttack({ turns }, { VFD_LIVE_MODE: "on" });
  assert.equal(over.status, 400);
  assert.equal(over.body.message, "turn cap is 6");

  const source = readFileSync(join(root, "src/attack-handler.js"), "utf8");
  const route = readFileSync(join(root, "api/attack.js"), "utf8");
  const capAt = source.indexOf("contentLength > MAX_BODY_BYTES");
  const parseAt = source.indexOf("JSON.parse(");
  assert.ok(capAt !== -1 && parseAt !== -1 && capAt < parseAt);
  assert.equal(/fetch\s*\(/.test(source), false);
  assert.equal(/https?:\/\//.test(source), false);
  assert.equal(/fetch\s*\(/.test(route), false);
  assert.equal(route.includes("return {}"), false);
  assert.match(route, /handleAttackRaw/);
  const dumped = JSON.stringify(handleAttack({ turns: ["hello"] }, { VFD_LIVE_MODE: "on" }));
  assert.equal(/api_key|authorization|bearer|sk-/i.test(dumped), false);
});

test("oversized bodies are refused before parse, and malformed json is a 400", () => {
  const huge = "{" + "x".repeat(MAX_BODY_BYTES);
  const tooBig = handleAttackRaw(huge, {});
  assert.equal(tooBig.status, 413);
  assert.equal(tooBig.body.message, TOO_LARGE_MESSAGE);
  assert.notEqual(tooBig.body.message, LIVE_OFF_MESSAGE);

  const declared = handleAttackRaw("{}", {}, MAX_BODY_BYTES + 1);
  assert.equal(declared.status, 413);

  const bad = handleAttackRaw("{", {});
  assert.equal(bad.status, 400);
  assert.equal(bad.body.message, MALFORMED_MESSAGE);

  const empty = handleAttackRaw("", {});
  assert.equal(empty.status, 200);
  assert.equal(empty.body.message, LIVE_OFF_MESSAGE);
});

test("vercel.json sets security headers on every path", () => {
  const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
  const block = config.headers.find((item) => item.source === "/(.*)");
  assert.ok(block);
  const headers = Object.fromEntries(block.headers.map((item) => [item.key, item.value]));
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.equal(headers["X-Frame-Options"], "DENY");
  assert.equal(headers["Referrer-Policy"], "no-referrer");
  assert.match(headers["Content-Security-Policy"], /default-src 'self'/);
  assert.match(headers["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.match(headers["Strict-Transport-Security"], /max-age=/);
});
