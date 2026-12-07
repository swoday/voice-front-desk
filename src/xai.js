// Minimal xAI HTTP client. The API key is read from the environment at call time and is never logged or returned.
const BASE = 'https://api.x.ai/v1';

function key() {
  const k = process.env.XAI_API_KEY;
  if (!k) throw new Error('XAI_API_KEY is not set');
  return k;
}

export function redact(text) {
  let s = String(text);
  const k = process.env.XAI_API_KEY;
  if (k && k.length >= 8) s = s.split(k).join('[REDACTED_KEY]');
  s = s.replace(/xai-client-secret\.[A-Za-z0-9_.-]+/g, 'xai-client-secret.[REDACTED]');
  s = s.replace(/xai-[A-Za-z0-9_-]{16,}/g, '[REDACTED_KEY]');
  return s;
}

export async function xaiFetch(path, { method = 'POST', body, timeoutMs = 60000 } = {}) {
  const t0 = performance.now();
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  const ms = Math.round(performance.now() - t0);
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, ok: res.ok, ms, json, text: json ? undefined : redact(text).slice(0, 500) };
}
