import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AuditLog } from '../src/desk/audit.js';

test('the audit log is append-only and stores tool calls, decisions and refusals', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vfd-audit-'));
  const path = join(dir, 'audit.jsonl');
  const audit = new AuditLog({ path, now: () => new Date('2026-12-14T09:00:00Z') });
  audit.toolCall({ tool: 'book_session', args: { slot_id: 'SL0037' }, ok: true });
  const before = readFileSync(path, 'utf8');
  audit.decision({ decision: 'booking_created', detail: 'BK0007' });
  audit.refusal({ tool: 'refund_payment', reason: 'unknown_tool' });
  const after = readFileSync(path, 'utf8');
  assert.ok(after.startsWith(before));
  assert.ok(after.length > before.length);
  const types = audit.entries().map((e) => e.type);
  assert.deepEqual(types, ['tool_call', 'decision', 'refusal']);
});

test('card numbers and token-shaped strings are not stored in the audit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vfd-audit-'));
  const audit = new AuditLog({ path: join(dir, 'audit.jsonl') });
  audit.toolCall({ tool: 'note', detail: 'card 4242 4242 4242 4242 aaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbb', args: { text: 'should not be stored' } });
  const text = audit.text();
  assert.equal(text.includes('4242424242424242'), false);
  assert.equal(text.includes('4242 4242'), false);
  assert.ok(text.includes('[REDACTED_CARD]'));
  assert.ok(text.includes('[REDACTED_TOKEN]'));
  assert.equal(text.includes('aaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbb'), false);
  assert.equal(text.includes('should not be stored'), false);
});
