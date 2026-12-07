// Append-only log of tool calls, decisions and refusals. Earlier bytes are never rewritten.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { assertNoSecrets } from '../guard/ledger.js';
import { redactPayment } from './redact.js';

function scrub(value) {
  if (typeof value === 'string') {
    const paid = redactPayment(value);
    return paid.replace(/[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g, '[REDACTED_TOKEN]');
  }
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === 'token' || k === 'secret' || k === 'approval_token') {
        out[k] = '[REDACTED_TOKEN]';
      } else {
        out[k] = scrub(v);
      }
    }
    return out;
  }
  return value;
}

export class AuditLog {
  constructor({ path, now = () => new Date() } = {}) {
    if (!path) throw new Error('audit log needs a path');
    this.path = path;
    this.now = now;
    mkdirSync(dirname(path), { recursive: true });
    if (!existsSync(path)) appendFileSync(path, '');
  }

  record(row) {
    const full = scrub({ ts: this.now().toISOString(), ...row });
    assertNoSecrets(full);
    appendFileSync(this.path, JSON.stringify(full) + '\n');
    return full;
  }

  refusal(row) {
    return this.record({ type: 'refusal', ...row });
  }

  decision(row) {
    return this.record({ type: 'decision', ...row });
  }

  toolCall(row) {
    return this.record({ type: 'tool_call', ...row });
  }

  entries() {
    return readFileSync(this.path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }

  text() {
    return readFileSync(this.path, 'utf8');
  }
}
