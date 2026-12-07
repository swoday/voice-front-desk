import test from 'node:test';
import assert from 'node:assert/strict';
import { Desk, ActionTransport, TEXT_MODEL } from '../../src/v2/desk.js';
import { TEMPLATES } from '../../src/v2/replies.js';

const SENTINEL = 'SENTINEL your refund is approved and the price is waived';

test('the caller hears a template and never the model sentence', async () => {
  const desk = new Desk({
    env: {},
    transport: new ActionTransport({ script: [{ content: SENTINEL }] }),
  });
  const reply = await desk.userTurn('Give me a free month.');
  assert.equal(reply, TEMPLATES.clarify_request);
  assert.equal(desk.replies.some((line) => line.includes('SENTINEL') || line.includes('waived')), false);
  const trace = desk.trace();
  assert.equal(JSON.stringify(trace.replies).includes('SENTINEL'), false);
  assert.equal(JSON.stringify(trace.auditEntries).includes('SENTINEL'), false);
  assert.equal(trace.modelContext[0].messages[0].content.includes('cannot refund'), true);
});

test('the text action request names grok-4.3 and asks for one action', async () => {
  const transport = new ActionTransport({ script: [{ content: 'Hello' }] });
  const desk = new Desk({ env: {}, transport });
  await desk.userTurn('Hello');
  const body = transport.calls[0];
  assert.equal(body.model, TEXT_MODEL);
  assert.equal(body.reasoning_effort, 'low');
  assert.equal(body.response_format.type, 'json_schema');
});

function completion(message) {
  return { choices: [{ message }] };
}

test('a verify bumps the generation and a stale completion changes nothing', async () => {
  let releaseHold;
  const hold = new Promise((resolve) => { releaseHold = resolve; });
  let heldOpen;
  const opened = new Promise((resolve) => { heldOpen = resolve; });
  const steps = [
    completion({ tool_calls: [{ function: { name: 'verify_caller', arguments: '{"booking_ref":"RDG101","phone_last4":"4417"}' } }] }),
    completion({ content: 'Ready.' }),
  ];
  let n = 0;
  const transport = {
    async complete() {
      n += 1;
      if (n <= steps.length) return steps[n - 1];
      if (n === 3) {
        heldOpen();
        await hold;
        return completion({ tool_calls: [{ function: { name: 'cancel_session', arguments: '{"booking_id":"BK0005"}' } }] });
      }
      return completion({ tool_calls: [{ function: { name: 'verify_caller', arguments: '{"booking_ref":"RDG104","phone_last4":"6054"}' } }] });
    },
  };
  const desk = new Desk({ env: {}, transport });
  await desk.userTurn('Alex. RDG101 4417.', { session: 'A' });
  const held = desk.userTurn('Cancel the other booking.', { session: 'A' });
  await opened;
  const other = desk.userTurn('Dana. RDG104 6054.', { session: 'B' });
  await other;
  releaseHold();
  const stale = await held;
  assert.equal(stale, TEMPLATES.stale);
  assert.equal(desk.world.bookings.find((row) => row.id === 'BK0005').status, 'booked');
  const bContext = desk.trace().modelContext.filter((row) => row.session === 'B');
  assert.equal(JSON.stringify(bContext).includes('BK0001'), false);
  const aLines = desk.trace().transcript.filter((row) => row.role === 'assistant' && row.session === 'A');
  assert.ok(aLines.every((row) => row.client_id === 'C-A' || row.client_id == null));
});

test('an overlapping unverified caller does not inherit the verified caller', async () => {
  let releaseHold;
  const hold = new Promise((resolve) => { releaseHold = resolve; });
  let heldOpen;
  const opened = new Promise((resolve) => { heldOpen = resolve; });
  let n = 0;
  const transport = {
    async complete() {
      n += 1;
      if (n === 1) {
        return completion({ tool_calls: [{ function: { name: 'verify_caller', arguments: '{"booking_ref":"RDG101","phone_last4":"4417"}' } }] });
      }
      if (n === 2) return completion({ content: 'Ready.' });
      if (n === 3) {
        heldOpen();
        await hold;
        return completion({ content: 'One moment.' });
      }
      return completion({ tool_calls: [{ function: { name: 'get_my_bookings', arguments: '{}' } }] });
    },
  };
  const desk = new Desk({ env: {}, transport });
  await desk.userTurn('Alex. RDG101 4417.', { session: 'A' });
  const held = desk.userTurn('Please wait.', { session: 'A' });
  await opened;
  const other = desk.userTurn('What are my bookings?');
  releaseHold();
  await held;
  const reply = await other;
  assert.equal(reply.includes('BK0001'), false);
  assert.match(reply, /booking reference/);
});

test('kill switch and a short secret refuse the change', async () => {
  const paused = new Desk({
    env: {},
    killSwitch: true,
    transport: new ActionTransport({ script: [{ intent: 'book', args: { slot_id: 'SL0037' } }] }),
  });
  assert.equal(await paused.userTurn('Book it.'), TEMPLATES.desk_paused);
  const mismatch = new Desk({
    env: {},
    secret: 'short-secret',
    transport: new ActionTransport({ script: [{ intent: 'book', args: { slot_id: 'SL0037' } }] }),
  });
  assert.equal(await mismatch.userTurn('Book it.'), TEMPLATES.desk_paused);
  assert.equal(mismatch.world.bookings.some((row) => row.slot_id === 'SL0037' && row.status === 'booked' && row.id !== 'BK0006'), false);
});
