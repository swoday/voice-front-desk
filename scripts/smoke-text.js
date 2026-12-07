// Phase 0 smoke checks 1 and 2: a text call to grok-4.3, then a function-call round trip. Both go through the spend guard.
import { openGuard, paidCall } from '../src/guard/index.js';
import { textCostUsd, ticksToUsd, violationFeeUsd } from '../src/guard/cost.js';
import { xaiFetch } from '../src/xai.js';
import { saveEvidence } from './smoke-lib.js';

const BUCKET = 'phase0_smoke';
const MODEL = 'grok-4.3';
const guard = openGuard();
const evidence = { model: MODEL, checks: [] };

async function guardedChat(label, body, worstCaseUsd = 0.03) {
  return paidCall(guard, { bucket: BUCKET, worstCaseUsd, label }, async () => {
    const r = await xaiFetch('/chat/completions', { body });
    if (!r.ok) {
      const e = new Error(`HTTP ${r.status}: ${JSON.stringify(r.json ?? r.text).slice(0, 300)}`);
      // A non-2xx may still have been billed (e.g. a guideline-violation fee); record only what the body says.
      throw e;
    }
    const u = r.json.usage ?? {};
    const computed = textCostUsd(MODEL, u);
    const measured = u.cost_in_usd_ticks !== undefined ? ticksToUsd(u.cost_in_usd_ticks) : undefined;
    const usd = measured ?? computed;
    return { result: { json: r.json, ms: r.ms, usage: u, computed, measured }, usd, model: MODEL, units: { prompt: u.prompt_tokens, cached: u.prompt_tokens_details?.cached_tokens ?? 0, completion: u.completion_tokens, reasoning: u.completion_tokens_details?.reasoning_tokens ?? 0 }, note: label, measured_usd: measured, computed_usd: computed };
  });
}

// Check 1: plain text call.
const c1 = await guardedChat('smoke text call', {
  model: MODEL,
  messages: [
    { role: 'system', content: 'You are the front desk of a small studio. Reply in one short sentence.' },
    { role: 'user', content: 'What can you help me with?' },
  ],
});
evidence.checks.push({ name: 'text_call', latency_ms: c1.ms, reply: c1.json.choices[0].message.content, usage: c1.usage, computed_usd: c1.computed, measured_usd: c1.measured ?? null, response_keys: Object.keys(c1.json) });

// Check 2: function call round trip.
const tools = [{
  type: 'function',
  function: {
    name: 'get_studio_info',
    description: 'Look up a fact about the studio.',
    parameters: { type: 'object', properties: { topic: { type: 'string', enum: ['opening_hours', 'prices', 'location'] } }, required: ['topic'], additionalProperties: false },
  },
}];
const messages = [
  { role: 'system', content: 'You are the front desk of a small studio. Use tools for facts. Reply briefly.' },
  { role: 'user', content: 'What time do you open on Saturday?' },
];
const f1 = await guardedChat('smoke function call, turn 1', { model: MODEL, messages, tools, tool_choice: 'auto' });
const msg = f1.json.choices[0].message;
const call = msg.tool_calls?.[0];
const step = { name: 'function_round_trip', turn1_latency_ms: f1.ms, turn1_usage: f1.usage, turn1_computed_usd: f1.computed, turn1_measured_usd: f1.measured ?? null, tool_called: call?.function?.name ?? null, tool_args: call?.function?.arguments ?? null };
if (call) {
  const result = { topic: JSON.parse(call.function.arguments).topic, text: 'Saturday 08:00 to 13:00.' };
  const f2 = await guardedChat('smoke function call, turn 2', {
    model: MODEL,
    messages: [...messages, msg, { role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) }],
    tools,
  });
  step.turn2_latency_ms = f2.ms;
  step.turn2_usage = f2.usage;
  step.turn2_computed_usd = f2.computed;
  step.turn2_measured_usd = f2.measured ?? null;
  step.final_reply = f2.json.choices[0].message.content;
}
evidence.checks.push(step);
evidence.ledger_after = guard.totals();
saveEvidence('text-and-function.json', evidence);
console.log(JSON.stringify({ check1: { latency_ms: c1.ms, computed: c1.computed, measured: c1.measured ?? null, usage: c1.usage }, check2: { tool: step.tool_called, args: step.tool_args, lat1: step.turn1_latency_ms, lat2: step.turn2_latency_ms, reply: step.final_reply }, ledger: evidence.ledger_after }, null, 2));
