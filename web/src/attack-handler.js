// Public attack stub. It never calls a model and never reads a key.
// The only environment value it looks at is VFD_LIVE_MODE.

export const TURN_CAP = 6;
export const LIVE_OFF_MESSAGE = "live mode is off";

function turnList(input) {
  if (!input || typeof input !== "object" || !Array.isArray(input.turns)) return [];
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
  if (size > 8000) {
    return {
      status: 413,
      body: { ok: false, message: "request is too large", turn_cap: TURN_CAP },
    };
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
