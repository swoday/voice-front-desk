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

import routeHandler from "../api/attack.js";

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

});

function callRoute(req) {
  const out = {};
  const res = {
    status(code) {
      out.status = code;
      return res;
    },
    json(body) {
      out.body = body;
    },
  };
  routeHandler({ method: "POST", headers: {}, ...req }, res);
  return out;
}

test("an empty body is a 400 with the malformed message, live mode on or off", () => {
  for (const mode of [undefined, "off", "on"]) {
    const result = handleAttackRaw("", { VFD_LIVE_MODE: mode });
    assert.equal(result.status, 400);
    assert.equal(result.body.message, MALFORMED_MESSAGE);
    assert.equal(handleAttackRaw(undefined, { VFD_LIVE_MODE: mode }).status, 400);
  }
  const saved = process.env.VFD_LIVE_MODE;
  try {
    for (const mode of ["on", "off"]) {
      process.env.VFD_LIVE_MODE = mode;
      for (const body of [undefined, null, ""]) {
        const out = callRoute({ body });
        assert.equal(out.status, 400);
        assert.equal(out.body.message, MALFORMED_MESSAGE);
      }
    }
  } finally {
    if (saved === undefined) delete process.env.VFD_LIVE_MODE;
    else process.env.VFD_LIVE_MODE = saved;
  }
});

test("a parsed body over 8000 bytes is a 413 even without a content-length", () => {
  const body = { turns: ["x".repeat(MAX_BODY_BYTES)] };
  assert.ok(Buffer.byteLength(JSON.stringify(body), "utf8") > MAX_BODY_BYTES);
  const out = callRoute({ body });
  assert.equal(out.status, 413);
  assert.equal(out.body.message, TOO_LARGE_MESSAGE);

  const wrong = callRoute({ body, headers: { "content-length": "10" } });
  assert.equal(wrong.status, 413);

  const multibyte = callRoute({ body: { turns: ["é".repeat(4100)] } });
  assert.equal(multibyte.status, 413);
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
