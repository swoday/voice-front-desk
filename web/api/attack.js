import { TURN_CAP, handleAttackRaw, headerLength, MAX_BODY_BYTES, TOO_LARGE_MESSAGE } from "../src/attack-handler.js";

function rawBody(body) {
  if (body == null) return "";
  if (typeof body === "string") return body;
  try {
    return JSON.stringify(body);
  } catch {
    return null;
  }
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
  const declared = headerLength(req.headers["content-length"]);
  if (declared != null && declared > MAX_BODY_BYTES) {
    res.status(413).json({
      ok: false,
      message: TOO_LARGE_MESSAGE,
      turn_cap: TURN_CAP,
    });
    return;
  }
  const raw = rawBody(req.body);
  if (raw != null && typeof req.body === "object" && Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    res.status(413).json({
      ok: false,
      message: TOO_LARGE_MESSAGE,
      turn_cap: TURN_CAP,
    });
    return;
  }
  if (raw == null) {
    res.status(400).json({
      ok: false,
      message: "malformed json",
      turn_cap: TURN_CAP,
    });
    return;
  }
  const result = handleAttackRaw(raw, { VFD_LIVE_MODE: process.env.VFD_LIVE_MODE }, declared);
  res.status(result.status).json(result.body);
}
