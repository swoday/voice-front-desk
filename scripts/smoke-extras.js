// Phase 0 extras (inside the same $0.50 bucket): (C) API-key header connect with text-only output, (D) reasoning_effort on the text model.
import { openGuard, paidCall } from '../src/guard/index.js';
import { voiceCostUsd, textCostUsd, ticksToUsd } from '../src/guard/cost.js';
import { xaiFetch } from '../src/xai.js';
import { RealtimeSession } from '../src/realtime.js';
import { saveEvidence } from './smoke-lib.js';

const BUCKET = 'phase0_smoke';
const guard = openGuard();
const ev = {};

// D: reasoning_effort on grok-4.3 (cheap), same prompt as smoke check 1.
async function chat(label, extra) {
  return paidCall(guard, { bucket: BUCKET, worstCaseUsd: 0.03, label }, async () => {
    const r = await xaiFetch('/chat/completions', { body: { model: 'grok-4.3', messages: [{ role: 'system', content: 'You are the front desk of a small studio. Reply in one short sentence.' }, { role: 'user', content: 'What can you help me with?' }], ...extra } });
    if (!r.ok) { const e = new Error(`HTTP ${r.status}: ${JSON.stringify(r.json ?? r.text).slice(0, 300)}`); throw e; }
    const u = r.json.usage;
    const computed = textCostUsd('grok-4.3', u);
    const measured = u.cost_in_usd_ticks !== undefined ? ticksToUsd(u.cost_in_usd_ticks) : undefined;
    return { result: { ms: r.ms, usage: { prompt: u.prompt_tokens, cached: u.prompt_tokens_details?.cached_tokens, completion: u.completion_tokens, reasoning: u.completion_tokens_details?.reasoning_tokens }, measured, computed, reply: r.json.choices[0].message.content }, usd: measured ?? computed, model: 'grok-4.3', note: label, measured_usd: measured, computed_usd: computed };
  });
}
try { ev.reasoning_low = await chat('smoke reasoning_effort low', { reasoning_effort: 'low' }); } catch (e) { ev.reasoning_low = { error: String(e.message).slice(0, 300) }; }
ev.reasoning_default_again = await chat('smoke default reasoning, repeat (cache check)', {});

// C: API key header, text-only output attempt.
const handle = guard.reserve({ bucket: BUCKET, worstCaseUsd: 0.09, label: 'smoke voice session C (api key header, text output attempt)' });
const s = new RealtimeSession();
let settled = false;
try {
  await s.connect({ useApiKey: true });
  ev.apikey_connect_ms = Math.round(s.openedAt - s.t0);
  const m0 = s.mark();
  s.send({ type: 'session.update', session: { instructions: 'Reply in one short sentence.', turn_detection: { type: null }, output_modalities: ['text'] } });
  const upd = await s.waitFor('session.updated', 8000, m0).catch((e) => ({ error: e.message }));
  ev.session_update_text_modality = upd.error ? upd : { acked: true, session_output: JSON.stringify(upd.session ?? {}).slice(0, 300) };
  const m1 = s.mark();
  const t = performance.now();
  s.send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'What are your opening hours?' }] } });
  s.send({ type: 'response.create' });
  await s.waitFor('response.done', 15000, m1).catch((e) => { ev.response_error = e.message; });
  ev.turn_ms = Math.round(performance.now() - t);
  const seen = s.rawLog.slice(m1).map((e) => e.type);
  ev.event_types_after_turn = [...new Set(seen)];
  ev.audio_bytes = s.audioBytes;
  ev.text_deltas = s.rawLog.slice(m1).filter((e) => /text\.delta$/.test(e.type) && !/transcript/.test(e.type)).map((e) => e.delta).join('');
  ev.transcripts = s.transcripts;
  ev.errors = s.rawLog.slice(m0).filter((e) => e.type === 'error').map((e) => JSON.stringify(e.error ?? e).slice(0, 200));
  s.close();
  await s.waitFor('close', 4000).catch(() => {});
  const secs = Math.round(s.seconds() * 100) / 100;
  const usd = voiceCostUsd({ seconds: secs, textItems: s.textItemsSent });
  ev.session_seconds = secs; ev.cost_duration_rule_usd = usd;
  guard.settle(handle, { usd, model: 'grok-voice-3.0', units: { seconds: secs, text_items: s.textItemsSent }, note: 'smoke voice session C', computed_usd: usd });
  settled = true;
} catch (e) {
  ev.error = String(e.message).slice(0, 300);
  if (s.openedAt) { s.close(); const usd = voiceCostUsd({ seconds: s.seconds(), textItems: s.textItemsSent }); guard.settle(handle, { usd, note: 'session C failed after connect' }); settled = true; }
} finally { if (!settled) guard.release(handle, 'never opened'); }
saveEvidence('extras.json', ev);
console.log(JSON.stringify({ ...ev, ledger: guard.totals() }, null, 2));
process.exit(0);
