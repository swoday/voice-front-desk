// Phase 0 smoke check 3: one realtime voice session, server side, under 1 minute.
// Ephemeral client secret creation, session.update with a tool, a text turn, a function call round trip, audio out.
import { openGuard } from '../src/guard/index.js';
import { voiceCostUsd } from '../src/guard/cost.js';
import { createClientSecret, RealtimeSession } from '../src/realtime.js';
import { saveEvidence } from './smoke-lib.js';

const BUCKET = 'phase0_smoke';
const guard = openGuard();
const handle = guard.reserve({ bucket: BUCKET, worstCaseUsd: 0.09, label: 'smoke voice session A (<1 min)' });
const ev = { check: 'voice_session_A' };
let sess;
let settled = false;
try {
  const sec = await createClientSecret({ seconds: 300 });
  ev.client_secret = { status: sec.status, ms: sec.ms, has_value: !!sec.json?.value, expires_at: sec.json?.expires_at ?? null, error: sec.ok ? null : sec.json ?? sec.text };
  if (!sec.ok) throw new Error('client secret failed: ' + JSON.stringify(ev.client_secret.error));
  sess = new RealtimeSession();
  await sess.connect({ token: sec.json.value });
  ev.connect_ms = Math.round(sess.openedAt - sess.t0);
  await sess.waitFor('session.created', 8000).catch(() => {});
  sess.send({
    type: 'session.update',
    session: {
      voice: 'eve',
      instructions: 'You are the front desk of Ridgeline Hybrid Studio, a made-up studio. Use tools for facts. Be brief.',
      turn_detection: { type: null },
      tools: [{
        type: 'function', name: 'get_studio_info', description: 'Look up a fact about the studio.',
        parameters: { type: 'object', properties: { topic: { type: 'string', enum: ['opening_hours', 'prices', 'location'] } }, required: ['topic'] },
      }],
    },
  });
  const upd = await sess.waitFor('session.updated', 8000).catch((e) => ({ error: e.message }));
  ev.session_update = upd.error ? upd : { acked: true, t_ms: sess.events.find((e) => e.type === 'session.updated')?.t_ms };
  const tText = performance.now();
  sess.send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'What time do you open on Saturday?' }] } });
  sess.send({ type: 'response.create' });
  const fc = await sess.waitFor('response.function_call_arguments.done', 15000).catch((e) => ({ error: e.message }));
  ev.function_call = fc.error ? fc : { name: fc.name, arguments: fc.arguments, latency_ms: Math.round(performance.now() - tText) };
  if (!fc.error) {
    // The first response (which made the call) ends with response.done; wait for it, then return the result.
    await sess.waitFor('response.done', 15000).catch(() => {});
    sess.send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: fc.call_id, output: JSON.stringify({ topic: 'opening_hours', text: 'Saturday 08:00 to 13:00.' }) } });
    const tCont = performance.now();
    sess.send({ type: 'response.create' });
    await sess.waitFor('response.output_audio_transcript.done', 20000).catch((e) => { ev.final_transcript_error = e.message; });
    await sess.waitFor('response.done', 20000).catch(() => {});
    ev.after_tool_latency_ms = Math.round(performance.now() - tCont);
  }
  sess.close();
  await sess.waitFor('close', 5000).catch(() => {});
  ev.seconds_open = Math.round(sess.seconds() * 100) / 100;
  ev.audio_bytes_out = sess.audioBytes;
  ev.audio_seconds_out_est = Math.round((sess.audioBytes / 48000) * 100) / 100; // pcm16 at 24 kHz default
  ev.transcripts = sess.transcripts;
  ev.function_calls = sess.functionCalls;
  ev.text_items_sent = sess.textItemsSent;
  ev.response_done_usage = sess.responseDone.map((r) => r.usage ?? null);
  ev.event_types = [...new Set(sess.events.map((e) => e.type))];
  ev.close = sess.closeInfo;
  ev.events_trace = sess.events.slice(0, 60);
  const dur = voiceCostUsd({ seconds: ev.seconds_open, textItems: sess.textItemsSent });
  const ptt = voiceCostUsd({ seconds: ev.seconds_open, textItems: sess.textItemsSent, pushToTalk: true, audioSeconds: ev.audio_seconds_out_est });
  ev.cost = { duration_rule_usd: dur, push_to_talk_rule_usd: ptt, ledgered_usd: dur, note: 'Ledgered at the duration rule (the higher, conservative figure). The realtime API returned no cost field unless response_done_usage shows one; invoice reconciliation is manual.' };
  guard.settle(handle, { usd: dur, model: 'grok-voice-3.0', units: { seconds: ev.seconds_open, text_items: sess.textItemsSent, audio_seconds_out_est: ev.audio_seconds_out_est }, note: 'smoke voice session A', computed_usd: dur });
  settled = true;
} catch (e) {
  ev.error = String(e.message).slice(0, 300);
  if (sess?.openedAt) {
    sess.close();
    const secs = sess.seconds();
    const dur = voiceCostUsd({ seconds: secs, textItems: sess.textItemsSent });
    guard.settle(handle, { usd: dur, model: 'grok-voice-3.0', units: { seconds: secs }, note: 'smoke voice session A failed after connect' });
    settled = true;
  }
} finally {
  if (!settled) guard.release(handle, 'session never opened');
}
saveEvidence('voice-session-A.json', ev);
const { events_trace, ...brief } = ev;
console.log(JSON.stringify({ ...brief, ledger: guard.totals() }, null, 2));
