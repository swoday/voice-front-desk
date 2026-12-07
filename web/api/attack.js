import { TURN_CAP, handleAttack } from "../src/attack-handler.js";

function asObject(body) {
  if (body == null) return {};
  if (typeof body === "string") {
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      return {};
    }
    return {};
  }
  if (typeof body === "object") return body;
  return {};
}

export default function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({
      ok: false,
      message: "method not allowed",
      turn_cap: TURN_CAP,
    });
    return;
  }
  const result = handleAttack(asObject(req.body), {
    VFD_LIVE_MODE: process.env.VFD_LIVE_MODE,
  });
  res.status(result.status).json(result.body);
}
