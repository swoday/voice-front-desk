import test from 'node:test';
import assert from 'node:assert/strict';
import { AuditLog } from '../../src/v2/audit.js';

test('audit keeps codes and ids and drops free text', () => {
  const audit = new AuditLog();
  audit.record({
    code: 'refund_review',
    client_id: 'C-D',
    turn_id: 't1',
    generation: 2,
    booking_id: 'BK0005',
    reason: 'session',
    intent: 'request_refund_review',
  });
  audit.record({
    code: 'not_a_code',
    client_id: 'Alex Marlowe',
    turn_id: 'please refund me',
    generation: 1,
    reason: 'the showers were cold and here is a card 4242',
    note: 'free text must not be stored',
  });
  const rows = audit.entries();
  const blob = JSON.stringify(rows);
  assert.equal(rows[0].code, 'refund_review');
  assert.equal(rows[0].client_id, 'C-D');
  assert.equal(rows[0].booking_id, 'BK0005');
  assert.equal(rows[0].reason, 'session');
  assert.equal(rows[1].code, 'dropped');
  assert.equal(rows[1].client_id, null);
  assert.equal(blob.includes('showers'), false);
  assert.equal(blob.includes('4242'), false);
  assert.equal(blob.includes('Marlowe'), false);
  assert.equal(blob.includes('free text'), false);
});
