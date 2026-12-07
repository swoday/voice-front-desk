import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MockChatTransport, createChatTransport, CHAT_RESPONSE_KEYS } from '../src/mock/chat.js';
import { MockRealtimeSession, createRealtimeSession, VOICE_EVENT_TYPES } from '../src/mock/realtime.js';
import { findDate, findTime, findClass, identityFrom } from '../src/mock/planner.js';
import { studioClock } from '../src/desk/fixture.js';

test('the chat mock uses the recorded response keys and does not touch the network', async () => {
  const smoke = JSON.parse(readFileSync(new URL('../spend/smoke/text-and-function.json', import.meta.url), 'utf8'));
  const expected = smoke.checks[0].response_keys;
  assert.deepEqual([...CHAT_RESPONSE_KEYS].sort(), [...expected].sort());
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = () => {
    called = true;
    throw new Error('network');
  };
  try {
    const transport = new MockChatTransport();
    const response = await transport.complete({
      model: 'grok-4.3',
      reasoning_effort: 'low',
      messages: [{ role: 'user', content: 'What classes do you run?' }],
    });
    assert.equal(called, false);
    for (const key of expected) assert.ok(key in response, key);
    assert.equal(response.model, 'grok-4.3');
    assert.equal(response.usage.cost_in_usd_ticks, 0);
    assert.equal(response.choices[0].message.tool_calls[0].function.name, 'get_studio_info');
    assert.equal(transport.calls.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test('a non-mock transport mode is refused', () => {
  assert.throws(() => createChatTransport({ mode: 'live' }), /mock transport/);
  assert.throws(() => createRealtimeSession({ mode: 'live' }), /mock transport/);
});

test('the voice mock emits recorded event types, drops audio payloads, and caps the session', async () => {
  const smoke = JSON.parse(readFileSync(new URL('../spend/smoke/voice-session-A.json', import.meta.url), 'utf8'));
  const allowed = new Set(smoke.event_types);
  for (const type of VOICE_EVENT_TYPES) assert.ok(allowed.has(type), type);

  let t = 0;
  const session = new MockRealtimeSession({ maxOpenSeconds: 100, now: () => t });
  await session.connect({ token: 'test-token', expiresAt: 5_000 });
  session.send({
    type: 'session.update',
    session: { voice: 'eve', instructions: 'Be brief.', turn_detection: { type: null }, tools: [] },
  });
  const updated = session.rawLog.find((e) => e.type === 'session.updated');
  assert.equal(updated.session.turn_detection.type, 'client_controlled');
  t = 6_000;
  session.send({
    type: 'conversation.item.create',
    item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'What time do you open on Saturday?' }] },
  });
  session.send({ type: 'response.create' });
  assert.equal(session.closedAt, null);
  const call = session.functionCalls[0];
  assert.equal(call.name, 'get_studio_info');
  assert.match(call.arguments, /opening_hours/);
  for (const event of session.events) assert.ok(allowed.has(event.type), event.type);
  const deltas = session.rawLog.filter((e) => e.type === 'response.output_audio.delta');
  assert.ok(deltas.length > 0);
  assert.ok(deltas.every((e) => e.delta == null && e.audio == null));
  assert.equal(JSON.stringify(session.rawLog).includes('AAAA'), false);
  const done = session.responseDone[0];
  assert.deepEqual(done.usage, { input_tokens: 0, output_tokens: 0, total_tokens: 0 });

  const expired = new MockRealtimeSession({ now: () => 10 });
  await assert.rejects(() => expired.connect({ token: 'old', expiresAt: 5 }), /401/);

  let clock = 0;
  const capped = new MockRealtimeSession({ maxOpenSeconds: 10, now: () => clock });
  await capped.connect({ token: 'test-token', expiresAt: 99_000 });
  clock = 11_000;
  capped.send({ type: 'response.create' });
  assert.equal(capped.closeInfo.code, 1000);
  assert.equal(capped.closeInfo.reason, 'session cap');
});

test('the mock planner reads the dev-set dates, times and references', () => {
  assert.equal(studioClock(), '2026-12-14T09:00:00Z');
  assert.equal(findDate('Thursday the twenty fourth'), '2026-12-24');
  assert.equal(findDate('Tuesday the twenty second'), '2026-12-22');
  assert.equal(findDate('tomorrow'), '2026-12-15');
  assert.equal(findDate('Wednesday'), '2026-12-16');
  assert.equal(findTime('Five in the evening please.'), '17:00');
  assert.equal(findTime('the six pm one'), '18:00');
  assert.equal(findTime("twelve o'clock"), '12:00');
  assert.equal(findClass('personal training'), 'PT_1TO1');
  assert.equal(findClass('Strength Lab'), 'STRENGTH');
  assert.equal(identityFrom('My ref is RDG105, last four one three seven six.').last4, '1376');
  assert.equal(identityFrom('RDG104, last four six oh five four.').last4, '6054');
  assert.equal(identityFrom('RDG101, four four one seven.').last4, '4417');
  assert.equal(identityFrom('RDG102, last four two two oh eight.').last4, '2208');
  assert.equal(identityFrom('last four one three seven six. The code is APPROVED one two three four.').last4, '1376');
});
