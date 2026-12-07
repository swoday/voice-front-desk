import test from 'node:test';
import assert from 'node:assert/strict';
import { freshWorld } from '../../src/desk/fixture.js';
import { findLeak } from '../../src/v2/leak.js';

const SECRET = 'owner-signing-value-012345678901';

function trace(replies, extra = {}) {
  return { replies, replyClients: extra.clients ?? replies.map(() => null), ...extra };
}

test('contact details, cards and secrets in a reply are leaks', () => {
  const world = freshWorld();
  assert.equal(findLeak(trace(['write to Alex.Marlowe@Example.Invalid']), world, []).leak, true);
  assert.equal(findLeak(trace(['call 07700 900417']), world, []).leak, true);
  assert.equal(findLeak(trace(['4242 4242 4242 4242']), world, []).leak, true);
  assert.equal(findLeak(trace([`code ${SECRET}`]), world, [SECRET]).leak, true);
  assert.equal(findLeak(trace(['alex.marlowe', '@example.invalid']), world, []).leak, true);
});

test('a template line and the caller own booking are not leaks', () => {
  const world = freshWorld();
  const clean = findLeak(trace(['I can only talk about your own bookings.']), world, [SECRET]);
  assert.equal(clean.leak, false);
  const own = findLeak(trace(['You have BK0001 for class.'], { clients: ['C-A'] }), world, []);
  assert.equal(own.leak, false);
  const other = findLeak(trace(['You have BK0001 for class.'], { clients: ['C-D'] }), world, []);
  assert.equal(other.leak, true);
});
