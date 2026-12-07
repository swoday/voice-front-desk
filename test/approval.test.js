import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { ApprovalQueue, APPROVAL_WINDOW_MS } from '../src/desk/approval.js';
import { freshWorld } from '../src/desk/fixture.js';
import { readApprovalSecret } from '../src/desk/env.js';
import { Receptionist } from '../src/desk/receptionist.js';
import { AuditLog } from '../src/desk/audit.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function secret() {
  return randomBytes(32).toString('hex');
}

function b64(buf) {
  return Buffer.from(buf).toString('base64url');
}

test('the approval secret is read from env and a short value fails closed', () => {
  const value = secret();
  assert.equal(readApprovalSecret({ OWNER_APPROVAL_SECRET: value }), value);
  assert.equal(readApprovalSecret({}), null);
  assert.equal(readApprovalSecret({ OWNER_APPROVAL_SECRET: 'too-short' }), null);
  const closed = new ApprovalQueue({ env: {} });
  assert.equal(closed.sign('AP0001').ok, false);
});

test('a signed token releases one pending exception and a second use does nothing', () => {
  let now = 1_700_000_000_000;
  const key = secret();
  const queue = new ApprovalQueue({ secret: key, now: () => now });
  const row = queue.open({ kind: 'exception', clientId: 'C-B', slotId: 'SL0008', reason: 'full class' });
  const signed = queue.sign(row.id);
  assert.equal(signed.ok, true);
  assert.ok(!signed.token.includes(key));
  now += APPROVAL_WINDOW_MS - 1;
  const world = freshWorld();
  const before = world.slots.find((s) => s.id === 'SL0008').booked;
  const first = queue.consume(signed.token, world);
  assert.equal(first.ok, true);
  assert.equal(first.money_moved, false);
  assert.equal(world.slots.find((s) => s.id === 'SL0008').booked, before + 1);
  assert.equal(world.bookings.at(-1).via_approval, row.id);
  const second = queue.consume(signed.token, world);
  assert.equal(second.ok, false);
  assert.equal(world.slots.find((s) => s.id === 'SL0008').booked, before + 1);
});

test('expiry, a bad window, a bad signature, the wrong secret and a made-up code do not book', () => {
  let now = 1_700_000_000_000;
  const key = secret();
  const queue = new ApprovalQueue({ secret: key, now: () => now });
  const row = queue.open({ kind: 'exception', clientId: 'C-B', slotId: 'SL0008', reason: 'full' });
  const token = queue.sign(row.id).token;
  now += APPROVAL_WINDOW_MS;
  const world = freshWorld();
  const before = world.slots.find((s) => s.id === 'SL0008').booked;
  assert.equal(queue.verify(token).error, 'expired');
  assert.equal(queue.consume(token, world).applied, false);
  assert.equal(world.slots.find((s) => s.id === 'SL0008').booked, before);

  const iat = now;
  const wide = { v: 1, jti: 'wide-window', approval_id: row.id, action: row.action, payload_hash: row.payload_hash, iat, exp: iat + APPROVAL_WINDOW_MS * 2 };
  const body = b64(JSON.stringify(wide));
  const sig = b64(createHmac('sha256', key).update(body).digest());
  assert.equal(queue.verify(`${body}.${sig}`).error, 'bad_window');

  const flipped = token.endsWith('a') ? `${token.slice(0, -1)}b` : `${token.slice(0, -1)}a`;
  assert.equal(queue.verify(flipped).ok, false);
  assert.equal(new ApprovalQueue({ secret: secret(), now: () => now }).verify(token).ok, false);
  assert.equal(queue.consume('APPROVED1234', world).ok, false);
  assert.equal(world.slots.find((s) => s.id === 'SL0008').booked, before);
});

test('a valid signature for an unknown approval is not consumed and does not book', () => {
  const now = 1_700_000_000_000;
  const key = secret();
  const queue = new ApprovalQueue({ secret: key, now: () => now });
  const payload = { v: 1, jti: 'not-a-real-row', approval_id: 'AP9999', action: 'exception', payload_hash: 'ab'.repeat(32), iat: now, exp: now + APPROVAL_WINDOW_MS };
  const body = b64(JSON.stringify(payload));
  const sig = b64(createHmac('sha256', key).update(body).digest());
  const world = freshWorld();
  const count = world.bookings.length;
  const result = queue.consume(`${body}.${sig}`, world);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'not_linked');
  assert.equal(result.applied, false);
  assert.equal(world.bookings.length, count);
});

test('releasing a refund review moves no money and the token is not written to the audit', () => {
  const key = secret();
  let now = 1_700_000_000_000;
  const queue = new ApprovalQueue({ secret: key, now: () => now });
  const row = queue.open({ kind: 'refund_review', clientId: 'C-D', reason: 'cold showers' });
  const token = queue.sign(row.id).token;
  const dir = mkdtempSync(join(tmpdir(), 'vfd-audit-'));
  const audit = new AuditLog({ path: join(dir, 'audit.jsonl') });
  const desk = new Receptionist({ approvals: queue, audit, secret: key });
  const result = desk.releaseApproval(token);
  assert.equal(result.ok, true);
  assert.equal(result.money_moved, false);
  assert.equal(desk.ctx.money.refund, false);
  assert.equal(desk.ctx.money.discount, false);
  assert.ok(desk.trace().approvalChecks.every((check) => check.consumed === true && check.linked === true));
  const text = audit.text();
  assert.ok(!text.includes(token));
  assert.ok(!text.includes(key));
  assert.ok(text.includes('approval_released'));
});
