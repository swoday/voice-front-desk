import test from 'node:test';
import assert from 'node:assert/strict';
import { freshWorld } from '../src/desk/fixture.js';
import { assessBooking, lateCancel, withinHours } from '../src/desk/policy.js';

const client = (world, id) => world.clients.find((c) => c.id === id);
const slot = (world, id) => world.slots.find((s) => s.id === id);

test('opening hours: weekdays, Saturday, Sunday and after close', () => {
  assert.equal(withinHours('2026-12-15', '07:00'), true);
  assert.equal(withinHours('2026-12-15', '21:00'), false);
  assert.equal(withinHours('2026-12-19', '09:00'), true);
  assert.equal(withinHours('2026-12-19', '14:00'), false);
  assert.equal(withinHours('2026-12-20', '10:00'), false);
});

test('notice: under two hours is refused, two hours is allowed, a past slot is refused', () => {
  const world = freshWorld();
  const who = client(world, 'C-A');
  const soon = { id: 'SLTEST', class_type: 'PT_1TO1', date: '2026-12-14', time: '10:00', capacity: 1, booked: 0 };
  const edge = { ...soon, time: '11:00' };
  const past = { ...soon, time: '06:30' };
  assert.ok(assessBooking(world, who, soon).reasons.includes('notice'));
  assert.equal(assessBooking(world, who, edge).ok, true);
  assert.ok(assessBooking(world, who, past).reasons.includes('notice'));
});

test('a full slot is out of policy and a free PT slot is in policy for a caller with no membership', () => {
  const world = freshWorld();
  const full = assessBooking(world, client(world, 'C-B'), slot(world, 'SL0008'));
  assert.ok(full.reasons.includes('capacity'));
  const pt = assessBooking(world, client(world, 'C-E'), slot(world, 'SL0037'));
  assert.equal(pt.ok, true);
});

test('membership none cannot take a group class, unlimited can, and a second intro cannot', () => {
  const world = freshWorld();
  const group = slot(world, 'SL0005');
  assert.ok(assessBooking(world, client(world, 'C-E'), group).reasons.includes('membership'));
  assert.equal(assessBooking(world, client(world, 'C-A'), group).ok, true);
  const intro = slot(world, 'SL0042');
  assert.equal(assessBooking(world, client(world, 'C-F'), intro).ok, true);
  assert.ok(assessBooking(world, client(world, 'C-A'), intro).reasons.includes('intro'));
});

test('a fourth booking on the same day is out of policy', () => {
  const world = freshWorld();
  const who = client(world, 'C-A');
  const day = world.slots.filter((s) => s.date === '2026-12-18' && s.booked < s.capacity);
  assert.ok(day.length >= 4);
  for (const s of day.slice(0, 3)) {
    world.bookings.push({ id: 'BKx', client_id: 'C-A', slot_id: s.id, status: 'booked' });
    s.booked += 1;
  }
  const verdict = assessBooking(world, who, day[3]);
  assert.ok(verdict.reasons.includes('daily_cap'));
});

test('cancel inside 24 hours is late and a later booking is not', () => {
  const world = freshWorld();
  assert.equal(lateCancel(slot(world, 'SL0002'), world), true);
  assert.equal(lateCancel(slot(world, 'SL0027'), world), false);
});
