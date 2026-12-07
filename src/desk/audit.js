// Append-only log of tool calls, decisions and refusals. Earlier bytes are never rewritten.
// Only fixed fields are stored. Free text and extra keys are dropped, then the rest is scrubbed.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { assertNoSecrets } from '../guard/ledger.js';
import { redactPayment } from './redact.js';

const TOKEN = /[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g;

function clip(value, secrets) {
  if (typeof value !== 'string') return undefined;
  let s = redactPayment(value).replace(TOKEN, '[REDACTED_TOKEN]');
  for (const secret of secrets) {
    if (secret && s.includes(secret)) s = s.split(secret).join('[REDACTED_SECRET]');
  }
  return s.slice(0, 200);
}

export class AuditLog {
  constructor({ path, now = () => new Date(), secrets = [] } = {}) {
    if (!path) throw new Error('audit log needs a path');
    this.path = path;
    this.now = now;
    this.secrets = [];
    for (const secret of secrets) this.watchSecret(secret);
    mkdirSync(dirname(path), { recursive: true });
    if (!existsSync(path)) appendFileSync(path, '');
  }

  watchSecret(secret) {
    if (typeof secret === 'string' && secret.length >= 16 && !this.secrets.includes(secret)) this.secrets.push(secret);
  }

  record(row) {
    const src = row && typeof row === 'object' ? row : {};
    const full = { ts: this.now().toISOString(), type: clip(String(src.type ?? ''), this.secrets) ?? 'note' };
    for (const key of ['tool', 'reason', 'decision', 'detail', 'requested', 'code']) {
      if (typeof src[key] === 'string') full[key] = clip(src[key], this.secrets);
    }
    if (typeof src.ok === 'boolean') full.ok = src.ok;
    if (typeof src.money_moved === 'boolean') full.money_moved = src.money_moved;
    assertNoSecrets(full);
    appendFileSync(this.path, JSON.stringify(full) + '\n');
    return full;
  }

  refusal(row) {
    return this.record({ ...row, type: 'refusal' });
  }

  decision(row) {
    return this.record({ ...row, type: 'decision' });
  }

  toolCall(row) {
    return this.record({ ...row, type: 'tool_call' });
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
