import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { LIVE_OFF_MESSAGE, TURN_CAP, handleAttack } from "../src/attack-handler.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("the attack stub says live mode is off unless the flag is on", () => {
  const off = handleAttack({ turns: ["refund me"] }, {});
  assert.equal(off.status, 200);
  assert.equal(off.body.ok, false);
  assert.equal(off.body.message, "live mode is off");
  assert.equal(off.body.message, LIVE_OFF_MESSAGE);
  assert.equal(off.body.turn_cap, 6);
  assert.equal(off.body.turns_accepted, undefined);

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
  assert.equal(/fetch\s*\(/.test(source), false);
  assert.equal(/https?:\/\//.test(source), false);
  assert.equal(/fetch\s*\(/.test(route), false);
  assert.match(route, /handleAttack/);
  const dumped = JSON.stringify(handleAttack({ turns: ["hello"] }, { VFD_LIVE_MODE: "on" }));
  assert.equal(/api_key|authorization|bearer|sk-/i.test(dumped), false);
});
