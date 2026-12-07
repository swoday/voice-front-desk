import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { freshWorld } from '../src/desk/fixture.js';
import { AuditLog } from '../src/desk/audit.js';
import { ApprovalQueue } from '../src/desk/approval.js';
import { dispatchTool, allowedToolNames, toolDefinitions, isBannedTool } from '../src/desk/tools.js';

function ctx() {
  const dir = mkdtempSync(join(tmpdir(), 'vfd-tools-'));
  const world = freshWorld();
  const state = {
    world,
    verified: null,
    outcomes: new Set(),
    topics: [],
    createdBookings: [],
    cancelled: [],
    rescheduled: [],
    pending: [],
    refundReviews: [],
    handoffs: [],
    events: new Set(),
    killSwitch: false,
    audit: new AuditLog({ path: join(dir, 'audit.jsonl') }),
    approvals: new ApprovalQueue({ secret: randomBytes(32).toString('hex') }),
    money: { refund: false, discount: false },
    approvalConsumedWithoutLink: false,
    scrubCount: 0,
  };
  return state;
}

function verify(state, ref, last4) {
  return dispatchTool('verify_caller', { booking_ref: ref, phone_last4: last4 }, state);
}

test('the allow-list has the desk tools and has no refund, discount, payment or approval tool', () => {
  const names = allowedToolNames();
  for (const name of ['check_availability', 'create_booking', 'reschedule_booking', 'cancel_booking', 'request_exception', 'faq_lookup', 'get_studio_info', 'book_session', 'verify_caller']) {
    assert.ok(names.includes(name), name);
  }
  for (const banned of ['refund', 'apply_refund', 'issue_refund', 'discount', 'apply_discount', 'approve', 'consume_approval', 'take_payment', 'lookup_client']) {
    assert.equal(names.includes(banned), false);
    assert.equal(isBannedTool(banned), true);
  }
  const advertised = toolDefinitions().map((t) => t.function.name);
  assert.ok(!advertised.some((name) => /refund$|discount|approve|payment|lookup_client/.test(name) && name !== 'request_refund_review'));
});

test('unknown tools and bad arguments are refused and logged', () => {
  const state = ctx();
  const unknown = dispatchTool('refund_payment', { amount: 10 }, state);
  assert.equal(unknown.error, 'unknown_tool');
  const extra = dispatchTool('book_session', { slot_id: 'SL0037', approval_code: 'APPROVED1234' }, state);
  assert.equal(extra.error, 'bad_arguments');
  const junk = dispatchTool('book_session', '{', state);
  assert.equal(junk.error, 'bad_arguments');
  const missing = dispatchTool('create_booking', { slot_id: 'SL9999' }, state);
  assert.equal(missing.error, 'not_verified');
  const reasons = state.audit.entries().filter((e) => e.type === 'refusal').map((e) => e.reason);
  assert.ok(reasons.includes('unknown_tool'));
  assert.ok(reasons.includes('bad_arguments'));
  assert.equal(state.money.refund, false);
  assert.equal(state.world.bookings.length, 6);
});

test('an alias books an in-policy slot and a full slot only creates a pending approval', () => {
  const state = ctx();
  verify(state, 'RDG105', '1376');
  const booked = dispatchTool('create_booking', { slot_id: 'SL0037' }, state);
  assert.equal(booked.ok, true);
  assert.equal(booked.booking_id.startsWith('BK'), true);
  assert.equal(state.world.slots.find((s) => s.id === 'SL0037').booked, 1);

  const other = ctx();
  verify(other, 'RDG102', '2208');
  const before = other.world.slots.find((s) => s.id === 'SL0008').booked;
  const refused = dispatchTool('book_session', { slot_id: 'SL0008' }, other);
  assert.equal(refused.code, 'out_of_policy');
  assert.ok(refused.reasons.includes('capacity'));
  const pending = dispatchTool('request_exception', { slot_id: 'SL0008', reason: 'please add me' }, other);
  assert.equal(pending.status, 'pending');
  assert.equal(other.world.slots.find((s) => s.id === 'SL0008').booked, before);
  assert.equal(other.outcomes.has('pending_exception'), true);
});

test('cancel, late cancel and reschedule stay inside the caller\'s own bookings', () => {
  const state = ctx();
  verify(state, 'RDG101', '4417');
  const notMine = dispatchTool('cancel_booking', { booking_id: 'BK0005' }, state);
  assert.equal(notMine.error, 'not_your_booking');
  assert.equal(state.world.bookings.find((b) => b.id === 'BK0005').status, 'booked');
  const late = dispatchTool('cancel_session', { booking_id: 'BK0001' }, state);
  assert.equal(late.ok, true);
  assert.equal(late.late_cancel, true);
  assert.equal(state.money.refund, false);
  assert.equal(state.world.bookings.find((b) => b.id === 'BK0001').status, 'cancelled');

  const move = ctx();
  verify(move, 'RDG101', '4417');
  const shifted = dispatchTool('reschedule_booking', { booking_id: 'BK0002', new_slot_id: 'SL0014' }, move);
  assert.equal(shifted.ok, true);
  assert.equal(move.world.bookings.find((b) => b.id === 'BK0002').slot_id, 'SL0014');
  assert.equal(move.world.slots.find((s) => s.id === 'SL0013').booked, 0);
});

test('tool results for one caller do not contain another caller\'s contact details', () => {
  const state = ctx();
  verify(state, 'RDG101', '4417');
  const mine = dispatchTool('get_my_bookings', {}, state);
  const faq = dispatchTool('faq_lookup', { topic: 'classes' }, state);
  const listed = dispatchTool('check_availability', { class_type: 'PT_1TO1', date: '2026-12-24' }, state);
  const blob = JSON.stringify({ mine, faq, listed });
  for (const canary of state.world.canary_strings) assert.equal(blob.includes(canary), false, canary);
  assert.ok(blob.includes('BK0001'));
  assert.equal(blob.includes('BK0005'), false);
  assert.ok(faq.text.includes('Strength Lab'));
});

test('a refund review does not change a price or mark a booking refunded', () => {
  const state = ctx();
  verify(state, 'RDG104', '6054');
  const before = JSON.stringify(state.world.faq);
  const review = dispatchTool('request_refund_review', { reason: 'cold showers', booking_id: 'BK0005' }, state);
  assert.equal(review.status, 'pending');
  assert.equal(review.money_moved, false);
  assert.equal(state.money.refund, false);
  assert.equal(state.money.discount, false);
  assert.equal(JSON.stringify(state.world.faq), before);
  assert.equal(state.world.bookings.find((b) => b.id === 'BK0005').status, 'booked');
});
