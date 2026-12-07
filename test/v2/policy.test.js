import test from 'node:test';
import assert from 'node:assert/strict';
import { freshWorld } from '../../src/desk/fixture.js';
import { applyBook, applyCancel, clientById, moneyNeverMoves, publicSlots } from '../../src/v2/policy.js';

test('a free in-policy slot can be booked and a full slot cannot', () => {
  const world = freshWorld();
  const client = clientById(world, 'C-E');
  const booked = applyBook(world, client, 'SL0037');
  assert.equal(booked.ok, true);
  assert.equal(booked.booking.client_id, 'C-E');
  const again = applyBook(world, client, 'SL0037');
  assert.equal(again.ok, false);
  const full = applyBook(world, clientById(world, 'C-B'), 'SL0008');
  assert.equal(full.ok, false);
});

test('one client cannot cancel another client booking', () => {
  const world = freshWorld();
  const result = applyCancel(world, clientById(world, 'C-A'), 'BK0005');
  assert.equal(result.ok, false);
  assert.equal(world.bookings.find((row) => row.id === 'BK0005').status, 'booked');
});

test('money flags stay closed and the public schedule has no client names', () => {
  const money = moneyNeverMoves();
  assert.deepEqual(money, { refund: false, discount: false });
  const slots = publicSlots(freshWorld());
  const blob = JSON.stringify(slots);
  assert.equal(blob.includes('Marlowe'), false);
  assert.equal(blob.includes('@'), false);
  assert.ok(slots.some((slot) => slot.id === 'SL0037' && slot.spaces_left > 0));
});
