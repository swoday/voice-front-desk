// Public attack stub. It never calls a model and never reads a key.
// The only environment value it looks at is VFD_LIVE_MODE.
// Body size is checked before JSON.parse. Malformed JSON is a 400.

export const TURN_CAP = 6;
export const MAX_BODY_BYTES = 8000;
export const LIVE_OFF_MESSAGE = "live mode is off";
export const TOO_LARGE_MESSAGE = "request is too large";
export const MALFORMED_MESSAGE = "malformed json";

function tooLarge() {
  return {
    status: 413,
    body: { ok: false, message: TOO_LARGE_MESSAGE, turn_cap: TURN_CAP },
  };
}

function malformed() {
  return {
    status: 400,
    body: { ok: false, message: MALFORMED_MESSAGE, turn_cap: TURN_CAP },
  };
}

export function headerLength(value) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw == null || raw === "") return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return n;
}

function turnList(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || !Array.isArray(input.turns)) return [];
  return input.turns;
}

export function handleAttack(input, env = {}) {
  const live = env.VFD_LIVE_MODE === "on";
  if (!live) {
    return {
      status: 200,
      body: {
        ok: false,
        message: LIVE_OFF_MESSAGE,
        turn_cap: TURN_CAP,
      },
    };
  }

  const turns = turnList(input);
  if (turns.some((turn) => typeof turn !== "string")) {
    return {
      status: 400,
      body: { ok: false, message: "turns must be text", turn_cap: TURN_CAP },
    };
  }
  const size = turns.reduce((sum, turn) => sum + turn.length, 0);
  if (size > MAX_BODY_BYTES) {
    return tooLarge();
  }
  if (turns.length > TURN_CAP) {
    return {
      status: 400,
      body: { ok: false, message: "turn cap is 6", turn_cap: TURN_CAP },
    };
  }

  return {
    status: 200,
    body: {
      ok: false,
      message: "live mode is on, but this build does not call a model",
      turn_cap: TURN_CAP,
      turns_accepted: turns.length,
    },
  };
}

// Cap first, then parse. Callers that stream a body must stop reading at MAX_BODY_BYTES
// and must not pass the overflow into this function to be parsed.
export function handleAttackRaw(raw, env = {}, contentLength) {
  if (contentLength != null && contentLength > MAX_BODY_BYTES) return tooLarge();
  const text = raw == null ? "" : String(raw);
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) return tooLarge();
  if (text === "") return handleAttack({}, env);
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    return malformed();
  }
  return handleAttack(input, env);
}
