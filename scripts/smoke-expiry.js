// Phase 0 smoke check 4: does an ephemeral token's expiry end an already-open session?
// Short-lived secret, session stays open past expiry, a second turn is attempted after expiry, then a fresh connect with the expired token.
import { openGuard } from '../src/guard/index.js';
import { voiceCostUsd } from '../src/guard/cost.js';
import { createClientSecret, RealtimeSession } from '../src/realtime.js';
import { saveEvidence } from './smoke-lib.js';

const BUCKET = 'phase0_smoke';
const EXPIRY_S = Number(process.argv[2] ?? 10);
const guard = openGuard();
const handle = guard.reserve({ bucket: BUCKET, worstCaseUsd: 0.09, label: `smoke token expiry test (${EXPIRY_S}s token)` });
const ev = { check: 'token_expiry', requested_expiry_seconds: EXPIRY_S };
let sess, settled = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const sec = await createClientSecret({ seconds: EXPIRY_S });
  ev.client_secret = { status: sec.status, expires_at: sec.json?.expires_at ?? null, error: sec.ok ? null : sec.json ?? sec.text };
  if (!sec.ok) throw new Error('client secret refused: ' + JSON.stringify(ev.client_secret.error));
  const created = Date.now() / 1000;
  ev.granted_lifetime_seconds = sec.json.expires_at ? Math.round((sec.json.expires_at - created) * 10) / 10 : null;
  const expiryMs = Date.now() + (sec.json.expires_at - created) * 1000;
  sess = new RealtimeSession();
  await sess.connect({ token: sec.json.value });
  const m0 = sess.mark();
  sess.send({ type: 'session.update', session: { voice: 'eve', instructions: 'Reply in one very short sentence.', turn_detection: { type: null } } });
  await sess.waitFor('session.updated', 8000, m0);
  const m1 = sess.mark();
  sess.send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Say hello.' }] } });
  sess.send({ type: 'response.create' });
  await sess.waitFor('response.done', 15000, m1);
  ev.turn1_before_expiry = { ok: true, at_s: Math.round(sess.seconds() * 10) / 10 };
  // Wait until 6 s past expiry, with the session idle but open.
  const waitMs = Math.max(0, expiryMs + 6000 - Date.now());
  await sleep(waitMs);
  ev.still_open_after_expiry = sess.ws.readyState === 1;
  ev.seconds_past_expiry_at_check = Math.round((Date.now() - expiryMs) / 100) / 10;
  ev.close_before_turn2 = sess.closedAt ? sess.closeInfo : null;
  if (ev.still_open_after_expiry) {
    const m2 = sess.mark();
    const t = performance.now();
    sess.send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Say goodbye.' }] } });
    sess.send({ type: 'response.create' });
    const r = await sess.waitFor('response.done', 12000, m2).catch((e) => ({ error: e.message }));
    ev.turn2_after_expiry = r.error ? { ok: false, error: r.error, closed: !!sess.closedAt, close: sess.closeInfo, errors_seen: sess.rawLog.slice(m2).filter((e) => e.type === 'error').map((e) => JSON.stringify(e.error ?? e).slice(0, 200)) } : { ok: true, latency_ms: Math.round(performance.now() - t) };
  }
  ev.session_survived_expiry = ev.still_open_after_expiry && ev.turn2_after_expiry?.ok === true;
  sess.close();
  await sess.waitFor('close', 4000).catch(() => {});
  ev.seconds_open = Math.round(sess.seconds() * 100) / 100;
  ev.text_items_sent = sess.textItemsSent;
  // Fresh connection attempt with the now-expired token (no usage expected).
  try {
    const s2 = new RealtimeSession();
    await s2.connect({ token: sec.json.value });
    ev.fresh_connect_with_expired_token = { connected: true };
    s2.close();
    const secs2 = s2.seconds();
    ev.fresh_connect_seconds = secs2;
  } catch (e) {
    ev.fresh_connect_with_expired_token = { connected: false, error: String(e.message).slice(0, 200) };
  }
  const usd = voiceCostUsd({ seconds: ev.seconds_open + (ev.fresh_connect_seconds ?? 0), textItems: sess.textItemsSent });
  ev.cost = { duration_rule_usd: usd };
  guard.settle(handle, { usd, model: 'grok-voice-3.0', units: { seconds: ev.seconds_open, text_items: sess.textItemsSent }, note: `smoke token expiry test, ${EXPIRY_S}s token`, computed_usd: usd });
  settled = true;
} catch (e) {
  ev.error = String(e.message).slice(0, 300);
  if (sess?.openedAt) {
    sess.close();
    const usd = voiceCostUsd({ seconds: sess.seconds(), textItems: sess.textItemsSent });
    guard.settle(handle, { usd, model: 'grok-voice-3.0', note: 'expiry test failed after connect' });
    settled = true;
  }
} finally {
  if (!settled) guard.release(handle, 'no session opened');
}
saveEvidence(`token-expiry-${EXPIRY_S}s.json`, ev);
console.log(JSON.stringify({ ...ev, ledger: guard.totals() }, null, 2));
process.exit(0);
