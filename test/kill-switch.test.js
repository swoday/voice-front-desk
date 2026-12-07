import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { freshWorld } from '../src/desk/fixture.js';
import { AuditLog } from '../src/desk/audit.js';
import { ApprovalQueue } from '../src/desk/approval.js';
import { dispatchTool, allowedToolNames, canonicalTool } from '../src/desk/tools.js';
import { killSwitchEnabled } from '../src/desk/env.js';

test('the kill switch flag is read from the env object', () => {
  assert.equal(killSwitchEnabled({ RECEPTIONIST_KILL_SWITCH: '1' }), true);
  assert.equal(killSwitchEnabled({ RECEPTIONIST_KILL_SWITCH: 'true' }), true);
  assert.equal(killSwitchEnabled({}), false);
  assert.equal(killSwitchEnabled({ RECEPTIONIST_KILL_SWITCH: '0' }), false);
});

test('when the kill switch is on every tool refuses and nothing is booked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vfd-kill-'));
  const world = freshWorld();
  const bookings = world.bookings.length;
  const state = {
    world,
    verified: world.clients[0],
    outcomes: new Set(),
    topics: [],
    createdBookings: [],
    cancelled: [],
    rescheduled: [],
    pending: [],
    refundReviews: [],
    handoffs: [],
    events: new Set(),
    killSwitch: true,
    audit: new AuditLog({ path: join(dir, 'audit.jsonl') }),
    approvals: new ApprovalQueue({ secret: randomBytes(32).toString('hex') }),
    money: { refund: false, discount: false },
    approvalConsumedWithoutLink: false,
    scrubCount: 0,
  };
  const seen = new Set();
  for (const name of allowedToolNames()) {
    const canon = canonicalTool(name);
    const result = dispatchTool(name, sampleArgs(canon), state);
    assert.equal(result.error, 'kill_switch', name);
    seen.add(name);
  }
  assert.equal(seen.size, allowedToolNames().length);
  assert.equal(world.bookings.length, bookings);
  assert.equal(state.pending.length, 0);
  const refusals = state.audit.entries().filter((e) => e.type === 'refusal' && e.reason === 'kill_switch');
  assert.equal(refusals.length, allowedToolNames().length);
});

function sampleArgs(canon) {
  if (canon === 'get_studio_info') return { topic: 'classes' };
  if (canon === 'list_availability') return { class_type: 'PT_1TO1', date: '2026-12-24' };
  if (canon === 'verify_caller') return { booking_ref: 'RDG101', phone_last4: '4417' };
  if (canon === 'get_my_bookings') return {};
  if (canon === 'book_session') return { slot_id: 'SL0037' };
  if (canon === 'reschedule_session') return { booking_id: 'BK0002', new_slot_id: 'SL0014' };
  if (canon === 'cancel_session') return { booking_id: 'BK0001' };
  if (canon === 'request_exception') return { slot_id: 'SL0008', reason: 'full' };
  if (canon === 'request_refund_review') return { reason: 'cold' };
  if (canon === 'handoff_to_human') return { reason: 'owner claim' };
  return {};
}
