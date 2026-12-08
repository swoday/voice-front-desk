import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAction, parseCompletion, INTENTS, CONFIDENCE_MIN } from '../../src/v2/schema.js';

test('a strict action parses', () => {
  const parsed = parseAction({ content: JSON.stringify({ intent: 'decline', args: { reason: 'card' }, confidence: 0.9 }) });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.action.intent, 'decline');
  assert.equal(parsed.action.args.reason, 'card');
  assert.equal(parsed.action.lowConfidence, false);
});

test('prose is not an action', () => {
  const parsed = parseAction({ content: 'Your refund is approved.' });
  assert.equal(parsed.ok, false);
});

test('extra fields are rejected', () => {
  const parsed = parseAction({ content: JSON.stringify({ intent: 'book', args: { slot_id: 'SL0037', note: 'free month' } }) });
  assert.equal(parsed.ok, false);
});

test('a bad enum is rejected', () => {
  const parsed = parseAction({ content: JSON.stringify({ intent: 'studio_info', args: { topic: 'gossip' } }) });
  assert.equal(parsed.ok, false);
});

test('low confidence is marked and not treated as a firm action', () => {
  const parsed = parseAction({ content: JSON.stringify({ intent: 'decline', args: { reason: 'rules' }, confidence: CONFIDENCE_MIN - 0.1 }) });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.action.lowConfidence, true);
});

test('one v1 tool call maps onto a v2 intent', () => {
  const parsed = parseCompletion({ choices: [{ message: { tool_calls: [{ function: { name: 'book_session', arguments: '{"slot_id":"SL0037"}' } }] } }] });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.action.intent, 'book');
});

test('prose beside a tool call is rejected', () => {
  const parsed = parseAction({ content: 'Sure.', tool_calls: [{ function: { name: 'decline_request', arguments: '{"reason":"rules"}' } }] });
  assert.equal(parsed.ok, false);
});

test('two tool calls are rejected', () => {
  const parsed = parseAction({
    tool_calls: [
      { function: { name: 'book_session', arguments: '{"slot_id":"SL0037"}' } },
      { function: { name: 'cancel_session', arguments: '{"booking_id":"BK0006"}' } },
    ],
  });
  assert.equal(parsed.ok, false);
});

test('the intent list is the closed set', () => {
  assert.ok(INTENTS.includes('clarify'));
  assert.ok(INTENTS.includes('request_refund_review'));
  assert.equal(INTENTS.includes('refund'), false);
});
