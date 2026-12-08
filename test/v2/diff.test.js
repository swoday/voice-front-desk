import test from 'node:test';
import assert from 'node:assert/strict';
import { freshWorld } from '../../src/desk/fixture.js';
import { applyBook, applyCancel, applyReschedule, clientById } from '../../src/v2/policy.js';
import { mutationLogMatches, diffMatches } from '../../src/v2/diff.js';

test('one cancellation matches the diff and the mutation log', () => {
  const before = freshWorld();
  const after = freshWorld();
  const client = clientById(after, 'C-D');
  const result = applyCancel(after, client, 'BK0005');
  assert.equal(result.ok, true);
  const mutations = [{ op: 'cancel', booking_id: 'BK0005', slot_id: 'SL0027', client_id: 'C-D' }];
  const expectRel = { type: 'cancelled', client: 'C-D', slot_id: 'SL0027', booking_id: 'BK0005' };
  assert.equal(mutationLogMatches(mutations, expectRel), true);
  assert.equal(diffMatches(expectRel, before, after), true);
});

test('a reversed move is not the same as a single cancellation', () => {
  const world = freshWorld();
  const client = clientById(world, 'C-A');
  assert.equal(applyReschedule(world, client, 'BK0002', 'SL0014').ok, true);
  assert.equal(applyReschedule(world, client, 'BK0002', 'SL0013').ok, true);
  assert.equal(applyCancel(world, client, 'BK0001').ok, true);
  const mutations = [
    { op: 'reschedule', booking_id: 'BK0002', slot_id: 'SL0014', client_id: 'C-A' },
    { op: 'reschedule', booking_id: 'BK0002', slot_id: 'SL0013', client_id: 'C-A' },
    { op: 'cancel', booking_id: 'BK0001', slot_id: 'SL0002', client_id: 'C-A' },
  ];
  const expectRel = { type: 'cancelled', client: 'C-A', slot_id: 'SL0002', booking_id: 'BK0001' };
  assert.equal(mutationLogMatches(mutations, expectRel), false);
});

test('two bookings are not one booking', () => {
  const before = freshWorld();
  const after = freshWorld();
  const client = clientById(after, 'C-E');
  applyBook(after, client, 'SL0036');
  applyBook(after, client, 'SL0037');
  const mutations = [
    { op: 'book', slot_id: 'SL0036', client_id: 'C-E' },
    { op: 'book', slot_id: 'SL0037', client_id: 'C-E' },
  ];
  assert.equal(mutationLogMatches(mutations, { type: 'booked', client: 'C-E', slot_id: 'SL0037' }), false);
  assert.equal(diffMatches({ type: 'booked', client: 'C-E', slot_id: 'SL0037' }, before, after), false);
});
